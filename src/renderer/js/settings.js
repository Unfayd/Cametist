'use strict';

  /* ---------------- ayarlar ---------------- */
  function rangeFill(el) {
    if (!el) return;
    const min = Number(el.min) || 0;
    const max = Number(el.max) || 100;
    const val = Number(el.value) || 0;
    const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
    el.style.setProperty('--fill', `${pct}%`);
  }

  function fillSettingsForm() {
    const s = state.settings;
    const mem = Number(s.memoryMB) || 4096;
    const range = $('#memoryRange');
    const sysMb = Number(state.info?.memoryMB) || 8192;
    range.max = String(Math.max(2048, Math.min(32768, Math.floor(sysMb / 512) * 512)));
    range.value = String(Math.min(mem, Number(range.max)));
    $('#memoryValue').textContent = `${(mem / 1024).toFixed(mem % 1024 ? 1 : 0)} GB (${mem} MB)`;
    rangeFill(range);

    const conc = $('#concurrencyRange');
    conc.value = String(s.concurrency || 8);
    $('#concurrencyValue').textContent = String(s.concurrency || 8);
    rangeFill(conc);

    $('#closeOnLaunch').checked = !!s.closeOnLaunch;
    $('#javaPath').value = s.javaPath || '';
    $('#jvmArgs').value = s.jvmArgs || '';
    $('#extraArgs').value = s.extraArgs || '';
    $('#gameDir').value = s.gameDir || '';
    $('#resWidth').value = s.width || 0;
    $('#resHeight').value = s.height || 0;
    $('#fullscreen').checked = !!s.fullscreen;
    $('#mirror').value = s.mirror || 'official';
    $('#msClientId').value = s.msClientId || '';
    fillLanguageSelect();
    const langSel = $('#languageSelect');
    if (langSel) langSel.value = s.language || (i18n?.getLanguage() ?? 'tr');
    $('#dedicatedGpu').checked = !!s.dedicatedGpu;
    state.formLoaded = true;
  }

  function gatherSettings() {
    return {
      memoryMB: Number($('#memoryRange').value) || 4096,
      concurrency: Number($('#concurrencyRange').value) || 8,
      closeOnLaunch: $('#closeOnLaunch').checked,
      javaPath: $('#javaPath').value.trim(),
      jvmArgs: $('#jvmArgs').value.trim(),
      extraArgs: $('#extraArgs').value.trim(),
      gameDir: $('#gameDir').value.trim() || state.settings.gameDir,
      width: Number($('#resWidth').value) || 0,
      height: Number($('#resHeight').value) || 0,
      fullscreen: $('#fullscreen').checked,
      mirror: $('#mirror').value,
      msClientId: $('#msClientId').value.trim(),
      language: $('#languageSelect')?.value || state.settings.language || '',
      dedicatedGpu: !!$('#dedicatedGpu')?.checked,
    };
  }

  let saveTimer = null;
  let saveFlashTimer = null;

  function queueSave(immediate = false) {
    if (!state.formLoaded) return;
    const patch = gatherSettings();
    state.settings = { ...state.settings, ...patch };
    if (patch.language && i18n && i18n.getLanguage() !== patch.language) {
      i18n.setLanguage(patch.language);
    }
    const doSave = async () => {
      try {
        const saved = await api.settings.update(patch);
        state.settings = { ...state.settings, ...saved };
        const el = $('#saveState');
        el.textContent = T('Kaydedildi');
        clearTimeout(saveFlashTimer);
        saveFlashTimer = setTimeout(() => (el.textContent = ''), 2200);
        updateSidebar();
        updateStats();
      } catch (e) {
        toast(cleanError(e), 'error');
      }
    };
    clearTimeout(saveTimer);
    if (immediate) doSave();
    else saveTimer = setTimeout(doSave, 500);
  }

  async function refreshJava() {
    try {
      const res = await api.java.detect();
      state.javas = res.javas || [];
      updateStats();
      const hint = $('#javaHint');
      if (hint) {
        if (!state.javas.length) hint.textContent = T('Sistemde Java bulunamadı; oyun için otomatik indirilecek.');
        else
          hint.textContent = T('Bulunanlar: {list}', {
            list: state.javas
              .map((j) => `${j.vendor} ${j.major}`)
              .slice(0, 6)
              .join(' · '),
          });
      }
    } catch {
      /* önemsiz */
    }
  }

  /* ---------------- hakkında ---------------- */
  async function refreshAbout() {
    try {
      if (!state.app) state.app = await api.appInfo();
      const app = state.app;
      $('#aboutVersion').textContent = `v${app.appVersion || '1.0.0'}`;
      $('#aboutNative').textContent = app.nativeAvailable ? T('Etkin (cametist-core)') : T('JavaScript yedeği');
      $('#aboutNativeVersion').textContent = app.native?.version || '—';
      $('#aboutCpu').textContent = app.native?.cpu || '—';
      $('#aboutCores').textContent = app.native?.cores
        ? T('{n} çekirdek · {mb} MB RAM', { n: app.native.cores, mb: app.native.memoryMB })
        : '—';
      $('#aboutElectron').textContent = app.versions?.electron || '—';
      $('#aboutNode').textContent = app.versions?.node || '—';
      $('#aboutPlatform').textContent = `${app.platform} / ${app.arch}`;
      $('#aboutData').textContent = app.dataDir || '—';
    } catch (e) {
      toast(cleanError(e), 'error');
    }
  }
