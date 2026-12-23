'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Screen, stripAnsi } = require('../../src/ui/screen');

function ask(options, size = {}) {
  const screen = new Screen({ tty: false, cols: size.cols || 100, rows: size.rows || 30, cwd: process.cwd() });
  screen.user('Do the work');
  const answer = screen.confirm('Will be overwritten: src/app.js', Object.assign({ approval: true, feedback: true }, options));
  const text = () => stripAnsi(screen.renderToString(size.cols || 100, size.rows || 30));
  return { screen, answer, text };
}

test('a command approval shows the exact command and every choice', async () => {
  const { screen, answer, text } = ask({ title: 'Run command', command: 'npm test', alwaysLabel: 'Yes, always allow: npm test' });
  assert.match(text(), /Run command/);
  assert.match(text(), /\$ npm test/);
  assert.match(text(), /1\. Yes/);
  assert.match(text(), /2\. Yes, always allow: npm test/);
  assert.match(text(), /3\. No, and tell Fynext/);
  screen._handleKey('enter');
  assert.equal(await answer, true);
});

test('a risky action offers no "always" and does not start on Yes', async () => {
  const { screen, answer, text } = ask({ command: 'rm -rf build', reasons: ['deletes files permanently'] });
  assert.match(text(), /⚠ Deletes files permanently/);
  assert.doesNotMatch(text(), /always|don't ask again/i);
  screen._handleKey('enter');
  assert.ok(screen.pendingConfirm, 'Enter alone must not approve a risky action');
  screen._insertText('keep it');
  screen._handleKey('enter');
  assert.deepEqual(await answer, { allow: false, feedback: 'keep it' });
});

test('escape declines and gives the typed draft back', async () => {
  const screen = new Screen({ tty: false, cols: 80, rows: 24 });
  screen.setInput('my draft');
  const answer = screen.confirm('Continue?');
  screen._handleKey('escape');
  assert.equal(await answer, false);
  assert.equal(screen.getInput(), 'my draft');
});

test('a key typed just before the question appears cannot approve it', async () => {
  const { screen, answer } = ask({ command: 'npm test' });
  screen.pendingConfirm.armedAt = Date.now() + 1000;
  screen._handleChar('y');
  screen._handleKey('enter');
  assert.ok(screen.pendingConfirm);
  screen.pendingConfirm.armedAt = 0;
  screen._handleChar('y');
  assert.equal(await answer, true);
});

test('choices stay visible for a long command in a small window', () => {
  const { text } = ask({ command: Array.from({ length: 60 }, (_, i) => `echo ${i}`).join('\n') }, { cols: 60, rows: 16 });
  assert.match(text(), /1\. Yes/);
  assert.match(text(), /more lines/);
  assert.equal(text().split('\n').length, 16);
});

test('writing or pasting a message while a question is open approves nothing', async () => {
  const { screen, answer } = ask({ command: 'npm test', alwaysLabel: 'Yes, always' });
  for (const ch of 'what y1') screen._handleChar(ch);
  assert.ok(screen.pendingConfirm, 'typed text must not answer');
  screen._burst = 'yes please\r';
  screen._flushBurst();
  assert.ok(screen.pendingConfirm, 'pasted text must not answer');
  screen._handleKey('escape');
  assert.equal(await answer, false);
});
