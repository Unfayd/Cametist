'use strict';

  /* ---------------- başlangıç ---------------- */
  async function boot() {
    if (!api) {
      document.body.innerHTML =
        '<div style="padding:40px;font-family:system-ui;color:#ddd">Cametist API bulunamadı. Uygulamayı Electron ile başlatın: <code>npm start</code></div>';
      return;
    }

    bindWindowControls();
    bindNav();
    bindHome();
    bindLibrary();
    bindMods();
    bindVersions();
    bindAccounts();
    bindOnboarding();
    bindSettings();
    bindConsole();
    bindModal();

    if (i18n) i18n.setLanguage(state.settings.language || 'tr');
    window.addEventListener('cametist:language', () => {
      updateSidebar();
      updateStats();
      updateHero();
      renderQuick();
      renderVersions();
      renderAccounts();
      renderLibrary();
      renderMods();
      renderLangGrid();
    });

    try {
      state.app = await api.appInfo();
      state.info = state.app.native || null;
      $('#sideVersion').textContent = `v${state.app.appVersion || '1.0.0'}`;
      $('#aboutVersion').textContent = `v${state.app.appVersion || '1.0.0'}`;
    } catch {}

    try {
      const s = await api.state();
      applyState(s);
    } catch (e) {
      toast(cleanError(e), 'error');
    }

    fillSettingsForm();
    state.formLoaded = true;
    refreshJava();
    syncOnboarding();

    api.onState((s) => applyState(s));
    api.onProgress((p) => updateProgress(p));
    api.onLog((l) => appendLog(l));
    api.onLaunch((e) => {
      if (e.state === 'started') {
        state.running = e;
        setConsoleStatus(T('Oyun çalışıyor…'), 'ok');
        toast(T('Minecraft başlatıldı (PID {pid})', { pid: e.pid }), 'success');
        openConsole();
        $('#playLabel').textContent = T('Oyun açık');
        const wrap = $('#progressWrap');
        if (wrap) wrap.hidden = true;
        renderLibrary();
      } else if (e.state === 'exited') {
        state.running = null;
        setConsoleStatus(T('Hazır'), '');
        toast(T('Minecraft kapandı'), 'info', 2600);
        updateHero();
        renderLibrary();
        renderMods();
      }
    });
    api.onAuthDevice((dc) => showDeviceModal(dc));
    api.onAuthStatus((s) => {
      if (s.state === 'error') setAuthStatus(s.error || T('Giriş başarısız'), 'error');
    });

    const last = await api.lastProgress?.();
    if (last) updateProgress(last);

    await loadVersions(false);
    if (state.latest?.release && !state.settings.lastVersion) {
      state.heroId = state.latest.release;
      updateHero();
    }
    renderAll();
    appendLog({ level: 'info', message: T('Cametist hazır. İyi oyunlar!'), t: Date.now() });
    setConsoleStatus(T('Hazır'), '');
  }

  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') boot();
