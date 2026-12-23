'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const tools = require('../../src/tools');
const api = require('../../src/ai/api-providers');
const setup = require('../../src/setup');
const projectContext = require('../../src/context/project-context');
const { structuredDiff } = require('../../src/ui/diff');
const { deniesAvailableTools } = require('../../src/agent/task-intent');
const { loadCustomCommands, expandCommand } = require('../../src/cli/custom-commands');

function folder(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fynext-reg-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  }
  return { root, cfg: { workspace: root, approveDestructive: false, allowOutsideWorkspace: false } };
}

test('fs_edit keeps dollar signs literal and preserves Windows line endings', async (t) => {
  const { root, cfg } = folder(t, { 'a.js': 'one\r\nPLACE\r\nthree\r\n' });
  await tools.run(cfg, 'fs_edit', { path: 'a.js', search: 'one\nPLACE', replace: "one\nx = '$$5 $& $1'" }, 'build');
  assert.equal(fs.readFileSync(path.join(root, 'a.js'), 'utf8'), "one\r\nx = '$$5 $& $1'\r\nthree\r\n");
});

test('fs_glob finds files at every depth', async (t) => {
  const { cfg } = folder(t, { 'a.js': '', 'src/b.js': '', 'src/deep/c.js': '', 'src/d.ts': '' });
  assert.match(await tools.run(cfg, 'fs_glob', { pattern: '**/*.js' }, 'build'), /\na\.js\nsrc\/b\.js\nsrc\/deep\/c\.js$/);
  assert.match(await tools.run(cfg, 'fs_glob', { pattern: 'src/**/*.{js,ts}' }, 'build'), /\nsrc\/b\.js\nsrc\/d\.ts\nsrc\/deep\/c\.js$/);
});

test('/review reports real findings with line numbers', (t) => {
  const { cfg } = folder(t, { 'app.js': 'const a = 1;\neval(a);\n// TODO: remove\n' });
  const issues = projectContext.reviewProject(cfg, projectContext.refreshProjectMemory(cfg));
  assert.ok(issues.some((issue) => /app\.js:2 .*eval/.test(issue)), issues.join('\n'));
  assert.ok(issues.some((issue) => /app\.js:3 .*debt/.test(issue)));
});

test('reading Git information leaves no NUL file behind', (t) => {
  const { root, cfg } = folder(t, { 'a.js': '' });
  spawnSync('git', ['init', '-q'], { cwd: root });
  projectContext.refreshProjectMemory(cfg);
  assert.equal(fs.readdirSync(root).includes('NUL'), false);
});

test('tool history is sent to OpenAI-compatible providers in their format', async (t) => {
  process.env.OPENAI_API_KEY = 'test';
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
    delete process.env.OPENAI_API_KEY;
  });
  const bodies = [];
  global.fetch = async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    if (bodies.length === 1) {
      return new Response('{"error":{"message":"Use max_completion_tokens instead of max_tokens"}}', { status: 400 });
    }
    return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n');
  };
  await api.chat({ provider: 'openai', model: 'm', temperature: 0.2 }, [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: '', provider_meta: { provider: 'other' }, tool_calls: [{ id: 'c1', function: { name: 'fs_list', arguments: { path: '.' } } }] },
    { role: 'tool', tool_name: 'fs_list', tool_call_id: 'c1', content: 'files' }
  ], []);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].max_tokens, undefined);
  assert.ok(bodies[1].max_completion_tokens > 0);
  assert.deepEqual(bodies[1].messages.slice(1), [
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'fs_list', arguments: '{"path":"."}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'files' }
  ]);
});

test('Claude thinking blocks return with their tool calls, only to the same model', async (t) => {
  process.env.ANTHROPIC_API_KEY = 'test';
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
    delete process.env.ANTHROPIC_API_KEY;
  });
  let body;
  global.fetch = async (_url, options) => {
    body = JSON.parse(options.body);
    return new Response([
      '{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}',
      '{"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig"}}',
      '{"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"t1","name":"fs_list"}}'
    ].map((line) => `data: ${line}\n\n`).join(''));
  };
  const tool = tools.definitions.filter((entry) => entry.function.name === 'fs_list');
  const cfg = { provider: 'anthropic', model: 'a' };
  const first = await api.chat(cfg, [{ role: 'user', content: 'hi' }], tool);
  assert.equal(body.temperature, undefined);
  const history = [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: '', provider_meta: first.meta, tool_calls: [{ id: 't1', function: { name: 'fs_list', arguments: {} } }] },
    { role: 'tool', tool_call_id: 't1', content: 'x' }
  ];
  await api.chat(cfg, history, tool);
  assert.equal(body.messages[1].content[0].signature, 'sig');
  await api.chat({ provider: 'anthropic', model: 'b' }, history, tool);
  assert.equal(body.messages[1].content[0].type, 'tool_use');
});

test('startup neither fails without Ollama nor downloads a model on its own', async (t) => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  const urls = [];
  const warnings = [];
  global.fetch = async (url) => {
    urls.push(String(url));
    throw new Error('offline');
  };
  await setup.ensureReady({ provider: 'ollama', model: 'x', ollamaUrl: 'http://remote.test' }, { log() {}, warn: (line) => warnings.push(line) });
  assert.match(warnings[0], /Cannot reach Ollama/);
  global.fetch = async (url) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ models: [{ name: 'llama3:8b' }] }));
  };
  const cfg = { provider: 'ollama', model: 'missing:7b', ollamaUrl: 'http://remote.test' };
  await setup.ensureReady(cfg, { log() {}, warn: (line) => warnings.push(line) });
  assert.equal(cfg.model, 'llama3:8b');
  assert.equal(urls.some((url) => url.includes('/api/pull')), false);
});

test('diffs show separate changes with their own line numbers', () => {
  const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
  const after = before.slice();
  after[1] = 'changed 2';
  after.splice(15, 0, 'inserted');
  const diff = structuredDiff(before.join('\n'), after.join('\n'));
  assert.deepEqual([diff.added, diff.removed], [2, 1]);
  assert.equal(diff.rows.filter((row) => row.type === 'gap').length, 1);
  assert.equal(diff.rows.find((row) => row.text === 'inserted').newNo, 16);
});

test('only false claims about missing tools are corrected, not a decision to decline', () => {
  for (const text of ["I can't access your files. Please paste the code.", 'Dosyalarınıza erişemem.', "I don't have access to the internet."]) {
    assert.equal(deniesAvailableTools(text), true, text);
  }
  for (const text of ["I can't help with writing malware.", 'I fixed the bug in the file.', 'The function cannot access the file when it is locked.']) {
    assert.equal(deniesAvailableTools(text), false, text);
  }
});

test('custom commands load from the project and expand arguments', (t) => {
  const { root } = folder(t, {
    '.fynext/commands/fix-issue.md': '---\ndescription: Fix an issue\n---\nFix issue $1. Notes: $ARGUMENTS',
    '.fynext/commands/bad name.md': 'ignored'
  });
  const commands = loadCustomCommands(root, path.join(root, 'none'));
  assert.deepEqual(commands.map((command) => [command.name, command.description]), [['fix-issue', 'Fix an issue']]);
  assert.equal(expandCommand(commands[0], '42 urgent'), 'Fix issue 42. Notes: 42 urgent');
});
