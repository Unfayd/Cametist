'use strict';

  /* ---------------- kütüphaneler ---------------- */
  function instanceById(id) {
    return state.instances.find((i) => i.id === id) || null;
  }

  function selectedInstance() {
    return instanceById(state.selectedInstanceId) || null;
  }

  function instanceLabel(inst) {
    return inst.loaderLabel || state.loaders?.[inst.loader]?.label || inst.loader || 'Vanilla';
  }

  function renderLibrary() {
    const grid = $('#instanceGrid');
    if (!grid) return;
    if (!state.instances.length) {
      grid.innerHTML = `<div class="card pad empty span-full">
        <strong>${esc(T('Henüz kütüphane yok'))}</strong>
        <p class="hint mt-8">${esc(T('Modlu oynamak için ayrı bir kütüphane oluşturun. Her kütüphane kendi modlarını, ayarlarını ve kayıtlarını taşır.'))}</p>
        <button class="btn primary small mt-12" data-new-instance>${esc(T('Yeni kütüphane'))}</button>
      </div>`;
      grid.querySelector('[data-new-instance]')?.addEventListener('click', () => openCreateInstance());
      return;
    }
    grid.innerHTML = state.instances
      .map((inst) => {
        const selected = inst.id === state.selectedInstanceId;
        const last = inst.lastPlayedAt
          ? T('Son oynanma: {date}', { date: fmtDate(inst.lastPlayedAt) })
          : T('Hiç oynanmadı');
        return `<div class="instance-card ${selected ? 'selected' : ''}" data-instance="${esc(inst.id)}">
          <div class="instance-head">
            <span class="instance-icon ${esc(inst.loader)}">${esc(initial(inst.name))}</span>
            <div class="instance-title">
              <strong>${esc(inst.name)}</strong>
              <span class="instance-meta">
                <span class="pill ${inst.loader === 'vanilla' ? '' : 'snapshot'}">${esc(inst.mcVersion)}</span>
                <span>${esc(instanceLabel(inst))}</span>
              </span>
            </div>
          </div>
          <div class="instance-info">
            <span>${esc(T('Kütüphane · {n} mod', { n: inst.modCount || 0 }))}</span>
            <span>${esc(last)}</span>
          </div>
          <div class="instance-actions">
            <button class="btn primary small" data-instance-play="${esc(inst.id)}">${esc(T('Oyna'))}</button>
            <button class="btn ghost small" data-instance-mods="${esc(inst.id)}">${esc(T('Modlar'))}</button>
            <button class="icon-btn" data-instance-dir="${esc(inst.id)}" title="${esc(T('Klasör'))}">
              <svg viewBox="0 0 24 24"><path d="M4 6h6l2 2h8v10H4z"/></svg>
            </button>
            <button class="icon-btn danger" data-instance-delete="${esc(inst.id)}" title="${esc(T('Sil'))}">
              <svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M8 7l1 13h6l1-13"/></svg>
            </button>
          </div>
        </div>`;
      })
      .join('');
  }

  async function launchInstance(id) {
    if (state.action) {
      toast(T('Başka bir işlem sürüyor, lütfen bekleyin.'), 'error');
      return;
    }
    if (!state.selected) {
      toast(T('Önce bir hesap seçin.'), 'error');
      go('accounts');
      return;
    }
    const inst = instanceById(id);
    if (!inst) return;
    state.action = { type: 'launch', id: inst.versionId, instanceId: id };
    state.progress = null;
    renderLibrary();
    openConsole();
    setConsoleStatus(T('Hazırlanıyor…'), 'busy');
    try {
      await api.instances.launch(id);
    } catch (e) {
      toast(cleanError(e), 'error');
      setConsoleStatus(T('Hata'), 'warn');
      appendLog({ level: 'error', message: cleanError(e), t: Date.now() });
    } finally {
      state.action = null;
      renderLibrary();
      renderMods();
    }
  }

  function openCreateInstance(preset = {}) {
    const releases = state.versions.filter((v) => v.type === 'release');
    const others = state.versions.filter((v) => v.type !== 'release');
    const versions = [...releases, ...others];
    let initialMc = preset.mcVersion || state.latest?.release || state.heroId || versions[0]?.id || '';
    if (initialMc && !versions.some((v) => v.id === initialMc)) {
      versions.unshift({ id: initialMc, type: 'release', releaseTime: Date.now() });
    }
    const versionOptions = versions
      .map(
        (v) =>
          `<option value="${esc(v.id)}" ${v.id === initialMc ? 'selected' : ''}>${esc(v.id)}${
            v.type !== 'release' ? ` · ${esc(typeLabel(v.type))}` : ''
          }</option>`
      )
      .join('');
    const loaderOptions = Object.entries(state.loaders || {})
      .map(
        ([key, info]) =>
          `<option value="${esc(key)}" ${key === (preset.loader || 'fabric') ? 'selected' : ''}>${esc(
            info.label || key
          )}${info.experimental ? ` (${T('Deneysel')})` : ''}</option>`
      )
      .join('');
    openModal(
      `<div class="modal-head">
        <div><h3>${esc(T('Yeni kütüphane'))}</h3><p>${esc(T('Yükleyici, sürümün desteklediği en son sürümle otomatik kurulur.'))}</p></div>
        <button class="close-x" data-close aria-label="${esc(T('Kapat'))}">✕</button>
      </div>
      <label class="field">
        <span>${esc(T('Kütüphane adı'))}</span>
        <input id="instName" type="text" maxlength="48" placeholder="${esc(T('Kütüphane adı…'))}" autocomplete="off" />
      </label>
      <label class="field">
        <span>${esc(T('Minecraft sürümü'))}</span>
        <select id="instVersion">${versionOptions}</select>
      </label>
      <div class="field-row">
        <label class="field">
          <span>${esc(T('Yükleyici'))}</span>
          <select id="instLoader">${loaderOptions}</select>
        </label>
        <label class="field">
          <span>${esc(T('Yükleyici sürümü'))}</span>
          <select id="instLoaderVersion"></select>
        </label>
      </div>
      <label class="field" id="instManualWrap" hidden>
        <span>${esc(T('Yükleyici sürümü (elle)'))}</span>
        <input id="instLoaderManual" type="text" placeholder="0.16.10" autocomplete="off" spellcheck="false" />
      </label>
      <p class="hint">${esc(T('Forge ve NeoForge deneyseldir; installer indirmesi birkaç dakika sürebilir.'))}</p>
      <div class="modal-progress" id="instProgress" hidden>
        <div class="progress-head"><span id="instPhase">${esc(T('Hazırlanıyor…'))}</span><span id="instPct">%0</span></div>
        <div class="bar"><i id="instBar"></i></div>
      </div>
      <div class="modal-actions">
        <button class="btn ghost" data-close>${esc(T('İptal'))}</button>
        <button class="btn primary" id="instCreate">${esc(T('Oluştur'))}</button>
      </div>`,
      (modal) => {
        const nameEl = $('#instName', modal);
        const verEl = $('#instVersion', modal);
        const loaderEl = $('#instLoader', modal);
        const loaderVerEl = $('#instLoaderVersion', modal);
        const manualWrap = $('#instManualWrap', modal);
        const manualEl = $('#instLoaderManual', modal);
        const createBtn = $('#instCreate', modal);
        let loaderVersions = [];
        let loading = false;

        const autofillName = () => {
          if (nameEl.dataset.touched) return;
          const label = state.loaders?.[loaderEl.value]?.label || loaderEl.value;
          nameEl.value = `${label} ${verEl.value}`;
        };

        const refreshLoaderVersions = async () => {
          const loader = loaderEl.value;
          const mc = verEl.value;
          autofillName();
          manualWrap.hidden = true;
          manualEl.value = '';
          if (loader === 'vanilla') {
            loaderVerEl.innerHTML = `<option value="${esc(mc)}">${esc(mc)}</option>`;
            loaderVerEl.disabled = true;
            createBtn.disabled = false;
            return;
          }
          loaderVerEl.disabled = true;
          createBtn.disabled = true;
          loaderVerEl.innerHTML = `<option value="">${esc(T('Yükleniyor…'))}</option>`;
          loading = true;
          try {
            const res = await api.loaders.versions(loader, mc);
            loaderVersions = res?.versions || [];
            if (loaderVersions.length) {
              loaderVerEl.innerHTML = loaderVersions
                .map((v, i) => `<option value="${esc(v)}" ${i === 0 ? 'selected' : ''}>${esc(v)}${i === 0 ? ` · ${T('Önerilen')}` : ''}</option>`)
                .join('');
              loaderVerEl.disabled = false;
              manualWrap.hidden = true;
            } else {
              loaderVerEl.innerHTML = `<option value="">${esc(T('Sürüm bulunamadı'))}</option>`;
              manualWrap.hidden = false;
              manualEl.focus();
            }
          } catch (e) {
            loaderVerEl.innerHTML = `<option value="">${esc(T('Sürüm bulunamadı'))}</option>`;
            manualWrap.hidden = false;
            toast(cleanError(e), 'error');
          } finally {
            loading = false;
            createBtn.disabled = false;
          }
        };

        verEl.addEventListener('change', refreshLoaderVersions);
        loaderEl.addEventListener('change', refreshLoaderVersions);
        nameEl.addEventListener('input', () => (nameEl.dataset.touched = '1'));
        setTimeout(refreshLoaderVersions, 0);
        autofillName();

        createBtn.addEventListener('click', async () => {
          const name = nameEl.value.trim();
          const mcVersion = verEl.value;
          const loader = loaderEl.value;
          let loaderVersion = loader === 'vanilla' ? mcVersion : manualEl.value.trim() || loaderVerEl.value;
          if (!name) {
            nameEl.focus();
            return;
          }
          if (loader !== 'vanilla' && !loaderVersion) {
            toast(T('Yükleyici sürümü gerekli.'), 'error');
            manualEl.focus();
            return;
          }
          createBtn.disabled = true;
          createBtn.textContent = T('Oluşturuluyor…');
          $('#instProgress', modal).hidden = false;
          try {
            await api.instances.create({ name, mcVersion, loader, loaderVersion });
            toast(T('Kütüphane oluşturuldu.'), 'success');
            closeModal();
            await refreshInstances();
            go('library');
          } catch (e) {
            toast(cleanError(e), 'error');
            createBtn.disabled = false;
            createBtn.textContent = T('Oluştur');
            $('#instProgress', modal).hidden = true;
          }
        });
      }
    );
  }

  async function refreshInstances() {
    try {
      const list = await api.instances.list();
      state.instances = list || [];
      const s = await api.state();
      if (s) {
        state.instances = s.instances || state.instances;
        state.selectedInstanceId = s.selectedInstanceId || state.selectedInstanceId;
      }
      renderLibrary();
    } catch (e) {
      toast(cleanError(e), 'error');
    }
  }

  function confirmDeleteInstance(inst) {
    openModal(
      `<div class="modal-head">
        <div><h3>${esc(T('Kütüphaneyi sil'))}</h3><p>${esc(T('“{name}” kütüphanesi silinsin mi?', { name: inst.name }))}</p></div>
        <button class="close-x" data-close aria-label="${esc(T('Kapat'))}">✕</button>
      </div>
      <p class="hint">${esc(T('Kayıt ve ayarlar silinir. Paylaşılan oyun dosyaları korunur.'))}</p>
      <div class="modal-actions column">
        <button class="btn ghost" data-close>${esc(T('İptal'))}</button>
        <button class="btn danger" id="deleteOnly">${esc(T('Yalnızca kaydı sil'))}</button>
        <button class="btn danger" id="deleteFiles">${esc(T('Dosyalarla birlikte sil'))}</button>
      </div>`,
      (modal) => {
        const run = async (deleteFiles) => {
          try {
            await api.instances.remove(inst.id, deleteFiles);
            toast(T('Kütüphane silindi.'), 'success');
            closeModal();
            await refreshInstances();
            if (state.modsFor === inst.id) {
              state.modsFor = null;
              state.mods = [];
            }
            renderMods();
          } catch (e) {
            toast(cleanError(e), 'error');
          }
        };
        $('#deleteOnly', modal).addEventListener('click', () => run(false));
        $('#deleteFiles', modal).addEventListener('click', () => run(true));
      }
    );
  }

