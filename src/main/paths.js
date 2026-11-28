'use strict';

const path = require('path');
const os = require('os');
const fs = require('fs');

const platform = require('./platform');

function electronApp() {
  try {
    const e = require('electron');
    if (e && typeof e === 'object' && e.app && typeof e.app.getPath === 'function') return e.app;
  } catch {
    /* electron dışında (test) çalışıyor olabilir */
  }
  return null;
}

function dataDir() {
  const app = electronApp();
  if (app) {
    try {
      return app.getPath('userData');
    } catch {}
  }
  if (platform.isWindows) {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Cametist');
  }
  if (platform.isMac) {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Cametist');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Cametist');
}

function defaultGameDir() {
  return path.join(os.homedir(), 'Cametist');
}

const cacheDir = () => path.join(dataDir(), 'cache');
const configPath = () => path.join(dataDir(), 'config.json');
const logDir = () => path.join(dataDir(), 'logs');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function mcPaths(gameDir) {
  const root = gameDir || defaultGameDir();
  return {
    root,
    versions: path.join(root, 'versions'),
    libraries: path.join(root, 'libraries'),
    assets: path.join(root, 'assets'),
    objects: path.join(root, 'assets', 'objects'),
    indexes: path.join(root, 'assets', 'indexes'),
    virtual: path.join(root, 'assets', 'virtual'),
    runtime: path.join(root, 'runtime'),
    logs: path.join(root, 'logs'),
  };
}

function versionDir(gameDir, id) {
  return path.join(gameDir, 'versions', id);
}

function markerPath(gameDir, id) {
  return path.join(versionDir(gameDir, id), '.cametist.json');
}

function instancesDir(baseDir) {
  return path.join(baseDir, 'instances');
}

function instanceDir(baseDir, id) {
  return path.join(instancesDir(baseDir), id);
}

function instanceModsDir(baseDir, id) {
  return path.join(instanceDir(baseDir, id), 'mods');
}

function instanceMetaPath(baseDir, id) {
  return path.join(instanceDir(baseDir, id), 'instance.json');
}

function javaBinName() {
  return platform.javaExecutable();
}

module.exports = {
  dataDir,
  defaultGameDir,
  cacheDir,
  configPath,
  logDir,
  ensureDir,
  mcPaths,
  versionDir,
  markerPath,
  instancesDir,
  instanceDir,
  instanceModsDir,
  instanceMetaPath,
  javaBinName,
};
