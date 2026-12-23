'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const apiProviders = require('../ai/api-providers');

function baseUrl(cfg) {
  return String(cfg.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
}

function isLocalUrl(cfg) {
  try {
    const host = new URL(baseUrl(cfg)).hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch (_) {
    return false;
  }
}

async function* readLines(body) {
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of body) {
    buf += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line) yield line;
    }
  }
  if (buf.trim()) yield buf.trim();
}

async function fetchTags(cfg, timeoutMs) {
  try {
    const res = await fetch(baseUrl(cfg) + '/api/tags', {
      signal: AbortSignal.timeout(timeoutMs || 5000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    return (data.models || []).map((m) => String(m.name || '')).filter(Boolean);
  } catch (_) {
    return null;
  }
}

function formatBytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = n;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size >= 100 || unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`;
}

function progressText(event) {
  const status = event.status || 'Downloading';
  if (event.total && event.completed != null) {
    const pct = Math.max(0, Math.min(100, Math.floor((event.completed / event.total) * 100)));
    return `${status} %${pct} (${formatBytes(event.completed)} / ${formatBytes(event.total)})`;
  }
  return status;
}

function ollamaBinary() {
  if (process.platform === 'win32') {
    const candidates = [];
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe'));
    }
    if (process.env.ProgramFiles) {
      candidates.push(path.join(process.env.ProgramFiles, 'Ollama', 'ollama.exe'));
    }
    for (const candidate of candidates) {
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch (_) {
        /* yoksay */
      }
    }
  }
  return 'ollama';
}

function startOllama() {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      const child = spawn(ollamaBinary(), ['serve'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: process.env
      });
      child.once('error', () => finish(false));
      child.once('spawn', () => {
        child.unref();
        finish(true);
      });
    } catch (_) {
      finish(false);
    }
  });
}

async function waitForOllama(cfg, seconds, onTick) {
  const deadline = Date.now() + Math.max(1, seconds) * 1000;
  while (Date.now() < deadline) {
    const models = await fetchTags(cfg, 2500);
    if (models) return models;
    if (onTick) onTick();
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  return null;
}

function hasModel(models, target) {
  const wanted = String(target || '').trim();
  if (!wanted) return false;
  if (models.includes(wanted)) return true;
  if (!wanted.includes(':') && models.includes(wanted + ':latest')) return true;
  if (wanted.endsWith(':latest') && models.includes(wanted.slice(0, -7))) return true;
  return false;
}

async function pullModel(cfg, model, onProgress) {
  const res = await fetch(baseUrl(cfg) + '/api/pull', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: true })
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Could not download the model (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  for await (const line of readLines(res.body)) {
    let event;
    try {
      event = JSON.parse(line);
    } catch (_) {
      continue;
    }
    if (event.error) throw new Error('Ollama: ' + event.error);
    if (onProgress) onProgress(event);
    if (event.status === 'success') return;
  }
}

/**
 * Prepare the selected engine. Nothing here is fatal: every problem is passed
 * to `warn`, so the UI always opens and another engine can be chosen. A model
 * is never downloaded without the user asking for it.
 */
async function ensureReady(cfg, opts) {
  const options = opts || {};
  const log = options.log || ((line) => process.stdout.write(line + '\n'));
  const warn = typeof options.warn === 'function' ? options.warn : log;

  if (cfg.provider === 'lumen') {
    const lumen = require('../lumen');
    const model = lumen.getModel(cfg.model);
    if (!model) {
      warn(`Unknown Lumen model "${cfg.model}". Choose one with /models.`);
      return [];
    }
    if (!await lumen.isModelInstalled(cfg, model)) {
      warn(`${model.name} is not downloaded yet. Run /model ${model.id} to get it (${formatBytes(model.size)}).`);
    }
    return lumen.listModels(cfg);
  }

  const provider = apiProviders.getProvider(cfg.provider);
  if (provider) {
    let configured = false;
    try {
      configured = apiProviders.hasApiKey(cfg.provider, true);
    } catch (err) {
      warn(err.message);
      return [];
    }
    if (!configured) {
      warn(provider.noKey
        ? 'Claude Code is not installed. Install it from https://code.claude.com/docs/en/setup, or pick another engine with /engine.'
        : `${provider.label} needs an API key. Add it with /apikey ${cfg.provider}.`);
    }
    return [];
  }

  let models = await fetchTags(cfg, 1500);
  if (!models && !isLocalUrl(cfg)) {
    warn(`Cannot reach Ollama at ${baseUrl(cfg)}. Check that the server is running and the URL is correct.`);
    return [];
  }
  if (!models) {
    log('Starting Ollama…');
    if (await startOllama()) {
      models = await waitForOllama(cfg, Number(options.waitSeconds) > 0 ? Number(options.waitSeconds) : 10);
    }
  }
  if (!models) {
    warn(
      'Ollama is not running. Choose another engine with /engine lumen (local, no Ollama needed) ' +
      'or /engine for a cloud provider, or install Ollama from https://ollama.com/download.'
    );
    return [];
  }

  if (!hasModel(models, cfg.model)) {
    if (models.length && !options.explicitModel) {
      // Use what is already on the computer instead of downloading gigabytes.
      const wanted = cfg.model;
      cfg.model = models.find((name) => /coder|code/i.test(name)) || models[0];
      warn(`${wanted} is not installed, so this session uses ${cfg.model}. Get it with /model ${wanted}.`);
    } else {
      warn(`${cfg.model} is not installed. Download it with /model ${cfg.model}, or pick another with /models.`);
    }
  }
  return models;
}

module.exports = {
  baseUrl,
  fetchTags,
  ensureReady,
  pullModel,
  hasModel,
  progressText,
  formatBytes,
  startOllama,
  waitForOllama
};
