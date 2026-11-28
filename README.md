# Cametist

**Cametist**, Minecraft: Java Edition için Electron arayüzlü, C çekirdekli açık kaynak bir başlatıcıdır.
Sürüm indirme, dosya doğrulama, Java yönetimi, çevrimdışı profiller ve Microsoft girişi tek bir
koyu taş tonları ve meşale ışığı temalı arayüzde toplanır.

![Cametist ana ekran](docs/screenshot.png)

## Özellikler

- **Resmî Mojang sürümleri** — release, snapshot, eski beta/alpha sürümleri listelenir; tek tıkla kurulur.
- **C çekirdeği** — SHA-1/SHA-256/CRC32 hesaplama, binlerce dosyayı doğrulama ve ZIP açma işleri
  `cametist-core` tarafından yapılır. Derlenmemişse otomatik JavaScript yedeğine düşer.
- **Akıllı doğrulama/onarım** — eksik, bozuk veya yanlış boyuttaki dosyalar tespit edilip yeniden indirilir.
- **Java yönetimi** — sistemdeki Java'lar taranır; sürümün istediği Java yoksa Mojang çalışma zamanı,
  o da olmazsa Eclipse Adoptium (Temurin) otomatik indirilir.
- **Eski sürüm desteği** — 1.8.9 gibi sürümlerin `natives` ZIP'leri çıkarılır; 1.6 ve öncesi için
  sanal varlık dizini (`assets/virtual`) ve `resources` eşlemesi oluşturulur.
- **Hesaplar** — çevrimdışı profiller (Java uyumlu UUID) ve Microsoft cihaz kodu akışı.
- **İlk açılış** — zorunlu dil seçimi (Türkçe, İngilizce, Rusça, İspanyolca, İtalyanca) ve hesap
  oluşturma/bağlama akışı.
- **Kütüphaneler** — her modlu profil kendi `mods`, `saves` ve `config` dizinine sahiptir; sürüm,
  kütüphane ve varlıklar paylaşılır.
- **Yükleyiciler** — Vanilla, Fabric, Quilt, Forge ve NeoForge. Fabric/Quilt profil birleştirme;
  Forge/NeoForge resmî installer ile kurulur. Sürümler otomatik bulunur, gerekirse elle girilir.
- **Mod mağazası** — Modrinth üzerinden arama, sürüm/bağımlılık çözümleme, indirme, etkinleştirme,
  devre dışı bırakma ve kaldırma.
- **Harici GPU** — Linux'ta PRIME/NVIDIA ortam değişkenleriyle ayrık ekran kartından başlatma.
- **Güvenli saklama** — Microsoft jetonları mümkün olduğunda işletim sistemi kasasıyla (`safeStorage`)
  şifrelenir.
- **Çok dilli arayüz** — frameless pencere, canlı konsol, indirme hızı/ilerlemesi ve onarım düğmeleri.
- **Ayna desteği** — resmî kaynaklar veya BMCLAPI.

## Gereksinimler

| Bileşen | Sürüm / not |
| --- | --- |
| Node.js | 20 veya üzeri (geliştirme için test edilen: 22.20) |
| npm | Node ile birlikte gelir |
| C derleyici | `cc`, `gcc`, `clang` veya `zig` (isteğe bağlı; yoksa JS yedeği kullanılır) |
| İşletim sistemi | Linux, Windows 10/11, macOS |

Linux'ta Electron'un çalışması için sistemde GTK 3, NSS ve ALSA kütüphaneleri bulunmalıdır.
Çoğu masaüstü dağıtımında hazırdır.

## Kurulum

```bash
git clone <depo-adresi> Cametist
cd Cametist
npm install
npm start
```

`npm install` sonrasında `postinstall` betiği C çekirdeğini derlemeye çalışır. Derleyici yoksa kurulum
bozulmaz; uygulama JavaScript yedeğiyle çalışır. C çekirdeğini elle derlemek için:

```bash
npm run build:native
```

Zig ile tamamen statik bir ikili üretmek isterseniz:

```bash
ZIG=/yol/zig npm run build:native
```

Derlenen dosya: `native/bin/cametist-core` (Windows'ta `cametist-core.exe`).

### Geliştirme

```bash
npm run dev                  # DevTools açık
npm start -- --ozone-platform=wayland   # Wayland oturumlarında
```

Kullanıcı arayüzünü Electron olmadan tarayıcıda denemek için:

```bash
npm run preview   # http://127.0.0.1:8123
```

`mock.js`, sahte bir API sağlar; gerçek indirme yapılmaz. Arayüzü doğrudan `file://` ile açmak
tarayıcıların yerel dosya kısıtlamaları nedeniyle önerilmez.

## Kullanım

1. İlk açılışta dili seçin; ardından bir çevrimdışı profil oluşturun veya Microsoft hesabınızı bağlayın.
2. **Oyna** ekranında sürümü seçin (**Sürüm değiştir**) ve **İndir ve Oyna**'ya basın.
3. İndirme sırasında ilerleme ve hız konsolda ve ana ekranda görünür.
4. Kurulu sürümlerde **Oyna** ve **Onar** düğmeleri bulunur. Onar, tüm dosyaları yeniden doğrular.
5. **Kütüphane** ekranından yeni bir profil oluşturun; yükleyiciyi (Fabric, Quilt, Forge, NeoForge
   veya Vanilla) ve Minecraft sürümünü seçin. Yükleyici sürümü otomatik bulunur; bulunamazsa elle
   girebilirsiniz.
6. **Modlar** ekranında kütüphaneyi seçip Modrinth'te arayın. **Kur** ile modu ve zorunlu
   bağımlılıklarını indirin; kurulu modları açıp kapatabilir veya kaldırabilirsiniz.
7. Konsolu `Ctrl+L` ile açıp kapatabilirsiniz. Oyun günlükleri burada canlı akar.

Varsayılan oyun klasörü `~/Cametist` (Windows: `%USERPROFILE%\Cametist`), Ayarlar'dan değiştirilebilir.
Sürümler, kütüphaneler, varlıklar ve otomatik indirilen Java bu klasörün altında tutulur.

### Ayarlar

- **Bellek** — oyuna ayrılacak RAM; sistem belleğine göre sınırlandırılır.
- **Eşzamanlı indirme** — 1–24 arası. Yavaş bağlantıda düşürün.
- **Java yolu** — boş bırakılırsa sistem taranır, gerekirse otomatik indirilir.
- **Ek JVM / oyun argümanları** — boşlukla ayrılır; tırnak desteklenir.
- **İndirme kaynağı** — Resmî (Mojang) veya BMCLAPI.
- **Arayüz dili** — Türkçe, İngilizce, Rusça, İspanyolca veya İtalyanca.
- **Harici ekran kartı** — Linux'ta `DRI_PRIME` ve NVIDIA PRIME değişkenlerini ayarlayarak oyunu
  ayrık GPU ile başlatır.
- **Microsoft uygulama kimliği** — premium giriş için gereklidir (aşağıya bakın).

## Microsoft girişi

Cametist, cihaz kodu (device code) akışını kullanır. Kendi Azure uygulama kimliğinizi oluşturmanız
gerekir; böylece hiçbir gizli anahtar uygulamaya gömülmez.

1. [Azure Portal](https://portal.azure.com) → **Microsoft Entra ID** → **Uygulama kayıtları** →
   **Yeni kayıt**.
2. **Desteklenen hesap türleri**: kişisel Microsoft hesaplarına izin veren seçeneği işaretleyin
   (*Yalnızca kişisel Microsoft hesapları* önerilir).
3. Kayıt sonrası **Kimlik doğrulama** → **Gelişmiş ayarlar** → **Genel istemci akışlarına izin ver**
   seçeneğini **Evet** yapın. Cihaz kodu akışı için yönlendirme URI'si gerekmez.
4. Genel bakış sayfasındaki **Uygulama (istemci) kimliği** değerini kopyalayın.
5. Cametist → **Ayarlar** → **Microsoft uygulama kimliği** alanına yapıştırın ve kaydedin.
6. **Hesaplar** → **Microsoft ile giriş yap** → açılan kodla `microsoft.com/link` adresinden onaylayın.

Uygulama kimliği olmadan yalnızca çevrimdışı profiller kullanılabilir. Premium sunuculara bağlanmak
için Microsoft hesabınızın Minecraft: Java Edition sahibi olması gerekir.

## Veri ve günlük konumları

| İçerik | Linux | Windows | macOS |
| --- | --- | --- | --- |
| Ayar/hesap | `~/.config/Cametist/config.json` | `%APPDATA%\Cametist\config.json` | `~/Library/Application Support/Cametist/config.json` |
| Günlükler | `~/.config/Cametist/logs` | `%APPDATA%\Cametist\logs` | `~/Library/Application Support/Cametist/logs` |
| Oyun dosyaları | `~/Cametist` | `%USERPROFILE%\Cametist` | `~/Cametist` |

## Paketleme

| Hedef | Komut | Çıktı |
| --- | --- | --- |
| Linux | `npm run dist:linux` | `dist/*.AppImage`, `dist/*.deb` |
| Windows | `npm run dist:win` | `dist/Cametist-Setup-*.exe` (NSIS kurulum dosyası) |
| macOS | `npm run dist:mac` | `dist/*.dmg` (yalnızca macOS üzerinde) |
| Geçerli platform | `npm run dist` | platformun varsayılan hedefleri |

`electron-builder`, C çekirdeğini `extraResources` ile pakete dahil eder. Çıktılar `dist/` altındadır.
`.deb` üretimi için fpm'in ihtiyaç duyduğu `ar` (binutils) ve `libcrypt.so.1` (libxcrypt) sistemde
bulunmalıdır; çoğu dağıtımda hazırdır. Windows hedefini Linux/macOS'tan derlemek için Wine gerekir;
GitHub Actions iş akışı bunu `windows-latest` üzerinde yapar.

### GitHub Actions

`.github/workflows/build-installers.yml` üç platformu da derler:

- **AppImage** → `ubuntu-latest`
- **EXE (NSIS)** → `windows-latest` (C çekirdeği Zig ile derlenir)
- **DMG** → `macos-26` (arm64) ve `macos-26-intel` (x64)

İş akışını **Actions → Build installers → Run workflow** ile el ile başlatabilirsiniz; bu modda
derlemeler Actions artifact olarak yüklenir (depolama kotası doluysa uyarı verilir ve işaretlenir).
`v*` ile başlayan bir etiket ittiğinizde (ör. `v1.0.0`) derlemeler doğrudan GitHub sürümünün
(`Release`) dosyaları olarak eklenir.

### Uygulama simgesi ve menüye ekleme

Tüm platform simgeleri `build/icon-source.jpg` dosyasından üretilmiştir:
`build/icon.png` (1024 px), `build/icon.ico`, `build/icon.icns` ve `build/icons/` (hicolor boyutları).

- **AppImage:** ilk çalıştırmada `~/.local/share/applications/cametist.desktop` ve
  `~/.local/share/icons/hicolor/*/apps/cametist.png` oluşturulur. Böylece uygulama dosyaların
  içine girmeden uygulama çekmecesinde simgesiyle görünür. AppImage'i başka bir yere taşırsanız
  yeni konumdan bir kez çalıştırmanız yeterlidir. Bunu kapatmak için
  `CAMETIST_SKIP_DESKTOP_INTEGRATION=1` ortam değişkenini kullanın.
- **Windows:** NSIS kurulumu Başlat menüsünde **Cametist** kısayolu ve masaüstü kısayolu oluşturur.
- **macOS:** DMG'yi açıp Cametist.app'i `Applications` klasörüne sürükleyin; Launchpad'de
  simgesiyle görünür.

> **Yayınlamadan önce:** `package.json` içindeki `homepage`, `author.email` ve
> `build.linux.maintainer` alanlarını kendi proje bilgilerinizle güncelleyin. `.deb` paketlemesi bu
> alanlar olmadan hata verir. Derlemeler imzasızdır; macOS Gatekeeper ve Windows SmartScreen
> uyarı gösterebilir. Resmî dağıtım için kod imzalama sertifikası ekleyin.

Paketlemeden önce hedef platform için doğru C ikilisini üretin. Örneğin Windows paketi için
`cametist-core.exe` derlenmiş olmalıdır (Zig ile çapraz derleme desteklenir).

## Proje yapısı

```
native/                 C çekirdeği (SHA-1, SHA-256, CRC32, inflate, ZIP, CLI)
scripts/build-native.js C derleme betiği (cc/gcc/clang/zig arar)
src/main/               Electron ana süreç, IPC, mağaza, kimlik doğrulama
src/main/mc/            manifest, kurulum, Java, başlatma, kütüphaneler, modlar, yükleyiciler
src/preload/            contextBridge API
src/renderer/           HTML/CSS/JS arayüz, 5 dilli i18n + tarayıcı önizleme mock'u
build/                  uygulama ikonu
docs/                   ekran görüntüleri
```

### C çekirdeği komutları

```bash
cametist-core info                 # sürüm, işletim sistemi, çekirdek, RAM, CPU
cametist-core version
cametist-core hash sha1 <dosya>
cametist-core hashlist sha1        # stdin: satır başına mutlak yol
cametist-core verify <kök> sha1    # stdin: i<TAB>göreli_yol<TAB>boyut<TAB>sha1
cametist-core unzip <zip> <hedef> [--junk] [--exclude=desen]
cametist-core unzip-list <zip>
```

`verify` çıktısı satır başına JSON'dur: `r` değeri `0` sağlam, `1` yok, `2` boyut farkı,
`3` hash farkı, `4` okunamadı anlamına gelir.

## Sorun giderme

- **“C çekirdeği bulunamadı”** — `npm run build:native` çalıştırın. Derleyici yoksa uygulama yine
  çalışır, yalnızca doğrulama daha yavaş olur.
- **Java indirilemiyor** — Ayarlar'dan bir Java yolu seçin; indirme için internet ve yeterli disk alanı
  gerekir (Java ~100 MB, sürümler 150–600 MB).
- **1.8.9 açılmıyor / “Could not open X display”** — LWJGL 2 yalnızca X11 kullanır. Wayland'da
  XWayland'ın kurulu ve etkin olduğundan emin olun.
- **Wayland'da pencere açılmıyor** — `npm start -- --ozone-platform=wayland` deneyin; bazı sistemlerde
  `--disable-gpu` gerekebilir.
- **İndirme çok yavaş** — Ayarlar'dan BMCLAPI aynasını seçin veya eşzamanlı indirme sayısını düşürün.
- **Microsoft girişi hata veriyor** — Azure uygulamasında “Genel istemci akışları” açık mı ve hesap
  türü kişisel hesaplara izin veriyor mu kontrol edin.
- **Forge/NeoForge kurulumu hash hatası veriyor** — Bazı Linux dağıtımlarında sistem zlib-ng kullanır
  ve Forge installer'ın ürettiği jar hash'leri değişir. Cametist bunu algılayıp yalnızca üretilen
  çıktıların hash kontrolünü uyumluluk modunda atlar; `zip` ve `unzip` araçlarının kurulu olması
  gerekir. Kurulum yine başarısız olursa klasik zlib kurulu bir sistemde deneyin.

## Yasal not

Cametist, Mojang Studios veya Microsoft ile bağlantılı değildir. Hiçbir Mojang/Microsoft dosyasını
yeniden dağıtmaz; tüm oyun dosyaları resmî sunuculardan indirilir. Premium sunucularda oynamak için
geçerli bir Minecraft: Java Edition lisansı gerekir. “Minecraft” ilgili sahiplerinin tescilli markasıdır.

## Yapımcılar

Cametist, eski **Ametist Launcher**'ın daha işlevsel ve daha kapsamlı devamıdır.
Yapımcılar: **[Unfayd](https://github.com/Unfayd)** ve **[ayzlol](https://github.com/ayzlol)** —
bkz. [CONTRIBUTORS.md](CONTRIBUTORS.md).

## Lisans

MIT — bkz. [LICENSE](LICENSE).
