'use strict';

const crypto = require('crypto');
const { McpClient } = require('./client');
const oauth = require('./oauth');
const { loadServers, fingerprint, describeServer } = require('./config');

const SCHEMA_KEYS = ['type', 'description', 'enum', 'required', 'items', 'properties', 'anyOf', 'nullable', 'minimum', 'maximum'];

/** Keep the part of JSON Schema that every provider accepts. */
function cleanSchema(schema, depth = 0) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema) || depth > 8) return { type: 'string' };
  const out = {};
  for (const key of SCHEMA_KEYS) {
    if (schema[key] === undefined) continue;
    if (key === 'properties') {
      out.properties = Object.fromEntries(Object.entries(schema.properties || {}).map(([name, value]) => [name, cleanSchema(value, depth + 1)]));
    } else if (key === 'items') out.items = cleanSchema(schema.items, depth + 1);
    else if (key === 'anyOf') {
      const options = schema.anyOf.filter((option) => option && option.type !== 'null');
      if (options.length === 1) Object.assign(out, cleanSchema(options[0], depth + 1));
      else out.anyOf = options.map((option) => cleanSchema(option, depth + 1));
    } else if (key === 'type' && Array.isArray(schema.type)) out.type = schema.type.find((type) => type !== 'null') || 'string';
    else out[key] = schema[key];
  }
  if (out.enum) {
    out.enum = out.enum.filter((value) => typeof value === 'string');
    if (!out.enum.length || out.type && out.type !== 'string') delete out.enum;
  }
  if (out.required && out.properties) out.required = out.required.filter((name) => out.properties[name]);
  if (!out.type && !out.anyOf) out.type = out.properties ? 'object' : 'string';
  if (out.type === 'array' && !out.items) out.items = { type: 'string' };
  return out;
}

function toolName(server, tool) {
  const name = `mcp__${server}__${tool}`.replace(/[^A-Za-z0-9_-]/g, '_');
  if (name.length <= 64) return name;
  return name.slice(0, 55) + '_' + crypto.createHash('sha256').update(name).digest('hex').slice(0, 8);
}

/** Text for the model; pictures go to `onImage`, which says what became of them. */
function resultText(result, onImage) {
  const parts = [];
  for (const item of Array.isArray(result.content) ? result.content : []) {
    if (item.type === 'image' && item.data && onImage) parts.push(onImage(item));
    else if (item.type === 'text') parts.push(String(item.text || ''));
    else if (item.type === 'resource' && item.resource) {
      parts.push(`[${item.resource.uri}]\n${item.resource.text != null ? item.resource.text : '(binary content)'}`);
    } else if (item.type === 'resource_link') parts.push(`${item.name || 'Resource'}: ${item.uri}`);
    else parts.push(`(${item.type || 'unknown'} content is not shown)`);
  }
  if (!parts.length && result.structuredContent) parts.push(JSON.stringify(result.structuredContent, null, 2));
  return parts.join('\n').trim() || '(no output)';
}

class McpManager {
  constructor(cfg, options = {}) {
    this.cfg = cfg;
    this.entries = new Map();
    this.errors = [];
    this.onChange = options.onChange || (() => {});
  }

  /** Read the configuration and connect every server that may start. */
  async sync() {
    const { servers, errors } = loadServers(this.cfg);
    this.errors = errors;
    const wanted = new Map(servers.map((server) => [server.name, server]));
    for (const [name, entry] of [...this.entries]) {
      const server = wanted.get(name);
      if (server && entry.id === fingerprint(this.cfg, server) && !server.disabled) continue;
      if (entry.client) entry.client.close();
      this.entries.delete(name);
    }
    for (const server of servers) {
      if (this.entries.has(server.name)) continue;
      this.entries.set(server.name, { server, id: fingerprint(this.cfg, server), state: server.disabled ? 'off' : 'waiting', client: null, error: '' });
    }
    this.onChange();
    await Promise.all([...this.entries.values()]
      .filter((entry) => entry.state === 'waiting' && this.trusted(entry))
      .map((entry) => this.connect(entry.server.name).catch(() => {})));
  }

  /** A project file came with the repository, so its servers need a yes first. */
  trusted(entry) {
    return entry.server.source === 'personal' || (this.cfg.trustedMcp || []).includes(entry.id);
  }

  untrusted() {
    return [...this.entries.values()].filter((entry) => entry.state === 'waiting' && !this.trusted(entry));
  }

  async connect(name) {
    const entry = this.entries.get(name);
    if (!entry) throw new Error(`Unknown MCP server: ${name}`);
    if (!this.trusted(entry)) throw new Error(`MCP server "${name}" has not been approved.`);
    if (entry.client) entry.client.close();
    const client = new McpClient(entry.server, this.cfg.workspace);
    Object.assign(entry, { client, state: 'connecting', error: '' });
    this.onChange();
    try {
      await client.connect();
      if (entry.client !== client) return client.close();
      entry.state = 'ready';
      client.onTools = () => this.onChange();
      client.onClose = (err) => {
        entry.state = 'failed';
        entry.error = err.message;
        this.onChange();
      };
    } catch (err) {
      if (entry.client === client) {
        entry.state = err.code === 'LOGIN' ? 'needs sign-in' : 'failed';
        entry.challenge = err.challenge || '';
        entry.error = err.code === 'LOGIN' ? '' : err.message;
        entry.client = null;
      }
      throw err;
    } finally {
      this.onChange();
    }
    return undefined;
  }

  /** Tool definitions in Fynext's format, with a handler for each. */
  tools() {
    const result = [];
    const used = new Set();
    for (const entry of this.entries.values()) {
      if (entry.state !== 'ready') continue;
      for (const tool of entry.client.tools) {
        const name = toolName(entry.server.name, tool.name);
        if (used.has(name)) continue;
        used.add(name);
        const parameters = cleanSchema(tool.inputSchema || { type: 'object', properties: {} });
        parameters.type = 'object';
        if (!parameters.properties) parameters.properties = {};
        result.push({
          definition: {
            type: 'function',
            function: { name, description: `[${entry.server.name}] ${String(tool.description || tool.name).slice(0, 1000)}`, parameters }
          },
          server: entry.server.name,
          tool: tool.name,
          call: async (args, signal, onImage) => {
            const answer = await entry.client.callTool(tool.name, args, signal);
            const text = resultText(answer, onImage);
            if (answer.isError) throw new Error(text);
            return text;
          }
        });
      }
      const name = toolName(entry.server.name, 'resources');
      if (entry.client.capabilities.resources && !used.has(name)) {
        used.add(name);
        result.push({
          definition: {
            type: 'function',
            function: {
              name,
              description: `[${entry.server.name}] Read data that this server offers, such as documents or records. Without a uri it lists what there is.`,
              parameters: { type: 'object', properties: { uri: { type: 'string', description: 'Address of the resource, from the list' } } }
            }
          },
          server: entry.server.name,
          tool: 'resources',
          call: async (args, signal, onImage) => {
            if (!args.uri) return this.describeResources(entry);
            const answer = await entry.client.readResource(String(args.uri), signal);
            return (Array.isArray(answer.contents) ? answer.contents : []).map((item) => {
              if (item.text != null) return `[${item.uri}]\n${item.text}`;
              if (/^image\//.test(item.mimeType || '') && item.blob && onImage) return onImage({ data: item.blob });
              return `[${item.uri}] (binary content, ${item.mimeType || 'unknown type'})`;
            }).join('\n\n') || '(empty)';
          }
        });
      }
    }
    return result;
  }

  async describeResources(entry) {
    const { resources, templates } = await entry.client.listResources();
    const line = (address, item) => `- ${address}  ${item.title || item.name || ''}${item.description ? `: ${String(item.description).replace(/\s+/g, ' ').slice(0, 200)}` : ''}`;
    const lines = resources.slice(0, 200).map((item) => line(item.uri, item))
      .concat(templates.length ? ['Addresses to fill in:', ...templates.slice(0, 50).map((item) => line(item.uriTemplate, item))] : []);
    return lines.join('\n') || 'This server has no resources right now.';
  }

  /** Prompts of all servers, as commands named /server:prompt. */
  prompts() {
    return [...this.entries.values()].filter((entry) => entry.state === 'ready').flatMap((entry) => entry.client.prompts.map((prompt) => ({
      name: `${entry.server.name}:${prompt.name}`.toLowerCase().replace(/\s+/g, '-'),
      description: String(prompt.description || prompt.title || prompt.name).replace(/\s+/g, ' ').slice(0, 200),
      arguments: Array.isArray(prompt.arguments) ? prompt.arguments : [],
      /** Words fill the arguments in order; the last one takes the rest. */
      expand: async (text, signal) => {
        const wanted = Array.isArray(prompt.arguments) ? prompt.arguments : [];
        const words = (String(text || '').match(/"[^"]*"|\S+/g) || []).map((word) => word.replace(/^"|"$/g, ''));
        const args = {};
        wanted.forEach((argument, index) => {
          const value = index === wanted.length - 1 ? words.slice(index).join(' ') : words[index];
          if (value) args[argument.name] = value;
        });
        const missing = wanted.filter((argument) => argument.required && !args[argument.name]).map((argument) => argument.name);
        if (missing.length) throw new Error(`Missing: ${missing.join(', ')}. Usage: /${entry.server.name}:${prompt.name} ${wanted.map((argument) => (argument.required ? `<${argument.name}>` : `[${argument.name}]`)).join(' ')}`);
        const answer = await entry.client.getPrompt(prompt.name, args, signal);
        const messages = Array.isArray(answer.messages) ? answer.messages : [];
        return messages.map((message) => {
          const body = resultText({ content: [].concat(message.content || []) });
          return message.role === 'assistant' ? `Example answer:\n${body}` : body;
        }).join('\n\n').trim();
      }
    })));
  }

  /** Browser sign-in, then connect again. */
  async login(name, options = {}) {
    const entry = this.entries.get(name);
    if (!entry) throw new Error(`Unknown MCP server: ${name}`);
    if (!entry.server.url) throw new Error(`"${name}" runs on this computer and needs no sign-in here.`);
    if (!this.trusted(entry)) throw new Error(`MCP server "${name}" has not been approved.`);
    const result = await oauth.login(entry.server, { ...options, challenge: entry.challenge });
    await this.connect(name);
    return result;
  }

  logout(name) {
    const entry = this.entries.get(name);
    if (!entry || !entry.server.url) throw new Error(`Unknown remote MCP server: ${name}`);
    const had = oauth.forgetTokens(entry.server.url);
    if (entry.client) entry.client.close();
    Object.assign(entry, { client: null, state: 'needs sign-in', error: '' });
    this.onChange();
    return had;
  }

  status() {
    return [...this.entries.values()].map((entry) => ({
      name: entry.server.name, source: entry.server.source, target: describeServer(entry.server),
      state: entry.state === 'waiting' && !this.trusted(entry) ? 'needs approval' : entry.state,
      error: entry.error, tools: entry.state === 'ready' ? entry.client.tools.map((tool) => tool.name) : [],
      prompts: entry.state === 'ready' ? entry.client.prompts.map((prompt) => `${entry.server.name}:${prompt.name}`.toLowerCase()) : []
    }));
  }

  close() {
    for (const entry of this.entries.values()) {
      if (entry.client) entry.client.close();
    }
    this.entries.clear();
  }
}

module.exports = { McpManager, cleanSchema, toolName };
