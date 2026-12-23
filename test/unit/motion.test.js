'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Screen, stripAnsi } = require('../../src/ui/screen');

function scene(t, animations) {
  const stdout = { isTTY: true, columns: 100, rows: 32, write() { return true; }, on() {}, removeListener() {} };
  const stdin = { setRawMode() {}, setEncoding() {}, resume() {}, pause() {}, on() {}, removeListener() {} };
  const screen = new Screen({ stdout, stdin, animations, model: 'm', provider: 'p', cwd: '/x', permissionMode: 'ask' });
  screen._trueColor = true;
  screen.start();
  t.after(() => screen.stop());
  return screen;
}

function fill(screen) {
  screen.user('düzelt şunu');
  screen.setBusy(true);
  screen.setTodos([{ content: 'bir', status: 'in_progress' }, { content: 'iki', status: 'pending' }]);
  screen.toolStart('fs_read', { path: 'a.js' });
  screen.toolEnd('fs_read', true, '3 lines');
  screen.setTodos([{ content: 'bir', status: 'completed' }, { content: 'iki', status: 'in_progress' }]);
  screen.note('not');
  screen.assistantDelta('## Başlık\n\n| a | b |\n| - | - |\n| ş | 漢 |\n\nSon satır `kod` **kalın** 😀 bitti');
}

test('movement changes colours only: every character stays where it is', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 1e12 });
  const moving = scene(t, true);
  const still = scene(t, false);
  fill(moving);
  fill(still);
  const at = (screen) => stripAnsi(screen.renderToString(100, 32));
  let differs = false;
  for (const wait of [0, 40, 120, 300, 900]) {
    t.mock.timers.tick(wait);
    for (const screen of [moving, still]) screen.spinnerTick = 0;
    assert.equal(at(moving), at(still), `after ${wait} ms`);
    if (moving.renderToString(100, 32) !== still.renderToString(100, 32)) differs = true;
  }
  assert.ok(differs);
});

test('nothing keeps moving while Fynext waits', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 1e12 });
  const screen = scene(t, true);
  fill(screen);
  screen.setInfo({ context: { used: 50, limit: 100 } });
  assert.ok(screen._animTimer);
  screen.assistantDone();
  screen.setBusy(false);
  for (let i = 0; i < 100; i += 1) t.mock.timers.tick(40);
  assert.equal(screen._animTimer, null);
  screen.selectOption('Soru', ['a', 'b']);
  screen.render();
  assert.ok(screen._animTimer);
  for (let i = 0; i < 75; i += 1) t.mock.timers.tick(40);
  assert.equal(screen._animTimer, null);
});
