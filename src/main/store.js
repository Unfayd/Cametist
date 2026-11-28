'use strict';

/**
 * Basit, atomik JSON ayar deposu.
 * Microsoft yenileme jetonları mümkünse safeStorage ile şifrelenir.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');

const P = require('./paths');

const DEFAULTS = {
  gameDir: P.defaultGameDir(),
  javaPath: '',
  memoryMB: 0, // 0 = otomatik
  jvmArgs: '',
  extraArgs: '',
  width: 1280,
  height: 720,
  fullscreen: false,
  closeOnLaunch: false,
  concurrency: 8,
  mirror: 'official',
  msClientId: '',
  lastVersion: '',
  language: '',
  dedicatedGpu: false,
};

const LANGUAGES = ['tr', 'en', 'ru', 'es', 'it'];
const LOADERS = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'];

function autoMemory() {
  const totalMB = Math.floor(os.totalmem() / (1024 * 1024));
  const target = Math.floor((totalMB * 0.3) / 512) * 512;
  return Math.max(2048, Math.min(8192, target));
}

function safeStorage() {
  try {
    const { safeStorage } = require('electron');
    if (safeStorage && safeStorage.isEncryptionAvailable()) return safeStorage;
  } catch {}
  return null;
}

class Store {
  constructor() {
    this.config = {
      settings: { ...DEFAULTS },
      accounts: [],
      selectedAccountId: null,
      instances: [],
      selectedInstanceId: null,
    };
    this.load();
  }

  load() {
    try {
      const raw = fs.readFileSync(P.configPath(), 'utf8');
      const parsed = JSON.parse(raw);
      this.config.settings = { ...DEFAULTS, ...(parsed.settings || {}) };
      this.config.selectedAccountId = parsed.selectedAccountId || null;
      this.config.accounts = Array.isArray(parsed.accounts) ? parsed.accounts : [];
      this.config.instances = Array.isArray(parsed.instances)
        ? parsed.instances.filter((i) => i && i.id && i.mcVersion)
        : [];
      this.config.selectedInstanceId = parsed.selectedInstanceId || this.config.instances[0]?.id || null;
      this.decryptAccounts(parsed.accounts || []);
    } catch {
      /* ilk çalıştırma */
    }
    if (!this.config.settings.memoryMB) this.config.settings.memoryMB = autoMemory();
    if (!this.config.settings.gameDir) this.config.settings.gameDir = P.defaultGameDir();
    if (!LANGUAGES.includes(this.config.settings.language)) this.config.settings.language = '';
    this.autoPicked = {
      memory: !this._readSettingMemory(),
    };
  }

  _readSettingMemory() {
    try {
      const raw = JSON.parse(fs.readFileSync(P.configPath(), 'utf8'));
      return raw.settings && raw.settings.memoryMB;
    } catch {
      return 0;
    }
  }

  decryptAccounts(rawAccounts) {
    const ss = safeStorage();
    if (!ss) return;
    for (let i = 0; i < rawAccounts.length; i++) {
      const a = rawAccounts[i];
      if (!a || !a.enc) continue;
      try {
        const json = ss.decryptString(Buffer.from(a.enc, 'base64'));
        const secret = JSON.parse(json);
        Object.assign(a, secret);
        delete a.enc;
      } catch {}
    }
  }

  save() {
    const dir = P.ensureDir(P.dataDir());
    const file = path.join(dir, 'config.json');
    const ss = safeStorage();
    const accounts = this.config.accounts.map((a) => {
      const copy = { ...a };
      if (ss && (copy.refreshToken || copy.accessToken)) {
        const secret = {};
        if (copy.refreshToken) secret.refreshToken = copy.refreshToken;
        if (copy.msRefreshToken) secret.msRefreshToken = copy.msRefreshToken;
        if (copy.accessToken) secret.accessToken = copy.accessToken;
        if (copy.expiresAt) secret.expiresAt = copy.expiresAt;
        try {
          copy.enc = ss.encryptString(JSON.stringify(secret)).toString('base64');
          delete copy.refreshToken;
          delete copy.msRefreshToken;
          delete copy.accessToken;
          delete copy.expiresAt;
        } catch {}
      }
      return copy;
    });
    const out = {
      version: 1,
      settings: this.config.settings,
      accounts,
      selectedAccountId: this.config.selectedAccountId,
      instances: this.config.instances,
      selectedInstanceId: this.config.selectedInstanceId,
    };
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2), 'utf8');
    fs.renameSync(tmp, file);
    return out;
  }

  get settings() {
    return this.config.settings;
  }

  get accounts() {
    return this.config.accounts;
  }

  get selectedAccount() {
    return this.config.accounts.find((a) => a.id === this.config.selectedAccountId) || null;
  }

  updateSettings(patch) {
    const next = { ...this.config.settings, ...patch };
    if (!Number.isFinite(next.memoryMB) || next.memoryMB < 1024) next.memoryMB = autoMemory();
    next.concurrency = Math.max(1, Math.min(32, Number(next.concurrency) || 8));
    next.width = Math.max(0, Math.min(7680, Number(next.width) || 0));
    next.height = Math.max(0, Math.min(4320, Number(next.height) || 0));
    next.memoryMB = Math.max(1024, Math.min(65536, Math.round(next.memoryMB)));
    next.dedicatedGpu = !!next.dedicatedGpu;
    if (!LANGUAGES.includes(next.language)) next.language = '';
    this.config.settings = next;
    this.save();
    return next;
  }

  get instances() {
    return this.config.instances;
  }

  get selectedInstance() {
    return this.config.instances.find((i) => i.id === this.config.selectedInstanceId) || null;
  }

  addInstance(data) {
    const name = String(data.name || '').trim().slice(0, 48) || 'Yeni kütüphane';
    const mcVersion = String(data.mcVersion || '').trim();
    if (!mcVersion) throw new Error('Minecraft sürümü gerekli.');
    if (!LOADERS.includes(data.loader)) throw new Error('Geçersiz mod yükleyici.');
    if (this.config.instances.some((i) => i.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('Bu isimde bir kütüphane zaten var.');
    }
    const instance = {
      id: randomUUID(),
      name,
      mcVersion,
      loader: data.loader,
      loaderVersion: data.loaderVersion || '',
      versionId: data.versionId || mcVersion,
      createdAt: Date.now(),
      lastPlayedAt: 0,
    };
    this.config.instances.push(instance);
    this.config.selectedInstanceId = instance.id;
    this.save();
    return instance;
  }

  updateInstance(id, patch) {
    const inst = this.config.instances.find((i) => i.id === id);
    if (!inst) throw new Error('Kütüphane bulunamadı.');
    if (patch.name != null) {
      const name = String(patch.name).trim().slice(0, 48);
      if (!name) throw new Error('Kütüphane adı boş olamaz.');
      if (
        this.config.instances.some(
          (i) => i.id !== id && i.name.toLowerCase() === name.toLowerCase()
        )
      ) {
        throw new Error('Bu isimde bir kütüphane zaten var.');
      }
      inst.name = name;
    }
    if (patch.lastPlayedAt) inst.lastPlayedAt = Number(patch.lastPlayedAt) || Date.now();
    if (patch.versionId) inst.versionId = String(patch.versionId);
    if (patch.loaderVersion) inst.loaderVersion = String(patch.loaderVersion);
    if (patch.mcVersion) inst.mcVersion = String(patch.mcVersion);
    if (patch.loader && LOADERS.includes(patch.loader)) inst.loader = patch.loader;
    this.save();
    return inst;
  }

  removeInstance(id) {
    this.config.instances = this.config.instances.filter((i) => i.id !== id);
    if (this.config.selectedInstanceId === id) {
      this.config.selectedInstanceId = this.config.instances[0]?.id || null;
    }
    this.save();
  }

  selectInstance(id) {
    if (!this.config.instances.some((i) => i.id === id)) throw new Error('Kütüphane bulunamadı.');
    this.config.selectedInstanceId = id;
    this.save();
    return this.selectedInstance;
  }

  addOfflineAccount(name) {
    const clean = String(name || '').trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(clean)) {
      throw new Error('Kullanıcı adı 3-16 karakter olmalı ve sadece harf, rakam, _ içermeli.');
    }
    if (this.config.accounts.some((a) => a.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error('Bu isimde bir hesap zaten var.');
    }
    const account = {
      id: randomUUID(),
      type: 'offline',
      name: clean,
      uuid: offlineUuid(clean),
      createdAt: Date.now(),
    };
    this.config.accounts.push(account);
    this.config.selectedAccountId = account.id;
    this.save();
    return account;
  }

  upsertMicrosoftAccount(profile) {
    const existing = this.config.accounts.find((a) => a.type === 'microsoft' && a.uuid === profile.uuid);
    const account = existing || { id: randomUUID(), type: 'microsoft', createdAt: Date.now() };
    Object.assign(account, profile, { type: 'microsoft' });
    if (!existing) this.config.accounts.push(account);
    this.config.selectedAccountId = account.id;
    this.save();
    return account;
  }

  removeAccount(id) {
    this.config.accounts = this.config.accounts.filter((a) => a.id !== id);
    if (this.config.selectedAccountId === id) {
      this.config.selectedAccountId = this.config.accounts[0]?.id || null;
    }
    this.save();
  }

  selectAccount(id) {
    if (!this.config.accounts.some((a) => a.id === id)) throw new Error('Hesap bulunamadı.');
    this.config.selectedAccountId = id;
    this.save();
    return this.selectedAccount;
  }
}

/** Java'nın UUID.nameUUIDFromBytes("OfflinePlayer:<ad>") eşleniği. */
function offlineUuid(name) {
  const crypto = require('crypto');
  const b = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  b[6] = (b[6] & 0x0f) | 0x30;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

module.exports = { Store, offlineUuid, autoMemory, DEFAULTS, LANGUAGES, LOADERS };
