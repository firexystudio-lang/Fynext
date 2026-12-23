'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Screen, stripAnsi, visibleWidth } = require('../../src/ui/screen');

const make = (options) => new Screen(Object.assign({ tty: false, cols: 90, rows: 28, codeView: 'auto' }, options));
const view = (screen) => stripAnsi(screen.renderToString(screen._cols, screen._rows));

test('every screen fits the window at any size', () => {
  for (const [cols, rows] of [[20, 6], [30, 10], [50, 16], [80, 24], [200, 60]]) {
    const screen = make({ cols, rows });
    const check = (label) => {
      const lines = screen.renderToString(cols, rows).split('\n');
      assert.equal(lines.length, rows, `${label} ${cols}x${rows}`);
      for (const line of lines) assert.ok(visibleWidth(line) <= cols, `${label} ${cols}x${rows}: ${stripAnsi(line)}`);
    };
    check('welcome');
    screen.user('Türkçe 你好 👩 ' + 'long '.repeat(40));
    screen.assistantDelta('# T\n**bold** ' + 'x'.repeat(300) + '\n```js\nconst a = "' + 'y'.repeat(200) + '";\n```\n| a | b |\n|---|---|\n| 1 | 2 |');
    screen.toolStart('shell_exec', { command: 'npm test ' + 'z'.repeat(200) });
    screen.toolOutput('line\n'.repeat(30));
    screen.setBusy(true);
    screen.setTodos([{ content: 'first '.repeat(40), status: 'in_progress' }, { content: 'second', status: 'pending' }]);
    check('working');
    screen.setInput('/');
    screen.setBusy(false);
    check('suggestions');
    screen.confirm('q', { approval: true, command: 'c'.repeat(500), reasons: ['is risky'] });
    check('approval');
    screen.setBusy(false);
  }
});

test('a finished edit shows a diff with counts and hides long output until expanded', () => {
  const screen = make();
  screen.user('x');
  screen.toolStart('fs_edit', { path: 'src/a.js' });
  screen.toolEnd('fs_edit', true, '', { path: 'src/a.js', diff: { added: 1, removed: 1, rows: [
    { type: '-', oldNo: 8, text: 'return a + b;' }, { type: '+', newNo: 8, text: 'return a - b;' }] } });
  assert.match(view(screen), /Editing src\/a\.js\s+\+1 -1/);
  assert.match(view(screen), /8 \+ return a - b;/);
  screen.toolStart('shell_exec', { command: 'make' });
  screen.toolEnd('shell_exec', true, 'done', { output: Array.from({ length: 20 }, (_, i) => `out ${i + 1}`).join('\n') });
  assert.doesNotMatch(view(screen), /out 1\n/);
  assert.match(view(screen), /14 more lines/);
  screen._handleKey('ctrl+t');
  assert.match(stripAnsi(screen._chatLines(86).join('\n')), /│ out 1\n/);
});

test('messages typed while working are queued and can steer the task', () => {
  const screen = make();
  const sent = [];
  screen.submitHandler((text) => sent.push(text));
  screen.user('x');
  screen.setBusy(true);
  for (const text of ['also add tests', '/compact']) {
    screen.input = Array.from(text);
    screen.cursor = text.length;
    screen._handleKey('enter');
  }
  assert.deepEqual(sent, []);
  assert.match(view(screen), /next: also add tests/);
  assert.deepEqual(screen.takeQueued(true), ['also add tests']);
  assert.deepEqual(screen.takeQueued(false), ['/compact']);
  screen.setBusy(false);
});

test('escape stops the task and returns queued text to the input', () => {
  const screen = make();
  let aborted = 0;
  screen.abortHandler(() => { aborted += 1; });
  screen.setBusy(true);
  screen.queue.push('later');
  screen._handleKey('escape');
  assert.equal(aborted, 1);
  assert.equal(screen.getInput(), 'later');
  screen.setBusy(false);
  clearTimeout(screen._noticeTimer);
});

test('a large paste is shortened on screen and sent in full', () => {
  const screen = make();
  const sent = [];
  screen.submitHandler((text) => sent.push(text));
  const pasted = Array.from({ length: 30 }, (_, i) => `row ${i}`).join('\n');
  screen._insertText('check: ');
  screen._paste(pasted);
  assert.equal(screen.getInput(), 'check: [Pasted text #1 · 30 lines · 199 characters]');
  screen._handleKey('enter');
  assert.deepEqual(sent, [`check: ${pasted}`]);
});

test('lists filter while typing', async () => {
  const screen = make();
  const answer = screen.selectOption('Model', ['llama3:8b', 'qwen2.5-coder:7b', 'gemma']);
  for (const ch of 'qwen') screen._handleChar(ch);
  screen._handleKey('enter');
  assert.equal(await answer, 'qwen2.5-coder:7b');
});

test('unchanged rows are not drawn again', () => {
  const written = [];
  const stdout = { isTTY: true, columns: 80, rows: 24, write: (text) => written.push(text), on() {}, removeListener() {} };
  const stdin = { setRawMode() {}, setEncoding() {}, resume() {}, pause() {}, on() {}, removeListener() {} };
  const screen = new Screen({ stdout, stdin });
  screen.start();
  screen.render();
  written.length = 0;
  screen.render();
  assert.equal(written.length, 0);
  screen._insertText('a');
  screen.render();
  assert.ok(written.join('').length < 2500, 'typing one letter must not repaint the screen');
  screen.stop();
});

test('code and messages always use the theme text colour, never the terminal default', () => {
  const theme = require('../../src/ui/theme');
  try {
    theme.setTheme('light');
    const screen = make();
    screen.user('hello');
    screen.assistantDelta('```js\nconst a = f(1); // x\n```');
    const text = screen._chatLines(80).join('\n');
    assert.doesNotMatch(text, /\x1b\[39m/);
    assert.ok(text.includes(`\x1b[0m${theme.C.bgPanel}${theme.C.white} hello`));
  } finally {
    theme.setTheme('fynext');
  }
});
