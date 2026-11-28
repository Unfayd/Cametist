'use strict';

  /* ---------------- modal ---------------- */
  function openModal(html, mount) {
    const backdrop = $('#modalBackdrop');
    const modal = $('#modal');
    modal.innerHTML = html;
    backdrop.hidden = false;
    $$('[data-close]', modal).forEach((b) => b.addEventListener('click', closeModal));
    if (mount) mount(modal);
  }

  function closeModal() {
    $('#modalBackdrop').hidden = true;
    $('#modal').innerHTML = '';
  }

  function bindModal() {
    $('#modalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modalBackdrop') closeModal();
    });
  }

  function openVersionPicker() {
    const items = [...state.versions].sort((a, b) => {
      const ai = state.installed.has(a.id) ? 0 : 1;
      const bi = state.installed.has(b.id) ? 0 : 1;
      if (ai !== bi) return ai - bi;
      return new Date(b.releaseTime) - new Date(a.releaseTime);
    });
    const render = (query = '') => {
      const q = query.toLowerCase();
      const list = items.filter((v) => !q || v.id.toLowerCase().includes(q)).slice(0, 120);
      return list
        .map(
          (v) => `<button class="modal-version" data-pick="${esc(v.id)}">
            <span><strong>${esc(v.id)}</strong><br /><span>${esc(typeLabel(v.type))} · ${fmtDate(v.releaseTime)}</span></span>
            <span>${state.installed.has(v.id) ? T('Kurulu') : T('İndirilecek')}</span>
          </button>`
        )
        .join('');
    };
    openModal(
      `<div class="modal-head">
        <div><h3>${esc(T('Sürüm seç'))}</h3><p>${esc(T('Kurulu sürümler üstte listelenir.'))}</p></div>
        <button class="close-x" data-close>✕</button>
      </div>
      <label class="field modal-search">
        <input id="pickSearch" type="search" placeholder="${esc(T('Sürüm ara…'))}" autocomplete="off" />
      </label>
      <div class="modal-list" id="pickList">${render()}</div>`,
      (modal) => {
        const bindPicks = () => {
          $$('[data-pick]', modal).forEach((b) => {
            b.addEventListener('click', () => {
              state.heroId = b.dataset.pick;
              state.settings.lastVersion = b.dataset.pick;
              api.settings.update({ lastVersion: b.dataset.pick }).catch(() => {});
              closeModal();
              updateHero();
              go('home');
            });
          });
        };
        bindPicks();
        $('#pickSearch', modal).addEventListener('input', (e) => {
          $('#pickList', modal).innerHTML = render(e.target.value);
          bindPicks();
        });
      }
    );
  }
