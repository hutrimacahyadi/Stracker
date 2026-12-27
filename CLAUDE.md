# Panduan UI: Stracker

Dirangkum dari no-slop-ui (Leo Stehlik), design-anti-slop (prathameshagrawal), dan affectUI (flohoeller).

## Konteks proyek (lengkapi)
- Yang dilacak: saham IDX, data dari Stockbit
- Pengguna utama:
- Keputusan atau aksi terpenting di layar utama:
- Stack dan design system: HTML, CSS, JS murni (extension/), dibungkus WebView Android. Pengecualian: onboarding/login (tampilannya saja), header, navigasi, panel watchlist, kerangka Pasar, Hot, dan Analisis, layar Pengaturan dan Screener (Quarter Growth) memakai React 18 (sumber di ui/*.jsx; setelah diubah jalankan `npm run build` di ui/ dan commit extension/lib/vendor/ui.js). Token warna di extension/app.css. affectUI tidak cocok karena bukan React.

Kalau masih kosong, baca kode yang ada dulu. Tanyakan hanya jika jawabannya akan mengubah desain.

## Urutan prioritas
1. Permintaan pengguna, aksesibilitas, keamanan, dan kebenaran data.
2. Komponen, token, dan pola yang sudah ada di proyek.
3. Aturan di bawah, sebagai default.

## Sebelum mendesain
- Tentukan tugas layar ini: memindai, membandingkan, mengedit, memutuskan, atau berpindah.
- Lihat layar di sekitarnya dan data aslinya. Gunakan ulang pola yang ada.
- Untuk landing page, tetapkan dulu tipografi, warna, tampilan yang dihindari, klaim utama, dan satu contoh data nyata.

## Default layar kerja
- Tampilkan data utama lebih dulu (daftar atau tabel). Jangan otomatis membuat deretan kartu KPI.
- Sidebar solid 240–260px dengan border 1px.
- Radius 6–10px untuk kontrol, 8–12px untuk kartu. Bayangan tipis.
- Spasi: 4, 8, 12, 16, 24, 32px. Teks isi 14–16px, satu keluarga sans.
- Label di atas input. Fokus keyboard terlihat jelas.
- Motion boleh, asal ringan (lihat bagian Motion).
- Warna mengikuti token proyek dan punya arti (status, aksen).

## Hindari
- Gradien dekoratif, teks gradien, glassmorphism, glow, dan blob.
- Label kecil kapital di atas judul (eyebrow).
- Grafik atau metrik yang tidak menjawab pertanyaan pengguna.
- Copy kosong seperti "seamless" atau "supercharge", serta angka karangan.
- Efek hover yang menggeser atau memperbesar elemen, dan animasi berulang hanya untuk hiasan.

## Motion
- Tujuan: menunjukkan apa yang berubah (pindah segmen, daftar terisi, panel terbuka, tombol ditekan).
- Durasi 100–300ms. Animasikan `opacity`, `translate`, `scale`; hindari menganimasikan ukuran dan posisi layout (pengecualian: lebar pil segmen).
- Animasi masuk hanya saat konten pertama muncul, tidak diulang tiap refresh data live.
- Angka harga tidak dianimasikan menghitung naik/turun, supaya yang terbaca selalu nilai asli.
- Wajib mati saat `prefers-reduced-motion`.
- Pakai CSS dan `extension/lib/motion.js`. Jangan menambah library animasi.

## State yang wajib
Loading, kosong (beri langkah berikutnya), error (jelaskan cara memperbaiki), disabled, sukses, teks sangat panjang, data sangat banyak, dan tampilan ponsel.

## affectUI (opsional)
- Hanya jika proyek memakai React 19 dan TypeScript, serta butuh komponennya.
- Baca referensi komponen sebelum menulis kode. Jangan menebak props.
- Minta persetujuan sebelum memasang apa pun.
- Sebagian komponen berbayar (Pro). Jangan minta, cetak, atau commit access key.
- Hubungkan ke state asli, bukan data demo.
- Pilih satu gaya (classic atau clean) untuk seluruh aplikasi.

## Saat diminta review
- Laporkan temuan saja, jangan mengubah file.
- Urutkan: isi dan pesan, lalu struktur, baru visual.
- Kalau desainnya sudah baik, katakan saja.

## Sebelum selesai
- [ ] Aksi utama dan jalur pemulihannya sudah dicoba.
- [ ] State yang relevan sudah diperiksa, di desktop dan ponsel.
- [ ] Type check atau build lolos.
- [ ] Laporkan apa yang sudah diverifikasi dan apa yang belum diuji.
