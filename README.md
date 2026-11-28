# Cametist

**Cametist** is an open-source Minecraft: Java Edition launcher built with an Electron interface and a C core.
Version downloads, file verification, Java management, offline profiles and Microsoft login all live in one
dark, amethyst-and-torchlight themed interface.

![Cametist home screen](docs/screenshot.png)

## Features

- **Official Mojang versions** — releases, snapshots and legacy beta/alpha builds are listed and install in one click.
- **Native C core** — SHA-1/SHA-256/CRC32 hashing, verification of thousands of files and ZIP extraction are
  handled by `cametist-core`. If it is not compiled, the app automatically falls back to JavaScript.
- **Smart verify & repair** — detects missing, corrupted or wrongly sized files and downloads only what is needed.
- **Java management** — scans installed Java runtimes; downloads the Mojang runtime, then Eclipse Adoptium
  (Temurin), if the version needs a different one.
- **Legacy version support** — extracts `natives` ZIPs for versions such as 1.8.9 and builds a virtual assets
  directory (`assets/virtual`) plus `resources` mapping for 1.6 and older.
- **Accounts** — offline profiles (Java-compatible UUIDs) and the Microsoft device code flow.
- **First-run setup** — mandatory language selection (Turkish, English, Russian, Spanish, Italian) and an
  account creation/linking wizard.
- **Libraries** — every modded profile has its own `mods`, `saves` and `config` folders; versions,
  libraries and assets are shared.
- **Mod loaders** — Vanilla, Fabric, Quilt, Forge and NeoForge. Fabric/Quilt profile merging;
  Forge/NeoForge installed via their official installers. Loader versions are detected automatically and
  can be entered manually if needed.
- **Mod browser** — search Modrinth, resolve versions/dependencies, download, enable, disable and remove mods.
- **Discrete GPU** — launch on a dedicated graphics card on Linux using PRIME/NVIDIA environment variables.
- **Secure storage** — Microsoft tokens are encrypted with the OS keychain (`safeStorage`) when available.
- **Multilingual UI** — frameless window, live console, download speed/progress and repair buttons.
- **Mirror support** — official sources or BMCLAPI.

## Requirements

| Component | Version / note |
| --- | --- |
| Node.js | 20 or newer (tested with 22.20 during development) |
| npm | Bundled with Node |
| C compiler | `cc`, `gcc`, `clang` or `zig` (optional; JS fallback used if absent) |
| Operating system | Linux, Windows 10/11, macOS |

On Linux, Electron needs GTK 3, NSS and ALSA libraries installed. Most desktop distributions ship them.

## Installation

```bash
git clone <repository-url> Cametist
cd Cametist
npm install
npm start
```

After `npm install`, the `postinstall` script tries to build the C core. If no compiler is available,
the setup still succeeds and the app uses the JavaScript fallback. To build the core manually:

```bash
npm run build:native
```

To produce a fully static binary with Zig:

```bash
ZIG=/path/to/zig npm run build:native
```

Output: `native/bin/cametist-core` (`cametist-core.exe` on Windows).

### Development

```bash
npm run dev                             # DevTools open
npm start -- --ozone-platform=wayland   # on Wayland sessions
```

To try the UI in a browser without Electron:

```bash
npm run preview   # http://127.0.0.1:8123
```

`mock.js` provides a fake API; nothing is actually downloaded. Opening the UI directly with `file://`
is not recommended due to browser local-file restrictions.

## Usage

1. On first launch, pick a language; then create an offline profile or link your Microsoft account.
2. On the **Play** screen, choose a version (**Change version**) and press **Download & Play**.
3. Progress and speed appear in the console and on the main screen while downloading.
4. Installed versions have **Play** and **Repair** buttons. Repair re-verifies every file.
5. Create a new profile from the **Library** screen; pick a loader (Fabric, Quilt, Forge, NeoForge or
   Vanilla) and a Minecraft version. The loader version is detected automatically or can be entered manually.
6. On the **Mods** screen, select a library and search Modrinth. **Install** downloads the mod and its
   required dependencies; installed mods can be toggled or removed.
7. Toggle the console with `Ctrl+L`. Game logs stream there live.

The default game folder is `~/Cametist` (Windows: `%USERPROFILE%\Cametist`) and can be changed in Settings.
Versions, libraries, assets and auto-downloaded Java are kept under that folder.

### Settings

- **Memory** — RAM allocated to the game; limited according to system memory.
- **Concurrent downloads** — 1–24. Lower it on slow connections.
- **Java path** — when left empty, the system is scanned and Java is downloaded if needed.
- **Extra JVM / game arguments** — space-separated; quotes are supported.
- **Download source** — Official (Mojang) or BMCLAPI.
- **Interface language** — Turkish, English, Russian, Spanish or Italian.
- **Discrete GPU** — sets `DRI_PRIME` and NVIDIA PRIME variables to launch the game on a dedicated GPU.
- **Microsoft app ID** — required for premium login (see below).

## Microsoft login

Cametist uses the device code flow. You need to create your own Azure app ID so that no secret key is
embedded in the app.

1. [Azure Portal](https://portal.azure.com) → **Microsoft Entra ID** → **App registrations** →
   **New registration**.
2. For **Supported account types**, choose an option that allows personal Microsoft accounts
   (*Personal Microsoft accounts only* is recommended).
3. After registering, go to **Authentication** → **Advanced settings** → set **Allow public client
   flows** to **Yes**. No redirect URI is needed for the device code flow.
4. Copy the **Application (client) ID** from the overview page.
5. In Cametist, go to **Settings** → **Microsoft app ID**, paste it and save.
6. **Accounts** → **Sign in with Microsoft** → approve at `microsoft.com/link` with the displayed code.

Without an app ID, only offline profiles can be used. Joining premium servers requires a Microsoft account
that owns Minecraft: Java Edition.

## Data and log locations

| Content | Linux | Windows | macOS |
| --- | --- | --- | --- |
| Settings/accounts | `~/.config/Cametist/config.json` | `%APPDATA%\Cametist\config.json` | `~/Library/Application Support/Cametist/config.json` |
| Logs | `~/.config/Cametist/logs` | `%APPDATA%\Cametist\logs` | `~/Library/Application Support/Cametist/logs` |
| Game files | `~/Cametist` | `%USERPROFILE%\Cametist` | `~/Cametist` |

## Packaging

| Target | Command | Output |
| --- | --- | --- |
| Linux | `npm run dist:linux` | `dist/*.AppImage`, `dist/*.deb` |
| Windows | `npm run dist:win` | `dist/Cametist-Setup-*.exe` (NSIS installer) |
| macOS | `npm run dist:mac` | `dist/*.dmg` (macOS only) |
| Current platform | `npm run dist` | default targets for the platform |

`electron-builder` includes the C core via `extraResources`. Outputs are written to `dist/`.
Building a `.deb` requires `ar` (binutils) and `libcrypt.so.1` (libxcrypt) for fpm; most distributions
already have them. Building the Windows target from Linux/macOS requires Wine; the GitHub Actions
workflow does it on `windows-latest`.

### GitHub Actions

`.github/workflows/build-installers.yml` builds all three platforms:

- **AppImage** → `ubuntu-latest`
- **EXE (NSIS)** → `windows-latest` (C core compiled with Zig)
- **DMG** → `macos-26` (arm64) and `macos-26-intel` (x64)

You can start the workflow manually via **Actions → Build installers → Run workflow**; in that mode
builds are uploaded as Actions artifacts (a warning is logged and the step is marked if the storage
quota is full). Pushing a tag starting with `v*` (e.g. `v1.0.0`) adds the builds directly to a
GitHub Release.

### App icon and application menu integration

All platform icons are generated from `build/icon-source.jpg`:
`build/icon.png` (1024 px), `build/icon.ico`, `build/icon.icns` and `build/icons/` (hicolor sizes).

- **AppImage:** on first run, `~/.local/share/applications/cametist.desktop` and
  `~/.local/share/icons/hicolor/*/apps/cametist.png` are created, so the app shows up with its icon
  in the application drawer without browsing files. If you move the AppImage, run it once from the new
  location to update `Exec`. Set `CAMETIST_SKIP_DESKTOP_INTEGRATION=1` to disable this behaviour.
- **Windows:** the NSIS installer creates a **Cametist** Start Menu shortcut and an optional desktop shortcut.
- **macOS:** open the DMG and drag `Cametist.app` into `Applications`; it appears in Launchpad with its icon.

> **Before publishing:** update `homepage`, `author.email` and `build.linux.maintainer` in
> `package.json` with your own project details. `.deb` packaging fails without them. Builds are
> unsigned, so macOS Gatekeeper and Windows SmartScreen may show warnings. Add a code signing
> certificate for official distribution.

Build the correct C binary for the target platform before packaging. For a Windows package,
`cametist-core.exe` must be compiled first (cross-compilation with Zig is supported).

## Project structure

```
native/                 C core (SHA-1, SHA-256, CRC32, inflate, ZIP, CLI)
scripts/build-native.js C build script (looks for cc/gcc/clang/zig)
src/main/               Electron main process, IPC, store, authentication
src/main/mc/            manifest, install, Java, launch, libraries, mods, loaders
src/preload/            contextBridge API
src/renderer/           HTML/CSS/JS UI, 5-language i18n + browser preview mock
build/                  application icon
docs/                   screenshots
```

### C core commands

```bash
cametist-core info                 # version, OS, kernel, RAM, CPU
cametist-core version
cametist-core hash sha1 <file>
cametist-core hashlist sha1        # stdin: one absolute path per line
cametist-core verify <root> sha1   # stdin: i<TAB>relative_path<TAB>size<TAB>sha1
cametist-core unzip <zip> <target> [--junk] [--exclude=pattern]
cametist-core unzip-list <zip>
```

`verify` prints one JSON object per line: `r` is `0` for OK, `1` missing, `2` wrong size,
`3` hash mismatch, `4` unreadable.

## Troubleshooting

- **"C core not found"** — run `npm run build:native`. Without a compiler the app still works,
  just with slower verification.
- **Java download fails** — pick a Java path in Settings; downloading needs internet access and enough
  disk space (Java ~100 MB, versions 150–600 MB).
- **1.8.9 won't open / "Could not open X display"** — LWJGL 2 uses X11 only. Make sure XWayland is
  installed and running on Wayland.
- **No window on Wayland** — try `npm start -- --ozone-platform=wayland`; some systems also need
  `--disable-gpu`.
- **Downloads are slow** — select the BMCLAPI mirror in Settings or lower the concurrent download count.
- **Microsoft login fails** — check that "Allow public client flows" is enabled in the Azure app and
  that the account type allows personal accounts.
- **Forge/NeoForge install reports a hash error** — some Linux distributions use zlib-ng, which changes
  the hashes of JARs produced by the Forge installer. Cametist detects this and skips hash checks only
  for generated output in compatibility mode; `zip` and `unzip` must be installed. If it still fails,
  try a system with classic zlib.

## Legal notice

Cametist is not affiliated with Mojang Studios or Microsoft. It does not redistribute any
Mojang/Microsoft files; all game files are downloaded from official servers. Playing on premium
servers requires a valid Minecraft: Java Edition license. "Minecraft" is a trademark of its respective
owner.

## Creators

Cametist is a more functional and more complete successor to the original **Ametist Launcher**.
Creators: **[Unfayd](https://github.com/Unfayd)** and **[ayzlol](https://github.com/ayzlol)** —
see [CONTRIBUTORS.md](CONTRIBUTORS.md).

## License

MIT — see [LICENSE](LICENSE).
