'use strict';

const { spawn } = require('child_process');
const { StringDecoder } = require('string_decoder');
const { killTree } = require('./process');

const MAX_BUFFER = 400000;
const MAX_RUNNING = 8;
const jobs = new Map();
let nextId = 1;
let listener = null;
let exitHook = false;

function onChange(fn) {
  listener = fn;
}

function notify() {
  if (!listener) return;
  try { listener(list()); } catch (_) { /* display only */ }
}

function view(job) {
  return {
    id: job.id, command: job.command, cwd: job.cwd, running: job.running, code: job.code,
    startedAt: job.startedAt, endedAt: job.endedAt, error: job.error
  };
}

function list() {
  return [...jobs.values()].map(view);
}

/** Start a command that keeps running after the tool call returns. */
function start({ file, cwd, env, command }) {
  if (list().filter((job) => job.running).length >= MAX_RUNNING) {
    throw new Error(`${MAX_RUNNING} background commands are already running. Stop one with shell_stop first.`);
  }
  if (!exitHook) {
    exitHook = true;
    process.once('exit', stopAll);
  }
  const child = spawn(file, [], {
    cwd, env, shell: true, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe']
  });
  const job = {
    id: `b${nextId}`, command, cwd, child, running: true, code: null, error: '', output: '', read: 0, dropped: 0,
    startedAt: Date.now(), endedAt: 0, reported: false, waiters: new Set()
  };
  nextId += 1;
  jobs.set(job.id, job);
  const wake = () => {
    for (const waiter of [...job.waiters]) waiter();
  };
  const append = (text) => {
    if (!text) return;
    job.output += text;
    if (job.output.length > MAX_BUFFER) {
      const cut = job.output.length - MAX_BUFFER / 2;
      job.output = job.output.slice(cut);
      job.dropped += cut;
      job.read = Math.max(0, job.read - cut);
    }
    wake();
  };
  for (const stream of [child.stdout, child.stderr]) {
    const decoder = new StringDecoder('utf8');
    stream.on('data', (chunk) => append(decoder.write(chunk)));
    stream.on('end', () => append(decoder.end()));
    stream.on('error', () => {});
  }
  const finish = (code, error) => {
    if (!job.running) return;
    job.running = false;
    job.code = code;
    job.error = error || '';
    job.endedAt = Date.now();
    wake();
    notify();
  };
  child.on('error', (err) => finish(null, err.message));
  child.on('exit', (code) => setTimeout(() => finish(code), 50));
  notify();
  return job.id;
}

function find(id) {
  const job = jobs.get(String(id || '').trim());
  if (!job) throw new Error(`Unknown background command: ${id}. Known: ${[...jobs.keys()].join(', ') || 'none'}.`);
  return job;
}

/** Output since the last read. Waits for something new for up to `waitMs`. */
async function read(id, waitMs, signal) {
  const job = find(id);
  const deadline = Date.now() + Math.max(0, waitMs || 0);
  while (job.running && job.output.length === job.read && Date.now() < deadline && !(signal && signal.aborted)) {
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        job.waiters.delete(done);
        if (signal) signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, Math.max(1, deadline - Date.now()));
      job.waiters.add(done);
      if (signal) signal.addEventListener('abort', done, { once: true });
    });
  }
  const text = job.output.slice(job.read);
  job.read = job.output.length;
  if (!job.running) job.reported = true;
  return { job: view(job), text };
}

function peek(id) {
  return find(id).output;
}

function stop(id) {
  const job = find(id);
  if (job.running) {
    killTree(job.child);
    job.running = false;
    job.stopped = true;
    job.endedAt = Date.now();
    for (const waiter of [...job.waiters]) waiter();
    notify();
  }
  job.reported = true;
  return view(job);
}

function stopAll() {
  for (const job of jobs.values()) {
    if (!job.running) continue;
    job.running = false;
    killTree(job.child);
  }
}

/** Commands that ended on their own and that the model has not been told about. */
function takeFinished() {
  const finished = [...jobs.values()].filter((job) => !job.running && !job.reported);
  for (const job of finished) job.reported = true;
  return finished.map((job) => Object.assign(view(job), { tail: job.output.slice(job.read).slice(-1500) }));
}

function describe(job) {
  if (job.running) return 'running';
  return job.error ? `failed to start: ${job.error}` : job.code == null ? 'stopped' : `exited with code ${job.code}`;
}

module.exports = { onChange, list, start, read, peek, stop, stopAll, takeFinished, describe };
