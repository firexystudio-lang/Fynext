'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const browser = require('../../src/tools/browser');
const tools = require('../../src/tools');

function project(t, files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fynext-page-')));
  t.after(() => {
    browser.closePreview();
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

const get = (url, host) => new Promise((resolve, reject) => {
  http.get(url, { headers: host ? { Host: host } : {} }, (response) => {
    let text = '';
    response.on('data', (chunk) => { text += chunk; }).on('end', () => resolve([response.statusCode, text]));
  }).on('error', reject);
});

test('the preview address serves project files only, and only to this address', async (t) => {
  const root = project(t, { 'site/index.html': 'merhaba', '.env': 'GIZLI=1', 'site/.git/config': 'x' });
  const { url } = await browser.resolvePage(path.join(root, 'site'), 'index.html');
  const base = new URL(url).origin;
  assert.deepEqual(await get(url), [200, 'merhaba']);
  assert.deepEqual(await get(`${base}/`), [200, 'merhaba']);
  assert.equal((await get(`${base}/.git/config`))[0], 404);
  assert.equal((await get(`${base}/%2e%2e/.env`))[0], 404);
  assert.equal((await get(`${base}/..%5c.env`))[0], 404);
  assert.equal((await get(url, 'kotu.example'))[0], 403);
});

test('only project pages and local addresses can be viewed, after approval', async (t) => {
  const root = project(t, { 'a.html': '<p>a', 'a.txt': 'x' });
  assert.equal((await browser.resolvePage(root, 'localhost:5173/a')).url, 'http://localhost:5173/a');
  for (const target of ['https://example.com', 'http://localhost.example.com', 'a.txt', 'yok.html']) await assert.rejects(browser.resolvePage(root, target));
  const asked = [];
  tools.setConfirm(async (_text, request) => { asked.push(request.kind); return false; });
  t.after(() => tools.setConfirm(async () => false));
  assert.match(await tools.run({ workspace: root, permissionMode: 'edits' }, 'page_view', { target: 'a.html' }, 'build'), /declined/);
  assert.deepEqual(asked, ['browser']);
});

test('sees errors, overflow, and missing pictures, and returns screenshots', { skip: !process.env.FYNEXT_TEST_BROWSER && 'set FYNEXT_TEST_BROWSER=1 to use the installed browser' }, async (t) => {
  const root = project(t, {
    'kotu.html': '<title>Kötü</title><meta name=viewport content="width=device-width"><div class="genis" style="width:900px;height:3000px;background:#fa0">x</div><img src="yok.png"><script>alert(1);console.error("bozuldu");yokBu()</script>',
    'iyi.html': '<title>İyi</title><meta name=viewport content="width=device-width"><button id=b onclick="document.body.style.background=\'red\'">bas</button><script type="module" src="m.js"></script>', 'm.js': 'document.title += " modül"'
  });
  const bad = await browser.viewPage({ url: (await browser.resolvePage(root, 'kotu.html')).url, sizes: ['desktop', 'mobile'], fullPage: true });
  const text = bad.problems.join('\n');
  for (const wanted of [/yokBu/, /bozuldu/, /404.*yok\.png/, /mobile: content is \d+px wider.*div\.genis/]) assert.match(text, wanted);
  assert.doesNotMatch(text, /desktop: content/);
  assert.equal(bad.shots.length, 2);
  assert.ok(bad.shots[0].height >= 3000);
  const good = await browser.viewPage({ url: (await browser.resolvePage(root, 'iyi.html')).url, click: '#b' });
  assert.deepEqual([good.title, good.problems], ['İyi modül', []]);
  assert.equal(Buffer.from(good.shots[0].data, 'base64').readUInt32BE(16), 1280);
  await assert.rejects(browser.viewPage({ url: 'http://127.0.0.1:9/' }), /did not open/);
});
