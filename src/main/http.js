'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const zlib = require('zlib');
const { URL } = require('url');
const { createHash } = require('crypto');

const USER_AGENT = 'Cametist/1.0.0 (Electron launcher)';
const agents = {
  https: new https.Agent({ keepAlive: true, maxSockets: 32 }),
  http: new http.Agent({ keepAlive: true, maxSockets: 16 }),
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function request(rawUrl, opts = {}) {
  const {
    method = 'GET',
    headers = {},
    body = null,
    timeout = 45000,
    signal = null,
    redirects = 8,
  } = opts;

  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(rawUrl);
    } catch (e) {
      return reject(new Error(`Geçersiz adres: ${rawUrl}`));
    }
    const mod = url.protocol === 'http:' ? http : https;
    const req = mod.request(
      url,
      {
        method,
        agent: url.protocol === 'http:' ? agents.http : agents.https,
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Encoding': 'gzip, deflate',
          ...headers,
        },
        timeout,
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          return resolve(request(next, { ...opts, redirects: redirects - 1 }));
        }
        let stream = res;
        const enc = String(res.headers['content-encoding'] || '').toLowerCase();
        if (enc === 'gzip') stream = res.pipe(zlib.createGunzip());
        else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
        else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
        resolve({ status, headers: res.headers, stream, url: url.toString() });
      }
    );
    req.on('timeout', () => req.destroy(new Error('İstek zaman aşımına uğradı')));
    req.on('error', (err) => reject(new Error(`Ağ hatası: ${err.message}`)));
    if (signal) {
      if (signal.aborted) return req.destroy(new Error('İptal edildi'));
      signal.addEventListener('abort', () => req.destroy(new Error('İptal edildi')), { once: true });
    }
    if (body) req.write(body);
    req.end();
  });
}

async function fetchJson(url, opts = {}) {
  const retries = opts.retries == null ? 2 : opts.retries;
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetchJsonOnce(url, opts);
    } catch (e) {
      lastError = e;
      const fatal = /^HTTP 4\d\d/.test(e.message) || /JSON çözümlenemedi/.test(e.message);
      if (fatal || attempt >= retries) break;
      await sleep(500 * (attempt + 1));
    }
  }
  throw lastError;
}

async function fetchJsonOnce(url, opts = {}) {
  const res = await request(url, { ...opts, headers: { Accept: 'application/json', ...(opts.headers || {}) } });
  if (res.status < 200 || res.status >= 300) {
    res.stream.resume();
    throw new Error(`HTTP ${res.status}: ${url}`);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of res.stream) {
    size += chunk.length;
    if (size > 64 * 1024 * 1024) throw new Error('Yanıt çok büyük');
    chunks.push(chunk);
  }
  let text = Buffer.concat(chunks).toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`JSON çözümlenemedi: ${url}`);
  }
}

async function fetchText(url, opts = {}) {
  const res = await request(url, opts);
  if (res.status < 200 || res.status >= 300) {
    res.stream.resume();
    throw new Error(`HTTP ${res.status}: ${url}`);
  }
  return readBody(res, 64 * 1024 * 1024);
}

async function readBody(res, limit = 8 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.stream) {
    size += chunk.length;
    if (size > limit) throw new Error('Yanıt çok büyük');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function postJson(url, body, headers = {}, opts = {}) {
  const res = await request(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
    ...opts,
  });
  const text = await readBody(res);
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.status < 200 || res.status >= 300) {
    const err = new Error(json?.error_description || json?.Message || json?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.body = json || text;
    throw err;
  }
  return json;
}

async function getJson(url, headers = {}, opts = {}) {
  const res = await request(url, { headers: { Accept: 'application/json', ...headers }, ...opts });
  const text = await readBody(res);
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.status < 200 || res.status >= 300) {
    const err = new Error(json?.error_description || json?.Message || json?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.body = json || text;
    throw err;
  }
  return json;
}

async function downloadOnce(url, dest, opts) {
  const { sha1, size, onChunk, signal, timeout = 60000 } = opts;
  const res = await request(url, { timeout, signal });
  if (res.status < 200 || res.status >= 300) {
    res.stream.resume();
    throw new Error(`HTTP ${res.status}`);
  }
  const tmp = `${dest}.part`;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const hash = createHash('sha1');
  let received = 0;
  const out = fs.createWriteStream(tmp);
  try {
    await new Promise((resolve, reject) => {
      res.stream.on('data', (chunk) => {
        hash.update(chunk);
        received += chunk.length;
        if (onChunk) onChunk(chunk.length);
      });
      res.stream.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      res.stream.pipe(out);
    });
  } catch (e) {
    out.destroy();
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw e;
  }
  if (size && received !== size) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw new Error(`Boyut uyuşmuyor (${received}/${size})`);
  }
  const digest = hash.digest('hex');
  if (sha1 && digest !== sha1.toLowerCase()) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw new Error('SHA-1 doğrulaması başarısız');
  }
  fs.renameSync(tmp, dest);
  return { size: received, sha1: digest };
}

async function downloadFile(url, dest, opts = {}) {
  const retries = opts.retries == null ? 3 : opts.retries;
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await downloadOnce(url, dest, opts);
    } catch (e) {
      lastErr = e;
      if (e.message === 'İptal edildi') break;
      if (attempt < retries) await sleep(400 * (attempt + 1));
    }
  }
  throw new Error(`İndirilemedi (${url}): ${lastErr ? lastErr.message : 'bilinmeyen hata'}`);
}

module.exports = {
  request,
  fetchJson,
  fetchText,
  postJson,
  getJson,
  readBody,
  downloadFile,
  sleep,
  USER_AGENT,
};
