'use strict';

/**
 * Tarayıcıda (Electron dışında) önizleme için sahte API.
 * index.html mock.js'i app.js'ten önce yükler; window.cametist varsa hiçbir şey yapmaz.
 */
(() => {
  if (window.cametist) return;

  const now = Date.now();
  const day = 86400000;
  const listeners = {
    progress: new Set(),
    log: new Set(),
    state: new Set(),
    authDevice: new Set(),
    authStatus: new Set(),
    launch: new Set(),
  };
  const emit = (key, payload) => listeners[key].forEach((cb) => cb(payload));

  const settings = {
    gameDir: '/home/steve/Cametist',
    javaPath: '',
    memoryMB: 6144,
    jvmArgs: '',
    extraArgs: '',
    width: 1280,
    height: 720,
    fullscreen: false,
    closeOnLaunch: false,
    concurrency: 8,
    mirror: 'official',
    msClientId: '',
    lastVersion: '1.21.4',
    language: '',
    dedicatedGpu: false,
  };

  // Önizleme ilk açılış akışını (dil + hesap) gösterir.
  const accounts = [];
  let selectedAccountId = null;

  const LOADERS = {
    vanilla: { label: 'Vanilla', experimental: false },
    fabric: { label: 'Fabric', experimental: false },
    quilt: { label: 'Quilt', experimental: false },
    forge: { label: 'Forge', experimental: true },
    neoforge: { label: 'NeoForge', experimental: true },
  };

  const instances = [
    {
      id: 'lib-fabric',
      name: 'Fabric Macera',
      mcVersion: '1.21.4',
      loader: 'fabric',
      loaderVersion: '0.20.1',
      versionId: 'fabric-loader-0.20.1-1.21.4',
      loaderLabel: 'Fabric',
      modCount: 2,
      dir: '/home/steve/Cametist/instances/lib-fabric',
      lastPlayedAt: now - day,
      createdAt: now - 8 * day,
    },
    {
      id: 'lib-vanilla',
      name: 'Vanilla 1.21.4',
      mcVersion: '1.21.4',
      loader: 'vanilla',
      loaderVersion: '1.21.4',
      versionId: '1.21.4',
      loaderLabel: 'Vanilla',
      modCount: 0,
      dir: '/home/steve/Cametist/instances/lib-vanilla',
      lastPlayedAt: null,
      createdAt: now - 3 * day,
    },
  ];
  let selectedInstanceId = 'lib-fabric';

  const modrinth = [
    {
      id: 'AANobbMI',
      slug: 'sodium',
      title: 'Sodium',
      description: 'Modern rendering engine and optimizations for Minecraft.',
      author: 'JellySquid',
      downloads: 48213774,
      iconUrl: '',
      categories: ['fabric', 'optimization'],
    },
    {
      id: 'P7dR8mSH',
      slug: 'fabric-api',
      title: 'Fabric API',
      description: 'Essential hooks and interoperability for Fabric mods.',
      author: 'FabricMC',
      downloads: 38102933,
      iconUrl: '',
      categories: ['fabric'],
    },
    {
      id: 'gvQqBUqZ',
      slug: 'lithium',
      title: 'Lithium',
      description: 'No-compromises game logic and performance optimization mod.',
      author: 'JellySquid',
      downloads: 22440913,
      iconUrl: '',
      categories: ['fabric', 'optimization'],
    },
    {
      id: '5ZwdcRci',
      slug: 'iris',
      title: 'Iris Shaders',
      description: 'A modern shader pack loader compatible with OptiFine shaders.',
      author: 'IrisShaders',
      downloads: 18129338,
      iconUrl: '',
      categories: ['fabric', 'shaders'],
    },
    {
      id: 'YL57xq9U',
      slug: 'modmenu',
      title: 'Mod Menu',
      description: 'Adds a mod menu to view and configure your mods.',
      author: 'TerraformersMC',
      downloads: 19538182,
      iconUrl: '',
      categories: ['fabric'],
    },
  ];

  const installedMods = {
    'lib-fabric': [
      {
        fileName: 'sodium-fabric-0.6.13+mc1.21.4.jar',
        title: 'Sodium',
        projectId: 'AANobbMI',
        versionId: 'sodium-1',
        versionNumber: 'mc1.21.4-0.6.13',
        iconUrl: '',
        enabled: true,
        size: 921344,
        installedAt: now - day,
      },
      {
        fileName: 'fabric-api-0.114.0+1.21.4.jar.disabled',
        title: 'Fabric API',
        projectId: 'P7dR8mSH',
        versionId: 'fabric-api-1',
        versionNumber: '0.114.0+1.21.4',
        iconUrl: '',
        enabled: false,
        size: 2048112,
        installedAt: now - 2 * day,
      },
    ],
    'lib-vanilla': [],
  };

  const raw = [
    ['26.4-snapshot-8', 'snapshot', '2026-11-12', 0],
    ['26.3', 'release', '2026-10-27', 0],
    ['26.2', 'release', '2026-09-16', 0],
    ['26.1', 'release', '2026-08-05', 0],
    ['1.21.10', 'release', '2026-06-17', 0],
    ['1.21.9', 'release', '2026-04-28', 0],
    ['1.21.8', 'release', '2026-03-11', 0],
    ['1.21.7', 'release', '2026-01-21', 0],
    ['25.4-snapshot-3', 'snapshot', '2025-12-10', 0],
    ['1.21.6', 'release', '2025-11-19', 0],
    ['1.21.5', 'release', '2025-09-30', 0],
    ['1.21.4', 'release', '2024-12-03', 612 * 1048576],
    ['1.21.3', 'release', '2024-10-23', 0],
    ['1.21.1', 'release', '2024-08-08', 0],
    ['1.20.6', 'release', '2024-04-29', 0],
    ['1.20.1', 'release', '2023-06-12', 0],
    ['1.19.4', 'release', '2023-03-14', 0],
    ['1.18.2', 'release', '2022-02-28', 0],
    ['1.16.5', 'release', '2021-01-14', 0],
    ['1.12.2', 'release', '2017-09-18', 0],
    ['1.8.9', 'release', '2015-12-09', 0],
    ['1.7.10', 'release', '2014-06-26', 0],
    ['1.5.2', 'release', '2013-05-02', 0],
    ['b1.7.3', 'old_beta', '2011-07-08', 0],
    ['a1.2.6', 'old_alpha', '2010-12-02', 0],
  ];

  const versions = raw.map(([id, type, date, sizeBytes], i) => ({
    id,
    type,
    releaseTime: new Date(date).toISOString(),
    installed: id === '1.21.4',
    installedAt: id === '1.21.4' ? now - 2 * day : null,
    sizeBytes: sizeBytes || null,
    _order: i,
  }));

  const javas = [
    { path: '/usr/lib/jvm/java-21-openjdk/bin/java', version: '21.0.7', major: 21, vendor: 'Temurin' },
    { path: '/usr/lib/jvm/java-17-openjdk/bin/java', version: '17.0.15', major: 17, vendor: 'OpenJDK' },
    { path: '/usr/lib/jvm/java-8-openjdk/bin/java', version: '1.8.0_442', major: 8, vendor: 'OpenJDK' },
  ];

  const statePayload = () => ({
    settings: { ...settings },
    accounts: accounts.map((a) => ({ ...a })),
    selectedAccountId,
    selectedAccount: accounts.find((a) => a.id === selectedAccountId) || null,
    gameDir: settings.gameDir,
    installed: versions.filter((v) => v.installed).map((v) => ({
      id: v.id,
      installed: true,
      installedAt: v.installedAt,
      sizeBytes: v.sizeBytes,
    })),
    mirrors: [
      { id: 'official', name: 'Resmî (Mojang)' },
      { id: 'bmclapi', name: 'BMCLAPI (ayna)' },
    ],
    versions: { installed: versions.filter((v) => v.installed).map((v) => v.id) },
    instances: instances.map((i) => ({ ...i, modCount: (installedMods[i.id] || []).length })),
    selectedInstanceId,
    loaders: LOADERS,
    env: {
      platform: 'linux',
      arch: 'x64',
      versions: { electron: '45.3.1', node: '22.20.0', chrome: '144.0.0.0' },
      userData: '/home/steve/.config/Cametist',
      appVersion: '1.0.0',
    },
  });

  let timer = null;
  let action = null;

  function stopTimer() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function simulate({ id, launch, instanceId = null, force = false }) {
    action = id;
    stopTimer();
    let percent = 0;
    let bytesDone = 0;
    let phase = launch ? 'Dosyalar doğrulanıyor' : 'Dosyalar doğrulanıyor';
    const total = 612 * 1048576;
    emit('log', { level: 'info', message: `${id} hazırlanıyor…`, t: Date.now() });

    timer = setInterval(() => {
      percent = Math.min(100, percent + Math.random() * 9 + 2);
      bytesDone = Math.round((percent / 100) * total);
      if (percent > 58 && percent < 92) phase = 'Dosyalar indiriliyor';
      else if (percent >= 92) phase = launch ? 'Oyun başlatılıyor' : 'Natives çıkarılıyor';
      const snap = {
        type: 'progress',
        active: percent < 100,
        phase,
        versionId: id,
        percent,
        bytesDone,
        totalBytes: total,
        filesDone: Math.round((percent / 100) * 1432),
        filesTotal: 1432,
        speed: 8.4 * 1048576 + Math.random() * 3 * 1048576,
      };
      emit('progress', snap);
      if (percent >= 100) {
        stopTimer();
        action = null;
        accounts[0].name = accounts[0].name || 'Steve';
        const v = versions.find((x) => x.id === id);
        if (v) {
          v.installed = true;
          v.installedAt = Date.now();
          v.sizeBytes = v.sizeBytes || total;
        }
        emit('state', statePayload());
        if (launch) {
          emit('log', { level: 'info', message: `Java: /usr/lib/jvm/java-21-openjdk/bin/java`, t: Date.now() });
          emit('log', {
            level: 'debug',
            message: `-Xmx6144M -Xms1024M -Djava.library.path=…/natives -cp … net.minecraft.client.main.Main --username Steve`,
            t: Date.now(),
          });
          emit('launch', { state: 'started', versionId: id, instanceId, pid: 4242 });
          if (instanceId) {
            const inst = instances.find((i) => i.id === instanceId);
            if (inst) inst.lastPlayedAt = Date.now();
          }
          emit('log', { level: 'game', message: '[Render thread/INFO]: Setting user: Steve', t: Date.now() });
          emit('log', { level: 'game', message: '[Render thread/INFO]: Backend library: LWJGL version 3.3.3+5', t: Date.now() });
          emit('log', { level: 'game', message: '[Render thread/INFO]: OpenGL info: Vendor: Mesa, Renderer: llvmpipe', t: Date.now() });
          emit('log', { level: 'game', message: '[Render thread/INFO]: Narrator library for x64 successfully loaded', t: Date.now() });
          emit('log', { level: 'game', message: '[Render thread/INFO]: Reloading ResourceManager: vanilla', t: Date.now() });
          emit('log', { level: 'game', message: '[Worker-Main-3/INFO]: Found 0 data packs in /home/steve/Cametist/resourcepacks', t: Date.now() });
          emit('log', { level: 'game', message: '[Render thread/INFO]: Started 10 worker threads', t: Date.now() });
        } else {
          emit('log', { level: 'info', message: `${id} kuruldu. İyi oyunlar!`, t: Date.now() });
        }
      }
    }, 220);
  }

  window.cametist = {
    state: async () => statePayload(),
    appInfo: async () => ({
      ...statePayload().env,
      native: { version: '1.0.0', cpu: 'AMD Ryzen 7 5800X 8-Core', cores: 16, memoryMB: 32768, native: true },
      nativeAvailable: true,
      nativePath: '/home/steve/Cametist/native/bin/cametist-core',
      dataDir: '/home/steve/.config/Cametist',
      logsDir: '/home/steve/.config/Cametist/logs',
    }),
    lastProgress: async () => null,

    versions: {
      list: async () => ({
        ok: true,
        versions: versions.map(({ _order, ...v }) => ({
          ...v,
          installed: !!v.installed,
          sizeBytes: v.sizeBytes || null,
        })),
        latest: { release: '26.3', snapshot: '26.4-snapshot-8' },
      }),
      install: async (id, force) => {
        if (action) throw new Error('Başka bir işlem sürüyor.');
        simulate({ id, launch: false, force });
        return { ok: true, versionId: id };
      },
      launch: async (id) => {
        if (action) throw new Error('Başka bir işlem sürüyor.');
        simulate({ id, launch: true });
        return { ok: true, versionId: id, pid: 4242, java: '/usr/lib/jvm/java-21-openjdk/bin/java' };
      },
      remove: async (id) => {
        const v = versions.find((x) => x.id === id);
        if (v) {
          v.installed = false;
          v.installedAt = null;
        }
        emit('state', statePayload());
        return { ok: true };
      },
    },

    instances: {
      list: async () =>
        instances.map((i) => ({ ...i, modCount: (installedMods[i.id] || []).length })),
      create: async ({ name, mcVersion, loader, loaderVersion }) => {
        const clean = String(name || '').trim();
        if (!clean) throw new Error('Kütüphane adı gerekli.');
        if (instances.some((i) => i.name.toLowerCase() === clean.toLowerCase())) {
          throw new Error('Bu isimde bir kütüphane zaten var.');
        }
        const id = `lib-${instances.length + 1}-${Date.now().toString(36).slice(-4)}`;
        const label = LOADERS[loader]?.label || loader;
        const inst = {
          id,
          name: clean,
          mcVersion,
          loader,
          loaderVersion: loaderVersion || mcVersion,
          versionId:
            loader === 'vanilla' ? mcVersion : `${loader}-loader-${loaderVersion || 'latest'}-${mcVersion}`,
          loaderLabel: label,
          modCount: 0,
          dir: `/home/steve/Cametist/instances/${id}`,
          lastPlayedAt: null,
          createdAt: Date.now(),
        };
        emit('progress', {
          type: 'progress',
          active: true,
          phase: `${label} kuruluyor`,
          percent: 18,
          bytesDone: 12 * 1048576,
          totalBytes: 64 * 1048576,
          filesDone: 4,
          filesTotal: 22,
          speed: 6 * 1048576,
        });
        await new Promise((r) => setTimeout(r, 900));
        instances.push(inst);
        installedMods[id] = [];
        selectedInstanceId = id;
        emit('progress', {
          type: 'progress',
          active: false,
          phase: 'Tamamlandı',
          percent: 100,
          bytesDone: 0,
          totalBytes: 0,
          filesDone: 0,
          filesTotal: 0,
          speed: 0,
        });
        emit('state', statePayload());
        return inst;
      },
      rename: async (id, name) => {
        const inst = instances.find((i) => i.id === id);
        if (!inst) throw new Error('Kütüphane bulunamadı.');
        inst.name = String(name || '').trim() || inst.name;
        emit('state', statePayload());
        return inst;
      },
      remove: async (id, deleteFiles) => {
        const idx = instances.findIndex((i) => i.id === id);
        if (idx >= 0) instances.splice(idx, 1);
        delete installedMods[id];
        if (selectedInstanceId === id) selectedInstanceId = instances[0]?.id || null;
        emit('state', statePayload());
        return { ok: true, deletedFiles: !!deleteFiles };
      },
      select: async (id) => {
        selectedInstanceId = id;
        emit('state', statePayload());
        return instances.find((i) => i.id === id) || null;
      },
      launch: async (id) => {
        const inst = instances.find((i) => i.id === id);
        if (!inst) throw new Error('Kütüphane bulunamadı.');
        if (action) throw new Error('Başka bir işlem sürüyor.');
        simulate({ id: inst.versionId, launch: true, instanceId: id });
        return { ok: true, versionId: inst.versionId, instanceId: id, pid: 4242 };
      },
      openDir: async (id) => ({ ok: true, dir: `/home/steve/Cametist/instances/${id}` }),
    },

    loaders: {
      versions: async (loader, mcVersion) => {
        const map = {
          vanilla: [mcVersion],
          fabric: ['0.20.1', '0.19.0', '0.16.10', '0.15.11'],
          quilt: ['0.30.0', '0.29.1', '0.27.1', '0.26.0'],
          forge: ['54.1.22', '54.1.20', '54.1.18', '54.1.0'],
          neoforge: ['21.4.161', '21.4.158', '21.4.155', '21.4.150'],
        };
        await new Promise((r) => setTimeout(r, 350));
        return { ok: true, versions: map[loader] || [] };
      },
    },

    mods: {
      search: async ({ query = '', mcVersion = '', loader = '', limit = 20 }) => {
        await new Promise((r) => setTimeout(r, 420));
        const q = String(query || '').toLowerCase();
        const hits = modrinth.filter(
          (m) =>
            (!q ||
              m.title.toLowerCase().includes(q) ||
              m.description.toLowerCase().includes(q) ||
              m.slug.includes(q)) &&
            (loader !== 'fabric' || m.categories.includes('fabric'))
        );
        return { ok: true, hits: hits.slice(0, limit), total: hits.length, offset: 0, limit };
      },
      list: async (instanceId) => (installedMods[instanceId] || []).map((m) => ({ ...m })),
      install: async (instanceId, projectId) => {
        const project = modrinth.find((m) => m.id === projectId);
        const list = installedMods[instanceId] || (installedMods[instanceId] = []);
        if (!project) throw new Error('Mod bulunamadı.');
        if (list.some((m) => m.projectId === projectId)) {
          return { ok: true, message: 'Mod zaten kurulu.', installed: [], skipped: [] };
        }
        emit('progress', {
          type: 'progress',
          active: true,
          phase: 'Modlar indiriliyor',
          percent: 35,
          bytesDone: 520000,
          totalBytes: 1500000,
          filesDone: 1,
          filesTotal: 2,
          speed: 2.4 * 1048576,
        });
        await new Promise((r) => setTimeout(r, 900));
        list.push({
          fileName: `${project.slug}-1.0.0.jar`,
          title: project.title,
          projectId: project.id,
          versionId: `${project.slug}-1`,
          versionNumber: '1.0.0',
          iconUrl: project.iconUrl,
          enabled: true,
          size: 750000,
          installedAt: Date.now(),
        });
        emit('progress', {
          type: 'progress',
          active: false,
          phase: 'Tamamlandı',
          percent: 100,
          bytesDone: 0,
          totalBytes: 0,
          filesDone: 0,
          filesTotal: 0,
          speed: 0,
        });
        emit('state', statePayload());
        return { ok: true, installed: [project], skipped: [] };
      },
      remove: async (instanceId, fileName) => {
        const list = installedMods[instanceId] || [];
        installedMods[instanceId] = list.filter((m) => m.fileName !== fileName);
        emit('state', statePayload());
        return installedMods[instanceId].map((m) => ({ ...m }));
      },
      toggle: async (instanceId, fileName, enabled) => {
        const list = installedMods[instanceId] || [];
        const mod = list.find((m) => m.fileName === fileName);
        if (mod) {
          const want = typeof enabled === 'boolean' ? enabled : !mod.enabled;
          mod.enabled = want;
          mod.fileName = want
            ? mod.fileName.replace(/\.disabled$/, '')
            : mod.fileName.endsWith('.disabled')
              ? mod.fileName
              : `${mod.fileName}.disabled`;
        }
        emit('state', statePayload());
        return list.map((m) => ({ ...m }));
      },
    },

    settings: {
      update: async (patch) => {
        Object.assign(settings, patch);
        emit('state', statePayload());
        return { ...settings };
      },
      stat: async () => ({ cores: 16, memoryMB: 32768 }),
    },

    java: { detect: async () => ({ ok: true, javas }) },

    dialog: {
      pickJava: async () => '/usr/lib/jvm/java-21-openjdk/bin/java',
      pickDir: async () => '/home/steve/Cametist',
    },

    accounts: {
      offline: async (name) => {
        const clean = String(name || '').trim();
        if (!/^[A-Za-z0-9_]{3,16}$/.test(clean)) {
          throw new Error('Kullanıcı adı 3-16 karakter olmalı ve sadece harf, rakam, _ içermeli.');
        }
        if (accounts.some((a) => a.name.toLowerCase() === clean.toLowerCase())) {
          throw new Error('Bu isimde bir hesap zaten var.');
        }
        const account = {
          id: `acc-${accounts.length + 1}`,
          type: 'offline',
          name: clean,
          uuid: '00000000-0000-3000-8000-000000000000',
          createdAt: Date.now(),
        };
        accounts.push(account);
        selectedAccountId = account.id;
        emit('state', statePayload());
        return account;
      },
      microsoftStart: async () => {
        const dc = { userCode: 'Q7X2-K9PM', verificationUri: 'https://microsoft.com/link', expiresIn: 900 };
        emit('authDevice', dc);
        await new Promise((r) => setTimeout(r, 3200));
        const account = {
          id: 'acc-ms',
          type: 'microsoft',
          name: 'AmethystSteve',
          uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5',
          skinUrl: 'https://mc-heads.net/avatar/069a79f444e94726a5befca90e38aaf5/64',
          createdAt: Date.now(),
        };
        const existing = accounts.findIndex((a) => a.type === 'microsoft');
        if (existing >= 0) accounts[existing] = account;
        else accounts.push(account);
        selectedAccountId = account.id;
        emit('authStatus', { state: 'ok' });
        emit('state', statePayload());
        return account;
      },
      select: async (id) => {
        selectedAccountId = id;
        emit('state', statePayload());
      },
      remove: async (id) => {
        const i = accounts.findIndex((a) => a.id === id);
        if (i >= 0) accounts.splice(i, 1);
        if (selectedAccountId === id) selectedAccountId = accounts[0]?.id || null;
        emit('state', statePayload());
      },
    },

    shell: {
      openPath: async () => ({ ok: true }),
      openExternal: async () => ({ ok: true }),
    },

    window: { action: async () => {} },

    copy: (text) => {
      try {
        navigator.clipboard?.writeText(String(text));
      } catch {}
      return true;
    },

    onProgress: (cb) => (listeners.progress.add(cb), () => listeners.progress.delete(cb)),
    onLog: (cb) => (listeners.log.add(cb), () => listeners.log.delete(cb)),
    onState: (cb) => (listeners.state.add(cb), () => listeners.state.delete(cb)),
    onAuthDevice: (cb) => (listeners.authDevice.add(cb), () => listeners.authDevice.delete(cb)),
    onAuthStatus: (cb) => (listeners.authStatus.add(cb), () => listeners.authStatus.delete(cb)),
    onLaunch: (cb) => (listeners.launch.add(cb), () => listeners.launch.delete(cb)),

    platform: { os: 'linux', arch: 'x64', versions: { electron: '45.3.1', node: '22.20.0' } },
  };
})();
