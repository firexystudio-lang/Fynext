'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkSyntax, detectChecks, runChecks } = require('../../src/agent/checks');

function project(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fynext-check-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return (name = '') => path.join(root, name);
}

test('finds syntax errors without running the file', async (t) => {
  const at = project(t, {
    'bad.js': 'function a( {', 'run.js': `require('fs').writeFileSync(${JSON.stringify('x')}, '')`, 'esm.mjs': 'import a from "x";\nexport default a;',
    'view.js': 'export const A = () => <div>hi</div>;', 'bad.json': '{"a":1,}', 'tsconfig.json': '{ // note\n}', 'ok.json': '{}'
  });
  assert.match(await checkSyntax(at('bad.js')), /SyntaxError/);
  for (const name of ['run.js', 'esm.mjs', 'view.js', 'tsconfig.json', 'ok.json', 'missing.js']) assert.equal(await checkSyntax(at(name)), null, name);
  assert.equal(fs.existsSync(at('x')), false);
  assert.ok(await checkSyntax(at('bad.json'), '{}'));
  assert.equal(await checkSyntax(at('bad.json'), '{oops'), null);
});

test('uses only checks that the project has, on the changed files', async (t) => {
  const script = 'const f = process.argv.slice(3); console.log(f.join()); process.exit(f.some((n) => n.includes("kotu")) ? 1 : 0);';
  const at = project(t, { 'eslint.config.js': '', 'node_modules/eslint/bin/eslint.js': script, 'iyi.js': '', 'kotu.js': '', 'a.md': '' });
  assert.deepEqual(detectChecks(project(t, { 'tsconfig.json': '{}' })()), []);
  const checks = detectChecks(at());
  assert.deepEqual(checks.map((check) => check.id), ['eslint']);
  assert.deepEqual(await runChecks(at(), checks, [at('a.md'), at('gone.js'), path.join(at(), '..', 'other.js')]), []);
  assert.equal((await runChecks(at(), checks, [at('iyi.js')]))[0].ok, true);
  const [failed] = await runChecks(at(), checks, [at('kotu.js')]);
  assert.deepEqual([failed.ok, failed.skipped], [false, false]);
  assert.match(failed.output, /kotu\.js/);
});
