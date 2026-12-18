#!/usr/bin/env python3
"""Salin extension/ ke app/src/main/assets/www dan sesuaikan untuk WebView Android.

Jalankan dari root repo:  python3 tools/sync_web.py
Idempotent: www/ selalu dibangun ulang dari nol. File di extension/ TIDAK pernah diubah, jadi kamu cukup
mengganti isi extension/ dengan stracker.zip terbaru lalu push; patch di bawah diterapkan ulang otomatis.
Setiap patch memakai assert: kalau kode ekstensi berubah sehingga teks yang dicari hilang, build gagal
dengan pesan jelas (bukan diam-diam menghasilkan APK yang rusak).
"""
import json, pathlib, re, shutil, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / 'extension'
WWW = ROOT / 'app/src/main/assets/www'
SHIM = ROOT / 'android-shim'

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
    (ROOT / 'app/version.properties').write_text(f'versionName={ver}\nversionCode={a * 10000 + b * 100 + c}\n')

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

    n = sum(1 for p in WWW.rglob('*') if p.is_file())
    print(f'OK: Stracker {ver} -> {WWW.relative_to(ROOT)} ({n} file), versionCode={a * 10000 + b * 100 + c}')


main()
