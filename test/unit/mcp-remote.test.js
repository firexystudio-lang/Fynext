'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const store = require('../../src/ai/credential-store');
const oauth = require('../../src/mcp/oauth');
const { McpManager } = require('../../src/mcp');

async function listen(t, handler) {
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; }).on('end', () => handler(request, response, body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

function fakeStore(t) {
  const saved = new Map();
  const original = { ...store };
  Object.assign(store, { getSecret: (name) => saved.get(name) || null, setSecret: (name, value) => saved.set(name, value), removeSecret: (name) => saved.delete(name) });
  t.after(() => Object.assign(store, original));
  return saved;
}

const json = (response, value, code = 200) => {
  response.writeHead(code, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(value));
};
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function answer({ id, method, params }) {
  const result = method === 'initialize' ? { protocolVersion: params.protocolVersion, capabilities: { tools: {}, prompts: {}, resources: {} } }
    : method === 'tools/list' ? { tools: [{ name: 'foto' }] }
      : method === 'tools/call' ? { content: [{ type: 'text', text: 'işte' }, { type: 'image', data: PNG, mimeType: 'image/png' }] }
        : method === 'prompts/list' ? { prompts: [{ name: 'Ozet', description: 'Özetler', arguments: [{ name: 'dil', required: true }, { name: 'konu' }] }] }
          : method === 'prompts/get' ? { messages: [{ role: 'user', content: { type: 'text', text: `${params.arguments.dil}|${params.arguments.konu}` } }] }
            : method === 'resources/list' ? { resources: [{ uri: 'not://1', name: 'Not' }] }
              : method === 'resources/read' ? { contents: [{ uri: params.uri, text: 'içerik' }] } : null;
  return result ? { jsonrpc: '2.0', id, result } : { jsonrpc: '2.0', id, error: { code: -32601, message: 'yok' } };
}

test('signs in with the browser, renews the token, and offers prompts, resources, and pictures', async (t) => {
  const saved = fakeStore(t);
  let base;
  let valid = 'ilk';
  let challenge;
  const seen = [];
  base = await listen(t, (request, response, body) => {
    const url = new URL(request.url, base);
    if (url.pathname === '/.well-known/oauth-protected-resource/mcp') return json(response, { resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ['oku'] });
    if (url.pathname === '/.well-known/oauth-authorization-server') {
      return json(response, { issuer: base, authorization_endpoint: `${base}/giris`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/kayit`, code_challenge_methods_supported: ['S256'] });
    }
    if (url.pathname === '/kayit') return json(response, { client_id: 'fy' }, 201);
    if (url.pathname === '/token') {
      const form = Object.fromEntries(new URLSearchParams(body));
      seen.push(form);
      if (form.grant_type === 'refresh_token') {
        valid = 'yeni';
        return json(response, { access_token: 'yeni', expires_in: 3600 });
      }
      const good = form.code === 'kod' && crypto.createHash('sha256').update(form.code_verifier).digest('base64url') === challenge;
      return good ? json(response, { access_token: 'ilk', refresh_token: 'r1', expires_in: 3600 }) : json(response, { error: 'invalid_grant' }, 400);
    }
    if (url.pathname !== '/mcp') return response.writeHead(404).end();
    if (request.headers.authorization !== `Bearer ${valid}`) {
      response.writeHead(401, { 'WWW-Authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` });
      return response.end();
    }
    const message = JSON.parse(body);
    return message.id == null ? response.writeHead(202).end() : json(response, answer(message));
  });

  const manager = new McpManager({ workspace: __dirname, mcpServers: { uzak: { url: `${base}/mcp` } } });
  t.after(() => manager.close());
  await manager.sync();
  assert.equal(manager.status()[0].state, 'needs sign-in');

  await manager.login('uzak', {
    open: async (address) => {
      const url = new URL(address);
      challenge = url.searchParams.get('code_challenge');
      const back = new URL(url.searchParams.get('redirect_uri'));
      assert.equal(back.hostname, '127.0.0.1');
      // Someone else's answer is refused and does not end the wait.
      assert.equal((await fetch(`${back}?code=kotu&state=yanlis`)).status, 400);
      await fetch(`${back}?code=kod&state=${url.searchParams.get('state')}&iss=${encodeURIComponent(base)}`);
    }
  });
  assert.equal(manager.status()[0].state, 'ready');
  assert.equal(seen[0].resource, `${base}/mcp`);
  assert.equal(saved.size, 1);

  valid = 'baska';
  const tools = manager.tools();
  assert.deepEqual(tools.map((tool) => tool.definition.function.name), ['mcp__uzak__foto', 'mcp__uzak__resources']);
  const pictures = [];
  assert.equal(await tools[0].call({}, undefined, (item) => { pictures.push(item.data); return '(resim)'; }), 'işte\n(resim)');
  assert.equal(seen.at(-1).grant_type, 'refresh_token');
  assert.deepEqual(pictures, [PNG]);
  assert.match(await tools[1].call({}), /not:\/\/1 {2}Not/);
  assert.match(await tools[1].call({ uri: 'not://1' }), /içerik/);

  const [prompt] = manager.prompts();
  assert.equal(prompt.name, 'uzak:ozet');
  assert.equal(await prompt.expand('tr yeni sürüm notu'), 'tr|yeni sürüm notu');
  await assert.rejects(prompt.expand(''), /Missing: dil/);
  assert.equal(manager.logout('uzak'), true);
  assert.equal(saved.size, 0);
});

test('refuses sign-in information that points somewhere unsafe', async (t) => {
  fakeStore(t);
  let resource;
  let metadata;
  const base = await listen(t, (request, response) => {
    if (request.url.startsWith('/.well-known/oauth-protected-resource')) return json(response, resource);
    if (request.url.startsWith('/.well-known/oauth-authorization-server')) return json(response, metadata);
    return response.writeHead(404).end();
  });
  resource = { resource: 'https://baska.example/mcp', authorization_servers: [base] };
  await assert.rejects(oauth.discover(`${base}/mcp`), /another server/);
  resource = { authorization_servers: [base] };
  metadata = { issuer: base, authorization_endpoint: 'http://baska.example/giris', token_endpoint: `${base}/token` };
  await assert.rejects(oauth.discover(`${base}/mcp`), /not an https address/);
  metadata = { issuer: 'https://baska.example', authorization_endpoint: `${base}/giris`, token_endpoint: `${base}/token` };
  await assert.rejects(oauth.discover(`${base}/mcp`), /different name/);
});

test('falls back to the older SSE connection', async (t) => {
  fakeStore(t);
  let stream;
  const base = await listen(t, (request, response, body) => {
    if (request.method === 'GET' && request.url === '/sse') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      stream = response;
      return response.write('event: endpoint\ndata: /mesaj?id=1\n\n');
    }
    if (request.url === '/mesaj?id=1') {
      const message = JSON.parse(body);
      response.writeHead(202).end();
      return message.id == null || stream.write(`event: message\ndata: ${JSON.stringify(answer(message))}\n\n`);
    }
    return response.writeHead(405).end();
  });
  const manager = new McpManager({ workspace: __dirname, mcpServers: { eski: { url: `${base}/sse` } } });
  t.after(() => manager.close());
  await manager.sync();
  assert.equal(manager.status()[0].error, '');
  assert.match(await manager.tools()[0].call({}), /işte/);
});
