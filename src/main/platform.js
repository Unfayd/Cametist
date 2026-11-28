'use strict';

/**
 * Tek noktadan işletim sistemi algılama.
 *
 * Node/Electron `process.platform` değerleri kullanılır:
 *   linux · darwin (macOS) · win32 (Windows)
 *
 * Launcher'ın platforma göre değişen tüm davranışları (veri klasörü, Java
 * çalıştırılabilir dosyası, sınıf yolu ayırıcısı, GPU ortam değişkenleri,
 * native ikili adı ve paketleme hedefleri) bu modülden beslenir.
 */
const path = require('path');

const OS = process.platform;
const NAME = OS === 'darwin' ? 'macos' : OS === 'win32' ? 'windows' : 'linux';
const LABEL = { macos: 'macOS', windows: 'Windows', linux: 'Linux' }[NAME] || OS;

const isMac = OS === 'darwin';
const isLinux = OS === 'linux';
const isWindows = OS === 'win32';

function archLabel(arch = process.arch) {
  if (arch === 'arm64') return isMac ? 'Apple Silicon' : 'ARM64';
  if (arch === 'x64') return isMac ? 'Intel' : 'x86_64';
  if (arch === 'ia32') return 'x86';
  return arch;
}

function nativeBinary() {
  return isWindows ? 'cametist-core.exe' : 'cametist-core';
}

function javaExecutable() {
  return isWindows ? 'javaw.exe' : 'java';
}

/**
 * Ayrık GPU seçimi yalnızca Linux'ta ortam değişkeniyle yapılabilir.
 * macOS GPU'yu kendisi yönetir; Windows'ta sürücü/grafik ayarları geçerlidir.
 */
function supportsPrime() {
  return isLinux;
}

function gpuMode() {
  if (isLinux) return 'prime';
  if (isMac) return 'macos-managed';
  return 'windows-managed';
}

function summary() {
  return {
    os: OS,
    name: NAME,
    label: LABEL,
    arch: process.arch,
    archLabel: archLabel(),
    isMac,
    isLinux,
    isWindows,
    supportsPrime: supportsPrime(),
    gpuMode: gpuMode(),
    nativeBinary: nativeBinary(),
    javaBin: javaExecutable(),
    classpathSeparator: path.delimiter,
  };
}

module.exports = {
  OS,
  NAME,
  LABEL,
  isMac,
  isLinux,
  isWindows,
  archLabel,
  nativeBinary,
  javaExecutable,
  supportsPrime,
  gpuMode,
  summary,
};
