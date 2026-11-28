'use strict';

/**
 * Minecraft komut satırını oluşturur ve oyunu başlatır.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const P = require('../paths');
const { rulesAllow, osInfo } = require('./manifest');
const { streamLines } = require('../line-reader');

function splitArgs(input) {
  if (!input) return [];
  const out = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function substitute(value, subs) {
  return String(value).replace(/\$\{([^}]+)\}/g, (m, key) => {
    if (Object.prototype.hasOwnProperty.call(subs, key)) return String(subs[key]);
    return m;
  });
}

function resolveArgList(list, features, info, subs) {
  const out = [];
  for (const item of list || []) {
    if (typeof item === 'string') {
      out.push(substitute(item, subs));
    } else if (item && typeof item === 'object' && rulesAllow(item.rules, features, info)) {
      const values = Array.isArray(item.value) ? item.value : [item.value];
      for (const v of values) {
        if (typeof v === 'string') out.push(substitute(v, subs));
      }
    }
  }
  return out;
}

function buildCommand({ versionJson, plan, gameDir, baseDir, auth, javaPath, settings, launcherVersion }) {
  const id = versionJson.id;
  const info = osInfo();
  const memory = Math.max(1024, Number(settings.memoryMB) || 2048);
  const width = Number(settings.width) || 0;
  const height = Number(settings.height) || 0;
  const fullscreen = !!settings.fullscreen;
  const rootDir = baseDir || gameDir;
  const nativesDir = path.join(P.versionDir(rootDir, id), 'natives');
  const assetsRoot = path.join(rootDir, 'assets');
  const assetsIndex = versionJson.assetIndex?.id || versionJson.assets || 'legacy';

  const features = {
    is_demo_user: false,
    has_custom_resolution: width > 0 && height > 0 && !fullscreen,
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_multiplayer: false,
    is_quick_play_realms: false,
  };

  const classpath = [...plan.libraries.map((l) => l.path)];
  if (plan.jar) classpath.push(plan.jar.path);
  const classpathString = classpath.join(process.platform === 'win32' ? ';' : path.delimiter);

  const subs = {
    auth_player_name: auth.name,
    version_name: id,
    game_directory: gameDir,
    assets_root: assetsRoot,
    assets_index_name: assetsIndex,
    auth_uuid: String(auth.uuid || '').replace(/-/g, ''),
    auth_access_token: auth.accessToken || '0',
    auth_session: auth.accessToken || '0',
    clientid: auth.clientId || '',
    auth_xuid: auth.xuid || '',
    user_type: auth.type === 'microsoft' ? 'msa' : 'legacy',
    version_type: versionJson.type || 'release',
    user_properties: '{}',
    natives_directory: nativesDir,
    launcher_name: 'Cametist',
    launcher_version: launcherVersion || '1.0.0',
    classpath: classpathString,
    library_directory: path.join(rootDir, 'libraries'),
    classpath_separator: path.delimiter,
    resolution_width: width || 854,
    resolution_height: height || 480,
    game_assets: path.join(assetsRoot, 'virtual', assetsIndex),
  };

  const jvm = [`-Xmx${memory}M`, `-Xms${Math.min(1024, memory)}M`];
  jvm.push(...splitArgs(settings.jvmArgs));

  if (Array.isArray(versionJson.arguments?.jvm)) {
    jvm.push(...resolveArgList(versionJson.arguments.jvm, features, info, subs));
  } else {
    jvm.push(`-Djava.library.path=${nativesDir}`);
  }
  if (!jvm.includes('-cp') && !jvm.includes('-classpath')) {
    jvm.push('-cp', classpathString);
  }
  jvm.push('-Dfile.encoding=UTF-8');

  const gameArgs = [];
  if (Array.isArray(versionJson.arguments?.game)) {
    gameArgs.push(...resolveArgList(versionJson.arguments.game, features, info, subs));
  } else if (typeof versionJson.minecraftArguments === 'string') {
    for (const arg of versionJson.minecraftArguments.split(/\s+/)) {
      if (arg) gameArgs.push(substitute(arg, subs));
    }
  }
  gameArgs.push(...splitArgs(settings.extraArgs));
  if (fullscreen) gameArgs.push('--fullscreen');

  const args = [...jvm, versionJson.mainClass, ...gameArgs];
  return { command: javaPath, args, cwd: gameDir, nativesDir, classpath, classpathString, subs, features, mainClass: versionJson.mainClass };
}

function hasNvidiaDriver() {
  try {
    return fs.existsSync('/proc/driver/nvidia/version') || fs.existsSync('/dev/nvidia0');
  } catch {
    return false;
  }
}

function gpuEnv(settings = {}) {
  if (!settings.dedicatedGpu || process.platform !== 'linux') return {};
  // Mesa DRI_PRIME AMD/Intel ayrık GPU'yu seçer. NVIDIA değişkenleri yalnızca
  // sürücü gerçekten varsa eklenir; aksi halde GLVND yanlış kitaplığı arayabilir.
  const env = { DRI_PRIME: '1' };
  if (hasNvidiaDriver()) {
    env.__NV_PRIME_RENDER_OFFLOAD = '1';
    env.__GLX_VENDOR_LIBRARY_NAME = 'nvidia';
  }
  return env;
}

/**
 * Oyunu başlatır. Dönen nesne: {child, done: Promise<code>}
 */
function launchGame({
  versionJson,
  plan,
  gameDir,
  baseDir,
  auth,
  javaPath,
  settings,
  launcherVersion,
  onLog,
}) {
  const cmd = buildCommand({
    versionJson,
    plan,
    gameDir,
    baseDir,
    auth,
    javaPath,
    settings,
    launcherVersion,
  });
  P.ensureDir(cmd.nativesDir);
  for (const sub of ['java', 'lwjgl', 'jna', 'netty']) {
    P.ensureDir(path.join(cmd.nativesDir, sub));
  }

  const log = (level, message) => onLog && onLog(level, message);
  log('info', `Java: ${javaPath}`);
  log('info', `Sürüm: ${versionJson.id} (${versionJson.type || 'release'})`);
  const gpu = gpuEnv(settings);
  if (Object.keys(gpu).length) log('info', 'Harici ekran kartı (PRIME) etkin.');
  log('debug', cmd.args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' '));

  const child = spawn(cmd.command, cmd.args, {
    cwd: cmd.cwd,
    env: { ...process.env, ...gpu },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: false,
  });

  const done = new Promise((resolve) => {
    child.on('error', (err) => {
      log('error', `Oyun başlatılamadı: ${err.message}`);
      resolve({ code: -1, error: err.message });
    });
    streamLines(child.stdout, (line) => log('game', line));
    streamLines(child.stderr, (line) => log('game', line));
    child.on('exit', (code, signal) => {
      log('info', `Oyun kapandı (kod ${code}${signal ? `, ${signal}` : ''})`);
      resolve({ code, signal });
    });
  });

  return { child, done, command: cmd };
}

module.exports = { buildCommand, launchGame, splitArgs, substitute, resolveArgList, gpuEnv };
