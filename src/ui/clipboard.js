'use strict';

const fs = require('fs');
const { spawn } = require('child_process');

const POWERSHELL_CLIPBOARD_SCRIPT =
  '$b=[Console]::In.ReadToEnd(); ' +
  '$t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b.Trim())); ' +
  'Set-Clipboard -Value $t';

function runCommand(command, args, input) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, {
        stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true
      });
    } catch (err) {
      reject(err);
      return;
    }
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve();
    };
    child.on('error', finish);
    child.on('close', (code) => {
      if (code === 0) finish();
      else finish(new Error(`${command} exited with code ${code}`));
    });
    if (child.stdin) {
      child.stdin.on('error', () => {});
      child.stdin.end(input, 'utf8');
    }
  });
}

async function copyToClipboard(text) {
  const value = String(text == null ? '' : text);

  if (process.platform === 'win32') {
    if (/^[\x00-\x7f]*$/.test(value)) {
      return runCommand('clip.exe', [], value);
    }
    const encoded = Buffer.from(value, 'utf8').toString('base64');
    return runCommand(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', POWERSHELL_CLIPBOARD_SCRIPT],
      encoded
    );
  }

  if (process.platform === 'darwin') {
    return runCommand('pbcopy', [], value);
  }

  const candidates = [
    ['wl-copy', []],
    ['xclip', ['-selection', 'clipboard']],
    ['xsel', ['--clipboard', '--input']]
  ];
  let lastError = null;
  for (const [command, args] of candidates) {
    try {
      await runCommand(command, args, value);
      return;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('No clipboard tool found');
}

function capture(command, args) {
  return new Promise((resolve) => {
    const chunks = [];
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    const timer = setTimeout(() => child.kill(), 10000);
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.on('error', () => { clearTimeout(timer); resolve(null); });
    child.on('close', (code) => { clearTimeout(timer); resolve(code === 0 ? Buffer.concat(chunks) : null); });
  });
}

/** Save the picture on the clipboard as a PNG. Resolves to false when there is none. */
async function saveClipboardImage(target) {
  if (process.platform === 'win32') {
    const script =
      'Add-Type -AssemblyName System.Windows.Forms,System.Drawing; ' +
      '$i=[Windows.Forms.Clipboard]::GetImage(); if ($i -eq $null) { exit 3 }; ' +
      "$i.Save($env:FYNEXT_IMAGE_TARGET,[Drawing.Imaging.ImageFormat]::Png)";
    process.env.FYNEXT_IMAGE_TARGET = target;
    try {
      await capture('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script]);
    } finally {
      delete process.env.FYNEXT_IMAGE_TARGET;
    }
    return fs.existsSync(target);
  }
  if (process.platform === 'darwin') {
    const quoted = target.replace(/["\\]/g, '\\$&');
    await capture('osascript', [
      '-e', 'set d to (the clipboard as «class PNGf»)',
      '-e', `set f to open for access POSIX file "${quoted}" with write permission`,
      '-e', 'write d to f', '-e', 'close access f'
    ]);
    return fs.existsSync(target) && fs.statSync(target).size > 0;
  }
  for (const [command, args] of [
    ['wl-paste', ['--type', 'image/png']],
    ['xclip', ['-selection', 'clipboard', '-t', 'image/png', '-o']]
  ]) {
    const data = await capture(command, args);
    if (data && data.length > 8 && data.readUInt32BE(0) === 0x89504e47) {
      fs.writeFileSync(target, data, { mode: 0o600 });
      return true;
    }
  }
  return false;
}

function extractCodeBlocks(text) {
  const source = String(text == null ? '' : text)
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const blocks = [];
  let index = 0;
  while (index < source.length) {
    if (!/^\s*```/.test(source[index])) {
      index += 1;
      continue;
    }
    let end = index + 1;
    while (end < source.length && !/^\s*```\s*$/.test(source[end])) end += 1;
    blocks.push(source.slice(index + 1, end).join('\n'));
    index = end + 1;
  }
  return blocks;
}

module.exports = { saveClipboardImage, copyToClipboard, extractCodeBlocks };
