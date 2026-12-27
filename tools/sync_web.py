#!/usr/bin/env python3
"""Salin extension/ ke app/src/main/assets/www dan sesuaikan untuk WebView Android.

Jalankan dari root repo:  python3 tools/sync_web.py
Idempotent: www/ selalu dibangun ulang dari nol. File di extension/ TIDAK pernah diubah, jadi kamu cukup
mengganti isi extension/ dengan stracker.zip terbaru lalu push; patch di bawah diterapkan ulang otomatis.
Setiap patch memakai assert: kalau kode ekstensi berubah sehingga teks yang dicari hilang, build gagal
dengan pesan jelas (bukan diam-diam menghasilkan APK yang rusak).
"""
import hashlib, json, os, pathlib, re, shutil, sys, zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / 'extension'
WWW = ROOT / 'app/src/main/assets/www'
SHIM = ROOT / 'android-shim'
OUT = ROOT / 'ota-out'
# Naikkan angka ini HANYA kalau perubahan butuh kode native baru (Kotlin/Bridge/shim). APK lama yang versinya lebih kecil
# tidak akan mengambil OTA itu; pengguna harus memasang APK baru. Selama hanya UI/logika web yang berubah, biarkan.
OTA_MIN_APK = 22800

SKIP = {'background.js', 'content.js', 'manifest.json', 'rules.json', '_metadata', 'README.md', '.DS_Store', '_t.html'}


def patch(path: pathlib.Path, old: str, new: str):
    s = path.read_text(encoding='utf-8')
    if old not in s:
        sys.exit(f'PATCH GAGAL: teks tidak ditemukan di {path.relative_to(ROOT)}:\n  {old[:90]!r}\n'
                 'Kode ekstensi berubah; sesuaikan tools/sync_web.py.')
    path.write_text(s.replace(old, new, 1), encoding='utf-8')


def main():
    man = json.loads((EXT / 'manifest.json').read_text(encoding='utf-8'))
    ver = man['version']
    a, b, c = (int(x) for x in ver.split('.')[:3])
    # Di GitHub Actions angka terakhir = nomor build, jadi versi naik sendiri. a.b tetap diatur di manifest.json.
    c = int(os.environ.get('GITHUB_RUN_NUMBER') or c)
    ver = f'{a}.{b}.{c}'
    vcode = a * 10_000_000 + b * 100_000 + c
    (ROOT / 'app/version.properties').write_text(f'versionName={ver}\nversionCode={vcode}\n')

    if WWW.exists():
        shutil.rmtree(WWW)
    shutil.copytree(EXT, WWW, ignore=lambda d, names: [n for n in names if n in SKIP])
    for f in ('chrome-shim.js', 'android-bg.js'):
        shutil.copy(SHIM / f, WWW / f)

    html = WWW / 'app.html'
    patch(html, '<meta charset="utf-8" />', '<meta charset="utf-8" />\n  <script src="chrome-shim.js"></script>')
    patch(html, '<script type="module" src="app.js"></script>',
          '<script type="module" src="app.js"></script>\n  <script type="module" src="android-bg.js"></script>')
    patch(html, '<title>Stracker</title>', f'<title>Stracker</title>\n  <script>window.__strackerVersion="{ver}"</script>')

    login = WWW / 'lib/login.js'
    # Tombol "Login lewat tab Chrome" tidak berarti di Android (satu-satunya jalur: WebView); disembunyikan, handler tetap ada.
    patch(login, 'id="ldTab" title=', 'id="ldTab" style="display:none" title=')
    patch(login, 'Login Google berjalan normal di popup Chrome.', 'Login Google berjalan di WebView dengan user-agent Chrome.')

    # Sinyal sehat untuk rollback OTA. Di akhir app.js: hanya terkirim kalau semua import dan kode utama lolos.
    # ?.() supaya APK lama (belum punya appReady) tetap jalan, jadi OTA_MIN_APK tidak perlu naik.
    with (WWW / 'app.js').open('a', encoding='utf-8') as f:
        f.write('\n;window.StrackerNative?.appReady?.();\n')

    (WWW / 'www_version.txt').write_text(str(vcode))
    # alamat OTA: rilis "latest" repo ini (di GitHub Actions GITHUB_REPOSITORY terisi otomatis; lokal kosong = OTA nonaktif)
    repo = os.environ.get('GITHUB_REPOSITORY', '').strip()
    (ROOT / 'app/src/main/assets/ota_base.txt').write_text(f'https://github.com/{repo}/releases/download/latest' if repo else '')
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    zp = OUT / 'www.zip'
    with zipfile.ZipFile(zp, 'w', zipfile.ZIP_DEFLATED) as z:
        for p in sorted(WWW.rglob('*')):
            if p.is_file():
                z.write(p, p.relative_to(WWW).as_posix())
    (OUT / 'www.json').write_text(json.dumps({'version': vcode, 'minApk': OTA_MIN_APK, 'sha256': hashlib.sha256(zp.read_bytes()).hexdigest()}))

    n = sum(1 for p in WWW.rglob('*') if p.is_file())
    print(f'OK: Stracker {ver} -> {WWW.relative_to(ROOT)} ({n} file), versionCode={vcode}')


main()
