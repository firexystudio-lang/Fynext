'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Spend, money } = require('../../src/ai/spend');

const LIST = { data: [
  { id: 'anthropic/claude-opus-5.6', pricing: { prompt: '0.000004', completion: '0.00002' } },
  { id: 'openai/gpt-x', pricing: { prompt: '0.000001', completion: '0.000002', overrides: [{ min_prompt_tokens: 1000, prompt: '0.000003', completion: '0.000004' }] } },
  { id: 'bozuk', pricing: { prompt: '-1', completion: '-1' } }
] };

function setup(t, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'fynext-spend-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  let calls = 0;
  const make = () => new Spend(directory, { fetch: async () => { calls += 1; return { json: async () => LIST }; }, ...options });
  return { make, calls: () => calls, directory };
}

test('estimates costs from public prices and adds up the day over several windows', async (t) => {
  const { make, calls } = setup(t);
  const [one, two] = [make(), make()];
  await one.load();
  await two.load();
  assert.equal(calls(), 1);
  one.record('anthropic', 'claude-opus-5-6', { promptTokens: 1000, outputTokens: 500 });
  two.record('openai', 'gpt-x-2026-01-02', { promptTokens: 2000, outputTokens: 1000 });
  two.record('claude-code', 'opus', { promptTokens: 5000, outputTokens: 1 });
  const total = one.total(1);
  assert.equal(total.cost.toFixed(6), (0.014 + 0.01).toFixed(6));
  assert.equal(total.unknown, false);
  assert.equal(total.providers['claude-code'].input, 5000);
  two.record('groq', 'openai/gpt-x', { promptTokens: 10, outputTokens: 10 });
  assert.equal(one.total(1).unknown, true);
});

test('own prices win, and being offline does not stop the work', async (t) => {
  const { make } = setup(t, { prices: { 'kendi-model': { input: 1, output: 2 } }, fetch: async () => { throw new Error('offline'); } });
  const spend = make();
  await spend.load();
  spend.record('mistral', 'kendi-model', { promptTokens: 1e6, outputTokens: 1e6 });
  assert.equal(money(spend.total(1).cost), '$3.00');
  assert.equal(spend.priceOf('openai', 'gpt-x'), null);
  assert.equal(money(0.001), '<$0.01');
});
