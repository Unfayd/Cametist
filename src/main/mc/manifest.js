'use strict';

/**
 * Mojang sürüm meta verisi, kural değerlendirme ve kurulum planı.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const P = require('../paths');
const { fetchJson, fetchText } = require('../http');

const URLS = {
  versionManifest: 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json',
  runtimeAll:
    'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json',
  resources: 'https://resources.download.minecraft.net',
  libraries: 'https://libraries.minecraft.net',
  bmclapi: 'https://bmclapi2.bangbang93.com',
};

const MIRRORS = [
  { id: 'official', name: 'Resmî (Mojang)' },
  { id: 'bmclapi', name: 'BMCLAPI (ayna)' },
];

function osInfo() {
  const name = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
  const arch = process.arch === 'ia32' ? 'x86' : process.arch === 'x64' ? 'x86_64' : process.arch;
  return {
    name,
    arch,
    version: os.release(),
    totalMem: os.totalmem(),
  };
}

function ruleApplies(rule, features, info) {
  if (rule.os) {
    if (rule.os.name && rule.os.name !== info.name) return false;
    if (rule.os.arch) {
      // Mojang 32 bit için "x86" kullanır
      const want = String(rule.os.arch);
      if (want === 'x86') {
        if (process.arch !== 'ia32' && process.arch !== 'x86') return false;
      } else if (want === 'arm64') {
        if (process.arch !== 'arm64') return false;
      } else if (process.arch === 'ia32' && want !== 'x86') {
        return false;
      }
    }
    if (rule.os.version) {
      try {
        if (!new RegExp(rule.os.version).test(info.version)) return false;
      } catch {}
    }
  }
  if (rule.features) {
    for (const [key, value] of Object.entries(rule.features)) {
      if (!!features[key] !== !!value) return false;
    }
  }
  return true;
}

function rulesAllow(rules, features = {}, info = osInfo()) {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    if (ruleApplies(rule, features, info)) allowed = rule.action === 'allow';
  }
  return allowed;
}

function mirrorUrl(url, mirror, ctx = {}) {
  if (!url || mirror !== 'bmclapi') return url;
  try {
    const u = new URL(url);
    if (u.hostname === 'libraries.minecraft.net') {
      return `${URLS.bmclapi}/maven${u.pathname}`;
    }
    if (u.hostname === 'resources.download.minecraft.net') {
      return `${URLS.bmclapi}/assets${u.pathname}`;
    }
    if (u.pathname.includes('/mc/game/version_manifest')) {
      return `${URLS.bmclapi}/mc/game/version_manifest_v2.json`;
    }
    if (ctx.versionId && u.pathname.endsWith('/client.jar')) {
      return `${URLS.bmclapi}/version/${ctx.versionId}/client`;
    }
    return url;
  } catch {
    return url;
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, file);
}

/**
 * `inheritsFrom` kullanan sürümleri (Fabric/Quilt/Forge/NeoForge) ebeveynle birleştirir.
 * Kitaplıklarda alt sürüm üsttekini geçersiz kılar; başlatma argümanları birleştirilir.
 */
function mergeVersionJson(parent, child) {
  if (!parent) return child;
  const out = { ...parent, ...child, id: child.id };
  delete out.inheritsFrom;

  const libraries = [];
  const byName = new Map();
  for (const lib of [...(parent.libraries || []), ...(child.libraries || [])]) {
    if (!lib) continue;
    const key = lib.name || `#${libraries.length}`;
    if (byName.has(key)) libraries[byName.get(key)] = lib;
    else {
      byName.set(key, libraries.length);
      libraries.push(lib);
    }
  }
  out.libraries = libraries;

  const parentArgs = parent.arguments || {};
  const childArgs = child.arguments || {};
  if (parentArgs.game || childArgs.game || parentArgs.jvm || childArgs.jvm) {
    out.arguments = {
      game: [...(parentArgs.game || []), ...(childArgs.game || [])],
      jvm: [...(parentArgs.jvm || []), ...(childArgs.jvm || [])],
    };
  }
  if (!child.minecraftArguments && parent.minecraftArguments) {
    out.minecraftArguments = parent.minecraftArguments;
  }

  out.downloads = { ...(parent.downloads || {}), ...(child.downloads || {}) };
  out.javaVersion = child.javaVersion || parent.javaVersion;
  out.logging = child.logging || parent.logging;
  out.assetIndex = child.assetIndex || parent.assetIndex;
  out.assets = child.assets || parent.assets;
  out.type = child.type || parent.type || 'release';
  return out;
}

async function getVersionManifest({ refresh = false, mirror = 'official' } = {}) {
  const cacheFile = path.join(P.cacheDir(), 'version_manifest.json');
  const cached = readJson(cacheFile);
  const maxAge = 60 * 60 * 1000;
  if (!refresh && cached && Date.now() - (cached.fetchedAt || 0) < maxAge) {
    return cached.data;
  }
  const url =
    mirror === 'bmclapi'
      ? `${URLS.bmclapi}/mc/game/version_manifest_v2.json`
      : URLS.versionManifest;
  try {
    const data = await fetchJson(url);
    writeJson(cacheFile, { fetchedAt: Date.now(), data });
    return data;
  } catch (e) {
    if (cached) return cached.data;
    throw e;
  }
}

async function getVersionJson(id, { mirror = 'official', gameDir } = {}, depth = 0) {
  if (depth > 6) throw new Error('Sürüm mirası çok derin (inheritsFrom döngüsü?)');
  const installed = path.join(P.versionDir(gameDir || P.defaultGameDir(), id), `${id}.json`);
  const cacheFile = path.join(P.cacheDir(), 'versions', `${id}.json`);
  const local = readJson(installed) || readJson(cacheFile);
  let data = local;
  if (!data) {
    if (mirror === 'bmclapi') {
      try {
        data = await fetchJson(`${URLS.bmclapi}/version/${encodeURIComponent(id)}/json`);
      } catch {
        /* aynadan alınamazsa resmî kaynağı dene */
      }
    }
    if (!data) {
      const manifest = await getVersionManifest({ mirror });
      const entry = (manifest.versions || []).find((v) => v.id === id);
      if (!entry) throw new Error(`Sürüm bulunamadı: ${id}`);
      data = await fetchJson(entry.url);
    }
    writeJson(cacheFile, data);
  }
  if (data.inheritsFrom) {
    const parent = await getVersionJson(data.inheritsFrom, { mirror, gameDir }, depth + 1);
    return mergeVersionJson(parent, data);
  }
  return data;
}

function mavenPathFromName(name) {
  const parts = String(name).split(':');
  if (parts.length < 3) return null;
  const [group, artifact, version, classifier] = parts;
  const file = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.jar`;
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`;
}

function downloadEntry(dl, baseRel, label) {
  if (!dl || !dl.url) return null;
  return {
    url: dl.url,
    sha1: dl.sha1,
    size: dl.size || 0,
    rel: baseRel.replace(/\\/g, '/'),
    path: null,
    label,
  };
}

/**
 * Sürüm JSON'undan indirme planı üretir.
 */
async function buildInstallPlan(versionJson, { gameDir, mirror = 'official', assetsFromDisk = true } = {}) {
  const id = versionJson.id;
  const paths = P.mcPaths(gameDir);
  const info = osInfo();
  const features = {};
  const plan = {
    id,
    type: versionJson.type || 'release',
    mainClass: versionJson.mainClass,
    assetsIndexId: versionJson.assetIndex?.id || versionJson.assets || 'legacy',
    java: versionJson.javaVersion || { majorVersion: 8, component: 'jre-legacy' },
    jar: null,
    libraries: [],
    nativeLibs: [],
    logging: null,
    assets: null,
    totalBytes: 0,
  };

  // client.jar
  const client = versionJson.downloads?.client;
  if (client) {
    const rel = `versions/${id}/${id}.jar`;
    plan.jar = {
      url: mirrorUrl(client.url, mirror, { versionId: id }),
      sha1: client.sha1,
      size: client.size || 0,
      rel,
      path: path.join(gameDir, rel),
      label: `${id}.jar`,
    };
    plan.totalBytes += plan.jar.size;
  }

  for (const lib of versionJson.libraries || []) {
    if (!rulesAllow(lib.rules, features, info)) continue;

    // Eski sürümler: natives sınıflandırıcısı ayrı indirilir ve çıkarılır.
    if (lib.natives) {
      let classifier = lib.natives[info.name];
      if (!classifier) continue;
      classifier = classifier.replace('${arch}', process.arch === 'ia32' ? '32' : '64');
      const dl = lib.downloads?.classifiers?.[classifier];
      if (!dl) continue;
      const relPath = dl.path || mavenPathFromName(`${lib.name}:${classifier}`);
      if (!relPath) continue;
      const rel = `libraries/${relPath}`;
      plan.nativeLibs.push({
        url: mirrorUrl(dl.url, mirror, {}),
        sha1: dl.sha1,
        size: dl.size || 0,
        rel,
        path: path.join(gameDir, rel),
        label: path.basename(relPath),
        excludes: lib.extract?.exclude || ['META-INF/'],
      });
      plan.totalBytes += dl.size || 0;
      continue;
    }

    const dl = lib.downloads?.artifact;
    const relPath = dl?.path || mavenPathFromName(lib.name);
    if (!relPath) continue;
    const rel = `libraries/${relPath}`;
    let url = dl?.url;
    if (!url) {
      const group = String(lib.name || '').split(':')[0];
      const base =
        lib.url ||
        (group.startsWith('net.neoforged') || group === 'cpw.mods'
          ? 'https://maven.neoforged.net/releases/'
          : group.startsWith('net.minecraftforge') || group.startsWith('org.spongepowered')
            ? 'https://maven.minecraftforge.net/'
            : 'https://libraries.minecraft.net/');
      url = `${base.replace(/\/?$/, '/')}${relPath}`;
    }
    if (!url) continue;
    plan.libraries.push({
      url: mirrorUrl(url, mirror, {}),
      sha1: dl?.sha1,
      size: dl?.size || 0,
      rel,
      path: path.join(gameDir, rel),
      label: path.basename(relPath),
      name: lib.name,
      // Forge/NeoForge installer tarafından üretilen istemci jar'larında
      // indirme adresi yoktur; bunların boyutu/hash'i zlib sürümüne göre değişebilir.
      generated: !dl?.url,
    });
    plan.totalBytes += dl?.size || 0;
  }

  // log4j yapılandırması
  const logCfg = versionJson.logging?.client;
  if (logCfg?.file?.url) {
    const rel = `assets/log_configs/${logCfg.file.id}`;
    plan.logging = {
      url: mirrorUrl(logCfg.file.url, mirror, {}),
      sha1: logCfg.file.sha1,
      size: logCfg.file.size || 0,
      rel,
      path: path.join(gameDir, rel),
      label: logCfg.file.id,
      argument: logCfg.argument,
    };
    plan.totalBytes += plan.logging.size;
  }

  // varlık dizini
  if (versionJson.assetIndex?.url) {
    const ai = versionJson.assetIndex;
    const indexRel = `assets/indexes/${ai.id}.json`;
    const indexFile = {
      url: mirrorUrl(ai.url, mirror, {}),
      sha1: ai.sha1,
      size: ai.size || 0,
      rel: indexRel,
      path: path.join(gameDir, indexRel),
      label: `assets/${ai.id}.json`,
    };
    plan.totalBytes += indexFile.size;

    let index = null;
    const cacheFile = path.join(P.cacheDir(), 'assets', `${ai.id}.json`);
    if (assetsFromDisk) index = readJson(indexFile.path) || readJson(cacheFile);
    if (!index) {
      const text = await fetchText(indexFile.url);
      try {
        index = JSON.parse(text);
      } catch {
        throw new Error('Varlık dizini çözümlenemedi');
      }
      writeJson(cacheFile, index);
    }
    const objects = [];
    let total = 0;
    for (const [name, obj] of Object.entries(index.objects || {})) {
      const hash = obj.hash;
      const rel = `assets/objects/${hash.slice(0, 2)}/${hash}`;
      objects.push({
        name,
        hash,
        size: obj.size || 0,
        rel,
        path: path.join(gameDir, rel),
        url: mirrorUrl(`${URLS.resources}/${hash.slice(0, 2)}/${hash}`, mirror),
      });
      total += obj.size || 0;
    }
    plan.assets = {
      index: indexFile,
      indexId: ai.id,
      objects,
      totalSize: total,
      virtual: !!index.virtual,
      mapToResources: !!index.map_to_resources,
    };
    plan.totalBytes += total;
  }

  return plan;
}

function flattenFiles(plan) {
  const files = [];
  if (plan.jar) files.push(plan.jar);
  files.push(...plan.libraries);
  files.push(...plan.nativeLibs);
  if (plan.logging) files.push(plan.logging);
  if (plan.assets?.index) files.push(plan.assets.index);
  return files;
}

module.exports = {
  URLS,
  MIRRORS,
  osInfo,
  rulesAllow,
  ruleApplies,
  mirrorUrl,
  getVersionManifest,
  getVersionJson,
  mergeVersionJson,
  buildInstallPlan,
  flattenFiles,
  mavenPathFromName,
  readJson,
  writeJson,
};
