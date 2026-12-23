'use strict';

/**
 * Browser sign-in for remote MCP servers: OAuth 2.1 with PKCE, a loopback
 * redirect, and automatic client registration. Tokens go to the credential
 * store of the operating system and are sent only to the server they are for.
 */
const crypto = require('crypto');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const store = require('../ai/credential-store');

const LOGIN_MS = 5 * 60 * 1000;
const memory = new Map();

const accountFor = (serverUrl) => `mcp:${crypto.createHash('sha256').update(serverUrl).digest('hex').slice(0, 32)}`;
const loopback = (host) => /^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(host);

/** Passwords and codes must never travel unencrypted, except to this computer. */
function safeUrl(value, what) {
  let url;
  try {
    url = new URL(String(value));
  } catch (_) {
    throw new Error(`the server gave no valid ${what}`);
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url.hostname))) throw new Error(`the ${what} is not an https address`);
  return url;
}

function loadTokens(serverUrl) {
  if (memory.has(serverUrl)) return memory.get(serverUrl);
  let tokens = null;
  try {
    tokens = JSON.parse(store.getSecret(accountFor(serverUrl)) || 'null');
  } catch (_) { /* no credential store, or nothing saved */ }
  memory.set(serverUrl, tokens);
  return tokens;
}

function saveTokens(serverUrl, tokens) {
  memory.set(serverUrl, tokens);
  try {
    store.setSecret(accountFor(serverUrl), JSON.stringify(tokens));
    return true;
  } catch (_) {
    return false; // Kept for this session only.
  }
}

function forgetTokens(serverUrl) {
  const had = Boolean(loadTokens(serverUrl));
  memory.set(serverUrl, null);
  try {
    store.removeSecret(accountFor(serverUrl));
  } catch (_) { /* nothing saved */ }
  return had;
}

async function getJson(url, signal) {
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.any([AbortSignal.timeout(15000)].concat(signal || [])) });
  if (!response.ok) return null;
  return response.json().catch(() => null);
}

/** /.well-known/<name> with the path behind it, then without. */
function wellKnown(url, name) {
  const suffix = url.pathname.replace(/\/+$/, '');
  return [...new Set([`${url.origin}/.well-known/${name}${suffix}`, `${url.origin}/.well-known/${name}`])];
}

async function firstJson(urls, accept, signal) {
  for (const url of urls) {
    const data = await getJson(url, signal).catch((err) => {
      if (signal && signal.aborted) throw err;
      return null;
    });
    if (data && accept(data)) return data;
  }
  return null;
}

async function discover(serverUrl, challenge, signal) {
  const server = safeUrl(serverUrl, 'server address');
  const hinted = /resource_metadata="([^"]+)"/i.exec(challenge || '');
  const places = wellKnown(server, 'oauth-protected-resource');
  if (hinted) places.unshift(safeUrl(hinted[1], 'resource metadata address').href);
  const resource = await firstJson(places, (data) => Array.isArray(data.authorization_servers) && data.authorization_servers.length, signal);
  // Metadata for another server would send its tokens here.
  if (resource && resource.resource && new URL(resource.resource).origin !== server.origin) throw new Error('the sign-in information belongs to another server');
  const issuer = resource ? safeUrl(resource.authorization_servers[0], 'sign-in server address') : new URL(server.origin);
  const suffix = issuer.pathname.replace(/\/+$/, '');
  const metadata = await firstJson(
    [...wellKnown(issuer, 'oauth-authorization-server'), ...wellKnown(issuer, 'openid-configuration'), `${issuer.origin}${suffix}/.well-known/openid-configuration`],
    (data) => data.authorization_endpoint && data.token_endpoint, signal
  );
  if (!metadata) throw new Error('this server does not offer a browser sign-in that Fynext understands');
  if (metadata.issuer && String(metadata.issuer).replace(/\/+$/, '') !== issuer.href.replace(/\/+$/, '')) throw new Error('the sign-in server gave a different name for itself');
  if (Array.isArray(metadata.code_challenge_methods_supported) && !metadata.code_challenge_methods_supported.includes('S256')) throw new Error('the sign-in server does not support PKCE');
  const scopeHint = /scope="([^"]+)"/i.exec(challenge || '');
  return {
    issuer: metadata.issuer || '',
    authorize: safeUrl(metadata.authorization_endpoint, 'sign-in address').href,
    token: safeUrl(metadata.token_endpoint, 'token address').href,
    register: metadata.registration_endpoint ? safeUrl(metadata.registration_endpoint, 'registration address').href : '',
    scope: scopeHint ? scopeHint[1] : resource && Array.isArray(resource.scopes_supported) ? resource.scopes_supported.join(' ') : '',
    resource: resource && resource.resource ? resource.resource : server.href
  };
}

async function postForm(url, values, signal) {
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(values), redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(30000)].concat(signal || []))
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    const error = new Error(`the sign-in server refused: ${String(data.error_description || data.error || `HTTP ${response.status}`).slice(0, 200)}`);
    error.refused = response.status >= 400 && response.status < 500;
    throw error;
  }
  return data;
}

function openBrowser(url) {
  const target = safeUrl(url, 'sign-in address').href;
  const [file, args] = process.platform === 'win32'
    ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', target]]
    : process.platform === 'darwin' ? ['/usr/bin/open', [target]] : ['xdg-open', [target]];
  const child = spawn(file, args, { stdio: 'ignore', detached: true, windowsHide: true });
  child.on('error', () => {});
  child.unref();
}

const PAGE = (title, text) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;background:#1c1c1c;color:#ddd;display:grid;place-items:center;height:90vh"><div><h1 style="color:#ffaf5f">${title}</h1><p>${text}</p></div>`;

/** Wait for the browser to come back with a code. */
function waitForCode(state, issuer) {
  let finish;
  const result = new Promise((resolve, reject) => { finish = { resolve, reject }; });
  result.catch(() => {});
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const reply = (code, title, text) => {
      response.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
      response.end(PAGE(title, text));
    };
    if (request.method !== 'GET' || url.pathname !== '/callback') return reply(404, 'Fynext', 'Nothing here.');
    const given = Buffer.from(url.searchParams.get('state') || '');
    const wanted = Buffer.from(state);
    if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) return reply(400, 'Fynext', 'This sign-in was not started here.');
    const sender = url.searchParams.get('iss');
    if (sender && issuer && sender !== issuer) {
      finish.reject(new Error('the answer came from another sign-in server'));
      return reply(400, 'Sign-in failed', 'Return to Fynext.');
    }
    const code = url.searchParams.get('code');
    if (!code) {
      finish.reject(new Error(`sign-in was not completed (${String(url.searchParams.get('error') || 'no code').slice(0, 80)})`));
      return reply(200, 'Sign-in failed', 'Return to Fynext.');
    }
    finish.resolve(code);
    return reply(200, 'Signed in', 'You can close this tab and return to Fynext.');
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ redirect: `http://127.0.0.1:${server.address().port}/callback`, result, fail: finish.reject, close: () => server.close() }));
  });
}

async function login(server, { challenge, signal, onUrl, open = openBrowser } = {}) {
  const info = await discover(server.url, challenge, signal);
  const state = crypto.randomBytes(24).toString('base64url');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const waiting = await waitForCode(state, info.issuer);
  const timer = setTimeout(() => waiting.fail(new Error('nobody signed in within five minutes')), LOGIN_MS);
  const onAbort = () => waiting.fail(new Error('Request was cancelled.'));
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  try {
    let client = server.clientId ? { client_id: server.clientId } : null;
    if (!client) {
      if (!info.register) throw new Error(`this server needs a client id; add "clientId" to "${server.name}" in your settings`);
      const response = await fetch(info.register, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, redirect: 'error',
        signal: AbortSignal.any([AbortSignal.timeout(30000)].concat(signal || [])),
        body: JSON.stringify({
          client_name: 'Fynext', redirect_uris: [waiting.redirect], grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'], token_endpoint_auth_method: 'none', ...(info.scope ? { scope: info.scope } : {})
        })
      });
      client = await response.json().catch(() => ({}));
      if (!response.ok || !client.client_id) throw new Error(`the sign-in server did not register Fynext (HTTP ${response.status})`);
    }
    const url = new URL(info.authorize);
    for (const [key, value] of Object.entries({
      response_type: 'code', client_id: client.client_id, redirect_uri: waiting.redirect, state, resource: info.resource,
      code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...(info.scope ? { scope: info.scope } : {})
    })) url.searchParams.set(key, value);
    if (onUrl) onUrl(url.href);
    open(url.href);
    const code = await waiting.result;
    const secret = client.client_secret ? { client_secret: client.client_secret } : {};
    const answer = await postForm(info.token, {
      grant_type: 'authorization_code', code, redirect_uri: waiting.redirect, client_id: client.client_id, code_verifier: verifier, resource: info.resource, ...secret
    }, signal);
    const kept = saveTokens(server.url, tokenRecord(answer, { token: info.token, clientId: client.client_id, clientSecret: client.client_secret, resource: info.resource }));
    return { kept };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
    waiting.close();
  }
}

function tokenRecord(answer, rest) {
  return { ...rest, access: answer.access_token, refresh: answer.refresh_token || rest.refresh || '', expires: Number(answer.expires_in) > 0 ? Date.now() + Number(answer.expires_in) * 1000 : 0 };
}

const refreshing = new Map();

/** A usable access token, renewed when it is about to end, or '' when there is none. */
async function accessToken(serverUrl, renew = false) {
  const tokens = loadTokens(serverUrl);
  if (!tokens) return '';
  if (!renew && (!tokens.expires || tokens.expires - Date.now() > 60000)) return tokens.access;
  if (!tokens.refresh) return renew ? '' : tokens.access;
  if (!refreshing.has(serverUrl)) {
    refreshing.set(serverUrl, postForm(tokens.token, {
      grant_type: 'refresh_token', refresh_token: tokens.refresh, client_id: tokens.clientId, resource: tokens.resource,
      ...(tokens.clientSecret ? { client_secret: tokens.clientSecret } : {})
    }).then((answer) => {
      const next = tokenRecord(answer, { token: tokens.token, clientId: tokens.clientId, clientSecret: tokens.clientSecret, resource: tokens.resource, refresh: tokens.refresh });
      saveTokens(serverUrl, next);
      return next.access;
    }).catch((err) => {
      if (err.refused) forgetTokens(serverUrl);
      return '';
    }).finally(() => refreshing.delete(serverUrl)));
  }
  return refreshing.get(serverUrl);
}

module.exports = { openBrowser, login, accessToken, forgetTokens, loadTokens, discover };
