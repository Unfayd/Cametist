#!/usr/bin/env node
/**
 * Cametist native core derleyicisi.
 *
 * Sırasıyla CC / ZIG / gcc / clang / cc arar. Derleme başarısız olursa
 * kurulumu bozmaz (uygulama JavaScript yedeğine düşer), sadece uyarır.
 */
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const NATIVE = path.join(ROOT, 'native');
const OUTDIR = path.join(NATIVE, 'bin');
const EXE = process.platform === 'win32' ? 'cametist-core.exe' : 'cametist-core';
const OUT = path.join(OUTDIR, EXE);

const SOURCES = [
  'cam_common.c',
  'cam_sha1.c',
  'cam_sha256.c',
  'cam_crc32.c',
  'cam_inflate.c',
  'cam_zip.c',
  'main.c',
].map((f) => path.join(NATIVE, f));

const CFLAGS = ['-O2', '-std=c11', '-Wall', '-Wextra', '-fno-strict-aliasing'];
const LDFLAGS = process.platform === 'win32' ? [] : ['-s'];

function which(cmd) {
  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], {
    encoding: 'utf8',
  });
  if (probe.status === 0 && probe.stdout.trim()) return probe.stdout.trim().split(/\r?\n/)[0];
  return null;
}

function zigTarget() {
  const arch = process.arch;
  const plat = process.platform;
  const map = {
    'linux-x64': 'x86_64-linux-musl',
    'linux-arm64': 'aarch64-linux-musl',
    'linux-ia32': 'x86-linux-musl',
    'linux-arm': 'arm-linux-musleabihf',
    'win32-x64': 'x86_64-windows-gnu',
    'win32-arm64': 'aarch64-windows-gnu',
    'win32-ia32': 'x86-windows-gnu',
    'darwin-x64': 'x86_64-macos',
    'darwin-arm64': 'aarch64-macos',
  };
  return map[`${plat}-${arch}`] || null;
}

function compilers() {
  const list = [];
  const cc = process.env.CC;
  if (cc) list.push({ name: cc, args: [], label: `CC=${cc}` });
  const zig = process.env.ZIG || which('zig');
  if (zig) {
    const target = zigTarget();
    list.push({
      name: zig,
      args: ['cc', ...(target ? ['-target', target] : []), ...CFLAGS],
      label: `zig cc (${target || 'native'})`,
    });
  }
  for (const ccName of ['cc', 'gcc', 'clang']) {
    const p = which(ccName);
    if (p) list.push({ name: p, args: CFLAGS, label: ccName });
  }
  return list;
}

function build() {
  if (!fs.existsSync(SOURCES[0])) {
    console.warn('[native] kaynak dosyalar bulunamadı, atlanıyor');
    return false;
  }
  fs.mkdirSync(OUTDIR, { recursive: true });

  const candidates = compilers();
  if (!candidates.length) {
    console.warn('[native] C derleyici bulunamadı (cc/gcc/clang/zig). Uygulama JS yedeğiyle çalışır.');
    console.warn('[native] Arch: sudo pacman -S gcc   |  Debian/Ubuntu: sudo apt install build-essential');
    return false;
  }

  for (const c of candidates) {
    const args = [...c.args, '-o', OUT, ...SOURCES, ...LDFLAGS];
    console.log(`[native] derleniyor: ${c.label}`);
    const r = spawnSync(c.name, args, { stdio: 'inherit' });
    if (r.status !== 0) {
      console.warn(`[native] ${c.label} başarısız (kod ${r.status})`);
      continue;
    }
    const check = spawnSync(OUT, ['version'], { encoding: 'utf8' });
    if (check.status === 0) {
      console.log(`[native] hazır: ${OUT} — sürüm ${check.stdout.trim()}`);
      try {
        fs.chmodSync(OUT, 0o755);
      } catch {}
      return true;
    }
  }
  console.warn('[native] derleme başarısız. Launcher JavaScript yedeğini kullanacak.');
  return false;
}

const ok = build();
if (require.main === module) process.exit(ok ? 0 : 0);
module.exports = { build, OUT };
