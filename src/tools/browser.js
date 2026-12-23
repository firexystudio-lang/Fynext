'use strict';

/**
 * Lets the model look at pages it builds: opens them in a hidden window of the
 * browser that is already installed, takes screenshots, and collects errors.
 * The browser gets an empty profile, so no logins or cookies of the user.
 */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { findOnPath, killTree } = require('./process');

const SIZES = {
  desktop: { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
  mobile: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
};
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg'
};

function findBrowser() {
  if (process.env.FYNEXT_BROWSER) return fs.existsSync(process.env.FYNEXT_BROWSER) ? process.env.FYNEXT_BROWSER : null;
  if (process.platform === 'win32') {
    const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
    const files = ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe', 'Chromium\\Application\\chrome.exe'];
    for (const file of files) for (const root of roots) if (fs.existsSync(path.join(root, file))) return path.join(root, file);
    return null;
  }
  if (process.platform === 'darwin') {
    return ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'].map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`).find((file) => fs.existsSync(file)) || null;
  }
  return ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'].map((name) => findOnPath(name)).find(Boolean) || null;
}

const isLocalHost = (host) => /^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(host);

/** Files of the project on a private address, so modules and fetch work as on a real site. */
class PreviewServer {
  constructor(root) {
    this.root = fs.realpathSync(root);
    this.server = http.createServer((request, response) => this._answer(request, response));
  }

  async start() {
    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', resolve);
    });
    this.server.unref();
    this.port = this.server.address().port;
    return this;
  }

  _answer(request, response) {
    const refuse = (code) => {
      response.writeHead(code, { 'Content-Type': 'text/plain' });
      response.end(String(code));
    };
    // Another site must not be able to read the project through this address.
    if (request.headers.host !== `127.0.0.1:${this.port}`) return refuse(403);
    if (!['GET', 'HEAD'].includes(request.method)) return refuse(405);
    let file;
    try {
      const name = decodeURIComponent(new URL(request.url, 'http://x').pathname);
      if (name.split(/[\\/]/).some((part) => part.startsWith('.')) || name.includes('\0')) return refuse(404);
      file = fs.realpathSync(path.join(this.root, name));
      if (fs.statSync(file).isDirectory()) file = fs.realpathSync(path.join(file, 'index.html'));
      const relative = path.relative(this.root, file);
      if (relative.startsWith('..') || path.isAbsolute(relative) || !fs.statSync(file).isFile()) return refuse(404);
    } catch (_) {
      return refuse(404);
    }
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' });
    if (request.method === 'HEAD') return response.end();
    return fs.createReadStream(file).on('error', () => response.destroy()).pipe(response);
  }

  urlFor(file) {
    const relative = path.relative(this.root, fs.realpathSync(file));
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Only pages inside the project folder can be opened.');
    return `http://127.0.0.1:${this.port}/${relative.split(path.sep).map(encodeURIComponent).join('/')}`;
  }

  close() {
    this.server.closeAllConnections();
    this.server.close();
  }
}

let shared = null;
async function previewServer(root) {
  const real = fs.realpathSync(root);
  if (shared && shared.root !== real) closePreview();
  if (!shared) shared = await new PreviewServer(real).start();
  return shared;
}

function closePreview() {
  if (shared) shared.close();
  shared = null;
}

/** A project file or an address on this computer becomes a URL to open. */
async function resolvePage(root, target) {
  const value = String(target || '').trim();
  if (/^https?:\/\//i.test(value) || /^(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(value)) {
    const url = new URL(/^https?:/i.test(value) ? value : `http://${value}`);
    if (!isLocalHost(url.hostname)) throw new Error('Only project files and addresses on this computer can be viewed. Use web_fetch to read other sites.');
    return { url: url.href, label: url.host + (url.pathname === '/' ? '' : url.pathname) };
  }
  const file = path.resolve(root, value);
  if (!fs.existsSync(file)) throw new Error(`"${value}" does not exist.`);
  if (!/\.(?:html?|svg)$/i.test(file)) throw new Error('Give an HTML or SVG file, or the address of a running development server.');
  const server = await previewServer(root);
  return { url: server.urlFor(file), label: path.relative(root, file) };
}

/** A small client for the browser's debugging pipe. */
class Browser {
  constructor(file) {
    this.directory = fs.mkdtempSync(path.join(os.tmpdir(), 'fynext-browser-'));
    this.child = spawn(file, [
      '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${this.directory}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
      '--disable-background-networking', '--disable-component-update', '--disable-sync', '--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank'
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
    this.pending = new Map();
    this.listeners = [];
    this.nextId = 1;
    let buffer = Buffer.alloc(0);
    this.child.stdio[4].on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let index;
      while ((index = buffer.indexOf(0)) >= 0) {
        const text = buffer.subarray(0, index).toString('utf8');
        buffer = buffer.subarray(index + 1);
        try {
          this._receive(JSON.parse(text));
        } catch (_) { /* not a message */ }
      }
    });
    this.child.stdio[3].on('error', () => {});
    this.child.stdio[4].on('error', () => {});
    this.child.on('error', (err) => this._fail(new Error(`The browser could not start: ${err.message}`)));
    this.child.on('exit', () => this._fail(new Error('The browser closed unexpectedly.')));
  }

  _receive(message) {
    if (message.id) {
      const entry = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (entry) message.error ? entry.reject(new Error(message.error.message)) : entry.resolve(message.result);
      return;
    }
    for (const listener of this.listeners) listener(message);
  }

  _fail(error) {
    this.failed = this.failed || error;
    for (const entry of this.pending.values()) entry.reject(this.failed);
    this.pending.clear();
  }

  send(method, params = {}, sessionId) {
    if (this.failed) return Promise.reject(this.failed);
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.stdio[3].write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
    });
  }

  close() {
    this._fail(new Error('The browser was closed.'));
    killTree(this.child);
    try {
      fs.rmSync(this.directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch (_) { /* a temporary folder may stay behind */ }
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const short = (value, limit = 300) => String(value == null ? '' : value).replace(/\s+/g, ' ').slice(0, limit);

/** What a person would notice as broken, measured inside the page. */
const MEASURE = `(() => {
  const root = document.documentElement;
  const width = root.clientWidth;
  const wide = [];
  if (root.scrollWidth > width + 1) {
    for (const element of document.querySelectorAll('body *')) {
      const box = element.getBoundingClientRect();
      if (box.width && box.right > width + 1 && wide.length < 5) wide.push(element.tagName.toLowerCase() + (element.id ? '#' + element.id : '') + (typeof element.className === 'string' && element.className ? '.' + element.className.trim().split(/\\s+/).slice(0, 2).join('.') : ''));
    }
  }
  const images = [...document.images].filter((image) => image.complete && !image.naturalWidth && image.src).map((image) => image.getAttribute('src').slice(0, 120)).slice(0, 5);
  return { title: document.title, height: Math.max(root.scrollHeight, document.body ? document.body.scrollHeight : 0), overflow: root.scrollWidth - width, wide, images, empty: !(document.body && (document.body.innerText.trim() || document.body.querySelector('img,svg,canvas,video,input'))) };
})()`;

async function viewPage({ url, sizes = ['desktop'], fullPage = false, click = '', signal, timeoutMs = 45000 }) {
  const file = findBrowser();
  if (!file) throw new Error('No Chrome, Edge, Brave, or Chromium was found on this computer, so the page cannot be viewed.');
  if (signal && signal.aborted) throw new Error('Request was cancelled.');
  const browser = new Browser(file);
  const stop = (message) => () => {
    browser._fail(new Error(message));
    browser.close();
  };
  const onAbort = stop('Request was cancelled.');
  const timer = setTimeout(stop('The page took too long.'), timeoutMs);
  const onExit = () => browser.close();
  process.once('exit', onExit);
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  const problems = new Set();
  try {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => browser.send(method, params, sessionId);
    let loaded = null;
    const requests = new Map();
    let quietSince = Date.now();
    browser.listeners.push(({ method, params, sessionId: from }) => {
      if (from !== sessionId) return;
      if (method === 'Page.loadEventFired' && loaded) loaded();
      else if (method === 'Page.javascriptDialogOpening') page('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
      else if (method === 'Runtime.exceptionThrown') {
        const detail = params.exceptionDetails;
        problems.add(`Error: ${short((detail.exception && detail.exception.description) || detail.text)}`);
      } else if (method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(params.type)) {
        problems.add(`Console error: ${short(params.args.map((arg) => (arg.value !== undefined ? arg.value : arg.description)).join(' '))}`);
      } else if (method === 'Network.requestWillBeSent') {
        requests.set(params.requestId, params.request.url);
        quietSince = Date.now();
      } else if (method === 'Network.responseReceived' && params.response.status >= 400 && !/\/favicon\.ico$/.test(params.response.url)) {
        problems.add(`HTTP ${params.response.status}: ${short(params.response.url, 160)}`);
      } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
        if (method === 'Network.loadingFailed' && !params.canceled && !/\/favicon\.ico$/.test(requests.get(params.requestId) || '')) problems.add(`Not loaded: ${short(requests.get(params.requestId), 160)} (${params.errorText})`);
        requests.delete(params.requestId);
        quietSince = Date.now();
      }
    });
    await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable'].map((method) => page(method)));
    await browser.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
    const settle = async () => {
      const until = Date.now() + 6000;
      // Pages that keep a connection open never get completely quiet.
      while (Date.now() < until && !browser.failed && (requests.size > 1 || Date.now() - quietSince < 400)) await wait(80);
      await page('Runtime.evaluate', { expression: 'document.fonts ? document.fonts.ready.then(() => 1) : 1', awaitPromise: true }).catch(() => {});
      await wait(350);
    };
    const shots = [];
    let info = null;
    for (const name of sizes) {
      const size = SIZES[name];
      await page('Emulation.setDeviceMetricsOverride', size);
      await page('Emulation.setTouchEmulationEnabled', { enabled: size.mobile });
      const load = new Promise((resolve) => { loaded = resolve; });
      const opened = await page('Page.navigate', { url });
      if (opened.errorText) throw new Error(`The page did not open (${opened.errorText}). Is the server running?`);
      await Promise.race([load, wait(15000)]);
      await settle();
      if (click) {
        const { result } = await page('Runtime.evaluate', { expression: `(() => { const e = document.querySelector(${JSON.stringify(String(click))}); if (!e) return false; e.click(); return true; })()`, returnByValue: true, userGesture: true });
        if (!result.value) problems.add(`Nothing matches "${short(click, 80)}" to click.`);
        await settle();
      }
      const { result } = await page('Runtime.evaluate', { expression: MEASURE, returnByValue: true });
      info = result.value || {};
      if (info.empty) problems.add(`${name}: the page looks empty`);
      if (info.overflow > 1) problems.add(`${name}: content is ${info.overflow}px wider than the screen${info.wide && info.wide.length ? ` (${info.wide.join(', ')})` : ''}`);
      for (const image of info.images || []) problems.add(`Picture does not load: ${image}`);
      const height = fullPage ? Math.max(size.height, Math.min(4000, info.height || 0)) : size.height;
      const clip = { x: 0, y: 0, width: size.width, height, scale: size.mobile && height > 1700 ? 0.5 : 1 };
      let { data } = await page('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: fullPage });
      if (data.length > 6000000) ({ data } = await page('Page.captureScreenshot', { format: 'jpeg', quality: 80, clip, captureBeyondViewport: fullPage }));
      shots.push({ name, width: size.width, height, pageHeight: info.height || 0, data });
    }
    return { title: info.title || '', problems: [...problems].slice(0, 20), shots };
  } finally {
    clearTimeout(timer);
    process.removeListener('exit', onExit);
    if (signal) signal.removeEventListener('abort', onAbort);
    browser.close();
  }
}

module.exports = { SIZES, PreviewServer, findBrowser, previewServer, closePreview, resolvePage, viewPage };
