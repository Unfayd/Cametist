'use strict';

  /* ---------------- olay bağlama ---------------- */
  function bindLibrary() {
    $('#newInstanceBtn')?.addEventListener('click', () => openCreateInstance());
    $('#instanceGrid')?.addEventListener('click', (e) => {
      const play = e.target.closest('[data-instance-play]');
      if (play) {
        e.stopPropagation();
        launchInstance(play.dataset.instancePlay);
        return;
      }
      const modsBtn = e.target.closest('[data-instance-mods]');
      if (modsBtn) {
        e.stopPropagation();
        const id = modsBtn.dataset.instanceMods;
        api.instances.select(id).then(() => {
          state.selectedInstanceId = id;
          state.modsFor = null;
          go('mods');
        });
        return;
      }
      const dirBtn = e.target.closest('[data-instance-dir]');
      if (dirBtn) {
        e.stopPropagation();
        api.instances.openDir(dirBtn.dataset.instanceDir).catch((err) => toast(cleanError(err), 'error'));
        return;
      }
      const delBtn = e.target.closest('[data-instance-delete]');
      if (delBtn) {
        e.stopPropagation();
        const inst = instanceById(delBtn.dataset.instanceDelete);
        if (inst) confirmDeleteInstance(inst);
        return;
      }
      const card = e.target.closest('[data-instance]');
      if (card) {
        api.instances.select(card.dataset.instance).catch(() => {});
      }
    });
  }

  function bindMods() {
    $('#modsInstanceSelect')?.addEventListener('change', async (e) => {
      const id = e.target.value;
      if (!id) return;
      try {
        await api.instances.select(id);
        state.selectedInstanceId = id;
        state.modsFor = null;
        state.modHits = [];
        state.modsQuery = '';
        renderMods();
      } catch (err) {
        toast(cleanError(err), 'error');
      }
    });
    $('#modSearchBtn')?.addEventListener('click', searchModsOnline);
    $('#modSearchInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') searchModsOnline();
    });
    $('#modResults')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mod-install]');
      if (!btn || btn.disabled) return;
      const card = btn.closest('.mod-card');
      const title = card?.querySelector('.mod-body strong')?.textContent || 'Mod';
      installModOnline(btn.dataset.modInstall, title);
    });
    $('#installedMods')?.addEventListener('click', (e) => {
      const toggle = e.target.closest('[data-mod-toggle]');
      if (toggle) {
        const mod = state.mods.find((m) => m.fileName === toggle.dataset.modToggle);
        toggleInstalledMod(toggle.dataset.modToggle, !mod?.enabled);
        return;
      }
      const remove = e.target.closest('[data-mod-remove]');
      if (remove) confirmRemoveMod(remove.dataset.modRemove);
    });
    $('#modsCreateFabric')?.addEventListener('click', () => {
      const inst = selectedInstance();
      openCreateInstance({ mcVersion: inst?.mcVersion, loader: 'fabric' });
    });
  }

  function bindHome() {
    $('#playBtn').addEventListener('click', () => {
      if (state.heroId) launch(state.heroId);
    });
    $('#chooseVersionBtn').addEventListener('click', openVersionPicker);
    $('#repairBtn').addEventListener('click', () => {
      if (state.heroId) install(state.heroId, true);
    });
    $('#refreshBtn').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      await loadVersions(true);
      e.currentTarget.disabled = false;
      toast(T('Sürüm listesi güncellendi'), 'success', 1800);
    });
    $('#openGameDir').addEventListener('click', () => api.shell.openPath(state.settings.gameDir));
  }

  function bindVersions() {
    const scheduleVersionRender = debounce(renderVersions, 140);
    $('#versionFilters').addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (btn) setFilter(btn.dataset.filter);
    });
    $('#versionSearch').addEventListener('input', (e) => {
      state.search = e.target.value.trim();
      scheduleVersionRender();
    });
    $('#refreshVersionsBtn').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      await loadVersions(true);
      e.currentTarget.disabled = false;
    });
    $('#versionList').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.play) launch(btn.dataset.play);
      else if (btn.dataset.install) install(btn.dataset.install);
      else if (btn.dataset.repair) install(btn.dataset.repair, true);
    });
  }

  function bindAccounts() {
    $('#addOfflineBtn').addEventListener('click', addOffline);
    $('#offlineName').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') addOffline();
    });
    $('#msLoginBtn').addEventListener('click', msLogin);
  }

  function bindSettings() {
    $('#memoryRange').addEventListener('input', (e) => {
      const mb = Number(e.target.value);
      $('#memoryValue').textContent = `${(mb / 1024).toFixed(mb % 1024 ? 1 : 0)} GB (${mb} MB)`;
      rangeFill(e.target);
    });
    $('#memoryRange').addEventListener('change', () => queueSave());
    $('#concurrencyRange').addEventListener('input', (e) => {
      $('#concurrencyValue').textContent = e.target.value;
      rangeFill(e.target);
    });
    $('#concurrencyRange').addEventListener('change', () => queueSave());
    ['closeOnLaunch', 'fullscreen'].forEach((id) =>
      $(`#${id}`).addEventListener('change', () => queueSave())
    );
    $('#mirror').addEventListener('change', () => queueSave());
    $('#languageSelect').addEventListener('change', () => {
      const code = $('#languageSelect').value;
      state.settings.language = code;
      if (i18n) i18n.setLanguage(code);
      queueSave(true);
      fillLanguageSelect();
      syncOnboarding();
    });
    $('#dedicatedGpu').addEventListener('change', () => queueSave());
    ['javaPath', 'jvmArgs', 'extraArgs', 'gameDir', 'resWidth', 'resHeight', 'msClientId'].forEach((id) => {
      $(`#${id}`).addEventListener('change', () => queueSave());
    });
    $('#javaPath').addEventListener('change', () => refreshJava());
    $('#javaBrowse').addEventListener('click', async () => {
      const picked = await api.dialog.pickJava();
      if (!picked) return;
      $('#javaPath').value = picked;
      queueSave(true);
      refreshJava();
    });
    $('#gameDirBrowse').addEventListener('click', async () => {
      const picked = await api.dialog.pickDir();
      if (!picked) return;
      $('#gameDir').value = picked;
      queueSave(true);
    });
    $('#saveSettingsBtn').addEventListener('click', () => {
      queueSave(true);
      toast(T('Ayarlar kaydedildi'), 'success', 2000);
    });
    $('#openLogsBtn').addEventListener('click', async () => {
      const app = state.app || (await api.appInfo());
      state.app = app;
      api.shell.openPath(app.logsDir);
    });
  }
