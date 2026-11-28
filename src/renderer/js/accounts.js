'use strict';

  async function selectAccount(id) {
    try {
      await api.accounts.select(id);
    } catch (e) {
      toast(cleanError(e), 'error');
    }
  }

  async function removeAccount(id) {
    try {
      await api.accounts.remove(id);
      toast(T('Hesap kaldırıldı'), 'success');
    } catch (e) {
      toast(cleanError(e), 'error');
    }
  }

  async function addOffline() {
    const input = $('#offlineName');
    const name = input.value.trim();
    if (!name) {
      input.focus();
      return;
    }
    const btn = $('#addOfflineBtn');
    btn.disabled = true;
    try {
      await api.accounts.offline(name);
      input.value = '';
      toast(T('{name} eklendi', { name }), 'success');
    } catch (e) {
      toast(cleanError(e), 'error');
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------------- hesaplar ---------------- */
  function renderAccounts() {
    const grid = $('#accountGrid');
    if (!grid) return;
    if (!state.accounts.length) {
      grid.innerHTML = `<div class="card pad empty span-full">
        Henüz hesap yok. Aşağıdan çevrimdışı profil ekleyin veya Microsoft ile giriş yapın.
      </div>`;
      return;
    }
    grid.innerHTML = state.accounts
      .map((a) => {
        const selected = state.selected?.id === a.id;
        return `<div class="account-card ${selected ? 'selected' : ''}" data-account="${esc(a.id)}">
          ${avatarHtml(a, true)}
          <span class="acc-info">
            <strong>${esc(a.name)} ${selected ? `<span class="tag-installed">${T('Seçili')}</span>` : ''}</strong>
            <span>${a.type === 'microsoft' ? T('Microsoft · Premium') : T('Çevrimdışı profil')}</span>
            <span class="acc-uuid">${esc(String(a.uuid || '').slice(0, 13))}…</span>
          </span>
          <span class="acc-actions">
            ${selected ? '' : `<button class="mini-btn" data-select="${esc(a.id)}" title="Bu hesabı seç"><svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg></button>`}
            <button class="mini-btn danger" data-remove="${esc(a.id)}" title="Hesabı kaldır"><svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M8 7l1 13h6l1-13"/></svg></button>
          </span>
        </div>`;
      })
      .join('');
    $$('[data-select]', grid).forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        selectAccount(b.dataset.select);
      })
    );
    $$('[data-remove]', grid).forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        removeAccount(b.dataset.remove);
      })
    );
    $$('[data-account]', grid).forEach((card) =>
      card.addEventListener('click', () => {
        if (!card.classList.contains('selected')) selectAccount(card.dataset.account);
      })
    );
  }

  /* ---------------- ilk açılış / dil ---------------- */
  function renderLangGrid() {
    const grid = $('#langGrid');
    if (!grid) return;
    const langs = i18n?.LANGUAGES || [
      { code: 'en', label: 'English', flag: 'EN' },
      { code: 'tr', label: 'Türkçe', flag: 'TR' },
      { code: 'ru', label: 'Русский', flag: 'RU' },
      { code: 'es', label: 'Español', flag: 'ES' },
      { code: 'it', label: 'Italiano', flag: 'IT' },
    ];
    grid.innerHTML = langs
      .map(
        (l) => `<button class="lang-card ${state.settings.language === l.code ? 'selected' : ''}" data-lang="${esc(
          l.code
        )}">
          <span class="lang-flag">${esc(l.flag)}</span>
          <strong>${esc(l.label)}</strong>
        </button>`
      )
      .join('');
  }

  function syncOnboarding() {
    const overlay = $('#onboarding');
    if (!overlay) return;
    const hasLang = !!state.settings.language;
    const hasAccount = state.accounts.length > 0;
    if (hasLang && hasAccount) {
      overlay.hidden = true;
      return;
    }
    overlay.hidden = false;
    const langStep = $('#onboardingLanguage');
    const accountStep = $('#onboardingAccount');
    if (langStep) langStep.hidden = hasLang;
    if (accountStep) accountStep.hidden = !hasLang || hasAccount;
    renderLangGrid();
    if (hasLang) setTimeout(() => $('#onboardName')?.focus(), 60);
  }

  function fillLanguageSelect() {
    const sel = $('#languageSelect');
    if (!sel) return;
    const langs = i18n?.LANGUAGES || [];
    sel.innerHTML = langs.map((l) => `<option value="${esc(l.code)}">${esc(l.label)}</option>`).join('');
    sel.value = state.settings.language || (i18n?.getLanguage() ?? 'tr');
  }

  function bindOnboarding() {
    $('#langGrid')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-lang]');
      if (!btn) return;
      const code = btn.dataset.lang;
      state.settings.language = code;
      if (i18n) i18n.setLanguage(code);
      try {
        const saved = await api.settings.update({ language: code });
        state.settings = { ...state.settings, ...saved };
      } catch (err) {
        toast(cleanError(err), 'error');
      }
      syncOnboarding();
    });

    $('#onboardCreate')?.addEventListener('click', async () => {
      const input = $('#onboardName');
      const name = input.value.trim();
      if (!name) {
        input.focus();
        return;
      }
      const btn = $('#onboardCreate');
      btn.disabled = true;
      const label = btn.querySelector('[data-i18n]');
      if (label) label.textContent = T('Hesap oluşturuluyor…');
      try {
        await api.accounts.offline(name);
        input.value = '';
        toast(T('Hoş geldin, {name}!', { name }), 'success');
        appendLog({ level: 'info', message: T('Cametist hazır. {name} ile iyi oyunlar!', { name }), t: Date.now() });
      } catch (e) {
        toast(cleanError(e), 'error');
      } finally {
        btn.disabled = false;
        if (label) label.textContent = T('Başla');
        syncOnboarding();
      }
    });

    $('#onboardName')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('#onboardCreate')?.click();
    });

    $('#onboardMs')?.addEventListener('click', () => msLogin({ fromOnboarding: true }));
  }

  let deviceInfo = null;

  function showDeviceModal(info) {
    deviceInfo = info || null;
    const code = info?.userCode || '•••••••';
    openModal(
      `<div class="modal-head">
        <div>
          <h3>${esc(T('Microsoft ile giriş'))}</h3>
          <p>${esc(T('Premium hesabı bağlamak için cihaz kodu akışı kullanılıyor.'))}</p>
        </div>
        <button class="close-x" data-close aria-label="${esc(T('Kapat'))}">✕</button>
      </div>
      <ol class="device-steps">
        <li>${esc(T('{url} adresini açın', { url: info?.verificationUri || 'microsoft.com/link' }))}</li>
        <li>${esc(T('Aşağıdaki kodu girin'))}</li>
        <li>${esc(T('Microsoft hesabınızla onaylayın'))}</li>
      </ol>
      <div class="device-code">
        <strong id="deviceCode">${esc(code)}</strong>
        <button class="mini-btn" id="copyCode" title="${esc(T('Kopyala'))}"><svg viewBox="0 0 24 24"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V5h10"/></svg></button>
      </div>
      <div class="auth-status" id="authStatus">
        <span class="spinner"></span>
        <span id="authStatusText">${esc(info ? T('Onay bekleniyor…') : T('Cihaz kodu isteniyor…'))}</span>
      </div>
      <div class="modal-actions">
        <button class="btn ghost" data-close>${esc(T('Kapat'))}</button>
        <button class="btn primary" id="openDevicePage" ${info ? '' : 'disabled'}>${esc(T('Sayfayı aç'))}</button>
      </div>`,
      (modal) => {
        $('#copyCode', modal)?.addEventListener('click', () => {
          if (api.copy(info?.userCode || '')) toast(T('Kod kopyalandı'), 'success', 1800);
        });
        $('#openDevicePage', modal)?.addEventListener('click', () => {
          if (info?.verificationUri) api.shell.openExternal(info.verificationUri);
        });
      }
    );
  }

  function setAuthStatus(text, kind = '') {
    const el = $('#authStatusText');
    if (el) el.textContent = text;
    const row = $('#authStatus');
    if (row) {
      const spinner = row.querySelector('.spinner');
      if (kind === 'error' && spinner) spinner.remove();
      if (kind === 'ok') {
        row.innerHTML = `<span class="auth-ok">✓</span><span id="authStatusText">${esc(T('Giriş başarılı'))}</span>`;
      }
    }
  }

  async function msLogin(opts = {}) {
    if (!String(state.settings.msClientId || '').trim()) {
      toast(T('Önce Ayarlar bölümünde Microsoft uygulama kimliğini girin.'), 'error');
      if (!opts.fromOnboarding) go('settings');
      return;
    }
    const btn = $('#msLoginBtn');
    if (btn) btn.disabled = true;
    showDeviceModal(null);
    try {
      await api.accounts.microsoftStart();
      setAuthStatus(T('Giriş başarılı'), 'ok');
      setTimeout(() => closeModal(), 900);
      toast(T('Microsoft hesabı bağlandı'), 'success');
      syncOnboarding();
    } catch (e) {
      setAuthStatus(cleanError(e), 'error');
      toast(cleanError(e), 'error', 7000);
    } finally {
      if (btn) btn.disabled = false;
    }
  }
