'use strict';

/**
 * Kütüphane (instance) yönetimi.
 * Paylaşılan kök: settings.gameDir (assets/libraries/versions/runtime)
 * Kütüphane dizini: <gameDir>/instances/<id> (mods/saves/config/...)
 */
const fs = require('fs');
const path = require('path');

const P = require('../paths');
const { installLoader, LOADER_INFO } = require('./loaders');

const RESERVED_DIRS = ['mods', 'saves', 'config', 'resourcepacks', 'shaderpacks', 'logs', 'crash-reports'];

function baseDirOf(store) {
  return store.config.settings.gameDir || P.defaultGameDir();
}

function ensureInstanceDirs(baseDir, id) {
  const dir = P.instanceDir(baseDir, id);
  P.ensureDir(dir);
  for (const sub of RESERVED_DIRS) P.ensureDir(path.join(dir, sub));
  return dir;
}

function writeInstanceMeta(baseDir, instance) {
  writeMeta(P.instanceMetaPath(baseDir, instance.id), instance);
}

function writeMeta(file, data) {
  P.ensureDir(path.dirname(file));
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function instancePath(store, instance) {
  return P.instanceDir(baseDirOf(store), instance.id);
}

function validateLoader(loader) {
  if (!LOADER_INFO[loader]) throw new Error('Geçersiz mod yükleyici.');
}

async function createInstance({
  store,
  name,
  mcVersion,
  loader,
  loaderVersion,
  progress,
  log = () => {},
}) {
  const cleanName = String(name || '').trim().slice(0, 48);
  const cleanVersion = String(mcVersion || '').trim();
  const resolvedLoader = loader || 'vanilla';
  if (!cleanName) throw new Error('Kütüphane adı gerekli.');
  if (!cleanVersion) throw new Error('Minecraft sürümü gerekli.');
  validateLoader(resolvedLoader);
  if (store.instances.some((i) => i.name.toLowerCase() === cleanName.toLowerCase())) {
    throw new Error('Bu isimde bir kütüphane zaten var.');
  }

  const baseDir = baseDirOf(store);
  P.ensureDir(baseDir);

  // Önce yükleyiciyi kur; başarısız olursa kütüphane kaydı oluşturma.
  const installed = await installLoader({
    baseDir,
    mcVersion: cleanVersion,
    loader: resolvedLoader,
    loaderVersion,
    settings: store.config.settings,
    progress,
    log,
  });

  const instance = store.addInstance({
    name: cleanName,
    mcVersion: cleanVersion,
    loader: resolvedLoader,
    loaderVersion: installed.loaderVersion || '',
    versionId: installed.versionId,
  });
  ensureInstanceDirs(baseDir, instance.id);
  writeInstanceMeta(baseDir, instance);
  log('info', `Kütüphane oluşturuldu: ${instance.name} (${instance.mcVersion}, ${resolvedLoader})`);
  return instance;
}

function removeInstance({ store, id, deleteFiles = false }) {
  const instance = store.instances.find((i) => i.id === id);
  if (!instance) throw new Error('Kütüphane bulunamadı.');
  const dir = instancePath(store, instance);
  store.removeInstance(id);
  if (deleteFiles) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) {
      throw new Error(`Kütüphane kaydı silindi ancak dosyalar silinemedi: ${e.message}`);
    }
  }
  return { deletedFiles: !!deleteFiles };
}

function renameInstance({ store, id, name }) {
  return store.updateInstance(id, { name });
}

function touchInstance(store, id) {
  return store.updateInstance(id, { lastPlayedAt: Date.now() });
}

function instanceSummary(store, instance) {
  const dir = instancePath(store, instance);
  let modCount = 0;
  try {
    modCount = fs
      .readdirSync(path.join(dir, 'mods'))
      .filter((f) => /\.jar(\.disabled)?$/i.test(f)).length;
  } catch {}
  return {
    ...instance,
    dir,
    modCount,
    loaderLabel: LOADER_INFO[instance.loader]?.label || instance.loader,
  };
}

module.exports = {
  RESERVED_DIRS,
  baseDirOf,
  ensureInstanceDirs,
  writeInstanceMeta,
  createInstance,
  removeInstance,
  renameInstance,
  touchInstance,
  instancePath,
  instanceSummary,
};
