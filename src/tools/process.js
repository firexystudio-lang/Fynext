'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { StringDecoder } = require('string_decoder');

const MAX_CAPTURE = 4 * 1024 * 1024;

/**
 * Resolve a program from PATH only. Windows looks in the current directory
 * first, so a repository could otherwise ship its own git.exe and have it run.
 */
function findOnPath(name, wantedExtensions) {
  if (/[\\/]/.test(name)) return null;
  const windows = process.platform === 'win32';
  const key = Object.keys(process.env).find((entry) => entry.toLowerCase() === 'path');
  const directories = String((key && process.env[key]) || '').split(path.delimiter);
  const extensions = wantedExtensions || (windows ? ['.exe', '.com'] : ['']);
  for (const raw of directories) {
    const directory = raw.replace(/^"|"$/g, '');
    if (!directory || !path.isAbsolute(directory)) continue;
    for (const extension of extensions) {
      const complete = extension && name.toLowerCase().endsWith(extension);
      const candidate = path.join(directory, complete ? name : name + extension);
      try {
        if (!fs.statSync(candidate).isFile()) continue;
        if (!windows) fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch (_) {
        /* keep looking */
      }
    }
  }
  return null;
}

function killTree(child) {
  if (!child || child.pid == null) return;
  try {
    if (process.platform === 'win32') {
      spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      process.kill(-child.pid, 'SIGKILL');
    }
  } catch (_) {
    try { child.kill('SIGKILL'); } catch (_ignored) { /* already gone */ }
  }
}

/** Run a program (args array, no shell) or, with `shell: true`, a command line. */
function runProcess(options) {
  const { file, args, shell, cwd, signal, onOutput } = options;
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 60000;
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const result = { code: null, stdout: '', stderr: '', timedOut: false, aborted: false, error: null, durationMs: 0 };
    if (signal && signal.aborted) {
      result.aborted = true;
      resolve(result);
      return;
    }
    let child;
    try {
      child = spawn(file, shell ? [] : args || [], {
        cwd,
        shell: !!shell,
        env: options.env || process.env,
        windowsHide: true,
        detached: process.platform !== 'win32',
        // No stdin: a program that waits for input fails at once instead of
        // hanging until the timeout.
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (err) {
      result.error = err;
      resolve(result);
      return;
    }

    let settled = false;
    let exited = false;
    let drainTimer = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(drainTimer);
      if (signal) signal.removeEventListener('abort', onAbort);
      result.durationMs = Date.now() - startedAt;
      resolve(result);
    };
    const timer = setTimeout(() => {
      result.timedOut = true;
      killTree(child);
      drainTimer = setTimeout(finish, 1000);
    }, timeoutMs);
    const onAbort = () => {
      result.aborted = true;
      killTree(child);
      drainTimer = setTimeout(finish, 1000);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const collect = (stream, key) => {
      const decoder = new StringDecoder('utf8');
      const append = (text) => {
        if (!text) return;
        const next = result[key] + text;
        // Keep the beginning and the end; failures are usually reported last.
        result[key] = next.length > MAX_CAPTURE
          ? next.slice(0, MAX_CAPTURE / 4) + '\n… [output truncated] …\n' + next.slice(-MAX_CAPTURE / 2)
          : next;
        if (onOutput) {
          try { onOutput(text, key); } catch (_) { /* display only */ }
        }
      };
      stream.on('data', (chunk) => append(decoder.write(chunk)));
      stream.on('end', () => append(decoder.end()));
      stream.on('error', () => {});
    };
    collect(child.stdout, 'stdout');
    collect(child.stderr, 'stderr');
    child.on('error', (err) => {
      result.error = err;
      finish();
    });
    child.on('exit', (code, killSignal) => {
      exited = true;
      result.code = code;
      result.signal = killSignal;
      // A background grandchild may keep the pipes open after the command ends.
      if (!drainTimer) drainTimer = setTimeout(finish, 1500);
    });
    child.on('close', () => {
      if (exited || result.error) finish();
      else finish();
    });
  });
}

function formatResult(result, timeoutMs) {
  const parts = [];
  if (result.stdout) parts.push(result.stdout.replace(/\s+$/, ''));
  if (result.stderr) parts.push('[stderr] ' + result.stderr.replace(/\s+$/, ''));
  if (result.aborted) parts.push('[cancelled]');
  else if (result.timedOut) parts.push(`[timeout: ${Math.round(timeoutMs / 1000)}s]`);
  else if (result.error) parts.push('[error] ' + result.error.message);
  parts.push('[exit code: ' + (result.code != null ? result.code : 'error') + ']');
  return parts.filter(Boolean).join('\n');
}

const GIT_SAFE_CONFIG = ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'color.ui=false'];

/** Run Git without a shell. Repository-defined helpers stay disabled. */
async function runGit(args, options = {}) {
  const git = findOnPath('git');
  if (!git) {
    return { code: null, stdout: '', stderr: '', timedOut: false, aborted: false, error: new Error('Git was not found on PATH.'), durationMs: 0 };
  }
  return runProcess({
    file: git,
    args: GIT_SAFE_CONFIG.concat(args),
    cwd: options.cwd,
    signal: options.signal,
    timeoutMs: options.timeoutMs || 30000,
    env: Object.assign({}, process.env, { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' })
  });
}

function runGitSync(args, cwd) {
  const git = findOnPath('git');
  if (!git) throw new Error('Git was not found on PATH.');
  const result = spawnSync(git, GIT_SAFE_CONFIG.concat(args), {
    cwd,
    encoding: 'utf8',
    timeout: 10000,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: Object.assign({}, process.env, { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' })
  });
  if (result.error) throw result.error;
  return { code: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
}

module.exports = { killTree, findOnPath, runProcess, formatResult, runGit, runGitSync };
