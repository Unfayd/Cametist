'use strict';

  /* ---------------- konsol ---------------- */
  function appendLog(line) {
    if (!line) return;
    const body = $('#consoleBody');
    if (!body) return;
    const el = document.createElement('div');
    let cls = line.level || 'info';
    const msg = String(line.message ?? '');
    if (cls === 'game') {
      if (/\[(ERROR|FATAL)\]/i.test(msg)) cls = 'game stderr';
      else if (/\[WARN\]/i.test(msg)) cls = 'game warn';
    }
    el.className = `log-line ${cls}`;
    const time = new Date(line.t || Date.now()).toLocaleTimeString('tr-TR', { hour12: false });
    el.innerHTML = `<span class="t">${esc(time)}</span><span class="m">${esc(msg)}</span>`;
    body.appendChild(el);
    state.logs.push(line);
    while (body.childElementCount > 900) body.firstElementChild?.remove();
    if (state.logs.length > 2000) state.logs.splice(0, state.logs.length - 2000);
    if ($('#autoScroll').checked) body.scrollTop = body.scrollHeight;
  }

  function setConsoleStatus(text, dot = '') {
    const s = $('#consoleStatus');
    if (s) s.textContent = text;
    const d = $('#consoleDot');
    if (d) d.className = `dot ${dot}`;
  }

  function openConsole() {
    $('#console').classList.remove('hidden');
  }

  function bindConsole() {
    $('#consoleToggle').addEventListener('click', () => {
      const el = $('#console');
      el.classList.toggle('hidden');
      if (!el.classList.contains('hidden')) {
        const body = $('#consoleBody');
        body.scrollTop = body.scrollHeight;
      }
    });
    $('#closeConsole').addEventListener('click', () => $('#console').classList.add('hidden'));
    $('#clearConsole').addEventListener('click', () => {
      $('#consoleBody').innerHTML = '';
      state.logs = [];
    });
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        $('#consoleToggle').click();
      }
      if (e.key === 'Escape' && !$('#modalBackdrop').hidden) closeModal();
    });
  }

  /* ---------------- ilerleme ---------------- */
  function updateProgress(p) {
    if (!p) return;
    state.progress = p;
    const wrap = $('#progressWrap');
    const bar = $('#progressBar');
    const barWrap = bar.parentElement;
    const instBar = $('#instBar');
    const instPhase = $('#instPhase');
    const instPct = $('#instPct');
    if (instPhase) instPhase.textContent = p.phase ? T(p.phase) : T('Hazırlanıyor…');
    if (instBar) instBar.style.width = `${Math.min(100, p.percent || 0)}%`;
    if (instPct) instPct.textContent = `%${(p.percent || 0).toFixed(0)}`;
    if (!wrap || !bar) return;

    if (!p.active) {
      if (p.phase === 'Hata') {
        wrap.hidden = false;
        $('#progressPhase').textContent = T('Hata');
        $('#progressPct').textContent = '%0';
        bar.style.width = '0%';
        $('#progressBytes').textContent = p.error || '';
        $('#progressSpeed').textContent = '';
        setConsoleStatus(T('Hata'), 'warn');
      } else {
        wrap.hidden = true;
      }
      return;
    }

    wrap.hidden = false;
    const indeterminate = !p.totalBytes && !p.filesTotal;
    barWrap.classList.toggle('indeterminate', indeterminate);
    if (!indeterminate) bar.style.width = `${Math.min(100, p.percent || 0)}%`;
    $('#progressPhase').textContent = p.phase ? T(p.phase) : T('İşleniyor…');
    $('#progressPct').textContent = `%${(p.percent || 0).toFixed(0)}`;
    $('#progressBytes').textContent = p.totalBytes
      ? `${fmtBytes(p.bytesDone)} / ${fmtBytes(p.totalBytes)}`
      : p.filesTotal
        ? T('{done} / {total} dosya', { done: p.filesDone || 0, total: p.filesTotal })
        : '';
    $('#progressSpeed').textContent = fmtSpeed(p.speed);
    const pct = Math.round(p.percent || 0);
    setConsoleStatus(
      pct > 0 ? `${p.phase ? T(p.phase) : T('Çalışıyor…')} · %${pct}` : p.phase ? T(p.phase) : T('Çalışıyor…'),
      'busy'
    );
    if (p.phase && !state.running) updateHero();
  }
