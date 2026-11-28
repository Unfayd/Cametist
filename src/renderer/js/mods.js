'use strict';

  /* ---------------- modlar ---------------- */
  function renderMods() {
    const select = $('#modsInstanceSelect');
    if (!select) return;
    const current = state.selectedInstanceId;
    if (!state.instances.length) {
      select.innerHTML = `<option value="">${esc(T('Kütüphane seç'))}</option>`;
    } else {
      select.innerHTML = state.instances
        .map(
          (i) =>
            `<option value="${esc(i.id)}" ${i.id === current ? 'selected' : ''}>${esc(i.name)} · ${esc(
              i.mcVersion
            )} (${esc(instanceLabel(i))})</option>`
        )
        .join('');
      if (current) select.value = current;
    }
    const inst = selectedInstance();
    const noInst = $('#modsNoInstance');
    const vanillaBanner = $('#modsVanilla');
    const browser = $('.mods-browser');
    const installedCard = $('.mods-installed');
    if (noInst) noInst.hidden = !!inst;
    if (vanillaBanner) vanillaBanner.hidden = !inst || inst.loader !== 'vanilla';
    const blocked = !inst || inst.loader === 'vanilla';
    if (browser) browser.classList.toggle('disabled', blocked);
    if (installedCard) installedCard.classList.toggle('disabled', !inst);
    const input = $('#modSearchInput');
    const btn = $('#modSearchBtn');
    if (input) input.disabled = blocked;
    if (btn) btn.disabled = blocked;
    if (!inst) {
      state.mods = [];
      state.modsFor = null;
      renderInstalledMods();
      return;
    }
    if (state.modsFor !== inst.id) loadInstalledMods(inst.id);
    else renderInstalledMods();
    renderModResults();
  }

  async function loadInstalledMods(instanceId) {
    state.modsFor = instanceId;
    try {
      const list = await api.mods.list(instanceId);
      if (state.modsFor !== instanceId) return;
      state.mods = Array.isArray(list) ? list : [];
    } catch (e) {
      toast(cleanError(e), 'error');
      state.mods = [];
    }
    renderInstalledMods();
    renderModResults();
  }

  function renderInstalledMods() {
    const wrap = $('#installedMods');
    const count = $('#installedModCount');
    if (!wrap) return;
    if (count) count.textContent = String(state.mods.length);
    if (!selectedInstance()) {
      wrap.innerHTML = `<div class="empty small">${esc(T('Kütüphane seç'))}</div>`;
      return;
    }
    if (!state.mods.length) {
      wrap.innerHTML = `<div class="empty small">${esc(T('Henüz mod kurulmadı.'))}</div>`;
      return;
    }
    wrap.innerHTML = state.mods
      .map(
        (m) => `<div class="installed-mod ${m.enabled ? '' : 'off'}">
          ${
            m.iconUrl
              ? `<img class="mod-icon" src="${esc(m.iconUrl)}" alt="" loading="lazy" />`
              : `<span class="mod-icon placeholder">${esc(initial(m.title))}</span>`
          }
          <span class="installed-main">
            <strong>${esc(m.title)}</strong>
            <span>${esc(m.versionNumber || '')}${m.size ? ` · ${fmtBytes(m.size)}` : ''}</span>
          </span>
          <span class="installed-actions">
            <button class="mini-btn" data-mod-toggle="${esc(m.fileName)}" title="${esc(
              m.enabled ? T('Devre dışı bırak') : T('Aç')
            )}">
              <svg viewBox="0 0 24 24">${
                m.enabled
                  ? '<path d="M7 12h10"/>'
                  : '<path d="M5 12l5 5L20 7"/>'
              }</svg>
            </button>
            <button class="mini-btn danger" data-mod-remove="${esc(m.fileName)}" title="${esc(T('Kaldır'))}">
              <svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M8 7l1 13h6l1-13"/></svg>
            </button>
          </span>
        </div>`
      )
      .join('');
  }

  function installedProjectIds() {
    return new Set(state.mods.map((m) => m.projectId).filter(Boolean));
  }

  function renderModResults() {
    const wrap = $('#modResults');
    if (!wrap) return;
    if (state.modsLoading) {
      wrap.innerHTML = `<div class="empty"><span class="spinner"></span> ${esc(T('Yükleniyor…'))}</div>`;
      return;
    }
    if (!state.modHits.length) {
      wrap.innerHTML = `<div class="empty">${esc(
        state.modsQuery ? T('Mod bulunamadı.') : T('Modrinth üzerinde arayın.')
      )}</div>`;
      return;
    }
    const installed = installedProjectIds();
    wrap.innerHTML = state.modHits
      .map((hit) => {
        const isInstalled = installed.has(hit.id);
        const busy = state.modBusy === hit.id;
        return `<div class="mod-card">
          ${
            hit.iconUrl
              ? `<img class="mod-icon big" src="${esc(hit.iconUrl)}" alt="" loading="lazy" />`
              : `<span class="mod-icon big placeholder">${esc(initial(hit.title))}</span>`
          }
          <div class="mod-body">
            <strong>${esc(hit.title)}</strong>
            <p>${esc(hit.description || '')}</p>
            <div class="mod-foot">
              <span>${esc(T('{n} indirme', { n: Number(hit.downloads || 0).toLocaleString() }))}</span>
              <span>${esc((hit.author || '').slice(0, 24))}</span>
            </div>
          </div>
          <button class="btn ${isInstalled ? 'ghost' : 'primary'} small" data-mod-install="${esc(
            hit.id
          )}" ${isInstalled || busy ? 'disabled' : ''}>
            ${busy ? `<span class="spinner"></span>` : isInstalled ? esc(T('Kuruldu')) : esc(T('Kur'))}
          </button>
        </div>`;
      })
      .join('');
  }

  async function searchModsOnline() {
    const inst = selectedInstance();
    if (!inst || inst.loader === 'vanilla') return;
    state.modsQuery = $('#modSearchInput').value.trim();
    state.modsLoading = true;
    renderModResults();
    try {
      const res = await api.mods.search({
        query: state.modsQuery,
        mcVersion: inst.mcVersion,
        loader: inst.loader,
        limit: 24,
        offset: 0,
      });
      if (!res?.ok) throw new Error(res?.error || T('Mod araması başarısız: {error}', { error: '' }));
      state.modHits = res.hits || [];
      state.modsTotal = res.total || 0;
    } catch (e) {
      state.modHits = [];
      toast(cleanError(e), 'error');
    } finally {
      state.modsLoading = false;
      renderModResults();
    }
  }

  async function installModOnline(projectId, title) {
    const inst = selectedInstance();
    if (!inst) return;
    if (state.modBusy) return;
    state.modBusy = projectId;
    renderModResults();
    try {
      const res = await api.mods.install(inst.id, projectId);
      if (res?.message) toast(T(res.message), 'info');
      else toast(T('{name} kuruldu.', { name: title }), 'success');
      await loadInstalledMods(inst.id);
    } catch (e) {
      toast(cleanError(e), 'error', 7000);
    } finally {
      state.modBusy = null;
      renderModResults();
    }
  }

  async function toggleInstalledMod(fileName, enabled) {
    const inst = selectedInstance();
    if (!inst) return;
    try {
      const list = await api.mods.toggle(inst.id, fileName, enabled);
      state.mods = list || [];
      renderInstalledMods();
      renderModResults();
    } catch (e) {
      toast(cleanError(e), 'error');
    }
  }

  function confirmRemoveMod(fileName) {
    const inst = selectedInstance();
    if (!inst) return;
    openModal(
      `<div class="modal-head">
        <div><h3>${esc(T('Kaldır'))}</h3><p>${esc(fileName)}</p></div>
        <button class="close-x" data-close aria-label="${esc(T('Kapat'))}">✕</button>
      </div>
      <div class="modal-actions">
        <button class="btn ghost" data-close>${esc(T('İptal'))}</button>
        <button class="btn danger" id="confirmRemoveMod">${esc(T('Kaldır'))}</button>
      </div>`,
      (modal) => {
        $('#confirmRemoveMod', modal).addEventListener('click', async () => {
          try {
            const list = await api.mods.remove(inst.id, fileName);
            state.mods = list || [];
            closeModal();
            toast(T('Mod kaldırıldı.'), 'success');
            renderInstalledMods();
            renderModResults();
          } catch (e) {
            toast(cleanError(e), 'error');
          }
        });
      }
    );
  }
