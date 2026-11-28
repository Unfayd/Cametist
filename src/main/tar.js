'use strict';

/**
 * Küçük, bağımlılıksız tar.gz açıcı (Adoptium JRE paketleri için).
 * pax / GNU uzun ad kayıtlarını, sembolik bağlantıları ve izinleri destekler.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function readString(buf, start, len) {
  let end = start;
  const max = start + len;
  while (end < max && buf[end] !== 0) end++;
  return buf.toString('utf8', start, end);
}

function readOctal(buf, start, len) {
  const s = readString(buf, start, len).trim();
  if (!s) return 0;
  const n = parseInt(s, 8);
  return Number.isFinite(n) ? n : 0;
}

function safeJoin(root, name) {
  const clean = String(name).replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = clean.split('/').filter((p) => p && p !== '.');
  if (parts.includes('..')) throw new Error(`Güvensiz arşiv yolu: ${name}`);
  return path.join(root, ...parts);
}

function paxValue(text, key) {
  const prefix = `${key}=`;
  const idx = text.indexOf(prefix);
  if (idx < 0) return null;
  const end = text.indexOf('\n', idx);
  return text.slice(idx + prefix.length, end < 0 ? undefined : end);
}

/**
 * @param {string} tgzPath
 * @param {string} destDir
 */
function extractTarGz(tgzPath, destDir) {
  const raw = zlib.gunzipSync(fs.readFileSync(tgzPath));
  fs.mkdirSync(destDir, { recursive: true });

  let pos = 0;
  let pendingName = null;
  let pendingPax = null;
  let count = 0;

  while (pos + 512 <= raw.length) {
    const header = raw.subarray(pos, pos + 512);
    if (header.every((b) => b === 0)) break;
    pos += 512;

    const type = String.fromCharCode(header[156] || 48);
    const size = readOctal(header, 124, 12);
    const mode = readOctal(header, 100, 8) || 0o644;
    const dataStart = pos;
    const dataEnd = dataStart + size;

    if (type === 'L') {
      pendingName = readString(raw, dataStart, size).replace(/\0+$/, '');
      pos = dataEnd + ((512 - (size % 512)) % 512);
      continue;
    }
    if (type === 'x' || type === 'g') {
      const text = raw.toString('utf8', dataStart, dataEnd);
      if (type === 'x') pendingPax = { path: paxValue(text, 'path'), linkpath: paxValue(text, 'linkpath') };
      pos = dataEnd + ((512 - (size % 512)) % 512);
      continue;
    }

    let name = pendingName || readString(header, 0, 100);
    const prefix = readString(header, 345, 155);
    if (!pendingName && prefix) name = `${prefix}/${name}`;
    if (pendingPax?.path) name = pendingPax.path;
    const linkname = pendingPax?.linkpath || readString(header, 157, 100);
    pendingName = null;
    pendingPax = null;

    if (!name) {
      pos = dataEnd + ((512 - (size % 512)) % 512);
      continue;
    }
    const target = safeJoin(destDir, name);

    try {
      if (type === '5') {
        fs.mkdirSync(target, { recursive: true });
      } else if (type === '2') {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        try {
          fs.unlinkSync(target);
        } catch {}
        fs.symlinkSync(linkname, target);
      } else if (type === '0' || type === '\0' || type === '7') {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, raw.subarray(dataStart, dataEnd));
        if (process.platform !== 'win32') {
          try {
            fs.chmodSync(target, mode & 0o777);
          } catch {}
        }
        count++;
      } else if (type === '1') {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        try {
          if (fs.existsSync(target)) fs.unlinkSync(target);
          fs.linkSync(linkname, target);
        } catch {}
      }
    } catch {
      /* tek dosya hatası tüm kurulumu bozmasın */
    }

    pos = dataEnd + ((512 - (size % 512)) % 512);
  }
  return count;
}

module.exports = { extractTarGz };
