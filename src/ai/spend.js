'use strict';

/**
 * Keeps track of tokens and estimated cost per day, in the user's settings
 * folder. Prices come from OpenRouter's public list; nothing about the user or
 * the conversation is sent there.
 */
const fs = require('fs');
const path = require('path');

const LIST_URL = 'https://openrouter.ai/api/v1/models';
const DAY = 24 * 60 * 60 * 1000;
// Groq sets its own prices, so the list does not fit it.
const VENDORS = { openai: 'openai/', anthropic: 'anthropic/', gemini: 'google/', deepseek: 'deepseek/', mistral: 'mistralai/', xai: 'x-ai/', openrouter: '' };

const plain = (id) => String(id || '').toLowerCase().replace(/:.*$/, '').replace(/[._]/g, '-').replace(/-(?:20\d{6}|20\d\d-\d\d-\d\d|latest)$/, '');
const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
}

function writeJson(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
    fs.renameSync(temporary, file);
  } catch (_) { /* counting must never stop the work */ }
}

function money(value) {
  if (value > 0 && value < 0.01) return '<$0.01';
  return `$${value.toFixed(value < 100 ? 2 : 0)}`;
}

class Spend {
  constructor(directory, options = {}) {
    this.file = path.join(directory, 'usage.json');
    this.priceFile = path.join(directory, 'prices.json');
    this.own = options.prices && typeof options.prices === 'object' ? options.prices : {};
    this.fetch = options.fetch || ((...args) => fetch(...args));
    this.prices = null;
    this.session = { cost: 0, unknown: false };
  }

  /** API providers bill per token; the others are free or part of a plan. */
  static paid(provider) {
    return provider in VENDORS || provider === 'groq';
  }

  async load() {
    if (this.prices) return;
    if (!this.loading) this.loading = this._load().finally(() => { this.loading = null; });
    await this.loading;
  }

  async _load() {
    const saved = readJson(this.priceFile);
    const fresh = saved && Date.now() - saved.at < DAY;
    if (!fresh) {
      try {
        const response = await this.fetch(LIST_URL, { signal: AbortSignal.timeout(8000) });
        const list = (await response.json()).data;
        const models = {};
        for (const model of list) {
          const price = model && model.pricing;
          if (!price || !(Number(price.prompt) >= 0) || !(Number(price.completion) >= 0)) continue;
          models[String(model.id).toLowerCase()] = [Number(price.prompt), Number(price.completion), (Array.isArray(price.overrides) ? price.overrides : [])
            .filter((entry) => Number(entry.min_prompt_tokens) > 0).map((entry) => [Number(entry.min_prompt_tokens), Number(entry.prompt), Number(entry.completion)])];
        }
        if (Object.keys(models).length) {
          this.prices = models;
          writeJson(this.priceFile, { at: Date.now(), models });
          return;
        }
      } catch (_) { /* offline: an older list is better than none */ }
    }
    this.prices = (saved && saved.models) || {};
  }

  /** [input, output, tiers] in dollars per token, or null when unknown. */
  priceOf(provider, model) {
    const own = this.own[model] || this.own[`${provider}/${model}`];
    if (own && Number(own.input) >= 0 && Number(own.output) >= 0) return [Number(own.input) / 1e6, Number(own.output) / 1e6, []];
    if (!(provider in VENDORS) || !this.prices) return null;
    const wanted = VENDORS[provider] + String(model).toLowerCase();
    if (this.prices[wanted]) return this.prices[wanted];
    const target = plain(wanted);
    const match = Object.keys(this.prices).find((id) => !id.includes(':') && plain(id) === target);
    return match ? this.prices[match] : null;
  }

  record(provider, model, stats) {
    const input = Number(stats.promptTokens) || 0;
    const output = Number(stats.outputTokens) || 0;
    if (!input && !output) return;
    let cost = 0;
    let unknown = false;
    if (Spend.paid(provider)) {
      const price = this.priceOf(provider, model);
      if (price) {
        const tier = price[2].filter((entry) => input >= entry[0]).pop();
        cost = input * (tier ? tier[1] : price[0]) + output * (tier ? tier[2] : price[1]);
      } else unknown = true;
    }
    this.session.cost += cost;
    this.session.unknown = this.session.unknown || unknown;
    // Read again each time: another Fynext window may have written meanwhile.
    const data = readJson(this.file) || {};
    data.days = data.days && typeof data.days === 'object' ? data.days : {};
    const day = data.days[today()] || (data.days[today()] = {});
    const entry = day[provider] || (day[provider] = { input: 0, output: 0, cost: 0 });
    entry.input += input;
    entry.output += output;
    entry.cost += cost;
    if (unknown) entry.unknown = true;
    for (const old of Object.keys(data.days).sort().slice(0, -60)) delete data.days[old];
    writeJson(this.file, data);
  }

  /** Totals of the last `count` days, today included. */
  total(count = 1) {
    const days = (readJson(this.file) || {}).days || {};
    const result = { cost: 0, unknown: false, providers: {} };
    for (let back = 0; back < count; back += 1) {
      const date = new Date();
      date.setDate(date.getDate() - back);
      for (const [name, entry] of Object.entries(days[today(date)] || {})) {
        const sum = result.providers[name] || (result.providers[name] = { input: 0, output: 0, cost: 0 });
        sum.input += entry.input || 0;
        sum.output += entry.output || 0;
        sum.cost += entry.cost || 0;
        result.cost += entry.cost || 0;
        if (entry.unknown) result.unknown = sum.unknown = true;
      }
    }
    return result;
  }
}

module.exports = { Spend, money, today };
