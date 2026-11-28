'use strict';

/**
 * Java tespiti ve gerekirse Mojang / Adoptium üzerinden otomatik indirme.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const P = require('../paths');
const { fetchJson, downloadFile, sleep } = require('../http');
const { extractTarGz } = require('../tar');
const native = require('../native');
const { URLS, writeJson, readJson } = require('./manifest');
const { pool } = require('./install');

const LTS = [8, 11, 17, 21, 25];

function platformKey() {
  const p = process.platform;
  const a = process.arch;
  if (p === 'linux') return a === 'ia32' ? 'linux-i386' : 'linux';
  if (p === 'darwin') return a === 'arm64' ? 'mac-os-arm64' : 'mac-os';
  if (p === 'win32') return a === 'ia32' ? 'windows-x86' : a === 'arm64' ? 'windows-arm64' : 'windows-x64';
  return 'linux';
}

function javaBinPaths(base) {
  return [
    path.join(base, 'bin', P.javaBinName()),
    path.join(base, 'bin', 'java'),
    path.join(base, 'Contents', 'Home', 'bin', 'java'),
    path.join(base, 'jre.bundle', 'Contents', 'Home', 'bin', 'java'),
  ];
}

function findJavaIn(root) {
  for (const p of javaBinPaths(root)) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch {}
  }
  const stack = [{ dir: root, depth: 0 }];
  while (stack.length) {
    const { dir, depth } = stack.pop();
    if (depth > 5) continue;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (['legal', 'lib', 'include', 'man', 'demo', 'sample'].includes(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.name === 'bin') {
        for (const name of [P.javaBinName(), 'java']) {
          const bin = path.join(full, name);
          if (fs.existsSync(bin)) return bin;
        }
      }
      stack.push({ dir: full, depth: depth + 1 });
    }
  }
  return null;
}

function probeJava(bin) {
  if (!bin) return null;
  try {
    const st = fs.statSync(bin);
    if (!st.isFile()) return null;
  } catch {
    return null;
  }
  const r = spawnSync(bin, ['-version'], {
    encoding: 'utf8',
    timeout: 8000,
    windowsHide: true,
  });
  const text = `${r.stderr || ''}\n${r.stdout || ''}`;
  const m = text.match(/version\s+"?([^"\s]+)"?/i);
  if (!m) return null;
  const raw = m[1];
  let major;
  if (raw.startsWith('1.')) major = parseInt(raw.split('.')[1], 10);
  else major = parseInt(raw.split('.')[0], 10);
  if (!Number.isFinite(major)) return null;
  let vendor = 'Java';
  if (/temurin|adoptium/i.test(text)) vendor = 'Temurin';
  else if (/zulu/i.test(text)) vendor = 'Zulu';
  else if (/corretto/i.test(text)) vendor = 'Corretto';
  else if (/microsoft/i.test(text)) vendor = 'Microsoft';
  else if (/graalvm/i.test(text)) vendor = 'GraalVM';
  else if (/openjdk/i.test(text)) vendor = 'OpenJDK';
  return { path: bin, version: raw, major, vendor };
}

function pushCandidate(set, p) {
  if (!p) return;
  try {
    if (fs.existsSync(p)) {
      const real = fs.realpathSync(p);
      set.add(real);
    }
  } catch {}
}

function listDirs(base, filter = () => true) {
  try {
    return fs
      .readdirSync(base, { withFileTypes: true })
      .filter((e) => e.isDirectory() && filter(e.name))
      .map((e) => path.join(base, e.name));
  } catch {
    return [];
  }
}

function candidates(settings) {
  const set = new Set();
  const bin = P.javaBinName();

  if (settings.javaPath) {
    let chosen = settings.javaPath;
    try {
      if (fs.statSync(chosen).isDirectory()) chosen = findJavaIn(chosen) || chosen;
    } catch {}
    pushCandidate(set, chosen);
  }

  // Launcher'ın kendi indirdiği Mojang çalışma zamanları
  const gameDir = settings.gameDir || P.defaultGameDir();
  for (const component of listDirs(path.join(gameDir, 'runtime'))) {
    pushCandidate(set, findJavaIn(component));
  }

  if (process.env.JAVA_HOME) {
    pushCandidate(set, path.join(process.env.JAVA_HOME, 'bin', bin));
    pushCandidate(set, path.join(process.env.JAVA_HOME, 'bin', 'java'));
    pushCandidate(set, path.join(process.env.JAVA_HOME, 'Contents', 'Home', 'bin', 'java'));
  }

  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    pushCandidate(set, path.join(dir, bin));
    pushCandidate(set, path.join(dir, 'java'));
  }

  if (process.platform === 'linux') {
    for (const base of [
      '/usr/lib/jvm',
      '/usr/java',
      '/usr/lib64/jvm',
      path.join(os.homedir(), '.jdks'),
      path.join(os.homedir(), '.sdkman', 'candidates', 'java'),
      path.join(os.homedir(), '.local', 'share', 'jdks'),
      '/opt',
    ]) {
      for (const dir of listDirs(base)) {
        pushCandidate(set, path.join(dir, 'bin', 'java'));
        pushCandidate(set, path.join(dir, 'Contents', 'Home', 'bin', 'java'));
      }
    }
  } else if (process.platform === 'darwin') {
    for (const base of [
      '/Library/Java/JavaVirtualMachines',
      '/System/Library/Java/JavaVirtualMachines',
      path.join(os.homedir(), 'Library', 'Java', 'JavaVirtualMachines'),
    ]) {
      for (const dir of listDirs(base)) {
        pushCandidate(set, path.join(dir, 'Contents', 'Home', 'bin', 'java'));
      }
    }
    for (const base of ['/opt/homebrew/opt', '/usr/local/opt']) {
      for (const dir of listDirs(base, (n) => n.startsWith('openjdk'))) {
        pushCandidate(set, path.join(dir, 'bin', 'java'));
        pushCandidate(set, path.join(dir, 'libexec', 'openjdk.jdk', 'Contents', 'Home', 'bin', 'java'));
      }
    }
  } else if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';
    const bases = [
      path.join(pf, 'Java'),
      path.join(pf, 'Eclipse Adoptium'),
      path.join(pf, 'Eclipse Foundation'),
      path.join(pf, 'Microsoft'),
      path.join(pf, 'Amazon Corretto'),
      path.join(pf, 'Zulu'),
      path.join(pf, 'BellSoft'),
      path.join(pf, 'GraalVM'),
      path.join(pf86, 'Java'),
      local && path.join(local, 'Programs', 'Eclipse Adoptium'),
      local && path.join(local, 'Programs', 'Microsoft'),
    ].filter(Boolean);
    for (const base of bases) {
      for (const dir of listDirs(base)) {
        pushCandidate(set, path.join(dir, 'bin', 'javaw.exe'));
        pushCandidate(set, path.join(dir, 'bin', 'java.exe'));
        for (const inner of listDirs(dir)) {
          pushCandidate(set, path.join(inner, 'bin', 'javaw.exe'));
          pushCandidate(set, path.join(inner, 'bin', 'java.exe'));
        }
      }
    }
  }
  return [...set];
}

async function detectJavas(settings = {}) {
  const bins = candidates(settings);
  const found = [];
  const queue = [...bins];
  const workers = Array.from({ length: Math.min(6, queue.length || 1) }, async () => {
    for (;;) {
      const bin = queue.shift();
      if (!bin) return;
      const info = probeJava(bin);
      if (info) found.push(info);
    }
  });
  await Promise.all(workers);
  const unique = new Map();
  for (const j of found) unique.set(`${j.path}|${j.major}`, j);
  return [...unique.values()].sort((a, b) => a.major - b.major || a.version.localeCompare(b.version));
}

function pickJava(javas, major) {
  const exact = javas.filter((j) => j.major === major);
  if (exact.length) return exact[exact.length - 1];
  const higher = javas.filter((j) => j.major > major).sort((a, b) => a.major - b.major);
  return higher[0] || null;
}

function runtimeRoot(gameDir, component) {
  return path.join(gameDir, 'runtime', component, platformKey());
}

function componentFallback(major) {
  const map = { 8: 'jre-legacy', 16: 'java-runtime-alpha', 17: 'java-runtime-gamma', 21: 'java-runtime-delta', 25: 'java-runtime-epsilon' };
  return map[major] || `jre-${major}`;
}

async function getRuntimeAll() {
  const cache = path.join(P.cacheDir(), 'java-runtime-all.json');
  const cached = readJson(cache);
  if (cached && Date.now() - cached.fetchedAt < 12 * 60 * 60 * 1000) return cached.data;
  try {
    const data = await fetchJson(URLS.runtimeAll);
    writeJson(cache, { fetchedAt: Date.now(), data });
    return data;
  } catch (e) {
    if (cached) return cached.data;
    throw e;
  }
}

async function installMojangRuntime({ gameDir, major, component, progress, log, concurrency }) {
  const all = await getRuntimeAll();
  const key = platformKey();
  const platform = all[key] || {};
  let entry = platform[component]?.[0];
  if (!entry) {
    // major sürüme göre eşleşen bileşeni ara
    for (const [name, list] of Object.entries(platform)) {
      const v = list?.[0];
      if (v?.version?.name && parseInt(String(v.version.name).split('.')[0], 10) === major) {
        entry = v;
        component = name;
        break;
      }
    }
  }
  if (!entry?.manifest?.url) throw new Error(`Mojang Java ${major} çalışma zamanı bu platformda yok`);

  const manifest = await fetchJson(entry.manifest.url);
  const root = runtimeRoot(gameDir, component);
  P.ensureDir(root);

  const files = [];
  for (const [rel, info] of Object.entries(manifest.files || {})) {
    if (info.type !== 'file' || !info.downloads?.raw) continue;
    files.push({
      rel,
      url: info.downloads.raw.url,
      sha1: info.downloads.raw.sha1,
      size: info.downloads.raw.size || 0,
      path: path.join(root, rel),
      executable: !!info.executable,
    });
  }
  const existing = await native.verify(
    root,
    files.map((f) => ({ path: f.path, rel: f.rel, size: f.size, sha1: f.sha1 }))
  );
  const missing = files.filter((f, i) => existing.has(i));
  const totalBytes = missing.reduce((s, f) => s + f.size, 0);
  log('info', `Java ${major} (${entry.version?.name || component}) indiriliyor: ${missing.length} dosya`);
  progress.setPhase('Java çalışma zamanı indiriliyor', {
    totalBytes,
    filesTotal: missing.length,
  });

  await pool(missing, concurrency || 8, async (file) => {
    await downloadFile(file.url, file.path, {
      sha1: file.sha1,
      size: file.size,
      onChunk: (n) => progress.addBytes(n),
    });
    progress.fileDone();
  });

  for (const f of files) {
    if (!f.executable) continue;
    try {
      fs.chmodSync(f.path, 0o755);
    } catch {}
  }

  const bin = findJavaIn(root);
  if (!bin) throw new Error('Java çalışma zamanı indirildi ancak çalıştırılabilir bulunamadı');
  return { path: bin, source: 'mojang', major, version: entry.version?.name || String(major) };
}

function adoptiumMajor(requested) {
  if (LTS.includes(requested)) return requested;
  return LTS.find((v) => v >= requested) || LTS[LTS.length - 1];
}

async function installAdoptiumRuntime({ gameDir, major, component, progress, log, concurrency }) {
  const version = adoptiumMajor(major);
  const osName = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
  const arch =
    process.arch === 'x64' ? 'x64' : process.arch === 'arm64' ? 'aarch64' : process.arch === 'ia32' ? 'x86' : 'x64';
  const api = `https://api.adoptium.net/v3/assets/latest/${version}/hotspot?os=${osName}&architecture=${arch}&image_type=jre&jvm_impl=hotspot&vendor=eclipse`;
  log('info', `Adoptium Java ${version} aranıyor (${osName}/${arch})`);
  const releases = await fetchJson(api);
  const pkg = releases?.[0]?.binary?.package;
  if (!pkg?.link) throw new Error(`Adoptium Java ${version} paketi bulunamadı`);

  const root = runtimeRoot(gameDir, component);
  P.ensureDir(root);
  const cacheDir = path.join(P.cacheDir(), 'downloads');
  P.ensureDir(cacheDir);
  const archive = path.join(cacheDir, path.basename(pkg.name || `java-${version}.tar.gz`));

  if (!fs.existsSync(archive) || (pkg.size && fs.statSync(archive).size !== pkg.size)) {
    progress.setPhase('Java çalışma zamanı indiriliyor', {
      totalBytes: pkg.size || 0,
      filesTotal: 1,
    });
    await downloadFile(pkg.link, archive, {
      size: pkg.size,
      onChunk: (n) => progress.addBytes(n),
    });
  }
  progress.fileDone();

  log('info', `Java arşivi açılıyor: ${path.basename(archive)}`);
  progress.setPhase('Java arşivi açılıyor', { totalBytes: 0, filesTotal: 1 });
  if (/\.zip$/i.test(archive)) {
    await native.unzip(archive, root);
  } else {
    extractTarGz(archive, root);
  }
  progress.fileDone();

  const bin = findJavaIn(root);
  if (!bin) throw new Error('Java arşivi açıldı ancak java çalıştırılabilir dosyası bulunamadı');
  return { path: bin, source: 'adoptium', major: version, version: String(version) };
}

/**
 * Sürümün istediği Java'yı bulur; yoksa indirir.
 */
async function ensureJava({ gameDir, versionJson, settings, progress, log, concurrency }) {
  const major = versionJson?.javaVersion?.majorVersion || 8;
  const component = versionJson?.javaVersion?.component || componentFallback(major);

  if (settings.javaPath) {
    const chosen = candidates(settings)[0];
    const info = probeJava(chosen);
    if (!info) throw new Error(`Seçilen Java çalıştırılamadı: ${settings.javaPath}`);
    log('info', `Java (ayar): ${info.vendor} ${info.version}`);
    return info;
  }

  const root = runtimeRoot(gameDir, component);
  const cachedBin = findJavaIn(root);
  if (cachedBin) {
    const info = probeJava(cachedBin);
    if (info) {
      log('info', `Java (paket): ${info.vendor} ${info.version}`);
      return info;
    }
  }

  const javas = await detectJavas(settings);
  const picked = pickJava(javas, major);
  if (picked) {
    log('info', `Java (sistem): ${picked.vendor} ${picked.version}`);
    return picked;
  }

  progress.start({ phase: 'Java hazırlanıyor', totalBytes: 0 });
  log('warn', `Uygun Java ${major} bulunamadı, otomatik indirilecek.`);
  let runtime;
  try {
    runtime = await installMojangRuntime({
      gameDir,
      major,
      component,
      progress,
      log,
      concurrency,
    });
  } catch (e) {
    log('warn', `Mojang çalışma zamanı alınamadı (${e.message}); Adoptium deneniyor.`);
    runtime = await installAdoptiumRuntime({
      gameDir,
      major,
      component,
      progress,
      log,
      concurrency,
    });
  }
  progress.finish();
  log('info', `Java hazır: ${runtime.path}`);
  return runtime;
}

module.exports = {
  platformKey,
  findJavaIn,
  probeJava,
  detectJavas,
  pickJava,
  ensureJava,
  componentFallback,
  adoptiumMajor,
  runtimeRoot,
};
