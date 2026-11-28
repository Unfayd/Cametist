'use strict';

/**
 * Sürüm kurulumu: istemci jar'ı, kütüphaneler, varlıklar, log yapılandırması
 * ve eski sürümler için natives çıkarma.
 */
const fs = require('fs');
const path = require('path');

const P = require('../paths');
const { getVersionJson, buildInstallPlan, flattenFiles, writeJson, readJson } = require('./manifest');
const { downloadFile } = require('../http');
const native = require('../native');

async function pool(items, limit, worker) {
  let next = 0;
  let failure = null;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (;;) {
      if (failure) return;
      const index = next++;
      if (index >= items.length) return;
      try {
        await worker(items[index], index);
      } catch (e) {
        failure = failure || e;
        throw e;
      }
    }
  });
  const results = await Promise.allSettled(runners);
  const rejected = results.find((r) => r.status === 'rejected');
  if (rejected) throw rejected.reason;
}

function relOf(gameDir, absPath) {
  return path.relative(gameDir, absPath).split(path.sep).join('/');
}

function asEntry(item) {
  return { path: item.path, rel: item.rel, size: item.size, sha1: item.sha1 };
}

function existsOk(entry) {
  try {
    const st = fs.statSync(entry.path);
    if (!st.isFile()) return false;
    if (entry.size && st.size !== entry.size) return false;
    return true;
  } catch {
    return false;
  }
}

/** Installer tarafından üretilen dosyalar sürümden sürüme farklı sıkıştırılabilir. */
function existsLoose(entry) {
  try {
    const st = fs.statSync(entry.path);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

async function installVersion({
  gameDir,
  versionId,
  mirror = 'official',
  concurrency = 8,
  progress,
  log = () => {},
  force = false,
}) {
  const id = versionId;
  log('info', `Sürüm hazırlanıyor: ${id}`);
  const versionJson = await getVersionJson(id, { mirror, gameDir });
  const plan = await buildInstallPlan(versionJson, { gameDir, mirror });

  const vdir = P.versionDir(gameDir, id);
  P.ensureDir(vdir);
  const versionJsonFile = path.join(vdir, `${id}.json`);
  if (!readJson(versionJsonFile)) writeJson(versionJsonFile, versionJson);

  const markerFile = P.markerPath(gameDir, id);
  const marker = readJson(markerFile);
  const fast = !!marker && !force;

  // 1) Zorunlu dosyalar: boyut + SHA-1 doğrulaması (C çekirdeği)
  progress.start({ phase: 'Dosyalar doğrulanıyor', versionId: id });
  const essentialFiles = flattenFiles(plan);
  // Hash'siz girdiler (bazı Forge/NeoForge kitaplıkları) yalnızca varlık + boyutla denetlenir.
  // Installer'ın ürettiği jar'larda ise sadece dosyanın var olması yeterlidir.
  const hashedFiles = essentialFiles.filter((f) => f.sha1 && !f.generated);
  const unhashedFiles = essentialFiles.filter((f) => !f.sha1 && !f.generated);
  const generatedFiles = essentialFiles.filter((f) => f.generated);
  const badFiles = new Map();
  const badHashed = await native.verify(gameDir, hashedFiles.map(asEntry));
  for (const [i, v] of badHashed) badFiles.set(hashedFiles[i], v);
  for (const f of unhashedFiles) {
    if (!existsOk(f)) badFiles.set(f, { code: 1 });
  }
  for (const f of generatedFiles) {
    if (!existsLoose(f)) badFiles.set(f, { code: 1 });
  }

  // 2) Varlık nesneleri
  const objects = plan.assets ? plan.assets.objects : [];
  const objectEntries = objects.map((o) => ({ path: o.path, rel: o.rel, size: o.size, sha1: o.hash }));
  const badObjects = new Map();
  if (objects.length) {
    progress.setPhase('Varlıklar denetleniyor', { filesTotal: objects.length });
    if (fast) {
      // Hızlı yol: sadece varlık + boyut (hash hesaplamadan)
      objects.forEach((o, i) => {
        if (!existsOk(o)) badObjects.set(i, { code: 1 });
      });
    } else {
      const objBad = await native.verify(gameDir, objectEntries);
      for (const [i, v] of objBad) badObjects.set(i, v);
    }
  }

  // 3) İndirilecekler
  const queue = [];
  for (const f of badFiles.keys()) queue.push(f);
  for (const [index] of badObjects) queue.push(objects[index]);

  const deduped = new Map();
  for (const f of queue) deduped.set(f.rel, f);
  const downloads = [...deduped.values()];
  const totalBytes = downloads.reduce((sum, f) => sum + (f.size || 0), 0);

  log(
    'info',
    `${downloads.length} dosya indirilecek (${(totalBytes / 1048576).toFixed(1)} MB), ${essentialFiles.length} dosya denetlendi.`
  );

  if (downloads.length) {
    progress.setPhase('Dosyalar indiriliyor', { totalBytes, filesTotal: downloads.length });
    let doneBytes = 0;
    await pool(downloads, concurrency, async (file) => {
      const url = file.url;
      try {
        await downloadFile(url, file.path, {
          sha1: file.sha1,
          size: file.size,
          onChunk: (n) => {
            doneBytes += n;
            progress.addBytes(n);
          },
        });
        progress.fileDone();
      } catch (e) {
        throw new Error(`${file.rel}: ${e.message}`);
      }
    });
  }

  // 4) Eski sürümler için sanal varlık dizini / resources eşlemesi
  if (plan.assets) {
    const { indexId, objects: assetObjects, virtual, mapToResources } = plan.assets;
    if (virtual) {
      progress.setPhase('Eski varlıklar hazırlanıyor', { totalBytes: 0, filesTotal: assetObjects.length });
      const virtDir = path.join(gameDir, 'assets', 'virtual', indexId);
      P.ensureDir(virtDir);
      for (const obj of assetObjects) {
        const dest = path.join(virtDir, obj.name);
        if (fs.existsSync(dest)) {
          progress.fileDone();
          continue;
        }
        P.ensureDir(path.dirname(dest));
        try {
          fs.linkSync(obj.path, dest);
        } catch {
          try {
            fs.copyFileSync(obj.path, dest);
          } catch (e) {
            log('warn', `Varlık kopyalanamadı: ${obj.name}`);
          }
        }
        progress.fileDone();
      }
    }
    if (mapToResources) {
      progress.setPhase('Kaynaklar eşleniyor', { filesTotal: assetObjects.length });
      const resDir = path.join(gameDir, 'resources');
      for (const obj of assetObjects) {
        const dest = path.join(resDir, obj.name);
        if (fs.existsSync(dest)) {
          progress.fileDone();
          continue;
        }
        P.ensureDir(path.dirname(dest));
        try {
          fs.copyFileSync(obj.path, dest);
        } catch {}
        progress.fileDone();
      }
    }
  }

  // 5) Natives çıkarma (yalnızca eski sürümler)
  const nativesDir = path.join(vdir, 'natives');
  P.ensureDir(nativesDir);
  for (const sub of ['java', 'lwjgl', 'jna', 'netty']) {
    P.ensureDir(path.join(nativesDir, sub));
  }
  if (plan.nativeLibs.length) {
    progress.setPhase('Natives çıkarılıyor', { totalBytes: 0, filesTotal: plan.nativeLibs.length });
    for (const lib of plan.nativeLibs) {
      try {
        await native.unzip(lib.path, nativesDir, { junk: true, excludes: lib.excludes });
        log('info', `Natives çıkarıldı: ${lib.label}`);
      } catch (e) {
        log('warn', `Natives çıkarılamadı (${lib.label}): ${e.message}`);
      }
      progress.fileDone();
    }
  }

  // 6) Kurulum işareti
  const installedAt = Date.now();
  writeJson(markerFile, {
    installedAt,
    versionId: id,
    type: plan.type,
    assetsIndex: plan.assetsIndexId,
    javaMajor: plan.java?.majorVersion || 8,
    sizeBytes: plan.totalBytes,
  });

  progress.finish();
  log('info', `Sürüm hazır: ${id}`);
  return { versionJson, plan, installedAt };
}

function isInstalled(gameDir, id) {
  try {
    if (!fs.existsSync(P.markerPath(gameDir, id))) return false;
    return (
      fs.existsSync(path.join(P.versionDir(gameDir, id), `${id}.json`)) &&
      fs.existsSync(path.join(P.versionDir(gameDir, id), `${id}.jar`))
    );
  } catch {
    return false;
  }
}

function installedInfo(gameDir, id) {
  const marker = readJson(P.markerPath(gameDir, id));
  if (!marker) return null;
  return {
    installed: isInstalled(gameDir, id),
    installedAt: marker.installedAt,
    sizeBytes: marker.sizeBytes || 0,
    type: marker.type,
  };
}

function removeVersion(gameDir, id) {
  const dir = P.versionDir(gameDir, id);
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

function listInstalled(gameDir) {
  const dir = P.mcPaths(gameDir).versions;
  const out = [];
  try {
    for (const name of fs.readdirSync(dir)) {
      const info = installedInfo(gameDir, name);
      if (info?.installed) out.push({ id: name, ...info });
    }
  } catch {}
  return out;
}

module.exports = {
  installVersion,
  isInstalled,
  installedInfo,
  removeVersion,
  listInstalled,
  pool,
  relOf,
};
