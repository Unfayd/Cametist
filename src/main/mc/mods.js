'use strict';

/**
 * Modrinth entegrasyonu: arama, sürüm seçimi, bağımlılıklarla indirme,
 * kurulu modları listeleme / açıp kapatma / kaldırma.
 */
const fs = require('fs');
const path = require('path');

const P = require('../paths');
const { fetchJson, downloadFile } = require('../http');

const API = 'https://api.modrinth.com/v2';
const HEADERS = { 'User-Agent': 'Cametist/1.0.0 (Minecraft launcher)' };
const LOADER_CATEGORY = { fabric: 'fabric', quilt: 'quilt', forge: 'forge', neoforge: 'neoforge' };

function gameDirOf(store, instance) {
  return P.instanceDir(store.config.settings.gameDir || P.defaultGameDir(), instance.id);
}

function modsDirOf(store, instance) {
  return path.join(gameDirOf(store, instance), 'mods');
}

function metaFile(store, instance) {
  return path.join(gameDirOf(store, instance), 'mods.json');
}

function readMeta(store, instance) {
  try {
    const raw = JSON.parse(fs.readFileSync(metaFile(store, instance), 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function writeMeta(store, instance, meta) {
  P.ensureDir(path.dirname(metaFile(store, instance)));
  const file = metaFile(store, instance);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(meta, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function normalizeHit(hit) {
  return {
    id: hit.project_id,
    slug: hit.slug,
    title: hit.title,
    description: hit.description,
    iconUrl: hit.icon_url || '',
    downloads: hit.downloads || 0,
    follows: hit.follows || 0,
    author: hit.author || '',
    categories: hit.display_categories || hit.categories || [],
    versions: hit.versions || [],
  };
}

function modrinthFacets({ mcVersion, loader }) {
  const facets = [['project_type:mod']];
  const category = LOADER_CATEGORY[loader];
  if (category) facets.push([`categories:${category}`]);
  if (mcVersion) facets.push([`versions:${mcVersion}`]);
  return facets;
}

async function searchMods({ query = '', mcVersion = '', loader = '', offset = 0, limit = 20 }) {
  const params = new URLSearchParams({
    query: String(query || ''),
    facets: JSON.stringify(modrinthFacets({ mcVersion, loader })),
    limit: String(Math.max(1, Math.min(40, limit))),
    offset: String(Math.max(0, offset)),
    index: 'relevance',
  });
  const data = await fetchJson(`${API}/search?${params.toString()}`, { headers: HEADERS });
  return {
    hits: (data?.hits || []).map(normalizeHit),
    total: data?.total_hits || 0,
    offset: data?.offset || 0,
    limit: data?.limit || limit,
  };
}

async function getProject(id) {
  return fetchJson(`${API}/project/${encodeURIComponent(id)}`, { headers: HEADERS });
}

async function projectVersions(id, { mcVersion, loader }) {
  const params = new URLSearchParams();
  if (mcVersion) params.set('game_versions', JSON.stringify([mcVersion]));
  if (LOADER_CATEGORY[loader]) params.set('loaders', JSON.stringify([LOADER_CATEGORY[loader]]));
  const suffix = params.toString() ? `?${params.toString()}` : '';
  const list = await fetchJson(`${API}/project/${encodeURIComponent(id)}/version${suffix}`, {
    headers: HEADERS,
  });
  return (Array.isArray(list) ? list : []).sort(
    (a, b) => new Date(b.date_published || 0) - new Date(a.date_published || 0)
  );
}

async function getVersion(id) {
  return fetchJson(`${API}/version/${encodeURIComponent(id)}`, { headers: HEADERS });
}

function pickFile(version) {
  const files = Array.isArray(version?.files) ? version.files : [];
  return files.find((f) => f.primary && /\.jar$/i.test(f.filename)) || files.find((f) => /\.jar$/i.test(f.filename));
}

function safeFileName(name) {
  return String(name || 'mod.jar')
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    .replace(/[^A-Za-z0-9._+\-]/g, '_')
    .slice(0, 180);
}

async function compatibleVersion(projectId, opts) {
  const versions = await projectVersions(projectId, opts);
  for (const v of versions) {
    if (pickFile(v)) return v;
  }
  return null;
}

async function installMod({
  store,
  instance,
  projectId,
  mcVersion,
  loader,
  progress,
  log = () => {},
}) {
  if (!instance) throw new Error('Önce bir kütüphane seçin.');
  if (!LOADER_CATEGORY[instance.loader] && !loader) {
    throw new Error('Vanilla kütüphaneye mod kurulamaz. Fabric/Quilt/Forge/NeoForge kütüphanesi oluşturun.');
  }
  const resolvedLoader = loader || instance.loader;
  const mc = mcVersion || instance.mcVersion;
  const modsDir = modsDirOf(store, instance);
  P.ensureDir(modsDir);
  const meta = readMeta(store, instance);
  const installed = new Set(Object.values(meta).map((m) => m.projectId).filter(Boolean));
  const seen = new Set();
  const plan = [];

  async function collect(pid, version, depth) {
    if (!pid || seen.has(pid) || depth > 6) return;
    seen.add(pid);
    let v = version;
    if (!v) v = await compatibleVersion(pid, { mcVersion: mc, loader: resolvedLoader });
    if (!v) {
      log('warn', `Uyumlu mod sürümü bulunamadı: ${pid} (${mc}/${resolvedLoader})`);
      return;
    }
    const file = pickFile(v);
    if (!file) return;
    let project = null;
    try {
      project = await getProject(pid);
    } catch {}
    plan.push({
      projectId: pid,
      versionId: v.id,
      versionNumber: v.version_number || '',
      title: project?.title || pid,
      slug: project?.slug || '',
      iconUrl: project?.icon_url || '',
      description: project?.description || '',
      file,
      fileName: safeFileName(file.filename),
      alreadyInstalled: installed.has(pid) || fs.existsSync(path.join(modsDir, safeFileName(file.filename))),
    });
    for (const dep of v.dependencies || []) {
      if (dep.dependency_type !== 'required') continue;
      if (dep.project_id) {
        if (!seen.has(dep.project_id)) await collect(dep.project_id, null, depth + 1);
      } else if (dep.version_id) {
        try {
          const dv = await getVersion(dep.version_id);
          const dpid = dv?.project_id;
          if (dpid && !seen.has(dpid)) await collect(dpid, dv, depth + 1);
        } catch {}
      }
    }
  }

  await collect(projectId, null, 0);
  const pending = plan.filter((p) => !p.alreadyInstalled);
  if (!pending.length) {
    return { installed: [], skipped: plan, message: 'Mod zaten kurulu.' };
  }
  const totalBytes = pending.reduce((sum, p) => sum + (p.file.size || 0), 0);
  progress.start({ phase: 'Modlar indiriliyor', totalBytes, filesTotal: pending.length });
  const downloaded = [];
  for (const item of pending) {
    const dest = path.join(modsDir, item.fileName);
    P.ensureDir(path.dirname(dest));
    log('info', `Mod indiriliyor: ${item.title} ${item.versionNumber}`.trim());
    try {
      await downloadFile(item.file.url, dest, {
        sha1: item.file.hashes?.sha1,
        size: item.file.size,
        onChunk: (n) => progress.addBytes(n),
      });
      meta[item.fileName] = {
        projectId: item.projectId,
        versionId: item.versionId,
        versionNumber: item.versionNumber,
        title: item.title,
        slug: item.slug,
        iconUrl: item.iconUrl,
        description: item.description,
        fileName: item.fileName,
        enabled: true,
        installedAt: Date.now(),
      };
      downloaded.push(item);
      progress.fileDone();
    } catch (e) {
      log('error', `Mod indirilemedi (${item.title}): ${e.message}`);
      progress.fail(e.message);
      throw new Error(`${item.title}: ${e.message}`);
    }
  }
  writeMeta(store, instance, meta);
  progress.finish();
  return { installed: downloaded, skipped: plan.filter((p) => p.alreadyInstalled) };
}

function listInstalledMods(store, instance) {
  const dir = modsDirOf(store, instance);
  const meta = readMeta(store, instance);
  const out = [];
  let files = [];
  try {
    files = fs.readdirSync(dir);
  } catch {}
  for (const fileName of files) {
    if (!/\.jar(\.disabled)?$/i.test(fileName)) continue;
    const enabled = !/\.disabled$/i.test(fileName);
    const info = meta[fileName] || {};
    let size = 0;
    try {
      size = fs.statSync(path.join(dir, fileName)).size;
    } catch {}
    out.push({
      fileName,
      enabled,
      size,
      title: info.title || fileName.replace(/\.jar(\.disabled)?$/i, ''),
      projectId: info.projectId || '',
      versionId: info.versionId || '',
      versionNumber: info.versionNumber || '',
      iconUrl: info.iconUrl || '',
      description: info.description || '',
      installedAt: info.installedAt || 0,
    });
  }
  // Silinmiş dosyaların meta kayıtlarını ayıkla.
  const present = new Set(out.map((m) => m.fileName));
  let changed = false;
  for (const key of Object.keys(meta)) {
    if (!present.has(key)) {
      delete meta[key];
      changed = true;
    }
  }
  if (changed) writeMeta(store, instance, meta);
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

function assertSafeName(fileName) {
  const clean = safeFileName(fileName);
  if (clean !== fileName) throw new Error('Geçersiz mod dosyası.');
  return clean;
}

function removeMod({ store, instance, fileName }) {
  const name = assertSafeName(fileName);
  const dir = modsDirOf(store, instance);
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) throw new Error('Mod dosyası bulunamadı.');
  fs.rmSync(file, { force: true });
  const meta = readMeta(store, instance);
  delete meta[name];
  writeMeta(store, instance, meta);
  return listInstalledMods(store, instance);
}

function toggleMod({ store, instance, fileName, enabled }) {
  const name = assertSafeName(fileName);
  const dir = modsDirOf(store, instance);
  const source = path.join(dir, name);
  if (!fs.existsSync(source)) throw new Error('Mod dosyası bulunamadı.');
  const isEnabled = !/\.disabled$/i.test(name);
  const want = typeof enabled === 'boolean' ? enabled : !isEnabled;
  let targetName = name;
  if (want && !isEnabled) targetName = name.replace(/\.disabled$/i, '');
  if (!want && isEnabled) targetName = `${name}.disabled`;
  if (targetName !== name) fs.renameSync(source, path.join(dir, targetName));
  const meta = readMeta(store, instance);
  if (meta[name]) {
    meta[targetName] = { ...meta[name], fileName: targetName, enabled: want };
    delete meta[name];
    writeMeta(store, instance, meta);
  }
  return listInstalledMods(store, instance);
}

module.exports = {
  API,
  LOADER_CATEGORY,
  searchMods,
  getProject,
  projectVersions,
  installMod,
  listInstalledMods,
  removeMod,
  toggleMod,
  modsDirOf,
};
