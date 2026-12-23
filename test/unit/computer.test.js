'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ComputerControl } = require('../../src/computer');
const tools = require('../../src/tools');

async function control(t, answer) {
  const asked = [];
  let stopped = 0;
  const helper = new ComputerControl({ command: [process.execPath, [path.join(__dirname, '..', 'fixtures', 'fake-desktop.js'), 'serve']], onStop: () => { stopped += 1; } });
  await helper.start();
  tools.setComputer(helper);
  tools.setConfirm(async (text, request) => {
    asked.push(`${request.title} | ${text}`);
    return answer(request, text);
  });
  t.after(() => {
    helper.close();
    tools.setComputer(null);
    tools.setConfirm(async () => false);
  });
  const run = (args, cfg = {}) => tools.run({ workspace: __dirname, approveDestructive: false, onToolImage: () => '(resim)', ...cfg }, 'computer', { look: false, ...args }, 'computer');
  return { helper, asked, run, stops: () => stopped };
}

test('the tool exists only while the user has turned it on', async (t) => {
  const has = (mode) => tools.definitionsForMode(mode).some((entry) => entry.function.name === 'computer');
  assert.equal(has('build'), false);
  await assert.rejects(tools.run({}, 'computer', { action: 'screenshot' }, 'computer'), /\/computer on/);
  await control(t, () => true);
  assert.deepEqual(tools.definitionsForMode('computer').map((entry) => entry.function.name).sort(), ['ask_user', 'computer']);
  // Neither reaches into the other: no desktop while coding, no files or commands on the desktop.
  assert.equal(has('build'), false);
  assert.equal(has('plan'), false);
  await assert.rejects(tools.run({}, 'computer', { action: 'screenshot' }, 'build'), /COMPUTER mode/);
  await assert.rejects(tools.run({ workspace: __dirname }, 'shell_exec', { command: 'echo 1' }, 'computer'), /Only the desktop/);
});

test('asks once per program, even when everything else is approved automatically', async (t) => {
  const { asked, run } = await control(t, () => true);
  assert.match(await run({ action: 'click', x: 10, y: 20 }), /Done: click at 10, 20/);
  await run({ action: 'type', text: 'selam' });
  assert.equal(asked.length, 1);
  assert.match(asked[0], /Let Fynext use Notepad\?/);
  // Text in the file manager can start programs, so each time counts.
  await run({ action: 'type', text: 'explorer' });
  await run({ action: 'type', text: 'explorer' });
  assert.equal(asked.length, 3);
  assert.match(asked[2], /Confirm in Windows Explorer \|[\s\S]*type: "explorer"/);
  assert.match(await run({ action: 'screenshot' }), /\(resim\) 1280×720/);
});

test('a no is a no, and terminals and the stop corner end it', async (t) => {
  const { helper, run, stops } = await control(t, () => false);
  assert.match(await run({ action: 'click', x: 10, y: 20 }), /declined/);
  assert.equal(helper.allowed.size, 0);
  await assert.rejects(run({ action: 'click', x: 6, y: 1 }), /off limits/);
  await assert.rejects(run({ action: 'click', x: 7, y: 1 }), /stopped computer control/);
  assert.equal(stops(), 1);
  await assert.rejects(run({ action: 'click', x: 10, y: 1 }));
});

test('opens installed apps by name, but no terminal', async (t) => {
  const { run, asked, helper } = await control(t, () => true);
  assert.match(await run({ action: 'open', app: 'not defteri' }), /Opened Not Defteri/);
  // One yes covers opening it again and using it; a different program in front is not covered.
  await run({ action: 'open', app: 'not defteri' });
  await run({ action: 'type', text: 'süt' });
  assert.equal(asked.length, 1);
  helper.allowed.clear();
  await run({ action: 'open', app: 'hesap makinesi' });
  assert.equal(helper.allowed.size, 0);
  await assert.rejects(run({ action: 'open', app: 'powershell' }), /No installed app/);
});

test('the helper starts only what belongs to Fynext', () => {
  const folder = path.join(__dirname, '..', '..', 'src', 'computer');
  assert.match(fs.readFileSync(path.join(folder, 'host.ps1'), 'utf8'), /Join-Path \$PSScriptRoot 'Host\.cs'/);
  // Windows PowerShell reads files without a byte order mark as ANSI.
  assert.match(fs.readFileSync(path.join(folder, 'host.ps1'), 'utf8'), /^[\x00-\x7f]*$/);
});

test('knows a desktop command from small talk, and tells the model to act', () => {
  const { requiresDesktopAction } = require('../../src/agent/task-intent');
  for (const text of ['firefoxu aç', 'sesi kapat', 'youtube a gir', 'open notepad', 'Müziği durdur']) assert.equal(requiresDesktopAction(text), true, text);
  for (const text of ['selam', 'nasılsın', 'saat kaç', 'teşekkürler']) assert.equal(requiresDesktopAction(text), false, text);
  const { loadConfig, loadSystemPrompt } = require('../../src/config');
  const prompt = loadSystemPrompt(loadConfig(), 'computer');
  assert.match(prompt, /COMPUTER mode/);
  assert.doesNotMatch(prompt, /fs_read|shell_exec|software engineering agent/);
});
