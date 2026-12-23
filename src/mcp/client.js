'use strict';

const path = require('path');
const { pathToFileURL } = require('url');
const crossSpawn = require('cross-spawn');
const { findOnPath, killTree } = require('../tools/process');
const { PROVIDERS } = require('../ai/api-providers');
const oauth = require('./oauth');
const pkg = require('../../package.json');

const PROTOCOL = '2025-06-18';
const CONNECT_MS = 60000;
const CALL_MS = 300000;

function expand(value) {
  return String(value).replace(/\$\{([A-Za-z_]\w*)(?::-([^}]*))?\}/g, (_, name, fallback) => {
    if (process.env[name] != null) return process.env[name];
    if (fallback != null) return fallback;
    throw new Error(`environment variable ${name} is not set`);
  });
}

/** Model provider keys belong to Fynext; a server gets one only if its config says so. */
function serverEnvironment(server) {
  const env = Object.assign({}, process.env);
  delete env.FYNEXT_API_KEY;
  for (const provider of Object.values(PROVIDERS)) delete env[provider.keyEnv];
  for (const [key, value] of Object.entries(server.env || {})) env[key] = expand(value);
  return env;
}

class StdioTransport {
  constructor(server, cwd) {
    this.server = server;
    this.cwd = cwd;
    this.stderr = '';
  }

  async open(onMessage, onClose) {
    const command = expand(this.server.command);
    const resolved = /[\\/]/.test(command)
      ? path.resolve(this.cwd, command)
      : findOnPath(command, process.platform === 'win32' ? ['.exe', '.cmd', '.bat', '.com'] : ['']);
    if (!resolved) throw new Error(`"${command}" was not found. Is it installed and on PATH?`);
    const child = crossSpawn(resolved, this.server.args.map(expand), {
      cwd: this.cwd, env: serverEnvironment(this.server), windowsHide: true,
      detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe']
    });
    this.child = child;
    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        try {
          const data = JSON.parse(line);
          for (const message of Array.isArray(data) ? data : [data]) onMessage(message);
        } catch (_) {
          // Some servers print log lines to stdout.
        }
      }
      if (buffer.length > 32 * 1024 * 1024) buffer = '';
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { this.stderr = (this.stderr + chunk).slice(-4000); });
    child.stdin.on('error', () => {});
    child.on('error', (err) => onClose(err));
    child.on('exit', (code) => setTimeout(() => {
      const detail = this.stderr.trim().split('\n').slice(-3).join(' ').slice(0, 300);
      onClose(new Error(`the server stopped (code ${code})${detail ? `: ${detail}` : ''}`));
    }, 50));
  }

  async send(message) {
    if (!this.child || !this.child.stdin.writable) throw new Error('the server is not running');
    this.child.stdin.write(JSON.stringify(message) + '\n');
  }

  close() {
    if (this.child) killTree(this.child);
    this.child = null;
  }
}

/** Read server-sent events and hand over each one as { event, data }. */
async function readEvents(body, onEvent) {
  const decoder = new TextDecoder();
  let buffer = '';
  let data = [];
  let event = '';
  const flush = () => {
    if (data.length) onEvent({ event: event || 'message', data: data.join('\n') });
    data = [];
    event = '';
  };
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).replace(/\r$/, '');
      buffer = buffer.slice(index + 1);
      if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      else if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (!line) flush();
    }
    if (buffer.length > 32 * 1024 * 1024) throw new Error('the answer is too large');
  }
  flush();
}

function parseMessages(text, onMessage) {
  const data = JSON.parse(text);
  for (const item of Array.isArray(data) ? data : [data]) onMessage(item);
}

/** What HTTP servers have in common: headers, sign-in, and errors. */
class RemoteTransport {
  constructor(server) {
    this.server = server;
    this.controller = new AbortController();
    this.ownAuthorization = Object.keys(server.headers || {}).some((key) => key.toLowerCase() === 'authorization');
  }

  async _fetch(url, options, signal) {
    const attempt = async (token) => {
      const headers = { ...options.headers };
      for (const [key, value] of Object.entries(this.server.headers || {})) headers[key] = expand(value);
      if (token) headers.Authorization = `Bearer ${token}`;
      if (this.version) headers['MCP-Protocol-Version'] = this.version;
      return fetch(url, {
        ...options, headers, signal: AbortSignal.any([this.controller.signal].concat(signal || [])),
        // Following a redirect would send the configured headers to another host.
        redirect: 'error'
      });
    };
    let token = this.ownAuthorization ? '' : await oauth.accessToken(this.server.url);
    let response = await attempt(token);
    if (response.status === 401 && token) {
      token = await oauth.accessToken(this.server.url, true);
      if (token) {
        await response.body?.cancel().catch(() => {});
        response = await attempt(token);
      }
    }
    if (response.status === 401 && !this.ownAuthorization) {
      const error = new Error(`sign-in needed; run /mcp login ${this.server.name}`);
      error.code = 'LOGIN';
      error.challenge = response.headers.get('www-authenticate') || '';
      throw error;
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(`access denied (HTTP ${response.status}); check the Authorization header of this server in your settings`);
    }
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}: ${(await response.text().catch(() => '')).slice(0, 200)}`);
      error.status = response.status;
      throw error;
    }
    return response;
  }

  close() {
    this.controller.abort();
  }
}

class HttpTransport extends RemoteTransport {
  constructor(server) {
    super(server);
    this.session = '';
  }

  async open(onMessage) {
    this.onMessage = onMessage;
  }

  async send(message, signal) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
    if (this.session) headers['Mcp-Session-Id'] = this.session;
    const response = await this._fetch(this.server.url, { method: 'POST', headers, body: JSON.stringify(message) }, signal);
    this.session = response.headers.get('mcp-session-id') || this.session;
    if (response.status === 202 || message.id == null) {
      if (response.body) await response.body.cancel().catch(() => {});
      return;
    }
    if (/text\/event-stream/i.test(response.headers.get('content-type') || '')) await readEvents(response.body, ({ data }) => parseMessages(data, this.onMessage));
    else parseMessages(await response.text(), this.onMessage);
  }
}

/** The older HTTP+SSE form: answers arrive on one long GET request. */
class SseTransport extends RemoteTransport {
  async open(onMessage, onClose) {
    const response = await this._fetch(this.server.url, { method: 'GET', headers: { Accept: 'text/event-stream' } });
    if (!/text\/event-stream/i.test(response.headers.get('content-type') || '')) throw new Error('the server does not speak MCP at this address');
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the server gave no address for messages')), 15000);
      readEvents(response.body, ({ event, data }) => {
        if (event === 'endpoint') {
          clearTimeout(timer);
          const endpoint = new URL(data, this.server.url);
          // Another host would receive the headers and tokens of this one.
          if (endpoint.origin !== new URL(this.server.url).origin) return reject(new Error('the server pointed to another host'));
          this.endpoint = endpoint.href;
          return resolve();
        }
        if (event === 'message') parseMessages(data, onMessage);
        return undefined;
      }).then(() => onClose(new Error('the server closed the connection')), (err) => {
        reject(err);
        onClose(err);
      });
    });
  }

  async send(message, signal) {
    const response = await this._fetch(this.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message) }, signal);
    if (response.body) await response.body.cancel().catch(() => {});
  }
}

class McpClient {
  constructor(server, cwd) {
    this.server = server;
    // A remote server has no use for a path on this computer.
    this.root = server.url ? '' : cwd;
    this.transport = server.url ? new HttpTransport(server) : new StdioTransport(server, cwd);
    this.pending = new Map();
    this.nextId = 1;
    this.tools = [];
    this.prompts = [];
    this.capabilities = {};
    this.closed = null;
    this.onClose = null;
  }

  async connect() {
    try {
      await this._open();
      this.transport.version = this.protocolVersion;
      await this.transport.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      await this.refreshTools();
      await this.refreshPrompts();
    } catch (err) {
      this.close();
      throw err;
    }
  }

  async _open() {
    const start = async () => {
      await this.transport.open((message) => this._receive(message), (err) => this._closed(err));
      const result = await this.request('initialize', {
        protocolVersion: PROTOCOL, capabilities: { roots: {} }, clientInfo: { name: 'fynext', version: pkg.version }
      }, { timeoutMs: CONNECT_MS });
      this.protocolVersion = result.protocolVersion || PROTOCOL;
      this.capabilities = result.capabilities || {};
    };
    try {
      await start();
    } catch (err) {
      // Older servers refuse the first POST and expect a GET instead.
      if (!this.server.url || ![400, 404, 405].includes(err.status)) throw err;
      this.transport.close();
      this.transport = new SseTransport(this.server);
      try {
        await start();
      } catch (older) {
        throw older.code === 'LOGIN' ? older : err;
      }
    }
  }

  async _list(method, key) {
    const items = [];
    let cursor;
    for (let page = 0; page < 20; page += 1) {
      const result = await this.request(method, cursor ? { cursor } : {}, { timeoutMs: CONNECT_MS });
      items.push(...(Array.isArray(result[key]) ? result[key] : []));
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    return items;
  }

  async refreshPrompts() {
    if (!this.capabilities.prompts) return;
    // A server whose prompts fail can still have useful tools.
    const prompts = await this._list('prompts/list', 'prompts').catch(() => []);
    this.prompts = prompts.filter((prompt) => prompt && typeof prompt.name === 'string');
  }

  async listResources() {
    const resources = await this._list('resources/list', 'resources');
    const templates = await this._list('resources/templates/list', 'resourceTemplates').catch(() => []);
    return { resources, templates };
  }

  readResource(uri, signal) {
    return this.request('resources/read', { uri }, { signal });
  }

  getPrompt(name, args, signal) {
    return this.request('prompts/get', { name, arguments: args }, { signal });
  }

  async refreshTools() {
    // Servers that only offer prompts or resources may not know this method.
    const tools = await this._list('tools/list', 'tools').catch((err) => {
      if (this.capabilities.tools || err.code === 'LOGIN' || this.closed) throw err;
      return [];
    });
    this.tools = tools.filter((tool) => tool && typeof tool.name === 'string');
  }

  _receive(message) {
    if (!message || typeof message !== 'object') return;
    if (message.method && message.id != null) {
      // Fynext offers no sampling; answer so the server does not wait.
      const result = message.method === 'ping' ? {}
        : message.method === 'roots/list' ? { roots: this.root ? [{ uri: pathToFileURL(this.root).href, name: path.basename(this.root) }] : [] } : null;
      const reply = result
        ? { jsonrpc: '2.0', id: message.id, result }
        : { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Not supported' } };
      this.transport.send(reply).catch(() => {});
      return;
    }
    if (message.method === 'notifications/prompts/list_changed') {
      this.refreshPrompts().then(() => this.onTools && this.onTools()).catch(() => {});
      return;
    }
    if (message.method === 'notifications/tools/list_changed') {
      this.refreshTools().then(() => this.onTools && this.onTools()).catch(() => {});
      return;
    }
    const entry = this.pending.get(message.id);
    if (!entry) return;
    if (message.error) entry.reject(new Error(message.error.message || 'the server returned an error'));
    else entry.resolve(message.result || {});
  }

  _closed(err) {
    if (this.closed) return;
    this.closed = err || new Error('the connection was closed');
    for (const entry of [...this.pending.values()]) entry.reject(this.closed);
    if (this.onClose) this.onClose(this.closed);
  }

  request(method, params, { timeoutMs = CALL_MS, signal } = {}) {
    if (this.closed) return Promise.reject(this.closed);
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      const settle = (callback) => (value) => {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', cancel);
        this.pending.delete(id);
        callback(value);
      };
      const entry = { resolve: settle(resolve), reject: settle(reject) };
      const giveUp = (error) => {
        this.transport.send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } }).catch(() => {});
        entry.reject(error);
      };
      const cancel = () => giveUp(new Error('Request was cancelled.'));
      const timer = setTimeout(() => giveUp(new Error(`no answer within ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
      this.pending.set(id, entry);
      if (signal) {
        if (signal.aborted) return cancel();
        signal.addEventListener('abort', cancel, { once: true });
      }
      this.transport.send({ jsonrpc: '2.0', id, method, params }, signal).catch((err) => entry.reject(err));
      return undefined;
    });
  }

  callTool(name, args, signal) {
    return this.request('tools/call', { name, arguments: args || {} }, { signal });
  }

  close() {
    this.onClose = null;
    this._closed(new Error('the connection was closed'));
    this.transport.close();
  }
}

module.exports = { McpClient, expand, serverEnvironment };
