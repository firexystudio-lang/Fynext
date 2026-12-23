'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const llm = require('../../src/ai/llm');
const lumen = require('../../src/lumen');
const tools = require('../../src/tools');
const config = require('../../src/config');
const theme = require('../../src/ui/theme');
const { Screen } = require('../../src/ui/screen');

const local = { provider: 'lumen', numCtx: 8192, maxNewTokens: 2048, systemPromptFile: 'config/system_prompt.txt', systemPromptPath: path.join(config.ROOT, 'config/system_prompt.txt') };
const names = (list) => list.map((entry) => entry.function.name);
const external = (server, tool, size = 200) => ({ server, tool, definition: { type: 'function', function: { name: `mcp__${server}__${tool}`, description: 'x'.repeat(size), parameters: { type: 'object', properties: {} } } } });

test('small talk offers only the basic tools and no MCP tools', (t) => {
  t.after(() => tools.setExternalTools([]));
  tools.setExternalTools([external('files', 'read_media'), external('files', 'search_files')]);
  for (const text of ['naber', 'ne', 'selam']) {
    const offered = names(tools.definitionsForRequest('build', text));
    assert.deepEqual(offered.sort(), ['fs_edit', 'fs_glob', 'fs_grep', 'fs_list', 'fs_read', 'fs_write', 'shell_exec']);
  }
  assert.ok(!names(tools.definitionsForRequest('plan', 'naber')).includes('fs_write'));
});

test('MCP tools are offered when the request names them, within a size limit', (t) => {
  t.after(() => tools.setExternalTools([]));
  tools.setExternalTools([external('github', 'create_issue')].concat(Array.from({ length: 12 }, (_, i) => external('files', `tool${i}`, 900))));
  assert.ok(names(tools.definitionsForRequest('build', 'github issue aç')).includes('mcp__github__create_issue'));
  assert.ok(!names(tools.definitionsForRequest('build', 'fix the bug')).some((name) => name.startsWith('mcp__')));
  const chosen = tools.definitionsForRequest('build', 'mcp araçlarını kullan').filter((entry) => entry.function.name.startsWith('mcp__'));
  assert.ok(chosen.length > 0 && JSON.stringify(chosen).length < 6000);
  assert.deepEqual(names(tools.definitionsForRequest('plan', 'mcp github')).filter((name) => name.startsWith('mcp__')), []);
});

test('small local contexts use the short prompt; cloud, large and custom setups keep theirs', () => {
  assert.ok(config.loadSystemPrompt(local).length < 2500);
  assert.equal(config.usesLocalPrompt({ ...local, provider: 'openai' }), false);
  assert.equal(config.usesLocalPrompt({ ...local, numCtx: 32768 }), false);
  assert.equal(config.usesLocalPrompt({ ...local, systemPromptFile: 'my.txt' }), false);
});

test('a local request leaves room for the tools and the answer', () => {
  const messages = [{ role: 'system', content: 's'.repeat(30000) }];
  for (let i = 0; i < 20; i += 1) messages.push({ role: 'user', content: 'u'.repeat(1500) }, { role: 'assistant', content: 'a'.repeat(1500) });
  messages.push({ role: 'user', content: 'son'.repeat(9000) });
  const offered = tools.definitionsForRequest('build', 'testleri çalıştır, hatayı düzelt');
  const out = llm.trimForTools(local, messages, offered);
  const total = JSON.stringify(out).length + JSON.stringify(offered).length;
  assert.ok(total < (8192 - 2048) * 2.7, String(total));
  assert.equal(out.at(-1).role, 'user');
  assert.ok(out.at(-1).content.startsWith('son'));
});

test('native tool instructions do not repeat the tool descriptions', () => {
  const offered = tools.definitionsForRequest('build', 'naber');
  const [system] = llm.withNativeToolInstructions([{ role: 'system', content: '' }], offered);
  assert.ok(system.content.length < 900);
  assert.ok(!system.content.includes(offered[0].function.description));
});

test('recognizes the runtime message about a full context and keeps the latest turn', () => {
  assert.ok(lumen.isContextOverflow(new Error('The default context shift strategy did not return a history that fits the context size. This may happen due to the system prompt being too long')));
  assert.ok(!lumen.isContextOverflow(new Error('ErrorOutOfDeviceMemory')));
  const messages = [{ role: 'system', content: 's' }, { role: 'user', content: '1' }, { role: 'assistant', content: 'x' }, { role: 'user', content: '2' }, { role: 'tool', content: 'r' }];
  assert.deepEqual(lumen.latestTurn(messages).map((message) => message.content), ['s', '2', 'r']);
});

test('unstyled reply text takes its colour from the theme', (t) => {
  t.after(() => theme.setTheme('fynext'));
  theme.setTheme('light');
  let output = '';
  const stdout = { isTTY: true, columns: 80, rows: 24, write: (chunk) => { output += chunk; return true; }, on() {}, removeListener() {} };
  const screen = new Screen({ tty: false, cols: 80, rows: 24, provider: 'lumen', model: 'm', cwd: '/x' });
  screen.stdout = stdout;
  screen.started = true;
  screen.user('selam');
  screen.assistantDelta('merhaba');
  output = '';
  screen._frameLines = null;
  screen.render();
  screen.started = false;
  const line = output.slice(output.lastIndexOf('●'), output.indexOf('merhaba'));
  assert.ok(line.endsWith(`\x1b[0m${theme.C.bgDark}${theme.C.text} `), JSON.stringify(line));
});
