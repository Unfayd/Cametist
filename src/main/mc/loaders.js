'use strict';

/**
 * Mod yükleyicileri: Fabric, Quilt, Forge ve NeoForge.
 * Fabric/Quilt profil JSON'u ile kurulur; Forge/NeoForge resmî installer ile.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const P = require('../paths');
const { fetchJson, fetchText, downloadFile } = require('../http');
const { getVersionJson, writeJson, readJson } = require('./manifest');
const { installVersion, isInstalled } = require('./install');
const { ensureJava } = require('./java');
const { streamLines } = require('../line-reader');

const META = {
  fabric: 'https://meta.fabricmc.net/v2',
  quilt: 'https://meta.quiltmc.org/v3',
  forgePromos: 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json',
  forgeMaven: 'https://maven.minecraftforge.net/net/minecraftforge/forge',
  forgeMetadata: 'https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml',
  neoMaven: 'https://maven.neoforged.net/releases/net/neoforged/neoforge',
  neoMetadata: 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml',
};

const LOADER_INFO = {
  vanilla: { label: 'Vanilla', experimental: false },
  fabric: { label: 'Fabric', experimental: false },
  quilt: { label: 'Quilt', experimental: false },
  forge: { label: 'Forge', experimental: true },
  neoforge: { label: 'NeoForge', experimental: true },
};

function loaderInfo(loader) {
  return LOADER_INFO[loader] || null;
}

/** Sürümleri doğal olarak (0.10 > 0.9) azalan sıralar; kararlıları öne alır. */
function sortVersions(list) {
  const natural = (a, b) => {
    const pa = String(a).split(/[^0-9A-Za-z]+/);
    const pb = String(b).split(/[^0-9A-Za-z]+/);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || '';
      const y = pb[i] || '';
      if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
        const d = Number(y) - Number(x);
        if (d) return d;
      } else if (x !== y) {
        return y.localeCompare(x);
      }
    }
    return 0;
  };
  return [...new Set(list)].sort((a, b) => {
    const sa = /-/.test(a) ? 1 : 0;
    const sb = /-/.test(b) ? 1 : 0;
    if (sa !== sb) return sa - sb;
    return natural(a, b);
  });
}

function neoPrefix(mcVersion) {
  if (mcVersion === '1.20.1') return '47.1.';
  const m = /^1\.(\d+)(?:\.(\d+))?/.exec(mcVersion);
  if (!m) return null;
  return `${m[1]}.${m[2] || '0'}.`;
}

async function fetchFabricVersions(mcVersion) {
  const data = await fetchJson(`${META.fabric}/versions/loader/${encodeURIComponent(mcVersion)}`);
  return sortVersions((data || []).map((x) => x?.loader?.version).filter(Boolean));
}

async function fetchQuiltVersions(mcVersion) {
  const data = await fetchJson(`${META.quilt}/versions/loader/${encodeURIComponent(mcVersion)}`);
  return sortVersions((data || []).map((x) => x?.loader?.version).filter(Boolean));
}

async function fetchForgeVersions(mcVersion) {
  const found = [];
  try {
    const data = await fetchJson(META.forgePromos);
    const promos = data?.promos || {};
    for (const key of [`${mcVersion}-recommended`, `${mcVersion}-latest`]) {
      if (promos[key]) found.push(promos[key]);
    }
  } catch {}
  try {
    const xml = await fetchText(META.forgeMetadata);
    for (const m of xml.matchAll(/<version>([^<]+)<\/version>/g)) {
      const v = m[1];
      if (v.startsWith(`${mcVersion}-`)) found.push(v.slice(mcVersion.length + 1));
    }
  } catch {}
  return sortVersions(found);
}

async function fetchNeoForgeVersions(mcVersion) {
  const prefix = neoPrefix(mcVersion);
  if (!prefix) return [];
  const xml = await fetchText(META.neoMetadata);
  const found = [];
  for (const m of xml.matchAll(/<version>([^<]+)<\/version>/g)) {
    const v = m[1];
    if (v.startsWith(prefix)) found.push(v);
  }
  return sortVersions(found);
}

async function listLoaderVersions(loader, mcVersion) {
  if (!mcVersion) return [];
  if (loader === 'vanilla') return [mcVersion];
  try {
    if (loader === 'fabric') return (await fetchFabricVersions(mcVersion)).slice(0, 40);
    if (loader === 'quilt') return (await fetchQuiltVersions(mcVersion)).slice(0, 40);
    if (loader === 'forge') return (await fetchForgeVersions(mcVersion)).slice(0, 40);
    if (loader === 'neoforge') return (await fetchNeoForgeVersions(mcVersion)).slice(0, 40);
  } catch (e) {
    throw new Error(`${LOADER_INFO[loader]?.label || loader} sürümleri alınamadı: ${e.message}`);
  }
  return [];
}

function runInstaller(javaPath, args, { cwd, log }) {
  return new Promise((resolve) => {
    const child = spawn(javaPath, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const onLine = (line, level) => {
      output += `${line}\n`;
      log(level, `[installer] ${line}`);
    };
    streamLines(child.stdout, (line) => onLine(line, 'info'));
    streamLines(child.stderr, (line) => onLine(line, 'warn'));
    child.on('error', (err) => resolve({ code: -1, error: err.message, output }));
    child.on('exit', (code, signal) => resolve({ code, signal, output }));
  });
}

function execFileAsync(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { ...options, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

function fileSha1(file) {
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
}

function cleanHash(value) {
  return String(value || '').replace(/^['"]|['"]$/g, '');
}

/** Forge/NeoForge installer koordinatını (ör. [net.minecraft:client:1.21.4:official]) yola çevirir. */
function mavenOutputPath(baseDir, coord) {
  if (typeof coord !== 'string' || !coord.startsWith('[') || !coord.endsWith(']')) return null;
  let raw = coord.slice(1, -1);
  let ext = 'jar';
  const at = raw.lastIndexOf('@');
  if (at >= 0) {
    ext = raw.slice(at + 1);
    raw = raw.slice(0, at);
  }
  const parts = raw.split(':');
  if (parts.length < 3) return null;
  const [group, artifact, version, classifier] = parts;
  const rel = path.join(
    group.replace(/\./g, '/'),
    artifact,
    version,
    `${artifact}-${version}${classifier ? `-${classifier}` : ''}.${ext}`
  );
  return path.join(P.mcPaths(baseDir).libraries, rel);
}

/** Linux'ta zlib-ng kullanılıp kullanılmadığını anlamaya çalışır. */
async function detectZlibNg(javaPath) {
  if (process.platform !== 'linux' || !javaPath) return false;
  try {
    const { stdout } = await execFileAsync('ldd', [javaPath]);
    const line = String(stdout)
      .split(/\r?\n/)
      .find((l) => l.includes('libz.so'));
    if (!line) return false;
    const libPath = line.split('=>')[1]?.trim().split(/\s+/)[0];
    if (!libPath) return false;
    return /zlib[-_]ng/i.test(fs.realpathSync(libPath));
  } catch {
    return false;
  }
}

/** Installer'ın hata çıktısından beklenen/gerçek hash çiftlerini çıkarır. */
function parseInstallerFailures(output) {
  const lines = String(output || '').split(/\r?\n/);
  const failures = [];
  for (let i = 0; i < lines.length; i++) {
    const expected = /^\s*Expected:\s*([0-9a-f]{40})\s*$/i.exec(lines[i]);
    if (!expected) continue;
    const actual = /^\s*Actual:\s*([0-9a-f]{40})\s*$/i.exec(lines[i + 1] || '');
    if (!actual) continue;
    let file = null;
    for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
      const text = lines[j].trim();
      if (text.startsWith('/') || /^[A-Za-z]:[\\/]/.test(text)) {
        file = text;
        break;
      }
    }
    failures.push({ expected: expected[1].toLowerCase(), actual: actual[1].toLowerCase(), file });
  }
  return failures;
}

/**
 * zlib-ng, Forge'un ürettiği jar'ların baytlarını değiştirdiği için installer
 * hash kontrolünde kalabiliyor. Yalnızca üretilen çıktıların beklenen hash'lerini
 * gerçek çıktıyla değiştirip installer'ı yeniden çalıştırırız.
 */
function patchGeneratedHashes(profile, baseDir, output) {
  const allowed = new Set(['MC_OFF_SHA', 'PATCHED_SHA', 'SLIM_SHA', 'EXTRA_SHA']);
  const failures = parseInstallerFailures(output);
  const actualFiles = new Map();
  for (const key of allowed) {
    const coord = profile?.data?.[key.slice(0, -4)]?.client;
    const file = mavenOutputPath(baseDir, coord);
    if (file && fs.existsSync(file)) actualFiles.set(path.resolve(file), fileSha1(file));
  }
  let changed = false;
  for (const key of allowed) {
    const sideMap = profile?.data?.[key];
    if (!sideMap || typeof sideMap !== 'object') continue;
    for (const side of ['client', 'server']) {
      const expected = cleanHash(sideMap[side]).toLowerCase();
      if (!/^[0-9a-f]{40}$/.test(expected)) continue;
      const coord = profile?.data?.[key.slice(0, -4)]?.[side];
      const file = mavenOutputPath(baseDir, coord);
      const resolved = file ? path.resolve(file) : null;
      const fromFile = resolved && actualFiles.get(resolved);
      const fromLog = failures.find(
        (f) => f.expected === expected && (!resolved || !f.file || path.resolve(f.file) === resolved)
      );
      const actual = fromFile || fromLog?.actual;
      if (actual && actual !== expected) {
        sideMap[side] = `'${actual}'`;
        changed = true;
      }
    }
  }
  return changed;
}

async function runInstallerWithHashPatch({ javaPath, jar, baseDir, log }) {
  if (process.platform !== 'linux') throw new Error('Bu düzeltme yalnızca Linux içindir.');
  const root = path.join(P.cacheDir(), 'loaders', `patch-${process.pid}-${Date.now()}`);
  const work = path.join(root, 'work');
  const patchedJar = path.join(root, 'installer.jar');
  P.ensureDir(work);
  try {
    fs.copyFileSync(jar, patchedJar);
    await execFileAsync('unzip', ['-q', '-o', patchedJar, '-d', work]);
    const meta = path.join(work, 'META-INF');
    if (fs.existsSync(meta)) {
      for (const name of fs.readdirSync(meta)) {
        if (/\.(sf|rsa|dsa)$/i.test(name)) fs.rmSync(path.join(meta, name), { force: true });
      }
    }
    const profileFile = path.join(work, 'install_profile.json');
    const profile = readJson(profileFile);
    if (!profile) throw new Error('Installer profili okunamadı.');
    let result = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      writeJson(profileFile, profile);
      try {
        fs.rmSync(patchedJar, { force: true });
      } catch {}
      await execFileAsync('zip', ['-q', '-r', '-X', patchedJar, '.'], { cwd: work });
      result = await runInstaller(javaPath, ['-jar', patchedJar, '--installClient', baseDir], {
        cwd: baseDir,
        log,
      });
      if (result.code === 0) return result;
      if (!patchGeneratedHashes(profile, baseDir, result.output)) return result;
      log('warn', 'Forge installer hash uyuşmazlığı düzeltildi; yeniden deneniyor…');
    }
    return result;
  } finally {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {}
  }
}

function findInstalledVersion(baseDir, mcVersion, loaderVersion, loader) {
  const versionsDir = P.mcPaths(baseDir).versions;
  const expected =
    loader === 'forge'
      ? [`${mcVersion}-forge-${loaderVersion}`, `forge-${loaderVersion}`]
      : [`${mcVersion}-neoforge-${loaderVersion}`, `neoforge-${loaderVersion}`];
  for (const id of expected) {
    const file = path.join(P.versionDir(baseDir, id), `${id}.json`);
    if (fs.existsSync(file)) return id;
  }
  let best = null;
  try {
    for (const id of fs.readdirSync(versionsDir)) {
      const file = path.join(versionsDir, id, `${id}.json`);
      const json = readJson(file);
      if (!json) continue;
      if (json.inheritsFrom !== mcVersion) continue;
      if (!String(id).toLowerCase().includes(loader)) continue;
      if (loaderVersion && !String(id).includes(loaderVersion)) continue;
      const mtime = fs.statSync(file).mtimeMs;
      if (!best || mtime > best.mtime) best = { id, mtime };
    }
  } catch {}
  return best?.id || null;
}

async function installFabricLike({ baseDir, mcVersion, loader, loaderVersion, log, progress }) {
  const metaBase = loader === 'quilt' ? META.quilt : META.fabric;
  const url = `${metaBase}/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(
    loaderVersion
  )}/profile/json`;
  log('info', `${LOADER_INFO[loader].label} profili alınıyor: ${loaderVersion}`);
  progress.setPhase(`${LOADER_INFO[loader].label} profili alınıyor`, { totalBytes: 0 });
  const profile = await fetchJson(url);
  if (!profile?.id) throw new Error('Yükleyici profili geçersiz.');
  if (!profile.inheritsFrom) profile.inheritsFrom = mcVersion;
  if (profile.inheritsFrom !== mcVersion) {
    throw new Error(`Yükleyici profili ${profile.inheritsFrom} sürümüne ait, ${mcVersion} bekleniyordu.`);
  }
  const vdir = P.versionDir(baseDir, profile.id);
  P.ensureDir(vdir);
  writeJson(path.join(vdir, `${profile.id}.json`), profile);
  await installVersion({
    gameDir: baseDir,
    versionId: profile.id,
    mirror: 'official',
    progress,
    log,
    concurrency: 8,
  });
  return { versionId: profile.id, loaderVersion };
}

async function installForgeLike({
  baseDir,
  mcVersion,
  loader,
  loaderVersion,
  javaPath,
  settings,
  log,
  progress,
}) {
  const isNeo = loader === 'neoforge';
  const name = isNeo ? 'neoforge' : 'forge';
  const existing = findInstalledVersion(baseDir, mcVersion, loaderVersion, loader);
  if (existing && isInstalled(baseDir, existing)) {
    log('info', `${LOADER_INFO[loader].label} zaten kurulu: ${existing}`);
    return { versionId: existing, loaderVersion };
  }
  const url = isNeo
    ? `${META.neoMaven}/${loaderVersion}/neoforge-${loaderVersion}-installer.jar`
    : `${META.forgeMaven}/${mcVersion}-${loaderVersion}/forge-${mcVersion}-${loaderVersion}-installer.jar`;
  const cacheDir = path.join(P.cacheDir(), 'loaders');
  P.ensureDir(cacheDir);
  const jar = path.join(cacheDir, `${name}-${mcVersion}-${loaderVersion}-installer.jar`);
  if (!fs.existsSync(jar)) {
    log('info', `${LOADER_INFO[loader].label} yükleyicisi indiriliyor…`);
    progress.setPhase(`${LOADER_INFO[loader].label} yükleyicisi indiriliyor`, {
      totalBytes: 0,
      filesTotal: 1,
    });
    await downloadFile(url, jar, {});
  }
  progress.fileDone();

  // Installer'ın launcher_profiles.json beklentisini karşıla.
  const profilesFile = path.join(baseDir, 'launcher_profiles.json');
  if (!fs.existsSync(profilesFile)) {
    writeJson(profilesFile, { profiles: {}, settings: {}, version: 3 });
  }

  if (!javaPath) {
    const baseJson = await getVersionJson(mcVersion, { gameDir: baseDir });
    const info = await ensureJava({ gameDir: baseDir, versionJson: baseJson, settings, progress, log });
    javaPath = info.path;
  }

  log('info', `${LOADER_INFO[loader].label} installer başlatılıyor (birkaç dakika sürebilir)…`);
  progress.setPhase(`${LOADER_INFO[loader].label} kuruluyor`, { totalBytes: 0 });
  let result = await runInstaller(javaPath, ['-jar', jar, '--installClient', baseDir], {
    cwd: baseDir,
    log,
  });
  const zlibNg = result.code !== 0 ? await detectZlibNg(javaPath) : false;
  if (result.code !== 0 && zlibNg) {
    log('warn', 'zlib-ng tespit edildi; Forge installer hash kontrolü için uyumluluk modu denenecek…');
    try {
      const patched = await runInstallerWithHashPatch({ javaPath, jar, baseDir, log });
      if (patched) result = patched;
    } catch (e) {
      log('warn', `Installer uyumluluk modu başarısız: ${e.message}`);
    }
  }
  if (result.code !== 0) {
    const partial = findInstalledVersion(baseDir, mcVersion, loaderVersion, loader);
    if (partial) {
      try {
        fs.rmSync(P.versionDir(baseDir, partial), { recursive: true, force: true });
      } catch {}
    }
    const hint = zlibNg
      ? ' Sistemde zlib-ng kullanılıyor; installer hash kontrolünü geçemedi. zip/unzip araçlarının kurulu olduğundan emin olun.'
      : '';
    throw new Error(
      `${LOADER_INFO[loader].label} kurulumu tamamlanamadı (kod ${result.code}).${hint} Installer çıktısını konsoldan inceleyin.`
    );
  }
  const versionId = findInstalledVersion(baseDir, mcVersion, loaderVersion, loader);
  if (!versionId) {
    throw new Error(
      `${LOADER_INFO[loader].label} installer tamamlandı ancak sürüm profili bulunamadı (kod ${result.code}).`
    );
  }
  log('info', `${LOADER_INFO[loader].label} profili bulundu: ${versionId}`);
  await installVersion({ gameDir: baseDir, versionId, mirror: 'official', progress, log, concurrency: 8 });
  return { versionId, loaderVersion };
}

async function installLoader({
  baseDir,
  mcVersion,
  loader,
  loaderVersion,
  javaPath,
  settings,
  log = () => {},
  progress,
}) {
  if (!P) throw new Error('paths yüklenemedi');
  const resolvedLoader = loader || 'vanilla';
  if (!LOADER_INFO[resolvedLoader]) throw new Error(`Bilinmeyen yükleyici: ${loader}`);
  if (resolvedLoader === 'vanilla') {
    const json = await getVersionJson(mcVersion, { gameDir: baseDir });
    await installVersion({ gameDir: baseDir, versionId: mcVersion, mirror: 'official', progress, log });
    return { versionId: mcVersion, loaderVersion: json.id, loader: 'vanilla' };
  }

  let ver = loaderVersion;
  if (!ver) {
    const list = await listLoaderVersions(resolvedLoader, mcVersion);
    ver = list[0];
  }
  if (!ver) throw new Error(`${LOADER_INFO[resolvedLoader].label} için uygun sürüm bulunamadı.`);
  // Forge sürümü bazen 1.21.4-54.1.22 biçiminde girilir; installer yolu için ayır.
  if (resolvedLoader === 'forge' && ver.startsWith(`${mcVersion}-`)) {
    ver = ver.slice(mcVersion.length + 1);
  }

  // Temel vanilla sürüm her durumda kurulu olmalı.
  await installVersion({ gameDir: baseDir, versionId: mcVersion, mirror: 'official', progress, log });

  if (resolvedLoader === 'fabric' || resolvedLoader === 'quilt') {
    const res = await installFabricLike({ baseDir, mcVersion, loader: resolvedLoader, loaderVersion: ver, log, progress });
    return { ...res, loader: resolvedLoader };
  }
  const res = await installForgeLike({
    baseDir,
    mcVersion,
    loader: resolvedLoader,
    loaderVersion: ver,
    javaPath,
    settings,
    log,
    progress,
  });
  return { ...res, loader: resolvedLoader };
}

module.exports = {
  LOADER_INFO,
  META,
  listLoaderVersions,
  installLoader,
  sortVersions,
  neoPrefix,
  loaderInfo,
};
