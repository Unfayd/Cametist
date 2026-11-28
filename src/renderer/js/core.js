'use strict';

  const api = window.cametist;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const i18n = window.CamI18n || null;
  const T = (key, vars) => (i18n ? i18n.t(key, vars) : key);

  const state = {
    view: 'home',
    settings: {},
    accounts: [],
    selected: null,
    versions: [],
    latest: null,
    versionsLoaded: false,
    installed: new Set(),
    filter: 'release',
    search: '',
    heroId: '',
    action: null,
    progress: null,
    running: null,
    logs: [],
    app: null,
    info: null,
    javas: [],
    formLoaded: false,
    instances: [],
    selectedInstanceId: null,
    loaders: {},
    mods: [],
    modHits: [],
    modsTotal: 0,
    modsQuery: '',
    modsFor: null,
    modBusy: null,
    modsLoading: false,
  };

  /* ---------------- yardımcılar ---------------- */
  const esc = (value) =>
    String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[c]);

  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
    return `${(n / 1073741824).toFixed(2)} GB`;
  }

  function fmtSpeed(n) {
    if (!n) return '';
    return `${fmtBytes(n)}/sn`;
  }

  function fmtDate(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    const lang = i18n ? i18n.getLanguage() : 'tr';
    const locale = { tr: 'tr-TR', en: 'en-GB', ru: 'ru-RU', es: 'es-ES', it: 'it-IT' }[lang] || 'tr-TR';
    try {
      return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      return d.toISOString().slice(0, 10);
    }
  }

  function typeLabel(type) {
    if (type === 'release') return 'Release';
    if (type === 'snapshot') return 'Snapshot';
    if (type === 'old_beta') return 'Beta';
    if (type === 'old_alpha') return 'Alpha';
    return type || 'Bilinmiyor';
  }

  function typeClass(type) {
    if (type === 'release') return 'release';
    if (type === 'snapshot') return 'snapshot';
    return 'old';
  }

  function pillClass(type) {
    if (type === 'release') return '';
    if (type === 'snapshot') return 'snapshot';
    return 'old';
  }

  const cleanError = (e) =>
    String((e && e.message) || e || 'Bilinmeyen hata')
      .replace(/^Error invoking remote method '[^']*':\s*/, '')
      .replace(/^Error:\s*/, '')
      .trim();

  function debounce(fn, wait = 120) {
    let timer = null;
    const wrapped = (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn(...args);
      }, wait);
    };
    wrapped.cancel = () => {
      clearTimeout(timer);
      timer = null;
    };
    return wrapped;
  }

  function initial(name) {
    return (String(name || '?').trim()[0] || '?').toUpperCase();
  }

  function avatarHtml(account, big = false) {
    if (account?.skinUrl) {
      return `<span class="avatar ${big ? 'big' : ''}"><img src="${esc(account.skinUrl)}" alt="" loading="lazy" data-avatar-initial="${esc(initial(account.name))}" /></span>`;
    }
    return `<span class="avatar ${big ? 'big' : ''}">${esc(initial(account?.name))}</span>`;
  }

  // CSP script-src 'self' blokları satır içi onerror'u engeller. Avatar
  // yüklenemezse baş harflere düşmeyi tek bir yakalama dinleyicisiyle yap.
  document.addEventListener(
    'error',
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement) || !img.dataset.avatarInitial) return;
      const parent = img.parentElement;
      img.remove();
      if (parent) parent.textContent = img.dataset.avatarInitial;
    },
    true
  );

  function toast(message, kind = 'info', timeout = 4200) {
    const wrap = $('#toasts');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = `<span class="toast-icon">${kind === 'error' ? '!' : kind === 'success' ? '✓' : 'i'}</span><span>${esc(message)}</span>`;
    wrap.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 260);
    }, timeout);
  }

  /* ---------------- navigasyon ---------------- */
  function go(view) {
    state.view = view;
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
    $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    if (view === 'settings' && !state.formLoaded) fillSettingsForm();
    if (view === 'about') refreshAbout();
    if (view === 'accounts') renderAccounts();
    if (view === 'library') renderLibrary();
    if (view === 'mods') renderMods();
  }

  function bindNav() {
    $$('.nav-item').forEach((btn) => btn.addEventListener('click', () => go(btn.dataset.view)));
    $$('[data-view]').forEach((btn) => {
      if (btn.classList.contains('nav-item')) return;
      btn.addEventListener('click', () => go(btn.dataset.view));
    });
    $('#accountChip').addEventListener('click', () => go('accounts'));
  }

  /* ---------------- pencere ---------------- */
  function bindWindowControls() {
    $$('.tb-btn[data-win]').forEach((btn) => {
      btn.addEventListener('click', () => api?.window.action(btn.dataset.win));
    });
  }

  /* ---------------- durum ---------------- */
  function applyState(s) {
    if (!s) return;
    state.settings = s.settings || state.settings;
    state.accounts = s.accounts || [];
    state.selected = s.selectedAccount || null;
    state.installed = new Set((s.installed || []).map((v) => v.id));
    if (s.versions?.installed) state.installed = new Set(s.versions.installed);
    if (Array.isArray(s.instances)) state.instances = s.instances;
    state.selectedInstanceId = s.selectedInstanceId || state.selectedInstanceId;
    if (s.loaders) state.loaders = s.loaders;
    if (i18n && state.settings.language && i18n.getLanguage() !== state.settings.language) {
      i18n.setLanguage(state.settings.language);
    }
    const langSel = $('#languageSelect');
    if (langSel && state.settings.language) langSel.value = state.settings.language;
    updateSidebar();
    updateStats();
    if (state.view === 'settings' && !state.formLoaded) fillSettingsForm();
    if (state.view === 'accounts') renderAccounts();
    if (state.view === 'library') renderLibrary();
    if (state.view === 'mods') renderMods();
    renderQuick();
    syncOnboarding();
  }

  function updateSidebar() {
    const a = state.selected;
    if (state.app) {
      const nativeOn = !!state.app.nativeAvailable;
      const label = $('#nativeLabel');
      const dot = $('#nativeDot');
      if (label) label.textContent = nativeOn ? T('C çekirdeği etkin') : T('JS yedeği etkin');
      if (dot) dot.className = `dot ${nativeOn ? 'ok' : 'warn'}`;
    }
    $('#chipName').textContent = a ? a.name : T('Hesap yok');
    $('#chipType').textContent = a
      ? a.type === 'microsoft'
        ? T('Microsoft hesabı')
        : T('Çevrimdışı hesap')
      : T('Hesap ekle');
    const chip = $('#accountChip');
    const existing = chip.querySelector('.avatar');
    if (existing) {
      if (a?.skinUrl) {
        existing.innerHTML = `<img src="${esc(a.skinUrl)}" alt="" data-avatar-initial="${esc(initial(a.name))}" />`;
      } else {
        existing.textContent = initial(a?.name);
      }
    }
    $('#statAccount').textContent = a ? a.name : T('Hesap yok');
    $('#statAccountType').textContent = a
      ? a.type === 'microsoft'
        ? T('Microsoft · Premium')
        : T('Çevrimdışı hesap')
      : T('Hesap ekleyin');
    $('#statDir').textContent = state.settings.gameDir || '—';
    const memory = Number(state.settings.memoryMB) || 0;
    $('#statMemory').textContent = memory
      ? `${(memory / 1024).toFixed(memory % 1024 ? 1 : 0)} GB`
      : T('Otomatik');
    const greeting = $('#homeGreeting');
    if (greeting) greeting.textContent = T('Genel bakış');
    const statJava = $('#statJava');
    const statJavaHint = $('#statJavaHint');
    if (statJava && !state.javas.length && !state.settings.javaPath) statJava.textContent = T('Otomatik');
    if (statJavaHint && !state.javas.length && !state.settings.javaPath) {
      statJavaHint.textContent = T('Gerekirse indirilir');
    }
  }

  function updateStats() {
    const best = state.javas.length
      ? [...state.javas].sort((a, b) => b.major - a.major)[0]
      : null;
    $('#statJava').textContent = state.settings.javaPath
      ? state.settings.javaPath.split(/[\\/]/).pop()
      : best
        ? `Java ${best.major}`
        : T('Otomatik');
    $('#statJavaHint').textContent = state.settings.javaPath
      ? T('Özel Java yolu')
      : best
        ? `${best.vendor} ${best.version}`
        : T('Gerekirse indirilir');
  }

