'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tools = require('../../src/tools');
const background = require('../../src/tools/background');
const llm = require('../../src/ai/llm');
const api = require('../../src/ai/api-providers');
const { McpManager, cleanSchema, toolName } = require('../../src/mcp');
const { runSubagent } = require('../../src/agent/subagent');
const { resolveMentions } = require('../../src/context/mention-resolver');
const { Screen, stripAnsi } = require('../../src/ui/screen');

const SERVER = path.join(__dirname, '..', 'fixtures', 'mcp-server.js');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fynext-ext-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return root;
}

/** Approvals stay on; the test answers each question and can count them. */
function answering(answer) {
  const asked = [];
  tools.setConfirm(async (_text, request) => {
    asked.push(request);
    return answer;
  });
  return asked;
}

function terminal(t) {
  const stdout = { isTTY: true, columns: 90, rows: 26, write() {}, on() {}, removeListener() {} };
  const stdin = { setRawMode() {}, setEncoding() {}, resume() {}, pause() {}, on() {}, removeListener() {} };
  const screen = new Screen({ stdout, stdin });
  screen.start();
  t.after(() => screen.stop());
  return screen;
}

test('an unmarked multi-line paste becomes one label and sends nothing', async (t) => {
  const pasted = Array.from({ length: 40 }, (_, i) => `satır ${i}`).join('\r');
  for (const pieces of [[pasted], [pasted.slice(0, 50), pasted.slice(50)], Array.from(pasted)]) {
    const screen = terminal(t);
    const sent = [];
    screen.submitHandler((text) => sent.push(text));
    for (const piece of pieces) screen._ingest(piece);
    await sleep(60);
    assert.deepEqual(sent, []);
    assert.match(screen.getInput(), /^\[Pasted text #1 · 40 lines · 349 characters\]$/);
    assert.match(stripAnsi(screen.renderToString(90, 26)), /Pasted text #1/);
    screen._handleKey('enter');
    assert.deepEqual(sent, [pasted.replace(/\r/g, '\n')]);
    screen.user(sent[0]);
    assert.match(screen.items[0].text, /^\[Pasted text #1/);
    screen._handleKey('up');
    assert.match(screen.getInput(), /^\[Pasted text/);
    assert.equal(screen._expandPastes(screen.getInput()), sent[0]);
  }
});

test('typing, short text, and Enter still work as before', async (t) => {
  const screen = terminal(t);
  const sent = [];
  screen.submitHandler((text) => sent.push(text));
  for (const ch of 'merhaba') {
    screen._ingest(ch);
    await sleep(15);
  }
  screen._ingest('\r');
  await sleep(40);
  screen._ingest('kısa metin\r');
  await sleep(60);
  assert.deepEqual(sent, ['merhaba', 'kısa metin']);
});

test('a background command asks first, keeps running, and is stopped', async (t) => {
  const cfg = { workspace: workspace(t), approveDestructive: true, permissionRules: [] };
  fs.writeFileSync(path.join(cfg.workspace, 'server.js'), 'console.log("ready");setInterval(()=>console.log("tick"),300)');
  let asked = answering(false);
  assert.match(await tools.run(cfg, 'shell_exec', { command: 'node server.js', background: true }, 'build'), /declined/);
  assert.equal(asked.length, 1);
  asked = answering(true);
  const started = await tools.run(cfg, 'shell_exec', { command: 'node server.js', background: true }, 'build');
  assert.equal(asked.length, 1);
  const id = /^Started (b\d+), running/.exec(started)[1];
  assert.match(started, /ready/);
  assert.match(await tools.run(cfg, 'shell_output', { id, wait_sec: 5 }, 'build'), /running\ntick/);
  assert.match(await tools.run(cfg, 'shell_stop', { id }, 'build'), /stopped/);
  const length = background.peek(id).length;
  await sleep(700);
  assert.equal(background.peek(id).length, length);
});

test('images reach each provider in its format and history keeps only the path', async (t) => {
  const root = workspace(t);
  fs.writeFileSync(path.join(root, 'shot one.png'), PNG);
  fs.writeFileSync(path.join(root, 'fake.png'), 'not an image');
  const found = resolveMentions(root, 'fix @"shot one.png" and @fake.png');
  assert.deepEqual(found.images, [{ path: path.join(root, 'shot one.png') }]);
  assert.match(found.problems[0], /fake\.png/);
  const message = { role: 'user', content: found.text, images: found.images };
  const originalFetch = global.fetch;
  const keys = ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY'];
  keys.forEach((key) => { process.env[key] = 'test'; });
  t.after(() => {
    global.fetch = originalFetch;
    keys.forEach((key) => { delete process.env[key]; });
  });
  let body;
  global.fetch = async (_url, options) => {
    body = JSON.parse(options.body);
    return new Response('');
  };
  const data = PNG.toString('base64');
  await api.chat({ provider: 'openai', model: 'm' }, [message], []);
  assert.equal(body.messages[0].content[1].image_url.url, `data:image/png;base64,${data}`);
  await api.chat({ provider: 'anthropic', model: 'm' }, [message], []);
  assert.deepEqual(body.messages[0].content[0].source, { type: 'base64', media_type: 'image/png', data });
  await api.chat({ provider: 'gemini', model: 'm' }, [message], []);
  assert.deepEqual(body.contents[0].parts[0].inlineData, { mimeType: 'image/png', data });
  for (const vision of [true, false]) {
    global.fetch = async (url, options) => {
      if (String(url).endsWith('/api/show')) return new Response(JSON.stringify({ capabilities: vision ? ['vision'] : [] }));
      body = JSON.parse(options.body);
      return new Response('{"message":{"content":"ok"},"done":true}\n');
    };
    await llm.chat({ provider: 'ollama', model: `vision-${vision}`, ollamaUrl: 'http://t', numCtx: 8192, requestTimeoutSec: 1 }, [message], [], null);
    if (vision) assert.deepEqual(body.messages[0].images, [data]);
    else assert.match(body.messages[0].content, /cannot see images/);
  }
});

test('MCP tools ask before running, per tool, and are absent in PLAN mode', async (t) => {
  const cfg = {
    workspace: workspace(t), approveDestructive: true, permissionRules: [], trustedMcp: [],
    mcpServers: { demo: { command: process.execPath, args: [SERVER, 'serve'] }, broken: { command: 'no-such-program-xyz' } }
  };
  const manager = new McpManager(cfg);
  t.after(() => {
    manager.close();
    tools.setExternalTools([]);
  });
  await manager.sync();
  const status = Object.fromEntries(manager.status().map((server) => [server.name, server]));
  assert.equal(status.demo.state, 'ready', status.demo.error);
  assert.deepEqual(status.demo.tools, ['echo', 'fail', 'slow']);
  assert.match(status.broken.error, /not found/);
  tools.setExternalTools(manager.tools());
  assert.equal(tools.definitionsForMode('plan').some((entry) => entry.function.name.startsWith('mcp__')), false);
  await assert.rejects(tools.run(cfg, 'mcp__demo__echo', { text: 'x' }, 'plan'), /PLAN mode/);

  const refused = answering(false);
  assert.match(await tools.run(cfg, 'mcp__demo__echo', { text: 'hi' }, 'build'), /declined/);
  cfg.permissionRules.push(refused[0].rule);
  assert.equal(await tools.run(cfg, 'mcp__demo__echo', { text: 'hi' }, 'build'), 'echo: hi');
  assert.match(await tools.run(cfg, 'mcp__demo__fail', {}, 'build'), /declined/, 'a rule covers one tool, not the server');

  answering(true);
  await assert.rejects(tools.run(cfg, 'mcp__demo__fail', {}, 'build'), /it broke/);
  const controller = new AbortController();
  const slow = tools.run(Object.assign({}, cfg, { abortSignal: controller.signal }), 'mcp__demo__slow', {}, 'build');
  setTimeout(() => controller.abort(), 50);
  await assert.rejects(slow, /cancelled/);
});

test('servers from a project file do not start until they are trusted', async (t) => {
  const root = workspace(t);
  fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { demo: { command: process.execPath, args: [SERVER, 'serve'] } } }));
  const manager = new McpManager({ workspace: root, mcpServers: {}, trustedMcp: [] });
  t.after(() => manager.close());
  await manager.sync();
  await assert.rejects(manager.connect('demo'), /not been approved/);
  assert.equal(manager.status()[0].state, 'needs approval');
});

test('MCP names and schemas are made safe for every provider', () => {
  assert.equal(toolName('my.server', 'do it'), 'mcp__my_server__do_it');
  assert.ok(toolName('a'.repeat(30), 'b'.repeat(80)).length <= 64);
  assert.deepEqual(cleanSchema({ type: 'object', properties: { a: { anyOf: [{ type: 'number' }, { type: 'null' }] }, b: { type: 'array' } } }).properties,
    { a: { type: 'number' }, b: { type: 'array', items: { type: 'string' } } });
});

test('a sub-agent has its own conversation and only its own tools', async () => {
  const offeredNames = [];
  const answers = [
    { toolCalls: [{ name: 'fs_read', arguments: { path: 'a.js' } }, { name: 'shell_exec', arguments: { command: 'x' } }] },
    { content: 'a.js:1 is the cause.', toolCalls: [] }
  ];
  const ran = [];
  const result = await runSubagent({
    cfg: { workspace: '/w' }, type: 'explore', prompt: 'Find it', definitions: tools.definitionsForMode('build'),
    llm: { chat: async (_cfg, _messages, offered) => {
      offeredNames.push(...offered.map((tool) => tool.function.name));
      return answers.shift();
    } },
    execute: async (name) => { ran.push(name); return { text: 'data' }; }
  });
  assert.equal(result.report, 'a.js:1 is the cause.');
  assert.deepEqual(ran, ['fs_read']);
  assert.equal(offeredNames.includes('fs_write'), false);
});

test('a sub-agent that never finishes is asked for its report', async () => {
  const result = await runSubagent({
    cfg: { workspace: '/w' }, type: 'explore', prompt: 'x', definitions: tools.definitionsForMode('build'), maxRounds: 3,
    llm: { chat: async (_cfg, _messages, offered) => (offered
      ? { toolCalls: [{ name: 'fs_list', arguments: { path: 'd' } }] } : { content: 'partial' }) },
    execute: async () => ({ text: 'x' })
  });
  assert.equal(result.report, 'partial');
});

test('MCP works over HTTP with a session, streamed answers, and asks for a sign-in', async (t) => {
  const http = require('node:http');
  const seen = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; }).on('end', () => {
      const { id, method, params } = JSON.parse(body);
      seen.push([method, request.headers['mcp-session-id'], request.headers.authorization]);
      if (request.headers.authorization !== 'Bearer t') return response.writeHead(401).end();
      if (id == null) return response.writeHead(202).end();
      const result = method === 'initialize' ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} } }
        : method === 'tools/list' ? { tools: [{ name: 'echo', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }] }
          : { content: [{ type: 'text', text: `uzak: ${params.arguments.text}` }] };
      const text = JSON.stringify({ jsonrpc: '2.0', id, result });
      if (method === 'tools/call') {
        response.writeHead(200, { 'Content-Type': 'text/event-stream' });
        return response.end(`event: message\r\ndata: ${text}\r\n\r\n`);
      }
      response.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 's1' });
      return response.end(text);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  const manager = new McpManager({ workspace: workspace(t), mcpServers: { web: { url, headers: { Authorization: 'Bearer t' } }, kapali: { url } } });
  t.after(() => manager.close());
  await manager.sync();
  const [web, kapali] = ['web', 'kapali'].map((name) => manager.status().find((entry) => entry.name === name));
  assert.equal(web.state, 'ready');
  assert.equal(kapali.state, 'needs sign-in');
  assert.equal(await manager.tools()[0].call({ text: 'ş' }), 'uzak: ş');
  assert.equal(seen.at(-1)[1], 's1');
});
