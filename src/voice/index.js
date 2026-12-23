'use strict';

/**
 * Speech for Fynext: microphone, recognition, and what a spoken line means.
 * Recognition runs on this computer, or at a service the user chose (cloud.js).
 * No sound is stored.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork, spawn } = require('child_process');
const cloud = require('./cloud');
const { findOnPath, killTree, runProcess } = require('../tools/process');

const BASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/';
const MODELS = {
  turbo: {
    name: 'Whisper Turbo', folder: 'sherpa-onnx-whisper-turbo', prefix: 'turbo', size: 563790207, disk: 1036000000,
    sha256: 'b11acbbcd660b44a8e0df33724feb5aaa709cf65668f2823d59f656312544f22', files: { 'encoder.int8.onnx': 674716297, 'decoder.int8.onnx': 361080764, 'tokens.txt': 816730 }
  },
  small: {
    name: 'Whisper Small', folder: 'sherpa-onnx-whisper-small', prefix: 'small', size: 639387718, disk: 376000000,
    sha256: '486a46afbb7ba798507190ffe02fea2dd726049af212e774537efac6afb210a6', files: { 'encoder.int8.onnx': 112442483, 'decoder.int8.onnx': 262226114, 'tokens.txt': 816730 }
  }
};
const VAD = { file: 'silero_vad.onnx', size: 643854, sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6' };

/** The better model needs about 1.7 GB of memory while it listens. */
function chooseModel(wanted, memory = os.totalmem()) {
  return MODELS[wanted] || (memory < 7.5e9 ? MODELS.small : MODELS.turbo);
}

function modelReady(root, model) {
  const sized = (file, size) => {
    try {
      return fs.statSync(file).size === size;
    } catch (_) {
      return false;
    }
  };
  return sized(path.join(root, VAD.file), VAD.size) &&
    Object.entries(model.files).every(([name, size]) => sized(path.join(root, model.folder, `${model.prefix}-${name}`), size));
}

async function hashOf(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/** Download with resume; the file counts only when its fingerprint is right. */
async function download(url, target, expected, { signal, onProgress, fetchImpl = fetch } = {}) {
  const partial = `${target}.partial`;
  let lastError;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (signal && signal.aborted) throw new Error('Request was cancelled.');
    let done = fs.existsSync(partial) ? fs.statSync(partial).size : 0;
    if (done > expected.size) {
      fs.rmSync(partial, { force: true });
      done = 0;
    }
    try {
      if (done < expected.size) {
        const response = await fetchImpl(url, { headers: done ? { Range: `bytes=${done}-` } : {}, signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        if (done && response.status !== 206) done = 0;
        const file = await fs.promises.open(partial, done ? 'a' : 'w');
        try {
          for await (const chunk of response.body) {
            await file.write(chunk);
            done += chunk.length;
            if (done > expected.size) throw new Error('the file is larger than expected');
            if (onProgress) onProgress(done, expected.size);
          }
        } finally {
          await file.close();
        }
      }
      if (done !== expected.size) throw new Error('the connection ended early');
      if (await hashOf(partial) !== expected.sha256) {
        fs.rmSync(partial, { force: true });
        throw new Error('the file is not the expected one');
      }
      fs.renameSync(partial, target);
      return;
    } catch (err) {
      if (signal && signal.aborted) throw new Error('Request was cancelled.');
      lastError = err;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
  throw new Error(`Could not download the speech model: ${lastError.message}. Try again; it continues where it stopped.`);
}

async function installModel(root, model, options = {}) {
  fs.mkdirSync(root, { recursive: true });
  if (!fs.existsSync(path.join(root, VAD.file))) await download(BASE + VAD.file, path.join(root, VAD.file), VAD, { ...options, onProgress: null });
  const archive = path.join(root, `${model.folder}.tar.bz2`);
  if (!fs.existsSync(archive)) await download(`${BASE}${model.folder}.tar.bz2`, archive, model, options);
  if (options.onUnpack) options.onUnpack();
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : findOnPath('tar');
  const wanted = Object.keys(model.files).map((name) => `${model.folder}/${model.prefix}-${name}`);
  const result = await runProcess({ file: tar, args: ['-xjf', path.basename(archive), ...wanted], cwd: root, timeoutMs: 15 * 60 * 1000, signal: options.signal });
  if (result.aborted) throw new Error('Request was cancelled.');
  if (!modelReady(root, model)) throw new Error(`Could not unpack the speech model. ${(result.stderr || (result.error && result.error.message) || '').slice(0, 200)}`);
  fs.rmSync(archive, { force: true });
}

function recorderCommand() {
  if (process.platform === 'win32') {
    return [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'recorder.ps1')]];
  }
  const arecord = findOnPath('arecord');
  if (arecord) return [arecord, ['-q', '-t', 'raw', '-f', 'S16_LE', '-r', '16000', '-c', '1']];
  const rec = findOnPath('rec');
  if (rec) return [rec, ['-q', '-t', 'raw', '-r', '16000', '-e', 'signed', '-b', '16', '-c', '1', '-']];
  throw new Error('No recorder was found. Install "sox" (macOS) or "alsa-utils" (Linux).');
}

/** Whisper writes these when it hears music, noise, or nothing at all. */
const NOISE = /^(?:altyazi|alt yazi|izlediginiz icin|abone ol|thanks? (?:you )?for watching|subtitles? by|you$)/;

/** Small letters without accents, for comparing what was heard. */
const fold = (text) => String(text).toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');

function cleanText(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  const words = text.replace(/[([*♪][^)\]*♪]*[)\]*♪]/g, '').trim();
  return /[\p{L}\p{N}]{2}/u.test(words) && !NOISE.test(fold(words)) ? words : '';
}

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Short spoken lines that steer Fynext itself instead of being a message. */
function spokenCommand(text) {
  // Accents and word breaks are what recognition gets wrong first ("Dürdür", "dinle mi kapat").
  const plain = fold(text).replace(/[^\p{L}\p{N}]/gu, '');
  if (/^(?:dur|durdur|durartik|iptal|iptalet|vazgec|stop|cancel)(?:fynext|lutfen|please)?$/.test(plain)) return 'stop';
  if (/^(?:hayir|yok|olmaz|istemiyorum|no|nope)$/.test(plain)) return 'no';
  if (/^(?:evet|tamam|olur|onayla|yes|ok|okay)$/.test(plain)) return 'yes';
  if (plain.length < 24 && ['dinlemeyikapat', 'dinlemeyibirak', 'mikrofonukapat', 'stoplistening'].some((phrase) => distance(plain, phrase) <= 2)) return 'off';
  return '';
}

class Voice {
  constructor(options) {
    this.options = options;
    this.on = options.on || (() => {});
    this.recorder = null;
    this.worker = null;
    this.listening = false;
  }

  async _startWorker() {
    if (this.worker) return;
    clearTimeout(this.idle);
    const { root, model, language, service } = this.options;
    if (service) {
      this.worker = new cloud.CloudWorker({ service, key: this.options.key, language, fetchImpl: this.options.fetchImpl, retryMs: this.options.retryMs, on: (event) => {
        if (!this.listening) return;
        if (event.type === 'failed') this._failed(event.message);
        else this.on(event);
      } });
      return;
    }
    const settings = { directory: path.join(root, model.folder), prefix: model.prefix, vad: path.join(root, VAD.file), language, threads: Math.max(2, Math.min(6, Math.floor((os.cpus() || []).length / 2))) };
    const worker = fork(this.options.worker || path.join(__dirname, 'worker.js'), ['serve', JSON.stringify(settings)], { stdio: ['pipe', 'ignore', 'ignore', 'ipc'], execArgv: [], windowsHide: true });
    this.worker = worker;
    worker.stdin.on('error', () => {});
    await new Promise((resolve, reject) => {
      worker.on('message', (message) => {
        if (message.type === 'ready') resolve();
        else if (message.type === 'error') reject(new Error(message.message));
        else if (this.listening) this.on(message);
      });
      worker.on('error', (err) => reject(err));
      worker.on('exit', () => {
        reject(new Error('Speech recognition could not start. There may not be enough free memory.'));
        if (this.worker !== worker) return;
        this.worker = null;
        if (this.listening) this._failed('Speech recognition stopped unexpectedly.');
      });
    }).catch((err) => {
      this.worker = null;
      worker.kill();
      throw err;
    });
  }

  _failed(message) {
    this.stop();
    this.on({ type: 'failed', message });
  }

  async start() {
    if (this.listening) return;
    this.listening = true;
    clearTimeout(this.idle);
    try {
      await this._startWorker();
      if (!this.listening) return;
      this.worker.send({ type: 'reset' });
      const [file, args] = this.options.recorder || recorderCommand();
      const recorder = spawn(file, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
      this.recorder = recorder;
      let errors = '';
      recorder.stdin.on('error', () => {});
      recorder.stderr.setEncoding('utf8').on('data', (chunk) => { errors = (errors + chunk).slice(-1000); });
      const ended = () => {
        if (this.recorder !== recorder) return;
        const known = /MIC: (.+)/.exec(errors);
        this._failed(`The microphone stopped${known ? `: ${known[1].trim()}` : errors.trim() ? `: ${errors.replace(/\s+/g, ' ').trim().slice(0, 200)}` : ''}. Check that a microphone is connected and that Windows allows desktop apps to use it.`);
      };
      recorder.on('error', ended);
      recorder.on('exit', ended);
      let first = true;
      recorder.stdout.on('data', (chunk) => {
        if (!this.listening || !this.worker) return;
        if (first) {
          first = false;
          this.on({ type: 'listening' });
        }
        this.worker.stdin.write(chunk);
      });
    } catch (err) {
      this.stop();
      throw err;
    }
  }

  /** The microphone goes off at once; the model stays loaded for a while. */
  stop() {
    this.listening = false;
    const recorder = this.recorder;
    this.recorder = null;
    if (recorder) killTree(recorder);
    if (this.worker && this.worker.cancel) this.worker.cancel();
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close(), 10 * 60 * 1000);
    this.idle.unref();
  }

  close() {
    this.stop();
    clearTimeout(this.idle);
    const worker = this.worker;
    this.worker = null;
    if (worker) worker.kill();
  }
}

module.exports = { cloud, MODELS, Voice, chooseModel, modelReady, installModel, download, cleanText, spokenCommand };
