'use strict';

/**
 * Linux masaüstü bütünleşmesi.
 *
 * AppImage tek dosya olarak çalıştığı için kendiliğinden uygulama menüsüne
 * girmez. İlk çalıştırmada kullanıcıya ait bir .desktop dosyası ve hicolor
 * ikonları yazarız; böylece uygulama, dosya yöneticisinde AppImage'i aramadan
 * uygulama çekmecesinden simgesiyle açılabilir.
 *
 * Yalnızca APPIMAGE ortam değişkeni varken çalışır. `npm start`, .deb veya
 * başka bir kurulum bu dosyayı değiştirmez.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const APP_ID = 'cametist';
const APP_NAME = 'Cametist';
const DESKTOP_FILE = `${APP_ID}.desktop`;

function xdgDataHome() {
  const value = process.env.XDG_DATA_HOME;
  if (value && path.isAbsolute(value)) return value;
  return path.join(os.homedir(), '.local', 'share');
}

/** Desktop Entry Exec alanı için kaçış: ters bölü, tırnak, backtick, $ ve %. */
function escapeExec(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/`/g, '\\`')
    .replace(/\$/g, '\\$')
    .replace(/%/g, '%%');
}

function quoteExec(value) {
  return `"${escapeExec(value)}"`;
}

function firstExisting(paths, predicate) {
  for (const candidate of paths) {
    try {
      if (predicate(fs.statSync(candidate))) return candidate;
    } catch {}
  }
  return null;
}

function bundledIconDir() {
  const candidates = [];
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'icons'));
  candidates.push(path.join(__dirname, '..', '..', 'build', 'icons'));
  return firstExisting(candidates, (stat) => stat.isDirectory());
}

function bundledIconFile() {
  const candidates = [];
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'icon.png'));
  candidates.push(path.join(__dirname, '..', '..', 'build', 'icon.png'));
  return firstExisting(candidates, (stat) => stat.isFile());
}

function installIcons(dataHome) {
  const hicolor = path.join(dataHome, 'icons', 'hicolor');
  const sourceDir = bundledIconDir();
  let count = 0;

  if (sourceDir) {
    for (const name of fs.readdirSync(sourceDir)) {
      const match = /^(\d+)x\1\.png$/i.exec(name);
      if (!match) continue;
      const size = match[1];
      const destDir = path.join(hicolor, `${size}x${size}`, 'apps');
      fs.mkdirSync(destDir, { recursive: true });
      fs.copyFileSync(path.join(sourceDir, name), path.join(destDir, `${APP_ID}.png`));
      count++;
    }
  }

  if (count === 0) {
    const sourceFile = bundledIconFile();
    if (sourceFile) {
      const destDir = path.join(hicolor, '1024x1024', 'apps');
      fs.mkdirSync(destDir, { recursive: true });
      fs.copyFileSync(sourceFile, path.join(destDir, `${APP_ID}.png`));
      count = 1;
    }
  }

  return count;
}

function desktopEntry({ appImagePath, version }) {
  const lines = [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    `Name=${APP_NAME}`,
    'GenericName=Minecraft Launcher',
    'Comment=Minecraft: Java Edition başlatıcısı',
    `Exec=${quoteExec(appImagePath)} %U`,
    `Icon=${APP_ID}`,
    'Terminal=false',
    'Categories=Game;',
    'Keywords=minecraft;launcher;cametist;',
    'StartupNotify=true',
    'StartupWMClass=Cametist',
  ];
  if (version) lines.push(`X-AppImage-Version=${version}`);
  return `${lines.join('\n')}\n`;
}

function refreshCaches(appsDir, dataHome) {
  const run = (command, args) => {
    try {
      execFile(command, args, { timeout: 5000, windowsHide: true }, () => {});
    } catch {}
  };
  run('update-desktop-database', [appsDir]);
  run('gtk-update-icon-cache', ['-f', '-t', path.join(dataHome, 'icons', 'hicolor')]);
}

/**
 * AppImage ilk kez çalıştırıldığında (ve taşındığında) uygulama menüsü
 * girdisini ve simgeleri tazeler.
 */
function installAppImageDesktopEntry({ version = '', force = false } = {}) {
  if (process.platform !== 'linux') return { installed: false, reason: 'not-linux' };
  if (process.env.CAMETIST_SKIP_DESKTOP_INTEGRATION === '1') {
    return { installed: false, reason: 'disabled' };
  }

  const appImageEnv = process.env.APPIMAGE;
  if (!appImageEnv) return { installed: false, reason: 'not-appimage' };

  let appImagePath;
  try {
    appImagePath = fs.realpathSync(appImageEnv);
  } catch {
    appImagePath = path.resolve(appImageEnv);
  }
  if (!fs.existsSync(appImagePath)) return { installed: false, reason: 'missing-appimage' };

  const dataHome = xdgDataHome();
  const appsDir = path.join(dataHome, 'applications');
  fs.mkdirSync(appsDir, { recursive: true });

  const desktopPath = path.join(appsDir, DESKTOP_FILE);
  const content = desktopEntry({ appImagePath, version });

  let changed = true;
  try {
    changed = fs.readFileSync(desktopPath, 'utf8') !== content;
  } catch {}

  if (changed || force) {
    const temporary = `${desktopPath}.tmp`;
    fs.writeFileSync(temporary, content, { mode: 0o644 });
    fs.renameSync(temporary, desktopPath);
    try {
      fs.chmodSync(desktopPath, 0o644);
    } catch {}
  }

  const iconCount = installIcons(dataHome);
  refreshCaches(appsDir, dataHome);

  return { installed: true, desktopPath, iconCount, changed };
}

module.exports = {
  installAppImageDesktopEntry,
  desktopEntry,
  xdgDataHome,
};
