'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,30}$/;

function normalizeServer(name, value, source) {
  if (!NAME.test(name)) throw new Error(`Invalid MCP server name "${name}". Use letters, digits, - and _.`);
  if (!value || typeof value !== 'object') throw new Error(`MCP server "${name}" must be an object.`);
  const strings = (object) => Object.fromEntries(Object.entries(object && typeof object === 'object' ? object : {}).map(([key, item]) => [key, String(item)]));
  if (value.url) {
    const url = new URL(String(value.url));
    if (!/^https?:$/.test(url.protocol)) throw new Error(`MCP server "${name}" needs an http or https address.`);
    return { name, source, url: url.href, headers: strings(value.headers), clientId: value.clientId ? String(value.clientId) : '', disabled: !!value.disabled };
  }
  if (!value.command || typeof value.command !== 'string') throw new Error(`MCP server "${name}" needs a command or a url.`);
  return {
    name, source, command: value.command, args: (Array.isArray(value.args) ? value.args : []).map(String),
    env: strings(value.env), disabled: !!value.disabled
  };
}

/** Personal servers from settings, plus .mcp.json from the project. */
function loadServers(cfg) {
  const servers = new Map();
  const errors = [];
  const add = (entries, source) => {
    for (const [name, value] of Object.entries(entries && typeof entries === 'object' ? entries : {})) {
      try {
        servers.set(name, normalizeServer(name, value, source));
      } catch (err) {
        errors.push(err.message);
      }
    }
  };
  try {
    add(JSON.parse(fs.readFileSync(path.join(cfg.workspace, '.mcp.json'), 'utf8').replace(/^\ufeff/, '')).mcpServers, 'project');
  } catch (err) {
    if (err.code !== 'ENOENT') errors.push(`.mcp.json: ${err.message}`);
  }
  add(cfg.mcpServers, 'personal');
  return { servers: [...servers.values()], errors };
}

/** Changes whenever what would run changes, so an edited entry asks again. */
function fingerprint(cfg, server) {
  const { name, command, args, env, url, headers } = server;
  return crypto.createHash('sha256')
    .update(JSON.stringify([path.resolve(cfg.workspace), name, command, args, env, url, headers]))
    .digest('hex');
}

function describeServer(server) {
  return server.url || [server.command, ...server.args].map((part) => (/\s/.test(part) ? JSON.stringify(part) : part)).join(' ');
}

module.exports = { loadServers, normalizeServer, fingerprint, describeServer };
