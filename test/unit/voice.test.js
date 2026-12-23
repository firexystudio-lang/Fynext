'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const voice = require('../../src/voice');
const { Screen, stripAnsi } = require('../../src/ui/screen');

test('drops what recognition invents from noise', () => {
  for (const text of ['[Müzik]', '(Konuşma sesleri)', 'Altyazı M.K.', 'İzlediğiniz için teşekkür ederim.', '4', '...', '']) assert.equal(voice.cleanText(text), '', text);
  assert.equal(voice.cleanText('  Testleri   çalıştır. '), 'Testleri çalıştır.');
});

test('understands short commands, also when they are heard a little wrong', () => {
  const expected = { 'Dürdür': 'stop', 'Dur.': 'stop', 'Hayır.': 'no', 'Evet': 'yes', 'Dinle mi kapat.': 'off', 'Dinlemeyi kapat': 'off', 'Durdurma düğmesi ekle': '', 'Dinlemeyi kapatma düğmesi ekle': '', 'Hayır, mavi olsun': '' };
  for (const [text, command] of Object.entries(expected)) assert.equal(voice.spokenCommand(text), command, text);
});

test('a download resumes and is refused when its fingerprint is wrong', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fynext-voice-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = crypto.randomBytes(5000);
  const expected = { size: 5000, sha256: crypto.createHash('sha256').update(data).digest('hex') };
  const target = path.join(root, 'm');
  fs.writeFileSync(`${target}.partial`, data.subarray(0, 2000));
  const ranges = [];
  await voice.download('x', target, expected, { fetchImpl: async (_url, { headers }) => {
    ranges.push(headers.Range);
    return { ok: true, status: 206, body: (async function* body() { yield data.subarray(2000); }()) };
  } });
  assert.deepEqual(ranges, ['bytes=2000-']);
  assert.deepEqual(fs.readFileSync(target), data);
  const controller = new AbortController();
  await assert.rejects(voice.download('x', `${target}2`, { ...expected, sha256: 'yanlis' }, { signal: controller.signal, fetchImpl: async () => {
    setTimeout(() => controller.abort(), 300);
    return { ok: true, status: 200, body: (async function* body() { yield data; }()) };
  } }));
  assert.equal(fs.existsSync(`${target}2`), false);
});

test('passes the microphone to recognition and stops at once', async () => {
  const fixture = path.join(__dirname, '..', 'fixtures', 'fake-voice.js');
  const heard = [];
  const both = new Promise((resolve) => {
    const speech = new voice.Voice({ root: '/', model: voice.MODELS.small, language: 'tr', worker: fixture, recorder: [process.execPath, [fixture, 'mic']], on: (event) => {
      heard.push(event);
      if (heard.filter((entry) => entry.type === 'text').length === 2) resolve(speech);
    } });
    speech.start();
  });
  const speech = await both;
  speech.stop();
  const count = heard.length;
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(heard.length, count);
  assert.equal(heard[0].type, 'listening');
  speech.close();
});

test('F2 reaches the voice handler, and the status line shows the microphone', () => {
  const screen = new Screen({ tty: false, cols: 100, rows: 24, cwd: '/x', model: 'm' });
  screen.stdout = { isTTY: true, columns: 100, rows: 24, write() {}, on() {}, removeListener() {} };
  screen.started = true;
  let pressed = 0;
  screen.voiceHandler(() => { pressed += 1; });
  screen._ingest('\x1bOQ');
  screen._ingest('\x1b[12~');
  assert.equal(pressed, 2);
  screen.setVoice('listening', 0.8);
  assert.match(stripAnsi(screen.renderToString(100, 24)), /● listening [▁-▇]{3}/);
  screen.confirm('x', {});
  assert.equal(screen.answerNo(), true);
  assert.equal(screen.answerNo(), false);
  screen.started = false;
  screen._syncTimer();
});

/** A voice-like sound: a buzz that swells with syllables, over a quiet room. */
function sound(seconds, loud, room = 0.002) {
  const pcm = Buffer.alloc(Math.round(seconds * 16000) * 2);
  for (let i = 0; i < pcm.length / 2; i += 1) {
    const syllable = 0.55 + 0.45 * Math.sin((i / 16000) * 2 * Math.PI * 4);
    pcm.writeInt16LE(Math.round(32767 * (loud * syllable * Math.sin((i / 16000) * 2 * Math.PI * 180) + room * (Math.random() * 2 - 1))), i * 2);
  }
  return pcm;
}

test('only spoken parts are cut out, not silence, clicks, or a steady fan', () => {
  const parts = (pcm) => {
    const found = [];
    const segmenter = new voice.cloud.Segmenter((event) => { if (event.type === 'sound') found.push(event.pcm.length / 32000); });
    for (let i = 0; i < pcm.length; i += 3000) segmenter.write(pcm.subarray(i, i + 3000));
    return found;
  };
  const found = parts(Buffer.concat([sound(1, 0), sound(1.5, 0.2), sound(0.5, 0), sound(1, 0.2), sound(1.5, 0), sound(1, 0.2), sound(1.5, 0)]));
  assert.equal(found.length, 2);
  assert.ok(found[0] > 3 && found[0] < 4.6, String(found[0]));
  assert.deepEqual(parts(Buffer.concat([sound(2, 0), sound(0.05, 0.5), sound(2, 0)])), []);
  assert.deepEqual(parts(sound(8, 0, 0.05)), []);
  assert.equal(parts(Buffer.concat([sound(4, 0, 0.03), sound(2, 0.3, 0.03), sound(2, 0, 0.03)])).length, 1);
  const long = parts(Buffer.concat([sound(1, 0), sound(40, 0.2), sound(2, 0)]));
  assert.ok(long.length === 2 && long.every((seconds) => seconds <= 28.1));
});

function listen(service, answers) {
  const requests = [];
  const events = [];
  const worker = new voice.cloud.CloudWorker({ service, key: 'k-1', language: 'tr', retryMs: 1, on: (event) => events.push(event), fetchImpl: async (url, init) => {
    requests.push({ url, ...init });
    const [status, body] = answers[Math.min(requests.length, answers.length) - 1];
    return new Response(JSON.stringify(body), { status });
  } });
  worker.stdin.write(Buffer.concat([sound(1, 0), sound(1, 0.2), sound(1.2, 0)]));
  return { worker, requests, events, done: () => worker.queue };
}

test('each service gets the sound in its own form', async () => {
  for (const [service, url, model, field] of [['openai', 'https://api.openai.com/v1/audio/transcriptions', 'gpt-transcribe', 'languages[]'], ['groq', 'https://api.groq.com/openai/v1/audio/transcriptions', 'whisper-large-v3-turbo', 'language']]) {
    const run = listen(service, [[200, { text: 'Testleri çalıştır.' }]]);
    await run.done();
    const [request] = run.requests;
    assert.equal(request.url, url);
    assert.equal(request.headers.Authorization, 'Bearer k-1');
    assert.equal(request.body.get('model'), model);
    assert.equal(request.body.get(field), 'tr');
    const file = Buffer.from(await request.body.get('file').arrayBuffer());
    assert.equal(file.toString('latin1', 0, 4), 'RIFF');
    assert.equal(file.readUInt32LE(40), file.length - 44);
    assert.equal(run.events.find((event) => event.type === 'text').text, 'Testleri çalıştır.');
  }
  const run = listen('gemini', [[200, { candidates: [{ content: { parts: [{ text: 'x', thought: true }, { text: 'Merhaba.' }] } }] }]]);
  await run.done();
  assert.match(run.requests[0].url, /gemini-3\.5-transcribe:generateContent$/);
  assert.equal(run.requests[0].headers['x-goog-api-key'], 'k-1');
  assert.deepEqual(JSON.parse(run.requests[0].body).generationConfig.audioTranscriptionConfig.languageCodes, ['tr-TR']);
  assert.equal(run.events.at(-1).text, 'Merhaba.');
});

test('Gemini falls back to its general model, but not when the key is wrong', async () => {
  const run = listen('gemini', [[404, { error: { message: 'model not found' } }], [200, { candidates: [{ content: { parts: [{ text: 'Selam.' }] } }] }]]);
  await run.done();
  assert.match(run.requests[1].url, /gemini-flash-latest:/);
  assert.equal(run.events.at(-1).text, 'Selam.');
  const wrong = listen('gemini', [[400, { error: { message: 'API key not valid.' } }]]);
  await wrong.done();
  assert.equal(wrong.requests.length, 1);
  assert.match(wrong.events.at(-1).message, /refused the key.*\/apikey gemini/);
});

test('a busy service is tried once more; turning the microphone off drops the rest', async () => {
  const run = listen('groq', [[503, {}], [200, { text: 'Tamamdır işte.' }]]);
  await run.done();
  assert.equal(run.requests.length, 2);
  assert.equal(run.events.at(-1).text, 'Tamamdır işte.');
  const off = listen('groq', [[200, { text: 'geç kaldı' }]]);
  const pending = off.done();
  off.worker.cancel();
  await pending;
  assert.equal(off.requests.length, 0);
  assert.equal(off.events.some((event) => event.type === 'text'), false);
});

test('the generic key is never sent to a speech service', (t) => {
  const saved = { ...process.env };
  t.after(() => { process.env = saved; });
  delete process.env.GROQ_API_KEY;
  process.env.FYNEXT_API_KEY = 'secret-of-another-company';
  t.mock.method(require('../../src/ai/credential-store'), 'getApiKey', (id) => (id === 'groq' ? 'own' : null));
  assert.equal(voice.cloud.keyFor('groq'), 'own');
  assert.equal(voice.cloud.keyFor('openai'), process.env.OPENAI_API_KEY || '');
});
