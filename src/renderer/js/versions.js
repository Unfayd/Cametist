'use strict';

  /* ---------------- sürüm listesi ---------------- */
  let versionRenderKey = '';

  function pickInitialHero() {
    const ids = new Set(state.versions.map((v) => v.id));
    if (state.settings.lastVersion && ids.has(state.settings.lastVersion)) return state.settings.lastVersion;
    if (state.latest?.release && ids.has(state.latest.release)) return state.latest.release;
    const inst = state.versions.find((v) => state.installed.has(v.id));
    if (inst) return inst.id;
    return state.versions[0]?.id || '';
  }

  function currentVersion() {
    return state.versions.find((v) => v.id === state.heroId) || null;
  }

  async function loadVersions(refresh = false) {
    try {
      const res = await api.versions.list(refresh);
      if (!res || !res.ok) throw new Error(res?.error || T('Sürüm listesi alınamadı'));
      state.versions = res.versions || [];
      state.latest = res.latest || null;
      state.installed = new Set(state.versions.filter((v) => v.installed).map((v) => v.id));
      state.versionsLoaded = true;
      if (!state.heroId) state.heroId = pickInitialHero();
      if (!state.versions.some((v) => v.id === state.heroId)) state.heroId = pickInitialHero();
      versionRenderKey = '';
      renderAll();
    } catch (e) {
      state.versionsLoaded = true;
      $('#versionList').innerHTML = `<div class="empty">Sürüm listesi alınamadı.<br />${esc(cleanError(e))}<br /><br /><button class="btn ghost small" id="retryVersions">Tekrar dene</button></div>`;
      const retry = $('#retryVersions');
      if (retry) retry.onclick = () => loadVersions(true);
      toast(cleanError(e), 'error');
    }
  }

  function renderAll() {
    updateHero();
    renderQuick();
    renderVersions();
    renderAccounts();
    updateSidebar();
  }

  function updateHero() {
    const v = currentVersion();
    if (!v) {
      $('#heroVersion').textContent = '—';
      $('#heroMeta').textContent = state.versionsLoaded ? T('Sürüm bulunamadı') : T('Sürüm listesi yükleniyor…');
      $('#heroType').textContent = '—';
      $('#heroType').className = 'pill';
      $('#heroDate').textContent = '—';
      $('#heroInstalled').classList.add('hidden');
      $('#playLabel').textContent = T('Oyna');
      return;
    }
    const installed = state.installed.has(v.id);
    $('#heroVersion').textContent = v.id;
    $('#heroType').textContent = typeLabel(v.type);
    $('#heroType').className = `pill ${pillClass(v.type)}`;
    $('#heroDate').textContent = fmtDate(v.releaseTime);
    $('#heroInstalled').textContent = T('Kurulu');
    $('#heroInstalled').classList.toggle('hidden', !installed);
    const size = v.sizeBytes ? ` · ${fmtBytes(v.sizeBytes)}` : '';
    $('#heroMeta').textContent = installed
      ? T('{type} · Kurulu{size}', { type: typeLabel(v.type), size })
      : T('{type} · Henüz indirilmedi', { type: typeLabel(v.type) });
    const busy = state.action;
    const running = state.running && state.running.versionId === v.id;
    $('#playBtn').disabled = !!busy || running;
    $('#playLabel').textContent = running
      ? T('Oyun açık')
      : busy
        ? busy.type === 'install'
          ? T('İndiriliyor…')
          : T('Hazırlanıyor…')
        : installed
          ? T('Oyna')
          : T('İndir ve oyna');
  }

  function renderQuick() {
    const wrap = $('#quickVersions');
    if (!wrap) return;
    if (!state.versions.length) {
      wrap.innerHTML = `<div class="empty">${T('Sürümler yükleniyor…')}</div>`;
      return;
    }
    const installed = state.versions
      .filter((v) => state.installed.has(v.id))
      .sort((a, b) => (b.installedAt || 0) - (a.installedAt || 0))
      .slice(0, 3);
    const latest = state.versions
      .filter((v) => v.type === 'release' && !state.installed.has(v.id))
      .slice(0, 4);
    const items = [...installed, ...latest].slice(0, 5);
    wrap.innerHTML = items
      .map((v) => {
        const inst = state.installed.has(v.id);
        return `<button class="quick-card" data-quick="${esc(v.id)}">
          <span class="quick-top">
            <span class="quick-name">${esc(v.id)}</span>
            <span class="pill ${pillClass(v.type)}">${esc(typeLabel(v.type))}</span>
          </span>
          <span class="quick-meta">${fmtDate(v.releaseTime)}${inst ? ` · ${T('Kurulu')}` : ''}</span>
          <span class="quick-action">${inst ? `${T('Oyna')} →` : `${T('İndir')} →`}</span>
        </button>`;
      })
      .join('');
    $$('[data-quick]', wrap).forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.quick;
        state.heroId = id;
        updateHero();
        if (state.installed.has(id)) launch(id);
        else install(id);
      });
    });
  }

  function setFilter(filter) {
    state.filter = filter;
    $$('#versionFilters .chip').forEach((c) => c.classList.toggle('active', c.dataset.filter === filter));
    renderVersions();
  }

  function versionMatches(v) {
    if (state.search) {
      const q = state.search.toLowerCase();
      if (!v.id.toLowerCase().includes(q)) return false;
    }
    if (state.filter === 'installed') return state.installed.has(v.id);
    if (state.filter === 'old') return v.type === 'old_beta' || v.type === 'old_alpha';
    if (state.filter === 'release') return v.type === 'release';
    if (state.filter === 'snapshot') return v.type === 'snapshot';
    return true;
  }

  function renderVersions(force = false) {
    const list = $('#versionList');
    if (!list) return;
    const key = [
      state.filter,
      state.search,
      state.versions.length,
      [...state.installed].sort().join(','),
      state.action?.type || '',
      state.action?.id || '',
      i18n?.getLanguage?.() || '',
    ].join('|');
    if (!force && key === versionRenderKey && list.firstElementChild) return;
    versionRenderKey = key;
    if (!state.versions.length) {
      list.innerHTML = `<div class="empty">Sürüm listesi boş. “Yenile” ile tekrar deneyin.</div>`;
      return;
    }
    const filtered = state.versions.filter(versionMatches);
    if (!filtered.length) {
      list.innerHTML = `<div class="empty">Eşleşen sürüm yok.</div>`;
      return;
    }
    const shown = filtered.slice(0, 300);
    list.innerHTML = shown
      .map((v) => {
        const inst = state.installed.has(v.id);
        const busy = state.action && state.action.id === v.id;
        let action;
        if (busy) {
          action = `<span class="spinner"></span><span class="v-note">${
            state.action.type === 'install' ? T('indiriliyor') : T('hazırlanıyor')
          }</span>`;
        } else if (inst) {
          action = `<button class="btn primary" data-play="${esc(v.id)}">${T('Oyna')}</button>
            <button class="btn ghost" data-repair="${esc(v.id)}" title="${esc(T('Dosyaları doğrula ve onar'))}">${T('Onar')}</button>`;
        } else {
          action = `<button class="btn primary" data-install="${esc(v.id)}">${T('İndir')}</button>`;
        }
        return `<div class="version-row" data-version="${esc(v.id)}">
          <span class="v-icon ${typeClass(v.type)}">${esc(typeLabel(v.type).slice(0, 3).toUpperCase())}</span>
          <span class="v-main">
            <strong>${esc(v.id)} ${inst ? `<span class="tag-installed">${T('Kurulu')}</span>` : ''}</strong>
            <span>${esc(typeLabel(v.type))} · ${fmtDate(v.releaseTime)}</span>
          </span>
          <span class="v-size">${v.sizeBytes ? fmtBytes(v.sizeBytes) : ''}</span>
          <span class="v-actions">${action}</span>
        </div>`;
      })
      .join('');
    if (filtered.length > shown.length) {
      const note = document.createElement('div');
      note.className = 'empty';
      note.textContent = T('{total} sürümden ilk {shown} tanesi gösteriliyor — aramayı kullanın.', {
        total: filtered.length,
        shown: shown.length,
      });
      list.appendChild(note);
    }
  }

  /* ---------------- eylemler ---------------- */
  async function install(id, force = false) {
    if (state.action) {
      toast(T('Başka bir işlem sürüyor, lütfen bekleyin.'), 'error');
      return;
    }
    state.action = { type: 'install', id };
    renderVersions();
    updateHero();
    openConsole();
    try {
      await api.versions.install(id, force);
      state.installed.add(id);
      state.heroId = id;
      toast(T(force ? '{id} onarıldı' : '{id} kuruldu', { id }), 'success');
      openConsole();
    } catch (e) {
      toast(cleanError(e), 'error');
    } finally {
      state.action = null;
      await loadVersions(false);
      updateHero();
    }
  }

  async function launch(id) {
    if (state.action) {
      toast(T('Başka bir işlem sürüyor, lütfen bekleyin.'), 'error');
      return;
    }
    if (!state.selected) {
      toast(T('Önce bir hesap seçin.'), 'error');
      go('accounts');
      return;
    }
    state.action = { type: 'launch', id };
    state.progress = null;
    updateHero();
    renderVersions();
    openConsole();
    setConsoleStatus(T('Hazırlanıyor…'), 'busy');
    try {
      await api.versions.launch(id);
      state.settings.lastVersion = id;
      api.settings.update({ lastVersion: id }).catch(() => {});
    } catch (e) {
      toast(cleanError(e), 'error');
      setConsoleStatus(T('Hata'), 'warn');
      appendLog({ level: 'error', message: cleanError(e), t: Date.now() });
    } finally {
      state.action = null;
      renderVersions();
      updateHero();
    }
  }
