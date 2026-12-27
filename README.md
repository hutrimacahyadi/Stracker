# Stracker Android (APK via GitHub Actions)

Membungkus ekstensi Chrome **Stracker** (folder `extension/`) menjadi aplikasi Android. UI dan logika analisa tetap kode ekstensi yang sama; yang baru hanya cangkang native Kotlin dan satu lapisan shim `chrome.*`.

## Cara build
1. Buat repo GitHub, push seluruh isi folder ini ke branch `main`.
2. Tab **Actions** → **Build APK** (jalan otomatis tiap push, atau **Run workflow**).
3. Ambil APK di **Artifacts** pada run yang selesai (`Stracker-<versi>.apk`).
4. Rilis: `git tag v2.22.0 && git push --tags` → APK ikut terlampir di **Releases**.

### Tanda tangan (disarankan, sekali saja)
Tanpa keystore, APK ditandatangani kunci debug yang **acak tiap build**, sehingga update tidak bisa menimpa versi lama (harus uninstall, data lokal hilang). Supaya konsisten:
```bash
keytool -genkeypair -v -keystore release.jks -alias stracker -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.jks     # hasilnya -> secret KEYSTORE_BASE64
```
Settings → Secrets and variables → Actions → isi `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` (`stracker`), `KEY_PASSWORD`. Simpan `release.jks` di tempat aman; jangan di-commit (sudah di `.gitignore`).

## Update isi aplikasi
Ganti isi `extension/` dengan `stracker/` dari zip terbaru, commit, push. `tools/sync_web.py` menyalin ke `assets/www` dan menerapkan patch Android otomatis. Versi APK diambil dari `extension/manifest.json`. Kalau kode ekstensi berubah sampai teks yang di-patch hilang, build **gagal dengan pesan jelas**.

## Update tanpa pasang ulang (OTA)
Dua lapis, dipakai bersamaan:

1. **Isi aplikasi (UI/logika web) = otomatis.** Tiap push ke `main`, workflow melampirkan `www.zip` + `www.json` ke rilis **latest**. Aplikasi mengecek `www.json` saat dibuka; kalau lebih baru, mengunduh, memeriksa SHA-256, lalu memakainya pada pembukaan berikutnya (muncul toast "Pembaruan siap"). Tidak ada instal ulang, data lokal aman.
   - Versi naik otomatis: angka terakhir = nomor build GitHub Actions. Ubah `a.b` di `extension/manifest.json` hanya untuk rilis besar. versionCode = a×10000000 + b×100000 + nomor build (pakai skala ini untuk `OTA_MIN_APK`).
   - Repo harus **publik** (aplikasi mengunduh tanpa login). Repo privat: OTA diam-diam nonaktif.
   - Kalau perubahan menyentuh Kotlin/`Bridge`/`android-shim`, naikkan `OTA_MIN_APK` di `tools/sync_web.py` ke versionCode baru. APK lama akan melewati OTA itu dan butuh APK baru.
### Rollback otomatis
Versi OTA baru berstatus percobaan sampai `app.js` selesai boot. Kalau tidak selesai dalam 20 detik (aplikasi terlihat), atau 2 kali dibuka tanpa selesai, aplikasi kembali ke versi OTA sehat terakhir (atau isi APK) dan tidak mengunduh versi rusak itu lagi.
- Tidak menangkap bug yang muncul setelah boot (mis. satu tab error). Untuk itu: `git revert` lalu push; nomor versinya naik, jadi HP mengambilnya.
- Data lokal tidak ikut digulung balik.
- Butuh APK baru yang memuat rollback; APK lama tetap menerima OTA tanpa pengaman ini.

2. **Perubahan native (Kotlin) = tetap APK**, tapi bisa menimpa versi lama tanpa uninstall **asalkan keystore tetap** (bagian "Tanda tangan" di atas). Tanpa keystore, tiap build memakai kunci acak dan harus uninstall.

Sekali saja: pasang APK pertama yang sudah memuat OTA (2.24.1+), dan kalau belum, isi secret keystore dulu. Setelah itu update web tidak perlu pasang apa pun.

## Cara kerja
| Di ekstensi | Di Android |
|---|---|
| `chrome.storage` | `android-shim/chrome-shim.js`: IndexedDB + cache memori, `onChanged` tetap jalan |
| `fetch` ke `exodus.api.stockbit.com` + `rules.json` (Origin/Referer) | shim menulis ulang ke `/__sb/...` (same-origin), `StockbitProxy.kt` meneruskan dengan Origin/Referer + cookie, tanpa CORS |
| `chrome.cookies` | `CookieManager` lewat `Bridge.kt` (hanya name/value; atribut lain tidak tersedia di Android) |
| `background.js` login (popup, renew) | `LoginActivity.kt`, `SessionRenewer.kt` |
| alarm pemindai "Hot" | `android-bg.js`: timer 30 dtk selama aplikasi hidup |
| `chrome.notifications` | notifikasi Android (izin diminta sekali) |
| unduh `blob:` (simpan sesi, PNG chart) | disimpan ke folder **Download** |

### Onboarding & gerbang login (`extension/lib/onboarding.js`)
- Tampilan **mobile-first**: satu kolom penuh layar (di layar lebar tetap kolom ponsel di tengah, bukan kartu lanskap), ilustrasi SVG besar, judul + teks pendek, titik langkah dan tombol panah di bawah. Bisa digeser kiri/kanan (atau panah keyboard).
- Login **hanya** lewat layar onboarding. Selama sesi Stockbit belum valid, layar ini menutupi seluruh aplikasi (konten di belakangnya `inert`). Pengaturan hanya punya status sesi dan tombol **Sign out**.
- Pengguna baru: 3 langkah (sambutan, fitur, login). Pengguna lama / sesi berakhir / baru Sign out: langsung ke langkah login.
- Sesi dipantau tiap menit: token hampir habis diperbarui diam-diam (`login:renew`); kalau gagal, atau Stockbit menolak token (401), gerbang muncul lagi.
- Sign out: token ditandai ditolak, lalu `session:clear` menghapus cookie sesi (Android: `Bridge.clearSession()`; Chrome: `background.js`). Login berikutnya di Android dibuka *fresh* (cookie + localStorage Stockbit dibersihkan) supaya akun lama tidak masuk lagi otomatis.
- `lib/login.js` (dialog login lama + cadangan sesi) tidak dipakai lagi; sengaja tidak dihapus karena `tools/sync_web.py` masih menambalnya.

### Login Google di WebView (`LoginActivity.kt`)
Mengikuti pola Omnidex-WebView yang dirujuk di resume:
- **User-agent Chrome Mobile**: penanda `; wv` dan `Version/x.y` dibuang, header `X-Requested-With` dimatikan. Google menolak login (`disallowed_useragent`) kalau penanda WebView ada.
- **Popup Google Sign-In** dibuka sebagai WebView anak yang tetap terhubung ke opener (`onCreateWindow`), bukan dibuka di browser.
- **Cookie pihak ketiga aktif** dan disimpan; sesi bertahan di `CookieManager`.
- **Selesai** hanya kalau halaman utama sudah di `stockbit.com` di luar `/login|otp|verify…` **dan** ada token valid (localStorage `at`, header `Authorization`, atau cookie `sb_social_access_token`). Aturan yang sama seperti `loginTabDone` di ekstensi.
- Tombol **Reset** di layar login menghapus cookie + localStorage Stockbit (ganti akun / sesi macet).

## Status pengujian (jujur)
Sudah:
- Aplikasi asli + shim dijalankan di Chromium headless dengan jembatan native palsu: boot tanpa error, storage (termasuk bertahan setelah reload), penulisan ulang fetch, alur login/renew, cookie → `getTokenInfo`, notifikasi, unduhan blob, dialog login (21 cek).
- Kode Kotlin lolos kompilasi (0 error, 0 warning) terhadap `android.jar` API 34 dengan stub androidx. Stub bukan androidx asli, jadi ini belum menjamin Gradle lolos.
- YAML workflow dan XML manifest/resource valid.

**Belum pernah** dijalankan: build Gradle sungguhan, APK di perangkat/emulator, dan login ke akun Stockbit/Google sungguhan. Sandbox tidak bisa mengakses Google Maven maupun Android SDK.

## Yang perlu kamu cek di HP
1. Build di Actions hijau? Kalau merah, kirim log langkah **Build APK**.
2. Buka aplikasi → layar **onboarding** muncul → **Masuk dengan Stockbit** → coba "Masuk dengan Google". Layar login harus menutup sendiri setelah berhasil, lalu aplikasi dimuat ulang dan terbuka.
   - Pengaturan → **Sign out** harus mengembalikan ke layar onboarding, dan login berikutnya harus meminta akun lagi (bukan masuk otomatis dengan akun lama).
3. Kalau Google tetap menolak (`disallowed_useragent` / "browser tidak aman"): kebijakan Google bisa berubah. Cadangan: simpan sesi terenkripsi dari Stracker desktop, lalu **Pulihkan dari file** di HP.
4. `LOGIN_URL = https://stockbit.com/login` hanyalah asumsi (juga di ekstensi). Ubah di `Config.kt` kalau salah.
5. Cookie sesi hasil **Pulihkan dari file** belum teruji diterima Stockbit.

## Batasan
- Pemindai Hot dan notifikasi hanya jalan selama proses aplikasi hidup; Android bisa menghentikannya di latar belakang. Layanan latar belakang sungguhan perlu pekerjaan native terpisah.
- Ekspor sesi hanya membawa name/value cookie (tanpa domain/expiry/HttpOnly asli).
- `minSdk 26` (Android 8+). WebView sistem harus cukup baru (Chrome/WebView ≥ 120, sama dengan syarat ekstensi).
