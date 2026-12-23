'use strict';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function decodeEntities(s) {
  return String(s)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&apos;/g, "'")
    .replace(/&hellip;/g, '…')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&rsquo;/g, '\u2019')
    .replace(/&lsquo;/g, '\u2018')
    .replace(/&ldquo;/g, '\u201c')
    .replace(/&rdquo;/g, '\u201d')
    .replace(/&#(\d+);/g, (m, n) => {
      try { return String.fromCodePoint(Number(n)); } catch (_) { return m; }
    })
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => {
      try { return String.fromCodePoint(parseInt(n, 16)); } catch (_) { return m; }
    });
}

function stripTags(s) {
  return decodeEntities(String(s).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function htmlToText(html) {
  return decodeEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|blockquote|pre)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractDdgUrl(href) {
  try {
    let h = href;
    if (h.startsWith('//')) h = 'https:' + h;
    const u = new URL(h);
    if (u.hostname.endsWith('duckduckgo.com') && u.searchParams.get('uddg')) {
      return u.searchParams.get('uddg');
    }
    return h;
  } catch (_) {
    return href;
  }
}

function timeoutSignal(sec, abortSignal) {
  const s = Number(sec) > 0 ? Number(sec) : 30;
  const timeout = AbortSignal.timeout(s * 1000);
  return abortSignal ? AbortSignal.any([timeout, abortSignal]) : timeout;
}

const HEADERS = {
  'User-Agent': UA,
  'Accept-Language': 'tr,en;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8'
};

function getAttribute(attributes, name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = attributes.match(new RegExp(`(?:^|\\s)${escapedName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match ? decodeEntities(match[1] == null ? (match[2] == null ? match[3] : match[2]) : match[1]) : '';
}

function hasClass(attributes, className) {
  return getAttribute(attributes, 'class').split(/\s+/).includes(className);
}

function parseDdgHtml(html, max) {
  const titles = [];
  const titleRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = titleRe.exec(html)) !== null) {
    if (!hasClass(match[1], 'result__a')) continue;
    const href = getAttribute(match[1], 'href');
    const title = stripTags(match[2]);
    if (href && title) titles.push({ url: extractDdgUrl(href), title });
  }

  const snippets = [];
  const snippetRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  while ((match = snippetRe.exec(html)) !== null) {
    if (hasClass(match[1], 'result__snippet')) snippets.push(stripTags(match[2]));
  }

  return titles
    .map((result, index) => ({
      title: result.title,
      url: result.url,
      snippet: snippets[index] || ''
    }))
    .filter((result) => /^https?:/i.test(result.url))
    .slice(0, max);
}

async function ddgSearch(query, max, timeoutSec, abortSignal) {
  const url = 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query);
  let primaryError;
  try {
    const res = await fetch(url, { headers: HEADERS, signal: timeoutSignal(timeoutSec, abortSignal) });
    if (!res.ok) throw new Error('DuckDuckGo HTTP ' + res.status);
    const results = parseDdgHtml(await res.text(), max);
    if (results.length) return results;
  } catch (err) {
    primaryError = err;
  }
  try {
    return await ddgLite(query, max, timeoutSec, abortSignal);
  } catch (err) {
    if (primaryError) {
      throw new Error(`DuckDuckGo search failed (HTML: ${primaryError.message}; Lite: ${err.message})`);
    }
    throw err;
  }
}

async function ddgLite(query, max, timeoutSec, abortSignal) {
  const url = 'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(query);
  const res = await fetch(url, { headers: HEADERS, signal: timeoutSignal(timeoutSec, abortSignal) });
  if (!res.ok) throw new Error('DuckDuckGo Lite HTTP ' + res.status);
  const html = await res.text();
  const out = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null && out.length < max) {
    if (!hasClass(m[1], 'result-link')) continue;
    const href = getAttribute(m[1], 'href');
    if (href) out.push({ title: stripTags(m[2]), url: extractDdgUrl(href), snippet: '' });
  }
  return out.filter((result) => /^https?:/i.test(result.url));
}

async function searxngSearch(query, max, timeoutSec, base, abortSignal) {
  if (!base) throw new Error('SearXNG requires searxngUrl.');
  const url = base.replace(/\/$/, '') + '/search?format=json&q=' + encodeURIComponent(query);
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: timeoutSignal(timeoutSec, abortSignal) });
  if (!res.ok) throw new Error('SearXNG HTTP ' + res.status);
  const data = await res.json();
  return (data.results || []).slice(0, max).map((r) => ({
    title: r.title || '',
    url: r.url || '',
    snippet: r.content || ''
  }));
}

async function webSearch(cfg, query, max, timeoutSec) {
  const provider = (cfg.searchProvider || 'duckduckgo').toLowerCase();
  if (provider === 'searxng') return searxngSearch(query, max, timeoutSec, cfg.searxngUrl, cfg.abortSignal);
  return ddgSearch(query, max, timeoutSec, cfg.abortSignal);
}

function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || /\.(?:localhost|local|internal|lan|home)$/.test(host)) return true;
  if (/^(?:::1?|f[cd][0-9a-f]{2}:.*|fe[89ab][0-9a-f]:.*)$/.test(host)) return true;
  const mapped = /^::ffff:(.+)$/.exec(host);
  if (mapped) return true;
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return !host.includes('.') && !host.includes(':');
  }
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

async function webFetch(cfg, url, maxChars, timeoutSec, approvePrivate) {
  let target = url;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(target) || /^[\w.-]+:\d+(?:\/|$)/.test(target)) target = 'https://' + target;
  const signal = timeoutSignal(timeoutSec, cfg.abortSignal);
  let approved = false;
  let res;
  for (let hop = 0; ; hop += 1) {
    const parsed = new URL(target);
    if (!/^https?:$/.test(parsed.protocol)) throw new Error('Only http and https addresses can be fetched.');
    // Checked on every redirect: a public page must not lead to a local service.
    if (!approved && isPrivateHost(parsed.hostname)) {
      if (typeof approvePrivate !== 'function') throw new Error('Local network addresses need approval.');
      await approvePrivate(parsed.href);
      approved = true;
    }
    res = await fetch(parsed.href, {
      redirect: 'manual',
      headers: { 'User-Agent': UA, 'Accept-Language': 'tr,en;q=0.8' },
      signal
    });
    const location = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (!location) break;
    if (hop >= 5) throw new Error('Too many redirects.');
    target = new URL(location, parsed.href).href;
  }
  if (!res.ok) throw new Error(`Could not fetch web page: HTTP ${res.status} (${res.url || target})`);
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const raw = await res.text();
  let text = ct.includes('html') || raw.trimStart().startsWith('<') ? htmlToText(raw) : raw;
  const limit = maxChars > 0 ? maxChars : cfg.maxOutputChars;
  let truncated = false;
  if (text.length > limit) {
    text = text.slice(0, limit);
    truncated = true;
  }
  return { finalUrl: res.url || target, status: res.status, contentType: ct, text, truncated };
}

module.exports = { htmlToText, stripTags, decodeEntities, webSearch, webFetch, isPrivateHost };
