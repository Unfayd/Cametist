'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, clipboard } = require('electron');

const P = require('./paths');
const { Store } = require('./store');
const native = require('./native');
const desktopIntegration = require('./desktop-integration');
const { Progress } = require('./mc/progress');
const { getVersionManifest, getVersionJson, buildInstallPlan, MIRRORS } = require('./mc/manifest');
const { installVersion, isInstalled, installedInfo, removeVersion, listInstalled } = require('./mc/install');
const { ensureJava, detectJavas } = require('./mc/java');
const { launchGame } = require('./mc/launch');
const { listLoaderVersions, installLoader, LOADER_INFO } = require('./mc/loaders');
const instances = require('./mc/instances');
const mods = require('./mc/mods');
const auth = require('./auth');

app.setName('Cametist');
if (process.platform === 'win32') app.setAppUserModelId('dev.cametist.launcher');
if (process.platform === 'linux') {
  // Pencere yöneticisinin görev çubuğu simgesini .desktop girdisiyle eşlemesi için.
  app.commandLine.appendSwitch('class', 'Cametist');
  app.setDesktopName('cametist.desktop');
}

function appIconPath() {
  const candidates = [];
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'icon.png'));
  candidates.push(path.join(__dirname, '..', '..', 'build', 'icon.png'));
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {}
  }
  return undefined;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let win = null;
let store = null;
let logStream = null;
let running = null;
let installLock = null;
let authLock = null;
let lastProgress = null;

function send(channel, payload) {
  try {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  } catch {}
}

function log(level, message) {
  const line = { level, message: String(message), t: Date.now() };
  const prefix = `[${new Date().toISOString()}] [${level}] `;
  if (level === 'error') console.error(prefix + message);
  else if (level === 'warn') console.warn(prefix + message);
  else console.log(prefix + message);
  if (logStream) {
    try {
      logStream.write(`${prefix}${message}\n`);
    } catch {}
  }
  send('cametist:log', line);
}

function progressEmitter(p) {
  lastProgress = p;
  send('cametist:progress', p);
}

const progress = new Progress(progressEmitter);

function publicState() {
  const accounts = store.accounts.map((a) => ({
    id: a.id,
    type: a.type,
    name: a.name,
    uuid: a.uuid,
    skinUrl: a.skinUrl || null,
    createdAt: a.createdAt,
  }));
  const selected = store.selectedAccount;
  return {
    settings: store.settings,
    accounts,
    selectedAccountId: selected ? selected.id : null,
    selectedAccount: selected
      ? {
          id: selected.id,
          type: selected.type,
          name: selected.name,
          uuid: selected.uuid,
          skinUrl: selected.skinUrl || null,
        }
      : null,
    gameDir: store.settings.gameDir,
    installed: listInstalled(store.settings.gameDir),
    instances: store.instances.map((i) => instances.instanceSummary(store, i)),
    selectedInstanceId: store.selectedInstanceId,
    loaders: LOADER_INFO,
    mirrors: MIRRORS,
    versions: {
      installed: listInstalled(store.settings.gameDir).map((v) => v.id),
    },
    env: {
      platform: process.platform,
      arch: process.arch,
      versions: process.versions,
      userData: P.dataDir(),
      appVersion: app.getVersion(),
    },
  };
}

function broadcastState() {
  send('cametist:state', publicState());
}

function requireGameDir() {
  const dir = store.settings.gameDir || P.defaultGameDir();
  P.ensureDir(dir);
  return dir;
}

function initLogging() {
  try {
    P.ensureDir(P.logDir());
    logStream = fs.createWriteStream(path.join(P.logDir(), 'latest.log'), { flags: 'a' });
    logStream.write(`\n===== Cametist ${app.getVersion()} — ${new Date().toISOString()} =====\n`);
  } catch {}
}

function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 780,
    minWidth: 980,
    minHeight: 640,
    show: false,
    frame: false,
    backgroundColor: '#121110',
    title: 'Cametist',
    icon: appIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    win.show();
    broadcastState();
  });
  win.on('closed', () => {
    win = null;
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });

  win.webContents.on('console-message', (...args) => {
    const level = typeof args[1] === 'number' ? args[1] : args[1]?.level;
    const message = typeof args[2] === 'string' ? args[2] : args[1]?.message;
    if (level === 'error' || level === 'warning' || level >= 2) {
      log(level === 'error' || level >= 3 ? 'error' : 'warn', `[arayüz] ${message}`);
    }
  });

  if (process.argv.includes('--dev')) win.webContents.openDevTools({ mode: 'detach' });
}

async function listVersions(refresh = false) {
  const manifest = await getVersionManifest({ refresh, mirror: store.settings.mirror });
  const installed = new Map(listInstalled(requireGameDir()).map((v) => [v.id, v]));
  const versions = (manifest.versions || []).map((v) => {
    const local = installed.get(v.id);
    return {
      id: v.id,
      type: v.type,
      releaseTime: v.releaseTime,
      url: v.url,
      installed: !!local,
      installedAt: local?.installedAt || null,
      sizeBytes: local?.sizeBytes || null,
    };
  });
  return { versions, latest: manifest.latest, fetchedAt: Date.now() };
}

async function doInstall(versionId, { force = false } = {}) {
  if (installLock) throw new Error('Başka bir sürüm hâlihazırda kuruluyor. Lütfen bekleyin.');
  installLock = versionId;
  try {
    const gameDir = requireGameDir();
    const result = await installVersion({
      gameDir,
      versionId,
      mirror: store.settings.mirror,
      concurrency: store.settings.concurrency,
      progress,
      log,
      force,
    });
    broadcastState();
    return { ok: true, versionId, plan: { sizeBytes: result.plan.totalBytes } };
  } finally {
    installLock = null;
  }
}

async function prepareAccount() {
  let account = store.selectedAccount;
  if (!account) throw new Error('Önce bir hesap seçin veya oluşturun.');
  if (account.type === 'microsoft' && auth.isExpiring(account)) {
    log('info', 'Microsoft oturumu yenileniyor…');
    const refreshed = await auth.refreshAccount(account, store.settings);
    account = store.upsertMicrosoftAccount(refreshed);
    broadcastState();
  }
  return account;
}

async function doLaunch(versionId, { instanceId = null } = {}) {
  if (running) throw new Error('Minecraft zaten çalışıyor.');
  const baseDir = requireGameDir();
  const settings = store.settings;
  const account = await prepareAccount();

  let instance = null;
  let gameDir = baseDir;
  if (instanceId) {
    instance = store.instances.find((i) => i.id === instanceId);
    if (!instance) throw new Error('Kütüphane bulunamadı.');
    gameDir = instances.ensureInstanceDirs(baseDir, instance.id);
    versionId = instance.versionId || instance.mcVersion;
    if (!isInstalled(baseDir, versionId)) {
      log('info', `${instance.name} sürümü eksik; yükleyici yeniden kuruluyor.`);
      const res = await installLoader({
        baseDir,
        mcVersion: instance.mcVersion,
        loader: instance.loader,
        loaderVersion: instance.loaderVersion,
        settings,
        progress,
        log,
      });
      versionId = res.versionId;
      instance = store.updateInstance(instance.id, {
        versionId: res.versionId,
        loaderVersion: res.loaderVersion,
      });
    }
  }

  if (!isInstalled(baseDir, versionId)) {
    log('info', `${versionId} kurulu değil; önce indiriliyor.`);
    await doInstall(versionId, { force: false });
  }

  const versionJson = await getVersionJson(versionId, { gameDir: baseDir, mirror: settings.mirror });
  if (!versionJson?.id) throw new Error(`Sürüm bilgisi okunamadı: ${versionId}`);
  const plan = await buildInstallPlan(versionJson, {
    gameDir: baseDir,
    mirror: settings.mirror,
    assetsFromDisk: true,
  });

  const java = await ensureJava({
    gameDir: baseDir,
    versionJson,
    settings,
    progress,
    log,
    concurrency: settings.concurrency,
  });
  progress.setPhase('Oyun başlatılıyor', { totalBytes: 0 });

  const launched = launchGame({
    versionJson,
    plan,
    gameDir,
    baseDir,
    auth: account,
    javaPath: java.path,
    settings,
    launcherVersion: app.getVersion(),
    onLog: (level, message) => log(level, message),
  });

  running = { child: launched.child, versionId, instanceId, gameDir, startedAt: Date.now() };
  if (instance) instances.touchInstance(store, instance.id);
  broadcastState();
  progress.reset();
  send('cametist:launch', {
    state: 'started',
    versionId,
    instanceId,
    pid: launched.child.pid,
    java: java.path,
  });
  send('cametist:progress', { type: 'progress', active: false, phase: '', percent: 0 });
  if (settings.closeOnLaunch && win) win.minimize();

  launched.done.then((result) => {
    running = null;
    send('cametist:launch', {
      state: 'exited',
      versionId,
      instanceId,
      code: result.code,
      signal: result.signal,
    });
    if (result.code && result.code !== 0) {
      log('warn', `Minecraft ${result.code} koduyla kapandı. Ayrıntılar için konsola bakın.`);
    }
    progress.reset();
    send('cametist:progress', { type: 'progress', active: false, phase: '', percent: 0 });
    broadcastState();
  });

  return {
    ok: true,
    versionId,
    instanceId,
    pid: launched.child.pid,
    java: java.path,
    command: launched.command.args,
  };
}

function registerIpc() {
  ipcMain.handle('state:get', () => publicState());

  ipcMain.handle('versions:list', async (_e, refresh) => {
    try {
      return { ok: true, ...(await listVersions(!!refresh)) };
    } catch (e) {
      log('error', `Sürüm listesi alınamadı: ${e.message}`);
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('versions:install', async (_e, { id, force }) => {
    if (!id) throw new Error('Sürüm kimliği gerekli.');
    return doInstall(id, { force: !!force });
  });

  ipcMain.handle('versions:launch', async (_e, { id }) => {
    if (!id) throw new Error('Sürüm kimliği gerekli.');
    return doLaunch(id);
  });

  ipcMain.handle('versions:remove', async (_e, { id }) => {
    if (running?.versionId === id) throw new Error('Çalışan sürüm kaldırılamaz.');
    removeVersion(requireGameDir(), id);
    log('info', `Sürüm kaldırıldı: ${id}`);
    broadcastState();
    return { ok: true };
  });

  /* ---------------- kütüphaneler ---------------- */
  ipcMain.handle('instances:list', async () =>
    store.instances.map((i) => instances.instanceSummary(store, i))
  );

  ipcMain.handle('instances:create', async (_e, payload) => {
    if (installLock) throw new Error('Başka bir kurulum sürüyor. Lütfen bekleyin.');
    installLock = 'instance';
    try {
      const inst = await instances.createInstance({
        store,
        name: payload?.name,
        mcVersion: payload?.mcVersion,
        loader: payload?.loader,
        loaderVersion: payload?.loaderVersion,
        progress,
        log,
      });
      broadcastState();
      return instances.instanceSummary(store, inst);
    } catch (e) {
      progress.fail(e.message);
      log('error', `Kütüphane oluşturulamadı: ${e.message}`);
      throw e;
    } finally {
      installLock = null;
    }
  });

  ipcMain.handle('instances:rename', async (_e, { id, name }) => {
    const inst = instances.renameInstance({ store, id, name });
    broadcastState();
    return inst;
  });

  ipcMain.handle('instances:remove', async (_e, { id, deleteFiles }) => {
    if (running?.instanceId === id) throw new Error('Çalışan kütüphane silinemez.');
    const res = instances.removeInstance({ store, id, deleteFiles: !!deleteFiles });
    broadcastState();
    return { ok: true, ...res };
  });

  ipcMain.handle('instances:select', async (_e, { id }) => {
    const inst = store.selectInstance(id);
    broadcastState();
    return inst;
  });

  ipcMain.handle('instances:launch', async (_e, { id }) => {
    if (!id) throw new Error('Kütüphane kimliği gerekli.');
    const inst = store.instances.find((i) => i.id === id);
    if (!inst) throw new Error('Kütüphane bulunamadı.');
    return doLaunch(inst.versionId || inst.mcVersion, { instanceId: id });
  });

  ipcMain.handle('instances:openDir', async (_e, { id }) => {
    const inst = store.instances.find((i) => i.id === id);
    if (!inst) throw new Error('Kütüphane bulunamadı.');
    const dir = instances.ensureInstanceDirs(requireGameDir(), inst.id);
    await shell.openPath(dir);
    return { ok: true, dir };
  });

  ipcMain.handle('loaders:versions', async (_e, { loader, mcVersion }) => {
    try {
      const list = await listLoaderVersions(loader, mcVersion);
      return { ok: true, versions: list };
    } catch (e) {
      log('warn', `Yükleyici sürümleri alınamadı: ${e.message}`);
      return { ok: false, error: e.message, versions: [] };
    }
  });

  /* ---------------- modlar ---------------- */
  ipcMain.handle('mods:search', async (_e, payload) => {
    try {
      const res = await mods.searchMods(payload || {});
      return { ok: true, ...res };
    } catch (e) {
      log('warn', `Mod araması başarısız: ${e.message}`);
      return { ok: false, error: e.message, hits: [], total: 0 };
    }
  });

  ipcMain.handle('mods:list', async (_e, { instanceId }) => {
    const inst = store.instances.find((i) => i.id === instanceId);
    if (!inst) throw new Error('Kütüphane bulunamadı.');
    return mods.listInstalledMods(store, inst);
  });

  ipcMain.handle('mods:install', async (_e, { instanceId, projectId }) => {
    const inst = store.instances.find((i) => i.id === instanceId);
    if (!inst) throw new Error('Kütüphane bulunamadı.');
    if (!projectId) throw new Error('Mod seçilmedi.');
    try {
      const res = await mods.installMod({
        store,
        instance: inst,
        projectId,
        progress,
        log,
      });
      broadcastState();
      return { ok: true, ...res };
    } catch (e) {
      progress.fail(e.message);
      log('error', `Mod kurulamadı: ${e.message}`);
      throw e;
    }
  });

  ipcMain.handle('mods:remove', async (_e, { instanceId, fileName }) => {
    const inst = store.instances.find((i) => i.id === instanceId);
    if (!inst) throw new Error('Kütüphane bulunamadı.');
    const list = mods.removeMod({ store, instance: inst, fileName });
    log('info', `Mod kaldırıldı: ${fileName}`);
    broadcastState();
    return list;
  });

  ipcMain.handle('mods:toggle', async (_e, { instanceId, fileName, enabled }) => {
    const inst = store.instances.find((i) => i.id === instanceId);
    if (!inst) throw new Error('Kütüphane bulunamadı.');
    const list = mods.toggleMod({ store, instance: inst, fileName, enabled });
    broadcastState();
    return list;
  });

  ipcMain.handle('settings:update', async (_e, patch) => {
    const next = store.updateSettings(patch || {});
    broadcastState();
    return next;
  });

  ipcMain.handle('settings:stat', async () => native.info());

  ipcMain.handle('java:detect', async () => {
    try {
      const list = await detectJavas(store.settings);
      return { ok: true, javas: list };
    } catch (e) {
      return { ok: false, error: e.message, javas: [] };
    }
  });

  ipcMain.handle('dialog:pickJava', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Java çalıştırılabilir dosyasını seç',
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [{ name: 'Java', extensions: ['exe'] }]
          : [{ name: 'Tüm dosyalar', extensions: ['*'] }],
    });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle('dialog:pickDir', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Klasör seç',
      properties: ['openDirectory', 'createDirectory'],
    });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle('accounts:offline', async (_e, { name }) => {
    const account = store.addOfflineAccount(name);
    broadcastState();
    log('info', `Çevrimdışı hesap eklendi: ${account.name}`);
    return account;
  });

  ipcMain.handle('accounts:microsoft:start', async () => {
    if (authLock) throw new Error('Zaten bir giriş denemesi sürüyor.');
    const clientId = String(store.settings.msClientId || '').trim();
    if (!clientId) {
      throw new Error(
        'Microsoft uygulama kimliği ayarlanmamış. Ayarlar > İndirme ve hesap bölümünden bir Azure uygulama kimliği girin.'
      );
    }
    authLock = true;
    try {
      const dc = await auth.startDeviceCode(clientId);
      send('cametist:auth-device', {
        userCode: dc.userCode,
        verificationUri: dc.verificationUri,
        expiresIn: dc.expiresIn,
        message: dc.message,
      });
      const tokens = await auth.pollDeviceCode(clientId, dc.deviceCode, {
        interval: dc.interval,
        expiresIn: dc.expiresIn,
        onPending: () => send('cametist:auth-status', { state: 'pending' }),
      });
      const profile = await auth.completeLogin(tokens, clientId);
      const account = store.upsertMicrosoftAccount(profile);
      log('info', `Microsoft hesabı bağlandı: ${account.name}`);
      broadcastState();
      send('cametist:auth-status', { state: 'ok' });
      return account;
    } catch (e) {
      send('cametist:auth-status', { state: 'error', error: e.message });
      log('error', `Microsoft girişi: ${e.message}`);
      throw e;
    } finally {
      authLock = false;
    }
  });

  ipcMain.handle('accounts:select', async (_e, { id }) => {
    const account = store.selectAccount(id);
    broadcastState();
    return account;
  });

  ipcMain.handle('accounts:remove', async (_e, { id }) => {
    store.removeAccount(id);
    broadcastState();
    return { ok: true };
  });

  ipcMain.handle('shell:openPath', async (_e, p) => {
    const target = p || requireGameDir();
    await shell.openPath(target);
    return { ok: true };
  });

  ipcMain.handle('shell:openExternal', async (_e, url) => {
    if (!/^https?:\/\//i.test(String(url))) throw new Error('Geçersiz adres');
    await shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.handle('window:action', async (_e, action) => {
    if (!win) return;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize();
    else if (action === 'close') win.close();
  });

  ipcMain.handle('app:info', async () => ({
    ...publicState().env,
    native: await native.info(),
    nativeAvailable: native.available(),
    nativePath: native.binaryPath(),
    dataDir: P.dataDir(),
    logsDir: P.logDir(),
  }));

  ipcMain.handle('app:progress', () => lastProgress);

  ipcMain.handle('app:copy', async (_e, text) => {
    clipboard.writeText(String(text ?? ''));
    return true;
  });
}

app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark';
  store = new Store();
  initLogging();
  log('info', `Cametist ${app.getVersion()} başlatıldı`);

  const integration = desktopIntegration.installAppImageDesktopEntry({
    version: app.getVersion(),
  });
  if (integration.installed) {
    log(
      'info',
      `Uygulama menüsü girdisi hazır: ${integration.desktopPath} (${integration.iconCount} simge)`
    );
  }
  if (!native.available()) {
    log(
      'warn',
      'C çekirdeği bulunamadı — yavaş JavaScript yedeği kullanılacak. `npm run build:native` ile derleyin.'
    );
  } else {
    log('info', `C çekirdeği hazır: ${native.binaryPath()}`);
  }
  registerIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (logStream) {
    try {
      logStream.end();
    } catch {}
  }
});

process.on('uncaughtException', (err) => {
  try {
    log('error', `Beklenmeyen hata: ${err?.stack || err}`);
  } catch {}
});
process.on('unhandledRejection', (err) => {
  try {
    log('error', `İşlenmeyen söz reddi: ${err?.stack || err}`);
  } catch {}
});
