'use strict';

/**
 * C çekirdeği (cametist-core) ile köprü.
 *
 * Hash doğrulama ve zip açma işleri C tarafında yapılır; böylece binlerce
 * dosya doğrulanırken Node'un tek iş parçacığı yük altında kalmaz.
 * Derlenmiş ikili yoksa güvenli JavaScript yedeğine düşer.
 */
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');

const EXE = process.platform === 'win32' ? 'cametist-core.exe' : 'cametist-core';

let cachedPath;
let cachedOk;
let infoCache = null;

function candidates() {
  const list = [];
  const root = path.join(__dirname, '..', '..');
  list.push(path.join(root, 'native', 'bin', EXE));
  if (process.resourcesPath) list.push(path.join(process.resourcesPath, 'native', EXE));
  list.push(path.join(path.dirname(process.execPath || ''), 'native', EXE));
  list.push(path.join(process.cwd(), 'native', 'bin', EXE));
  return [...new Set(list)];
}

function binaryPath() {
  if (cachedPath !== undefined) return cachedPath;
  for (const p of candidates()) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        cachedPath = p;
        return p;
      }
    } catch {}
  }
  cachedPath = null;
  return null;
}

function available() {
  if (cachedOk !== undefined) return cachedOk;
  cachedOk = !!binaryPath();
  if (cachedOk) {
    try {
      fs.chmodSync(binaryPath(), 0o755);
    } catch {}
  }
  return cachedOk;
}

function run(args, { input = '', timeout = 0 } = {}) {
  const bin = binaryPath();
  if (!bin) return Promise.reject(new Error('cametist-core bulunamadı'));
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    let settled = false;
    const timer =
      timeout > 0
        ? setTimeout(() => {
            if (!settled) {
              child.kill('SIGKILL');
              reject(new Error('cametist-core zaman aşımı'));
            }
          }, timeout)
        : null;

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      out += d;
      if (out.length > 64 * 1024 * 1024) {
        child.kill('SIGKILL');
        reject(new Error('cametist-core çıktısı çok büyük'));
      }
    });
    child.stderr.on('data', (d) => {
      err += d;
    });
    child.on('error', (e) => {
      if (timer) clearTimeout(timer);
      settled = true;
      reject(e);
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve({ code, stdout: out, stderr: err });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

function parseLines(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      rows.push(JSON.parse(t));
    } catch {}
  }
  return rows;
}

async function info() {
  if (infoCache) return infoCache;
  if (!available()) {
    const os = require('os');
    infoCache = {
      version: 'js',
      os: process.platform,
      arch: process.arch,
      cores: os.cpus().length,
      memoryMB: Math.floor(os.totalmem() / 1048576),
      cpu: os.cpus()[0]?.model || 'Bilinmiyor',
      native: false,
    };
    return infoCache;
  }
  try {
    const r = await run(['info'], { timeout: 10000 });
    infoCache = { ...JSON.parse(r.stdout.trim()), native: true };
  } catch {
    infoCache = { cores: require('os').cpus().length, memoryMB: 4096, native: false };
  }
  return infoCache;
}

/** Mutlak yolları hashler. Dönüş: [{index, size, hash} | {index, error}] */
async function hashFiles(files, algo = 'sha1') {
  if (!files.length) return [];
  if (!available()) {
    const results = [];
    for (let index = 0; index < files.length; index++) {
      try {
        const st = fs.statSync(files[index]);
        results.push({ index, size: st.size, hash: await hashFile(files[index], algo) });
      } catch {
        results.push({ index, error: 'open' });
      }
    }
    return results;
  }
  const results = [];
  const chunkSize = 2000;
  for (let offset = 0; offset < files.length; offset += chunkSize) {
    const chunk = files.slice(offset, offset + chunkSize);
    const input = chunk.join('\n') + '\n';
    const r = await run(['hashlist', algo], { input, timeout: 0 });
    for (const row of parseLines(r.stdout)) {
      results.push({
        index: offset + row.i,
        size: row.s,
        hash: row.h,
        error: row.e,
      });
    }
  }
  return results;
}

/**
 * Dosyaları boyut + SHA-1 ile doğrular.
 * entries: [{ path (mutlak), rel (köke göreli), size, sha1 }]
 * Dönüş: Map<index, {code, actualSize, actualHash}>
 *   code 0 = sağlam, 1 = yok, 2 = boyut, 3 = hash, 4 = okunamadı
 */
async function hashFile(file, algo) {
  const hash = crypto.createHash(algo);
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return hash.digest('hex');
}

async function verify(root, entries, algo = 'sha1') {
  const bad = new Map();
  if (!entries.length) return bad;
  if (!available()) {
    for (let index = 0; index < entries.length; index++) {
      const e = entries[index];
      try {
        const st = fs.statSync(e.path);
        if (e.size && st.size !== e.size) {
          bad.set(index, { code: 2, actualSize: st.size });
          continue;
        }
        const hash = await hashFile(e.path, algo);
        if (e.sha1 && hash !== e.sha1.toLowerCase()) bad.set(index, { code: 3, actualHash: hash });
      } catch {
        bad.set(index, { code: 1 });
      }
    }
    return bad;
  }
  const chunkSize = 4000;
  for (let offset = 0; offset < entries.length; offset += chunkSize) {
    const chunk = entries.slice(offset, offset + chunkSize);
    const lines = chunk
      .map((e, i) => `${i}\t${e.rel}\t${e.size || 0}\t${e.sha1 || ''}`)
      .join('\n');
    const r = await run(['verify', root, algo], { input: lines + '\n', timeout: 0 });
    for (const row of parseLines(r.stdout)) {
      if (row.r !== 0) {
        bad.set(offset + row.i, { code: row.r, actualSize: row.s, actualHash: row.h });
      }
    }
  }
  return bad;
}

async function unzip(zipPath, dest, { junk = false, excludes = [] } = {}) {
  if (!available()) return unzipFallback(zipPath, dest, { junk });
  const args = ['unzip', zipPath, dest];
  if (junk) args.push('--junk');
  for (const pattern of excludes) args.push(`--exclude=${pattern}`);
  const r = await run(args, { timeout: 0 });
  let parsed = null;
  try {
    parsed = JSON.parse(r.stdout.trim().split('\n').pop());
  } catch {}
  if (!parsed || !parsed.ok) {
    throw new Error(parsed?.error || r.stderr || 'Zip açılamadı');
  }
  if (parsed.errors) throw new Error(`Zip açılırken ${parsed.errors} dosya hatalı`);
  return parsed;
}

function unzipFallback(zipPath, dest, { junk }) {
  fs.mkdirSync(dest, { recursive: true });
  if (process.platform === 'win32') {
    const ps = `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`;
    const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`Zip açılamadı: ${r.stderr}`);
    return { ok: 1, files: -1 };
  }
  const args = ['-o', '-q', zipPath, '-d', dest];
  if (junk) args.unshift('-j');
  const r = spawnSync('unzip', args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`Zip açılamadı: ${r.stderr}`);
  return { ok: 1, files: -1 };
}

function unzipList(zipPath) {
  return run(['unzip-list', zipPath], { timeout: 30000 }).then((r) =>
    JSON.parse(r.stdout.trim())
  );
}

module.exports = {
  available,
  binaryPath,
  info,
  hashFiles,
  verify,
  unzip,
  unzipList,
  run,
};
