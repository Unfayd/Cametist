'use strict';

/** Yükleme ilerlemesini toplayıp saniyede ~4 kez arayüze bildirir. */
class Progress {
  constructor(emit) {
    this.emit = typeof emit === 'function' ? emit : () => {};
    this.reset();
  }

  reset() {
    this.phase = '';
    this.versionId = '';
    this.bytesDone = 0;
    this.totalBytes = 0;
    this.filesDone = 0;
    this.filesTotal = 0;
    this.speed = 0;
    this.active = false;
    this._lastBytes = 0;
    this._lastTime = Date.now();
    this._lastEmit = 0;
    this._ema = 0;
  }

  start({ phase, versionId, totalBytes = 0, filesTotal = 0 }) {
    this.reset();
    this.active = true;
    this.phase = phase || 'Hazırlanıyor';
    this.versionId = versionId || '';
    this.totalBytes = totalBytes;
    this.filesTotal = filesTotal;
    this._lastTime = Date.now();
    this._emit(true);
  }

  setPhase(phase, { totalBytes, filesTotal } = {}) {
    this.phase = phase;
    if (totalBytes != null) this.totalBytes = totalBytes;
    if (filesTotal != null) this.filesTotal = filesTotal;
    this._emit(true);
  }

  setTotals({ totalBytes, filesTotal }) {
    if (totalBytes != null) this.totalBytes = totalBytes;
    if (filesTotal != null) this.filesTotal = filesTotal;
    this._emit(true);
  }

  addBytes(n) {
    this.bytesDone += n;
    this._emit(false);
  }

  fileDone(n = 1) {
    this.filesDone += n;
  }

  finish() {
    this.active = false;
    this.phase = 'Tamamlandı';
    if (this.totalBytes) this.bytesDone = this.totalBytes;
    if (this.filesTotal) this.filesDone = this.filesTotal;
    this.speed = 0;
    this._emit(true);
  }

  fail(message) {
    this.active = false;
    this.speed = 0;
    const snap = this.snapshot();
    this.emit({ ...snap, phase: 'Hata', error: message, percent: 0 });
  }

  snapshot() {
    const percent =
      this.totalBytes > 0
        ? Math.max(0, Math.min(100, (this.bytesDone / this.totalBytes) * 100))
        : this.filesTotal > 0
          ? Math.min(100, (this.filesDone / this.filesTotal) * 100)
          : 0;
    return {
      type: 'progress',
      active: this.active,
      phase: this.phase,
      versionId: this.versionId,
      percent: Math.round(percent * 10) / 10,
      bytesDone: this.bytesDone,
      totalBytes: this.totalBytes,
      filesDone: this.filesDone,
      filesTotal: this.filesTotal,
      speed: Math.round(this.speed),
    };
  }

  _emit(force) {
    const now = Date.now();
    if (!force && now - this._lastEmit < 220) return;
    const dt = (now - this._lastTime) / 1000;
    if (dt > 0.15) {
      const inst = (this.bytesDone - this._lastBytes) / dt;
      this._ema = this._ema ? this._ema * 0.65 + inst * 0.35 : inst;
      this.speed = this._ema;
      this._lastBytes = this.bytesDone;
      this._lastTime = now;
    }
    this._lastEmit = now;
    this.emit(this.snapshot());
  }
}

module.exports = { Progress };
