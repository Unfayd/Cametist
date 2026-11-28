'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function on(channel, callback) {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => {
    try {
      ipcRenderer.removeListener(channel, handler);
    } catch {}
  };
}

contextBridge.exposeInMainWorld('cametist', {
  state: () => ipcRenderer.invoke('state:get'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  lastProgress: () => ipcRenderer.invoke('app:progress'),

  versions: {
    list: (refresh = false) => ipcRenderer.invoke('versions:list', refresh),
    install: (id, force = false) => ipcRenderer.invoke('versions:install', { id, force }),
    launch: (id) => ipcRenderer.invoke('versions:launch', { id }),
    remove: (id) => ipcRenderer.invoke('versions:remove', { id }),
  },

  instances: {
    list: () => ipcRenderer.invoke('instances:list'),
    create: (payload) => ipcRenderer.invoke('instances:create', payload),
    rename: (id, name) => ipcRenderer.invoke('instances:rename', { id, name }),
    remove: (id, deleteFiles = false) =>
      ipcRenderer.invoke('instances:remove', { id, deleteFiles }),
    select: (id) => ipcRenderer.invoke('instances:select', { id }),
    launch: (id) => ipcRenderer.invoke('instances:launch', { id }),
    openDir: (id) => ipcRenderer.invoke('instances:openDir', { id }),
  },

  loaders: {
    versions: (loader, mcVersion) => ipcRenderer.invoke('loaders:versions', { loader, mcVersion }),
  },

  mods: {
    search: (payload) => ipcRenderer.invoke('mods:search', payload),
    list: (instanceId) => ipcRenderer.invoke('mods:list', { instanceId }),
    install: (instanceId, projectId) =>
      ipcRenderer.invoke('mods:install', { instanceId, projectId }),
    remove: (instanceId, fileName) =>
      ipcRenderer.invoke('mods:remove', { instanceId, fileName }),
    toggle: (instanceId, fileName, enabled) =>
      ipcRenderer.invoke('mods:toggle', { instanceId, fileName, enabled }),
  },

  settings: {
    update: (patch) => ipcRenderer.invoke('settings:update', patch),
    stat: () => ipcRenderer.invoke('settings:stat'),
  },

  java: {
    detect: () => ipcRenderer.invoke('java:detect'),
  },

  dialog: {
    pickJava: () => ipcRenderer.invoke('dialog:pickJava'),
    pickDir: () => ipcRenderer.invoke('dialog:pickDir'),
  },

  accounts: {
    offline: (name) => ipcRenderer.invoke('accounts:offline', { name }),
    microsoftStart: () => ipcRenderer.invoke('accounts:microsoft:start'),
    select: (id) => ipcRenderer.invoke('accounts:select', { id }),
    remove: (id) => ipcRenderer.invoke('accounts:remove', { id }),
  },

  shell: {
    openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
    openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  },

  window: {
    action: (action) => ipcRenderer.invoke('window:action', action),
  },

  copy: (text) => ipcRenderer.invoke('app:copy', text),

  onProgress: (cb) => on('cametist:progress', cb),
  onLog: (cb) => on('cametist:log', cb),
  onState: (cb) => on('cametist:state', cb),
  onAuthDevice: (cb) => on('cametist:auth-device', cb),
  onAuthStatus: (cb) => on('cametist:auth-status', cb),
  onLaunch: (cb) => on('cametist:launch', cb),

  platform: {
    os: process.platform,
    arch: process.arch,
    versions: process.versions,
  },
});
