# Stracker — Chrome Fullscreen

Extension untuk analisa dan menghitung target saham. Semuanya jalan di browser: tidak perlu Netlify, Supabase, atau Gemini.

## Instalasi
1. Buka `chrome://extensions`, aktifkan **Developer mode**.
2. Klik **Load unpacked**, pilih folder ini.
3. Buka https://stockbit.com, login, lalu refresh halamannya sekali (supaya token ketangkap).
4. Klik ikon Stracker di toolbar: Stracker terbuka **fullscreen di tab baru** (klik lagi akan memfokuskan tab yang sudah ada).

Butuh Chrome 120+. Setelah update dari versi lama, klik **Reload** di `chrome://extensions`. Izin `sidePanel` sudah dihapus karena tampilannya bukan halaman Stracker lagi.

## Update v2.22.0: Login ala Omnidex

Klik status token di pojok kanan atas untuk membuka dialog **Akun Stockbit** (`lib/login.js`, logika jendela di `background.js`). Terinspirasi metode login Omnidex-WebView, disesuaikan untuk ekstensi Chrome:

- **Login Stockbit (popup)**: membuka jendela popup ke stockbit.com/login. Token tertangkap otomatis, lalu popup menutup sendiri. Popup hanya ditutup kalau tab popup itu sudah berada di stockbit.com di luar halaman login (bukan di tengah OTP atau accounts.google.com) dan token valid sudah ada. Penanda popup disimpan di `chrome.storage.session` supaya tahan service worker tidur.
- **Login lewat tab Chrome**: cadangan kalau popup bermasalah.
- **Perbarui sesi**: membuka stockbit.com di tab latar belakang (tidak aktif) sampai token baru tertangkap (maks. 25 detik), lalu menutup tab. Opsi **otomatis** (default mati): dicoba saat token kedaluwarsa atau sisa < 5 menit, maksimal sekali per 10 menit.
- **Cadangan sesi**: *Simpan sesi ke file* menulis token + cookie stockbit.com (termasuk HttpOnly) ke file JSON terenkripsi AES-256-GCM, kunci dari passphrase (min. 8 karakter) lewat PBKDF2-SHA256 310.000 iterasi. *Pulihkan dari file* memasang kembali token dan cookie. Hanya cookie domain stockbit.com yang diterima. File ini setara kunci akun: simpan baik-baik dan jangan dibagikan.
- **Hapus token tersimpan**: menghapus token lokal dan menandainya ditolak supaya tidak langsung tertangkap lagi.
- Login Google berjalan normal di popup Chrome, jadi trik user-agent seperti di WebView Android tidak diperlukan dan tidak dipakai.
- Tidak ada izin baru di `manifest.json`.

## Update v2.21.0: Top Insider baru + jaringan koneksi

- **Segmen Perorangan / Institusi** di Top Insider (peringkat, KPI, dan emiten diburu mengikuti segmen; pencarian lintas segmen). Pembagian memakai heuristik nama `CORP` di `lib/insider.js` (PT, Ltd, Fund, bank, sekuritas, dll.), jadi sebagian entitas bisa salah golongan.
- Tab **Emiten diburu** menampilkan logo emiten (CDN Stockbit, `logoUrl` di `lib/emiten.js`); kalau logo gagal dimuat, kode emiten tampil sebagai gantinya.
- **Responsif (mobile dulu)**: di layar <= 640px graf jaringan diganti tampilan pohon (emiten -> insider terhubung, tap untuk pindah pusat) supaya tidak perlu geser samping; <= 560px baris peringkat disusun vertikal; layar sentuh memakai target tap min. 32px. Tablet dan desktop memakai graf 3 kolom.
- **Top Insider dirombak**: satu papan peringkat dengan 4 tab (net beli, net jual, paling aktif, emiten diburu), ringkasan nilai beli/jual/net di atas, bar proporsi per baris, dan pencarian insider atau kode emiten.
- **Jaringan koneksi**: klik satu insider (atau emiten) untuk melihat graf 3 kolom: insider → emiten yang ia pegang → insider lain di emiten yang sama. Jadi kelihatan insider A nyambung ke insider B lewat emiten mana. Tebal garis = porsi kepemilikan, hijau = net beli, merah = net jual, abu = tidak ada transaksi pada rentang. Hover menyorot satu jalur, klik node mana saja untuk memindahkan pusat jaringan (ada breadcrumb untuk kembali).
- Sumber data jaringan: portofolio lengkap insider terpilih (`/insider/majorholder/ownership`) dan transaksi 12 bulan tiap emiten (`/insider/company/majorholder` dengan `symbols`), di-cache 12 jam di `chrome.storage.local`. Maks. 3 permintaan paralel.
- Dari tab Screener, tombol **🕸 Lihat jaringan** di baris detail insider langsung membuka jaringannya.

## Update v2.20.0: Screener Insider
Kategori baru **Insider** di tab Screener (`lib/insider.js`). Data dari endpoint Insider Stockbit: `/insider/company/majorholder` (feed transaksi insider dan pemegang >5%) dan `/insider/majorholder/ownership` (portofolio satu insider lintas emiten). Tidak ada izin baru di manifest.
- **Screener**: satu baris per insider, berisi peran (Pengendali/Direktur/Komisaris, Asing), **emiten yang terafiliasi beserta porsi %-nya**, porsi tertinggi, nilai beli/jual/net, jumlah transaksi, tanggal terakhir. Filter: cari nama atau kode, net beli/jual, peran, porsi minimal (5/10/25/50%). Klik baris untuk memuat **semua emiten** yang dipegang insider itu (porsi, lembar, transaksi terakhir); klik kode saham membuka Analisis. Ketik kode saham lalu **Enter** untuk melihat semua insider emiten itu selama 12 bulan.
- **Top Insider**: top net beli, top net jual, paling aktif, dan emiten yang paling banyak dibeli insider.
- **Konglo Hype**: skor 0-100 (40% net beli, 20% jumlah emiten dibeli maks. 5, 20% porsi transaksi 7 hari terakhir, 10% rasio beli, 10% status pengendali). Kandidat: pengendali, pemegang 3+ emiten, atau beli >= Rp1 M. Chip *Perorangan saja* membuang nama berbadan hukum lewat heuristik nama (`CORP` di `lib/insider.js`).
- Rentang 7/30/90 hari; feed disimpan 30 menit, portofolio insider 12 jam (`chrome.storage.local`: `sx_ins_<hari>`, `sx_insHold`).
- **Batasan**: nilai = lembar x harga transaksi (perkiraan); transaksi non beli/jual tidak masuk net; pelaporan insider biasanya tertunda; "hype" adalah penyaring aktivitas, bukan sinyal beli. Bentuk respons ditulis dari dokumentasi pihak ketiga dan belum diuji langsung dengan akun Stockbit, jadi bila kolom kosong atau muncul error HTTP, kirim isi error-nya supaya parser disesuaikan.

## Update v2.13.0: Teknikal dan Fundamental dipisah
- Di tab Analisis ada pilihan **Teknikal** dan **Fundamental**. Data tiap tampilan baru diambil saat dibuka.

## Update v2.12.4: gelembung bernapas
- Order besar (>= Rp100 jt, 24 teratas) berdenyut, 8 terbesar memancarkan cincin. Bisa dimatikan lewat chip **Napas**.

## Update v2.12.3: garis harga di Bubble Tape
- Garis halus yang mengikuti naik turun harga; bisa dimatikan lewat chip **Garis harga**.

## Update v2.12.2: riwayat transaksi sampai jam 09.00
- Batas 150 halaman (±12.000 transaksi) dihapus; halaman yang gagal (mis. 429) dicoba ulang.
- Riwayat dimuat di latar belakang: Live tetap jalan, grafik terisi mundur bertahap.
- Bila tetap berhenti sebelum 09.00, waktu dan sebabnya ditulis di bawah Bubble Tape.

## Update v2.12.1: Bubble Tape tidak lagi hilang diam-diam
- Panel selalu tampil setelah saham dipilih; bila belum ada data, alasannya ditulis (memuat, feed kosong, atau pesan error).
- 80 transaksi terbaru langsung digambar selagi riwayat sejak pagi masih dimuat.
- Bila pembacaan pertama gagal, riwayat dicoba lagi pada refresh berikutnya.

## Update v2.12.0: Bubble Tape (analisis smart money)
Panel baru **Bubble Tape** di tab Analisis, tepat di atas Running Trade. Memakai running trade yang sama dengan Running Trade dan Footprint (**tanpa request tambahan**; backfill sejak pagi lewat paginasi `trade_number` yang sudah ada).
- **Gelembung = satu order agresif.** HAKA (beli menyambar offer) berisi hijau, HAKI (jual menghantam bid) berupa garis merah, **besar = nilai rupiah**. Transaksi berurutan dengan sisi sama pada detik yang sama digabung jadi satu order (feed Stockbit tidak punya ID order, jadi ini penyederhanaan).
- **Garis dan area**: VWAP HAKA (hijau putus-putus), VWAP HAKI (merah putus-putus), **POC** (pita kuning, harga dengan nilai transaksi terbesar), label order HAKA dan HAKI terbesar beserta jamnya, tanda **istirahat** di jeda siang, dan label harga terakhir. Arahkan kursor ke gelembung untuk rincian (jam, harga, lot, nilai).
- **CVD** (selisih HAKA − HAKI kumulatif) di bawahnya, satu sumbu waktu dengan gelembung; titik terendah diberi label, geser kursor untuk nilai per menit.
- **Kontrol**: *Hari ini* / *60 menit* (60 menit bursa terakhir), *≥ Rp100 jt* (hanya order besar), **▶ Putar ulang sesi** (gelembung dan CVD muncul berurutan dari awal sesi sampai data terbaru, 16 detik; klik lagi untuk berhenti).
- **Header**: kode, nama, harga, % perubahan, Open/High/Low, Nilai, Order · jumlah transaksi, serta lencana **fase** (MARKUP, AKUMULASI, DISERAP, DISTRIBUSI, MARKDOWN, TENANG), **Skor 0-100**, dan **Net beli/jual X/Y menit**. Fase dan skor dihitung untuk jendela yang dipilih.
- **Bacaan cepat**: maks. 4 kalimat otomatis (harga vs VWAP HAKA/HAKI, divergensi harga vs arus 30 menit terakhir, perbandingan order besar HAKA vs HAKI, posisi harga terhadap POC).
- **Aturan fase** (heuristik buatan Stracker, ubah di `BB_CFG` dan `analyze()` di `lib/bubble.js`): nilai transaksi >= Rp200 jt dan >= 5 menit aktif, lalu MARKUP = HAKA >= 55% dan harga naik >= 1,5%; AKUMULASI = HAKA >= 58% dan harga -1% s.d. +1,5%; DISERAP = HAKA <= 45% dan harga bertahan; DISTRIBUSI = HAKA <= 45% dan harga turun >= 0,5%; MARKDOWN = HAKA <= 42% dan harga turun >= 1,5%. Skor = kekuatan arus (40) + kekonsistenan menit searah (30) + dominasi order besar searah (30).
- **Batasan**: order disimpan per transaksi (maks. 4.000 per saham, 6 saham terakhir di `chrome.storage.local` key `bubbleStore`). Bila penuh, transaksi bernilai kecil dibuang lebih dulu dan catatan di bawah grafik menyebut batasnya; total, VWAP dan POC hari ini tetap dihitung dari semua transaksi. Grafik menggambar maks. 2.500 order terbesar. Bila Stracker baru dibuka siang hari dan paginasi tidak bekerja, bagian pagi kosong (ditandai "terbaca sejak"). Ini penyaring arus, bukan sinyal beli/jual: order besar bisa juga pancingan sebelum distribusi.
- Berkas: `lib/bubble.js` (data, analisis, SVG; murni kecuali bagian storage), `app.js` (bagian "Bubble Tape"), `app.html` (`#sec-bb`), `app.css` (blok "Bubble Tape").

## Update v2.11.3: kartu ringkasan simbol lebih ringkas
Kartu di atas halaman Analisis kini satu baris: **logo emiten**, kode, harga, % perubahan dan **nama perusahaan** di bawahnya, lalu rentang 52 minggu, lencana teknikal, dan tombol ☆ watchlist di ujung kanan. Nama dibaca dari `/emitten/KODE/info` (`lib/emiten.js`) dan disimpan permanen di `emitenMeta`; logo dari `assets.stockbit.com/logos/companies/KODE.png` dengan cadangan dua huruf. Di layar sempit rentang 52 minggu turun ke baris sendiri.

## Update v2.11.2: logo emiten di Quarter Growth
Avatar dua huruf diganti logo emiten. URL logo dibaca dari respons info emiten (`icon_url` dan sejenisnya) bila ada, kalau tidak memakai pola `assets.stockbit.com/logos/companies/KODE.png`. Pola ini belum terverifikasi dari luar akun Stockbit; bila gambar gagal dimuat, avatar otomatis kembali ke inisial. Scan berikutnya melengkapi URL logo untuk saham yang sudah punya nama.

## Update v2.11.1: logo baru
Logo dirombak: monogram **S** bergradien (hijau → biru → ungu) di atas kotak gelap membulat, dibuat sebagai SVG (`icons/logo.svg`) dan diekspor ke `icon16/48/128.png`. Header hanya menampilkan logo (tanpa tulisan Stracker), ikon yang sama dipakai sebagai favicon dan ikon toolbar Chrome (`action.default_icon`).

## Update v2.11: tab Screener (Quarter Growth) dan halaman awal Pasar
- **Halaman awal sekarang tab 📡 Pasar**, bukan Hot. Hot baru dimuat saat tabnya dibuka (pemantauan latar belakang dan alert tidak berubah).
- **Tab baru 🔎 Screener → Quarter Growth**: screening saham berbasis laporan keuangan kuartalan yang positif. Laporan kuartalan yang positif dapat memicu pergerakan dan kenaikan harga saham.
- **Aturan lolos**: laba bersih kuartal terbaru (milik pemilik induk) > 0, laba kuartal yang sama tahun lalu > 0, dan yang terbaru lebih besar. Rugi → laba tidak masuk (itu "berbalik positif", bukan pertumbuhan). Kolom: Harga, Chg, Laba YoY, Omzet YoY, Kuartal; klik judul kolom untuk mengurutkan (bawaan: Chg tertinggi), cari kode/nama, filter *Sudah lapor* dan *Omzet ikut naik*, klik baris untuk membuka Analisis, ☆ untuk watchlist.
- **Kuartal target** = kuartal yang paling banyak dilaporkan di antara saham yang terbaca (mis. Q3 2026); saham yang belum melapor tetap tampil dengan kuartal sebelumnya (warna kuning).
- **Cara kerja**: 1 request laporan laba rugi per saham (`fetchFinancials`), lalu harga + nama hanya untuk yang lolos. Dibatasi 1 request / 0,3 dtk, jadi pemindaian pertama beberapa menit; hasil disimpan (`qgFin`, `qgQuote`, `qgName`), laporan tidak dimuat ulang sebelum 12 jam, dan scan bisa dihentikan lalu dilanjutkan. Daftar terisi bertahap selama scan.
- **Daftar saham** (`BASE_UNIVERSE` di `lib/qgrowth.js`, ±700 kode BEI) + watchlist lokal + hasil scan Hot + kode tambahan (ⓘ Cara membaca → Kode tambahan). Kode yang salah atau tanpa laporan kuartalan dilewati otomatis. Belum ada endpoint daftar seluruh emiten yang terverifikasi, jadi saham baru IPO perlu ditambahkan manual.
- Logika murni (`summarizeQuarter`, `passesGrowth`, `targetQuarter`) ada di `lib/qgrowth.js`; tampilan di `app.js` (bagian "Screener: Quarter Growth") dan `app.html` (`#tab-screener`). Alat penyaring awal, bukan sinyal beli: cek dulu apakah kenaikannya sudah terlanjur di harga.

## Update v2.10: tab Pasar dengan layout Order flow
Tab **📡 Pasar** disusun ulang: strip 6 saham teraktif di atas (harga, % perubahan, jumlah transaksi, net), lalu kontrol (Sorot kode, filter nilai Semua / ≥ Rp100 jt / ≥ Rp1 M, Keterangan, Live), lalu tiga kolom: **TradeBook Scanner** (kiri), **Peta fase** dan **HAKA/HAKI besar** (tengah), **Transaksi terbaru** (kanan, menempel saat digulir).
- **TradeBook Scanner** memakai hasil scan Hot (±40 saham). Slot bawaan kini **10 menit** (`tbSlotMin`, bisa diubah di Hot → Pengaturan). Filter *3–5× (entry bertahap)*; angka 3–5× diberi warna aksen, 6× ke atas berarti sudah lama berjalan.
- **HAKA/HAKI besar**: nominal minimum bebas diketik (juta rupiah), lencana *baru* untuk transaksi yang baru masuk, dan tombol **🔔 Alert** (notifikasi desktop untuk HAKA besar baru selama tab Pasar terbuka). Maks. 10 baris, sisanya lewat tombol.
- **Peta fase** membuka di tab **Awasi** (saham yang mulai akumulasi, skor 25–39), dengan keterangan singkat tiap tab.
- **Klik kode saham** di mana pun (strip, TradeBook, Peta fase, HAKA besar, tape) membuka panel **Cek akumulasi**: checklist 6 syarat (porsi HAKA, harga belum lari, net HAKA−HAKI, 5 menit terakhir, TradeBook beruntun, broker top 3 dari broker summary hari ini), slot 10 menit beli vs jual, pembeli/penjual teratas, dan transaksi terakhir. Tombol *Buka analisis lengkap* menuju tab Analisis. Esc menutup panel. Checklist adalah penyaring, bukan sinyal beli.
- Radar bubble di screenshot belum dibuat.

## Update v2.9: tab Pasar (running trade semua saham)
Tab baru **📡 Pasar** menampilkan running trade **seluruh saham** dalam satu feed: waktu, kode, B/S (HAKA/HAKI), lot, nilai (batang latar = besar nilai), dengan filter sisi, lot minimal, dan cari kode. Di kiri: **Aktivitas per saham** (HAKA, HAKI, net 15 menit terakhir, urut net terbesar) dan **HAKA besar / HAKI besar** (ambang Rp10 jt s.d. Rp500 jt, 15 menit terakhir). Klik kode untuk membuka Analisis.
- **Sumber**: `/order-trade/running-trade` tanpa `symbols` (1 request per refresh). Karena server membatasi 80 baris, kalau feed lebih ramai dari itu Stracker mundur lewat paginasi `trade_number` (maks. 6 halaman per refresh) sampai bertemu transaksi yang sudah terbaca. Celah yang tetap tersisa ditandai ⚠ (angka = batas bawah).
- **Cadangan**: bila feed pasar ditolak atau barisnya tanpa kode saham, otomatis memakai mode daftar (`symbols` = watchlist + hasil scan Hot, 20 saham per request).
- Live hanya saat tab Pasar aktif, halaman terlihat, dan bursa buka; interval mengikuti pengaturan Live (minimal 2 dtk); gagal berulang -> jeda melebar, 5x -> berhenti sampai tombol diklik. Data di memori (tidak disimpan ke storage).
- **Peta fase (v2.9.1)**: kartu di atas HAKA/HAKI besar yang mengelompokkan tiap saham di feed ke fase **Akumulasi / Diserap / Habis / Distribusi / Tenang** dari porsi HAKA-HAKI dan perubahan harga 15 menit terakhir, dengan tab Incar, Awasi, Hindari, Pindah fase (ganti fase dalam 30 menit), dan Nego (nilai papan non-reguler). Aturan dan ambang ada di komentar dan `CFG` pada `lib/phasemap.js` (heuristik buatan Stracker, bukan sinyal beli/jual). HAKA/HAKI besar menampilkan 10 baris teratas, sisanya lewat tombol *Tampilkan N lainnya*; lencana `2×` = saham yang sama muncul lebih dari sekali.
- Logika murni di `lib/markettape.js`; tampilan di `app.js` (bagian "Pasar") dan `app.html` (`#tab-pasar`).

## Update v2.8: zona ambil untung (pushback) dan zona beli (pullback)
Kartu baru **Zona ambil untung & zona beli** di Analisis teknikal (di bawah "Aksi yang disarankan"), dan pita tipis zona di chart (hanya TP1–TP2 dan B1–B2, garis di tepi atas, label kecil) (toggle di menu **Analisis otomatis → Zona ambil untung & beli**).
- **Pushback · ambil untung** (kuning, TP1–TP3): area di atas harga yang berpotensi menahan kenaikan. **Pullback · area beli** (hijau, B1–B3): area di bawah harga tempat koreksi berpotensi memantul, lengkap dengan stop loss (di bawah dasar zona − 0,5 ATR) dan R:R ke TP1.
- **Cara hitung**: level dari S/R swing, Fibonacci retracement (38,2 / 50 / 61,8 / 78,6) dari leg terbesar dan leg terbaru ±200 hari, Fibonacci extension 127,2 / 161,8 saat harga dekat puncak (tidak ada resistance di atas), volume profile (POC dan area volume padat), gap yang belum tertutup, MA20/50/200, trendline, swing terakhir, dan angka bulat. Level yang berdekatan digabung jadi satu zona; skor = jumlah bobot + bonus tiap jenis level berbeda yang ikut menumpuk (confluence). Kekuatan 1–5 bulatan: ≥4 Kuat, 3 Sedang, ≤2 Lemah.
- Zona yang mengandung harga ditandai "harga di zona ini". Zona utama diberi border tebal. Kalau tren turun, zona beli diberi tanda "lawan tren".
- Logika murni di `lib/zones.js` (`buildZones`), dipanggil dari `analyzeTechnical()`; gambar zona di `drawZones()` pada `lib/chart.js`; kartu di `renderZones()` pada `app.js`. Tetap alat bantu baca chart, bukan jaminan harga berbalik.

## Update v2.7.5: backfill lewat paginasi `trade_number`
Paginasi running trade Stockbit terkonfirmasi dari web mereka: tambahkan `&trade_number=<trade_number paling lama di halaman sebelumnya>` (limit tetap 80, nomornya berlaku se-pasar jadi lompatannya besar). Saat pertama membaca saham, Stracker mundur halaman demi halaman (maks. 150 halaman, ±12.000 transaksi) sampai pra-pembukaan, berhenti bila waktu sudah masuk hari sebelumnya, dan menampilkan progres "Memuat riwayat transaksi…". Hasilnya (data asli) mengisi Footprint dan CVD. Percobaan limit besar dihapus karena server membatasi 80.

## Update v2.7.4 (sebelumnya): coba paginasi running trade
Kalau limit besar ditolak, Stracker mencoba mundur lewat paginasi dengan beberapa nama parameter umum (`trade_number`, `last_trade_number`, `before_trade_number`, `max_trade_number`, `cursor`, `page`, `offset`). Parameter dianggap berhasil hanya kalau respons memuat transaksi yang lebih lama dari yang sudah terbaca. Bila berhasil, status Footprint menulis "backfill N transaksi sejak HH:MM (paginasi: nama)". Bila tidak ada yang bekerja, tertulis "backfill gagal" dan estimasi candle tetap dipakai. Logika di `fetchTapeBack()` (`lib/runtrade.js`).

## Update v2.7.2: backfill transaksi sejak pagi
Saat pertama kali membaca saham, Stracker mencoba limit besar (3000, lalu 1000, lalu 300) pada running trade. Kalau Stockbit mengizinkan, semua transaksi sejak pagi masuk ke Footprint dan CVD (data asli, tanpa estimasi), dan status Footprint menulis "backfill N transaksi sejak HH.MM". Kalau ditolak atau tetap 80, tulisannya "backfill ditolak" dan estimasi candle tetap dipakai.

## Update v2.7.1: Footprint menutup harga yang belum terbaca
Footprint hanya berisi transaksi asli sejak Stracker mulai membaca (feed memuat 80 transaksi terbaru), jadi harga yang dilewati lebih awal (mis. open sampai high sebelum panel dibuka) tidak muncul. Kini menit yang belum terbaca diisi **estimasi dari candle 1 menit**: lot menit itu dibagi rata ke semua level antara low dan high, sisi beli/jual mengikuti arah candle. Sel estimasi tampil pudar/miring (kolom bertanda ≈), tidak disimpan, dan bisa dimatikan lewat tombol **≈ Estimasi**. Kartu ringkasan menampilkan berapa persen angka yang estimasi. Data asli menggantikan estimasi mulai menit pertama yang terbaca.

## Update v2.7: Footprint
Panel baru **Footprint** di tab Analisis (saham), tepat di bawah Running Trade. Menampilkan lot beli (HAKA, hijau) dan jual (HAKI, merah) di setiap **level harga** per kolom waktu, untuk memantau kekuatan buyer vs seller real time dan area yang paling banyak ditransaksikan.
- **Mode**: *Lot* (lot jual × lot beli), *Delta* (beli − jual), *Volume* (total lot). **Kolom**: 5 / 15 / 30 / 60 menit, dihitung dari awal sesi (09.00, 10.00, 11.00, lalu 13.30, 14.30, 15.30; Jumat 14.00 dst.).
- **Kotak kuning** = harga dengan volume terbesar di kolom itu (POC). Garis tipis di kiri kolom = high–low dan open–close. Lencana di kolom harga = harga transaksi terakhir. Baris bawah = Σ delta per kolom.
- **Ringkasan**: persentase buyer vs seller + net, POC seluruh hari (area paling ramai) beserta posisi harga terhadapnya, dan value area 70%.
- **Tanpa request tambahan**: memakai hasil `fetchTape()` yang sama dengan Running Trade (dedup `trade_number`), ikut Live otomatis yang sama dengan Running Trade (tombol Live di panel ini juga). Disimpan lokal per saham (key `fpStore`, 12 saham, dibuang saat ganti hari).
- **Batasan data**: feed hanya memuat 80 transaksi terbaru, jadi footprint hanya terisi sejak Stracker mulai membaca saham itu hari ini. Kolom pertama yang terpotong diberi tanda ◐, dan transaksi yang terlewat dihitung (⚠ N× terlewat). Hanya papan reguler. Baris harga digabung bila rentang melebihi 48 baris.
- Logika murni di `lib/footprint.js`; tampilan di `renderFp()` pada `app.js`.

## Update v2.6: satu chart dengan alat gambar, screenshot, bagikan
Chart tetap satu (tidak dipisah). Di atas chart ada:
- **Alat gambar** (`lib/draw.js`): Garis tren, Sinar, Horizontal, Kotak, Fibonacci retracement. Klik alat, lalu klik titik di chart (garis/kotak/fibo = dua klik, horizontal = satu klik). Pilih gambar dengan alat *Pilih*, hapus dengan Delete atau *Hapus terpilih*; *Urungkan* dan *Hapus semua* tersedia. Esc membatalkan. Gambar **disimpan per saham** (chrome.storage) dan tetap ada saat dibuka lagi. Hanya untuk candle harian; di tampilan 1 Hari alat dimatikan.
- **Screenshot** (PNG dengan judul kode dan tanggal, gambar ikut tercetak), **Salin gambar**, **Bagikan** (share sheet browser, atau salin gambar bila tidak didukung), dan **Lebarkan** (chart selebar halaman dan lebih tinggi, bukan layar penuh browser; pilihan diingat).
- Zoom: scroll mouse, tarik sumbu, atau pinch. Garis S/R, trendline, pola, gap, dan target tetap tampil di chart yang sama.

## Update v2.5: perbaikan feedback
- **Chart tidak sesuai emiten**: `loadChart` dulu langsung keluar bila request sebelumnya (mis. IHSG saat halaman baru dibuka) masih jalan, sehingga chart IHSG tetap tampil di bawah header saham. Kini request terbaru yang menang, request lama dibuang, dan chart dikosongkan saat berganti simbol.
- **Fundamental**: ROE yang kosong diisi turunan PBV ÷ PER (diberi catatan). Pencocokan nama ROE/ROA/DER diperluas. Skor ditarik ke 50 sesuai bobot data yang kosong. Ada panel "Detail teknis" berisi data mentah Stockbit.
- **ROE/ROA/DER dari laporan keuangan**: bila key stats Stockbit kosong, dihitung dari laba bersih 4 kuartal terakhir (milik induk) dan neraca terbaru (`statement_type=2`): ROE = laba ÷ ekuitas induk, ROA = laba ÷ total aset, DER = total kewajiban ÷ total ekuitas. Cadangan: tabel rasio laporan. Sumber ditampilkan di tiap kartu. Parser neraca di `lib/financials.js`.
- **Riwayat pencarian**: chip kode saham yang terakhir dianalisa (maks. 12) di bawah kolom cari; klik untuk analisa ulang, × untuk hapus satu, *Hapus semua* untuk kosongkan (`lib/searchhist.js`).
- **DER**: parser neraca kini mencoba semua tabel, dan tabel rasio di respons neraca ikut jadi sumber cadangan. Panel Detail teknis menampilkan nama baris yang terbaca dari laporan.
- **Tata letak**: dua kolom utama kini setinggi sama (kartu terakhir memanjang), kolom tanggal Target & Broker tidak melebar penuh.
- **Target & Broker** dipindah ke lebar penuh (hasil dua kartu berdampingan), tidak ada lagi ruang kosong di kanan.

## Update v2.4: Running Trade lebar penuh + perbaikan data
**Tampilan.** Running Trade pindah dari kolom kanan yang sempit ke bagian lebar penuh di bawah grid utama (halaman Analisis, saham), sehingga kolom kiri tidak lagi kosong. Di layar lebar: kolom kiri berisi **CVD** (grafik + batang net per menit + sesi 1/2 + menit terkuat) dan **HAKA vs HAKI** (persentase | net, rasio, lot); kolom kanan berisi **Transaksi terbaru** setinggi kolom kiri, dengan header tabel menempel dan posisi gulir dipertahankan saat Live. Di layar sempit semuanya menumpuk satu kolom. Grafik CVD digambar sesuai lebar kartu (1:1) dan digambar ulang saat ukuran berubah. Pembuat grafik ada di `lib/rtview.js` (murni, bisa dites di Node).

**Perbaikan data.**
- **Trendline**: garis yang berakhir lebih dari 25% dari harga kini dibuang. Sebelumnya, di uji 387 skenario acak, 64 (±17%) menghasilkan trendline atas yang berakhir >25% di atas harga (terparah 16.250 vs harga 3.694), mis. "Trendline atas naik, kini ±7.082" padahal harga ±5.2xx. Garis yang lebih dekat harga kini sedikit diutamakan.
- **Label Support/Resistance**: level dengan satu sentuhan tanpa catatan tidak lagi berlabel "level terdekat" (menyesatkan untuk S2/S3); kini "1x · swing baru".
- **Teks MACD** kini menyebut posisi terhadap garis nol, mis. "MACD di atas sinyal dan di bawah garis nol, histogram melemah". Sebelumnya teks hanya menyebut "di atas sinyal" tetapi skornya negatif (garis nol dan histogram ikut dihitung), sehingga ikon merah terlihat kontradiktif.
- **Jendela 60/30 mnt** di CVD dan HAKA vs HAKI kini dihitung dalam **menit bursa** (jeda siang tidak dihitung). Sebelumnya, setelah pukul 13.30, "60 mnt" hanya memuat transaksi sesi 2 (misalnya 10 menit pada 13.40).
- **Sumbu waktu CVD** tidak lagi memuat jeda siang, jadi garis tidak melompat. Bagian sumbu yang belum terbaca Stracker (panel baru dibuka siang) diarsir dan diberi keterangan "belum terbaca · mulai HH.MM", supaya lonjakan di akhir tidak terlihat seperti error. Menit batas sesi (12.00, 16.00) kini dihitung sebagai slot menit utuh.
- Format Rupiah mendukung **T** (triliun) untuk nilai ≥ Rp1 T.

## Fitur baru (v2.3)
- **Ringkasan teknikal** (kolom kanan halaman Analisis, saham dan IHSG): MA 20/50/200 (harga di atas = Bullish), MACD (12,26,9) dengan garis sinyal, CCI(20), RSI(14), StochRSI, Fisher(9) (penanda jenuh beli/jual), tren volume (20 hari vs 20 hari sebelumnya), dan jumlah hari sampel. Logikanya di `lib/indicators.js`.
- **Analisa perbandingan kuartal** (di bawah Laporan keuangan): pendapatan dan laba bersih kuartal yang sama tahun lalu vs sekarang, plus tiga kartu momentum (pertumbuhan antar kuartal, pola tahun lalu, selisihnya dalam poin).
- **Analisa fundamental dari laporan**: skor 0–100 berbasis aturan (konsistensi pertumbuhan pendapatan, laba vs pendapatan, tebal tipisnya margin dan perubahannya, EPS, ROE, DER), daftar *Yang menopang* / *Yang perlu diwaspadai*, dan chip pertumbuhan YoY per kuartal. Skor dinormalkan terhadap komponen yang datanya ada. Logikanya di `lib/finanalysis.js`. Bagian ini memakai data Laporan keuangan di atas.

## Fitur baru (v2.2): bagian bawah halaman Analisis
- **Pola musiman**: tabel return bulanan (Jan–Des × tahun, sampai 7 tahun), kolom AVG dan WIN (persen tahun yang bulan itu naik), baris rata-rata per tahun. Warna: kuat ≥ +5%, positif, negatif, lemah ≤ −5%. Dihitung dari candle harian (riwayat ±8 tahun diambil sekali, disimpan 6 jam); tersedia juga untuk IHSG. Bulan berjalan diberi garis putus-putus karena belum final.
- **Broker flow** (saham): akumulasi bersih per broker selama 20 hari bursa terakhir + garis harga. Pilih maks. 5 broker lewat chip (default 5 dengan net terbesar). Ringkasan *Avg bandar* (harga rata-rata broker net beli terbesar), *Selisih* terhadap harga sekarang, dan zona: di bawah bandar / **zona ideal** (0–5% di atas) / mulai naik (5–15%) / jauh di atas (>15%). Sumbernya broker summary harian Stockbit (satu request per hari, hari lama di-cache lokal) yang hanya memuat broker net beli/jual terbesar, jadi kumulatifnya perkiraan.
- **Laporan keuangan** (saham): pendapatan, laba bersih (milik pemilik entitas induk), EPS, dan margin bersih per kuartal dengan pertumbuhan YoY (hijau = naik, merah = turun dibanding kuartal yang sama tahun lalu). Sumber: `/findata-view/company/financial?symbol=XXXX&data_type=1&report_type=1&statement_type=1` (tabel HTML di `data.html_report`; endpoint dan strukturnya sudah diverifikasi dari respons asli). Angka ditampilkan seperti Stockbit: miliar rupiah dengan akhiran B (juta / M untuk emiten kecil), pemisah ribuan koma, negatif dalam kurung, mis. `4,545 B` dan `(136) B`; per kuartal (bukan kumulatif). Parser di `lib/financials.js` membaca atribut `data-raw`.
- Support & Resistance, ringkasan teknikal, dan penilaian fundamental dari screenshot referensi sudah ada di Stracker (kartu Teknikal, Fundamental, dan garis S/R di chart).

## Update tampilan (v2.1)
- **Daftar saham maksimal 5**: Rekomendasi saham, Watchlist, History, dan Pantauan support kini menampilkan 5 teratas dulu, tombol *Tampilkan N lagi* untuk menambah (sama seperti daftar di tab Hot).
- **Bar pencarian** memenuhi lebar: kolom kode saham melebar mengisi ruang kosong di kanan.
- Tombol **Dari tab Stockbit** dihapus.
- **Header simbol** didesain ulang: tiga bagian lapang (harga, rentang 52 minggu, teknikal) dipisah garis tipis, bukan kotak di dalam kotak. Rentang 52 minggu menampilkan persen posisi, bar, serta label Terendah/Tertinggi; teknikal menampilkan label tren, skor, dan aksi dengan hierarki yang jelas.

## Yang baru di v2.0
- **Pantau selalu aktif & scan otomatis**: tombol Pantau ON/OFF, tombol Scan sekarang, dan info “alert disembunyikan” dihapus. Scan berjalan sendiri tiap ±30 detik saat bursa buka (juga saat halaman ditutup); tab Hot menyegarkan data basi begitu dibuka. Kartu Hot kini tersusun masonry tanpa ruang kosong.
- **Fullscreen**: tampilan di tab browser dengan header, navigasi, dan grid dua kolom yang menyesuaikan lebar layar (tetap rapi di layar sempit).
- **Analisis = IHSG dulu**: membuka tab Analisis langsung menampilkan chart + analisis teknikal IHSG. Ketik kode saham (atau klik hasil rekomendasi) untuk analisis lengkap, klik **🏛 IHSG** untuk kembali.
- **Rekomendasi saham** di tab Analisis (mode IHSG): memindai ±45 saham likuid + watchlist lokal dengan analisis teknikal harian, lalu menampilkan kandidat dengan area entry, stop, target, dan risk:reward. Hasil di-cache 6 jam; tombol **↻ Pindai** untuk memindai ulang. Pemindaian berhenti otomatis kalau kamu membuka analisis saham, supaya tidak berebut antrean request.
- **Dirapikan**: navigasi bagian (Chart/Fundamental/…) dihapus karena semua bagian sudah terlihat dalam grid; pemilih "satu fitur per layar" di tab Hot dihapus, semua kartu dalam satu kategori tampil bersamaan; teks pengantar yang berulang dihapus; jarak, padding, dan margin memakai satu skala seragam.

Catatan: kode `IHSG` dipakai untuk mengambil data indeks dari Stockbit. Kalau akunmu tidak mengembalikan datanya, chart menampilkan pesan error dan bagian rekomendasi tetap jalan.

---

(Dokumentasi fitur di bawah ditulis saat masih berupa halaman Stracker; istilah "halaman Stracker" sekarang berarti halaman Stracker.)

## Cara pakai
Tab: **🔥 Hot** (halaman pertama) · **Analisis** · **Watchlist** · **History**.

- **🔥 Hot** dibagi jadi enam kategori lewat chip di bagian atas (pilihan terakhir diingat): **🚀 Radar** (Saham hot sekarang, Pergerakan market) · **📚 Akumulasi** (TradeBook Scanner, Transaksi besar HAKA/HAKI) · **🧲 Support** (Dekat support, Pantauan support) · **📌 Pantau** (Pantauan cepat) · **🔔 Alert** (Riwayat alert, Evaluasi alert) · **⚙ Atur** (semua pengaturan). Tombol Pantau dan Scan sekarang serta status scan selalu tampil di atas; klik banner alert langsung membuka kategori Alert. Penjelasan fitur di bawah tetap berlaku.
- **🔥 Hot**: pemantau lonjakan. Aktifkan *Pantau*; tiap ±30 detik (saat jam bursa WIB, walau halaman Stracker ditutup) Stracker mengecek watchlist lokal + top gainer market. Daftar *Saham hot sekarang* menampilkan **5 teratas** dulu (tombol *Tampilkan 5 lagi* untuk menambah). Jenis alert:
  - 🔥 naik harian ≥ batas (default 5%)
  - ⚡ naik ≥ batas dalam ±3 menit (default 1,5%)
  - 📈 **volume beli anomali**: rata-rata volume/menit pada 3 menit terakhir ≥ N× rata-rata/menit hari ini (default 5×), nilai transaksi di jendela itu ≥ Rp100 juta, harga tidak turun dan ≥55% volume terjadi di candle naik. Dicek lewat data intraday per menit (maks. 30 saham per scan: watchlist dulu, lalu top gainer), jeda 5 menit per saham. Batas bisa diatur di panel Hot.
  **📚 TradeBook Scanner & ⚡ Transaksi besar** (di bawah *Saham hot sekarang*): memantau dominasi pembeli untuk banyak saham sekaligus, tanpa buka satu-satu. Tiap scan Hot, candle 1 menit hari ini dari saham yang sedang discan (watchlist dulu, lalu top gainer/loser; maks. 40 saham) dikelompokkan jadi slot (default 5 menit, 6 slot terakhir). Slot **hijau** = porsi beli ≥ batas (default 55%), **merah** = di bawah batas, **kosong** = tidak ada transaksi. Saham tampil kalau punya minimal N slot hijau **beruntun** sampai slot terbaru (default 3×) dan nilai transaksi di slot beruntun itu ≥ Rp50 juta. Kolom: *Beruntun*, *Beli* (porsi beli di slot beruntun), *Ubah* (perubahan harian). Bagian *Transaksi besar* (chip **HAKA besar** / **HAKI besar**) menampilkan menit dengan nilai ≥ Rp100 juta dalam 15 menit terakhir, lengkap dengan lot, nilai, dan fase (*Akumulasi* kalau slot hijau beruntun ≥ batas, *Distribusi* kalau merah beruntun). Pengaturan di *TradeBook Scanner* (bagian bawah tab Hot).
  **Sumber data HAKA/HAKI:** untuk ±15 saham teratas per scan (watchlist dulu) Stracker mengambil **running trade asli** Stockbit (`/order-trade/running-trade?symbols=KODE`, 1 request per saham per scan): tiap transaksi punya sisi beli/jual, lot, dan nilai, dan diberi nomor (`trade_number`) sehingga transaksi yang sama tidak dihitung dua kali. Hasilnya disimpan per menit (key `rtLedger`, 120 menit terakhir, dibuang saat ganti hari). Feed hanya memuat transaksi terbaru (limit 80), jadi untuk saham yang sangat ramai bisa ada transaksi yang terlewat di antara dua scan; itu **terdeteksi** dari lompatan `trade_number`, dan menit tersebut otomatis kembali ke perkiraan. Saham di luar ±15 teratas, menit sebelum scan pertama, dan menit di celah memakai **perkiraan** dari arah candle 1 menit (naik = beli/HAKA, turun = jual/HAKI). Penanda di UI: ◉ asli, ◐ campuran, tanpa tanda = perkiraan. Bisa dimatikan lewat *Pakai running trade asli* di Pengaturan Hot. Running trade termasuk fitur berbayar di Stockbit; kalau ditolak, pesannya tampil di status Hot dan Stracker tetap jalan dengan perkiraan candle. Logikanya di `lib/runtrade.js` (ambil, dedup, deteksi celah) dan `lib/tradebook.js` (perhitungan di atas bar per menit).
  **🔁 HAKA/HAKI beruntun** (kategori 📚 Akumulasi, paling atas): menandai saham yang HAKA atau HAKI terus-menerus beserta besarannya. Untuk tiap saham dihitung dalam 15 menit terakhir: total HAKA (Rp), total HAKI (Rp), **net** (HAKA − HAKI), porsi HAKA %, dan deretan menit terakhir yang sisinya sama ("▲ HAKA 6 mnt · Rp420 jt"). Tampil kalau deretannya ≥ 4 menit dan ≥ Rp300 juta. **Akumulasi** = porsi HAKA ≥ 65%, **Distribusi** = porsi HAKA ≤ 35%, selain itu Netral; chip Semua/Akumulasi/Distribusi untuk menyaring, diurutkan dari net terbesar, dengan baris broker di bawahnya. Saat deretan beruntun searah dengan fasenya, alert 🟢 *HAKA beruntun* / 🔴 *HAKI beruntun* dikirim (jeda 10 menit per saham; bisa dimatikan di Atur) dan ikut dievaluasi di Evaluasi alert. Sisi satu menit = sisi yang nilainya lebih besar (dengan data asli satu menit bisa memuat HAKA dan HAKI sekaligus); angka berasal dari running trade asli kalau tersedia, selain itu perkiraan candle (lihat penanda ◉/◐); HAKA beruntun belum tentu akumulasi sungguhan, jadi cocokkan dengan broker dan posisi harga. Logika di `flowStats()` dalam `lib/tradebook.js`.
  **📜 Running Trade (tab Analisis)**: section *Running Trade* (chip pintasan di atas) berisi tiga bagian. **CVD**: grafik selisih HAKA − HAKI kumulatif per menit dengan chip *Hari ini* / *60 mnt*, net sesi 1 dan sesi 2 (Jumat otomatis memakai jam Jumat), serta menit beli terkuat dan jual terkuat; geser kursor di grafik untuk melihat nilai per menit. **HAKA vs HAKI**: porsi persen, nilai Rp, net, dan rasio untuk *Hari ini* / *60 mnt* / *30 mnt*. **Transaksi terbaru**: tape live (waktu, harga, lot, nilai, sisi) dengan filter HAKA/HAKI dan ≥100/≥500/≥1.000 lot; baris ≥500 lot atau ≥Rp100 jt ditebalkan. Refresh *Live* otomatis (lihat bagian Live otomatis). Semua teks penjelasan ada di tooltip (ikon ⓘ atau arahkan kursor ke label; klik/sentuh juga bisa). Memakai endpoint yang sama dengan HAKA/HAKI beruntun (1 request per refresh, limit 80). Total dihitung per menit dari transaksi yang **terbaca sejak Stracker mulai memantau saham itu hari ini** dan disimpan lokal (key `tapeStore`, 12 saham terakhir, dibuang saat ganti hari), jadi kalau panel baru dibuka siang hari, bagian pagi kosong; transaksi yang terlewat di antara dua pembacaan terdeteksi dan diberi peringatan ⚠. Hanya papan reguler yang masuk hitungan. Tidak memengaruhi ledger scan Hot. Logika di `lib/tape.js` dan `normalizeTape()` di `lib/runtrade.js`. Running trade fitur berbayar Stockbit; kalau ditolak, pesannya tampil di section itu.
  **🏦 Broker di Transaksi besar & TradeBook Scanner**: di bawah tiap baris tampil broker pembeli terbesar (untuk HAKI besar: penjual terbesar), lengkap dengan nilai net-nya; arahkan kursor ke kode broker untuk melihat nama dan tipenya (Whale/Smartmoney diberi garis tebal). Sumbernya broker summary Stockbit (`/marketdetectors`) yang sudah dipakai fitur whale: yang ditampilkan adalah broker dengan net beli terbesar sejak scan sebelumnya ("N mnt terakhir", minimal Rp10 juta), atau net hari ini kalau belum ada pembanding. **Bukan broker per transaksi**: running trade yang diambil Stracker tidak menyertakan broker (`is_broker_exists` selalu false), jadi broker yang tampil adalah yang paling mungkin berada di balik pembelian itu, bukan kepastian. Hanya ±12 saham teratas per scan yang dicek brokernya (yang lolos scanner/HAKA besar didahulukan).
  **🧲 Dekat support** (di bawah *Saham hot sekarang*): tekan *Cari sekarang* untuk memeriksa watchlist lokal (dan, kalau diaktifkan di Pengaturan, saham hasil scan Hot: top gainer/loser; maks. 150 saham). Memakai candle harian ±1 tahun dan level Support dari analisis teknikal (tab Analisis), jadi bisa dipakai juga di luar jam bursa. Dua status:
  - ↗ **Mantul**: dalam N hari bursa terakhir (default 5) low menyentuh area support (toleransi ±1% atau 0,35× ATR; boleh menembus maks. 3% sebagai false breakdown), lalu harga naik ≥ batas (default 1,5%) dari titik terendah itu dan tidak ada penutupan yang jebol (close < support −0,5%).
  - 🎯 **Mendekati**: harga maksimal X% (default 3%) di atas support terdekat dan belum jebol.
  Di layar lebar daftar tampil seperti tabel (kolom Saham, Harga, Support, Stop, Target, R:R sejajar antar saham, plus bar mini posisi harga di antara stop dan target; garis tipis = support), di layar sempit jadi kartu dua-tiga baris dengan garis warna di kiri sesuai penilaian. Tiap baris memuat: kode, status (↗ mantul / 🎯 mendekati), dan **penilaian setup** (● Menarik / Cukup / Hati-hati), lalu empat angka utama (**Support**, **Stop** + % risiko, **Target** + % potensi, **R:R**) dan satu baris konteks (jarak atau besar mantul, berapa kali diuji, tren, RSI, plus catatan ⚠ kalau ada yang mengurangi nilai). Penilaian adalah heuristik dari R:R, tren harian, jumlah uji, RSI, dan jarak stop (bukan ramalan); arahkan kursor ke labelnya untuk melihat alasannya. Stop kasar = support − 0,5× ATR, target = resistance terdekat. Chip **✓ Menarik** menyaring hanya setup bernilai tertinggi. Diurutkan dari nilai setup tertinggi, lalu mantul dulu, lalu support yang paling sering diuji. Riwayat harian di-cache (±15 menit saat bursa buka, seharian saat tutup), jadi pencarian berikutnya cepat; mengubah batas di Pengaturan langsung menghitung ulang tanpa mengambil data lagi. Support yang jebol atau tidak punya level asli di bawah harga tidak ditampilkan.
  **Di latar belakang** (Pengaturan → *Dekat support*, default aktif): tiap scan Hot (Pantau ON, walau halaman Stracker ditutup) mengambil riwayat harian maks. 3 saham baru per scan (hasilnya disimpan seharian, jadi seluruh watchlist terperiksa dalam beberapa menit), lalu membandingkan harga live dengan level support. Low hari ini dilacak dari harga antar scan, jadi dip pagi yang lalu mantul siang tetap terdeteksi. Alert **↗ Mantul** (banner, badge, notifikasi Chrome, riwayat alert) bunyi sekali per kejadian (titik terendah dan support yang sama tidak diulang), maks. 5 per scan; alert pertama setelah diaktifkan bisa langsung memuat saham yang sudah mantul beberapa hari terakhir. **🎯 Mendekati** hanya beralert kalau opsinya dicentang (bisa sering); kalau saham naik dari Mendekati ke Mantul, alert Mantul tetap bunyi. Alert support ikut filter likuiditas dan masuk *Evaluasi alert*, tapi evaluasinya cuma +5/15/30 menit, jadi kurang cocok untuk mantul yang sifatnya swing harian. Sumber saham mengikuti scan Hot (watchlist saya; top gainer/loser kalau *Ikut periksa saham hasil scan Hot* aktif). Ini penyaring teknikal, **bukan prediksi**: support bisa jebol, terutama saat tren turun.
  **👁 Pantauan support** (di bawah *Dekat support*): saham yang terdeteksi di area support (Mendekati atau Mantul, dari scan background maupun *Cari sekarang*) otomatis masuk daftar ini (maks. 30; bisa dimatikan di Pengaturan). Tiap scan Hot harga mereka diperbarui, termasuk saham yang tidak ada di daftar scan (maks. 10 diambil sendiri per scan). Level support dikunci saat masuk. Kalau harga ≤ support −X% (default 1%) pada **2 scan berturut-turut** (supaya sumbu sesaat tidak dihitung), saham otomatis **dikeluarkan** dan muncul alert **⛔ Jebol support** (banner, badge, notifikasi Chrome, riwayat alert, ikut Evaluasi alert; tidak lewat filter likuiditas). Otomatis keluar juga setelah 14 hari; tombol ✕ untuk mengeluarkan manual. Daftar ini terpisah dari Watchlist, jadi Watchlist tidak berubah. Harga hanya diperbarui saat Pantau ON atau *Scan sekarang*.
  **📊 Pergerakan market** (di bawah *Saham hot sekarang*, ganti tampilan lewat chip):
  - 📈 **Top Gainer**: kenaikan harian terbesar tanpa batas atas (top gainer market + watchlist; batas opsional di Pengaturan, *Batas perubahan harian*, 0 = tanpa batas), plus penanda lonjakan ±3 mnt dan volume.
  - 📉 **Top Loser**: penurunan harian terbesar tanpa batas bawah (batas opsional yang sama). 10 top loser teratas diambil orderbook-nya (rasio bid/offer, spread, ARB).
  - 💥 **Transaksi melonjak**: volume ±3 menit terakhir ≥ separuh batas *Volume ≥ (× rata-rata/mnt)* (minimal 2×), arah apa pun, ditandai *beli dominan* / *jual dominan* / *campuran*, lengkap dengan lot dan nilai transaksi.
  - 🔻 **Jual besar-besaran**: minimal 2 sinyal dari volume jual anomali (≥55% volume di candle turun, harga tidak naik), turun cepat ±3 mnt, antrean offer ≥ ~1,7× bid atau ARB terkunci, dan turun harian ≥ 1%. Diurutkan dengan skor tekanan jual 0-100.
  Alert baru (banner, badge, notifikasi Chrome): 💥 *transaksi melonjak* (arah campuran), 🔻 *dijual besar-besaran* (volume jual ≥ batas volume dan nilai ≥ nilai minimal). Alert jual bisa dimatikan sendiri (*Alert jual besar-besaran*), top loser bisa dimatikan lewat *Top loser market*. Ini deteksi kejadian yang sedang berlangsung, **bukan prediksi** lanjutan harga.
  **Skor momentum** (0–100) mengurutkan daftar (bisa diganti ke % hari ini): lonjakan cepat 35 + volume beli anomali 35 + tekanan bid 20 + kenaikan harian 10, dikurangi penalti spread >3 tick dan ruang ke ARA <1%. Tiap saham juga menampilkan rasio total 5 bid / 5 offer teratas, spread dalam tick, penanda *offer tipis* (rasio ≥2×), jarak ke ARA, dan *ARA terkunci* (tidak diberi skor). Orderbook diambil untuk watchlist dan 10 top gainer teratas; sisanya tanpa data tekanan.
  **Rencana trade** di tiap kartu (dihitung langsung di panel, jadi perubahan setelan langsung berlaku): entry di offer terbaik, stop N tick di bawah (default 3), target = stop × R:R (default 1,5) dalam tick mengikuti fraksi harga IDX dan dibatasi ARA. R:R dihitung *bersih* setelah biaya beli+jual (default 0,4%, sesuaikan dengan broker). Label **Layak** (R:R bersih ≥1,2 dan spread ≤2 tick), **Marginal**, atau **Skip** (spread >3 tick, ruang ke ARA habis, atau biaya memakan target). Isi *Risiko/trade (Rp)* untuk menampilkan jumlah lot yang pas.
  **📌 Pantauan cepat**: pin maks. 3 saham (tombol 📌 di kartu) untuk dipantau tiap 5 detik **selama panel terbuka di tab Hot** (berhenti saat pindah tab). Tiap pin menampilkan sparkline 5 menit, orderbook 3 level, rasio bid, dan spread. Status: *Kuat*, *Netral*, *Waspada*, atau **⚠ FADE**. FADE = harga turun ≥ N tick (default 2) dari puncak 3 menit **dan** (tekanan bid melemah ≥40% dari puncaknya **atau** volume jual melonjak ≥2×). Saat masuk status FADE muncul notifikasi Chrome. Volume dicek tiap ±20 detik, orderbook tiap 5 detik; di luar jam bursa refresh melambat ke 30 detik.
  **✅ / ⚠ Konfirmasi multi-sinyal** di kartu *Saham hot sekarang*, dan Top Gainer/Loser: menghitung berapa sumber yang searah dari lima: harga (lonjakan ±3 mnt), volume (beli/jual anomali), antrean (bid ≥1,5× offer atau offer ≥1,7× bid), whale (kejadian 30 menit terakhir atau net ≥ batas *Whale: nilai minimal*), dan **tren harian** (harga vs MA20/MA50 + kemiringan MA20, riwayat harian diambil sekali per saham per hari untuk 25 saham skor tertinggi, maks. 5 baru per scan). *✅ Selaras naik 4/5* = minimal 3 sumber naik dan tidak ada yang turun; *🔻 Selaras turun* kebalikannya; *⚠ Bertabrakan* = ada sumber naik **dan** turun (mis. harga naik cepat tapi whale distribusi). Sumber yang datanya belum ada dilewati, dan kartu dengan sinyal campur-lemah tidak diberi tanda. Ini hanya menunjukkan apakah sinyalnya sepakat, **bukan prediksi** dan bukan filter (kartu tidak disembunyikan).
  **🐋 Alert whale** (Pengaturan: *Alert whale*, batas *Whale: nilai minimal*, default Rp500 juta): tiap scan, Stracker mengambil broker summary hari ini (`/marketdetectors`) untuk maks. 12 saham (watchlist dulu, lalu volume paling melonjak / perubahan harga terbesar) dan membandingkannya dengan scan sebelumnya. Whale = broker bertipe *Whale* atau *Smartmoney* di `lib/brokers.js`. Selisih harus ≥ batas nilai **dan** ≥ 20% dari nilai transaksi di jendela itu. Tiga jenis:
  - 🐋 **Whale masuk besar**: akumulasi bersih whale melonjak di jendela scan dan harga tidak turun >0,5%.
  - 📤 **Distribusi**: whale jual bersih besar, atau status Acc/Dist berbalik jadi distribusi saat whale menjual.
  - 🔄 **Pertukaran barang**: satu broker beli besar dan satu broker jual besar dengan nilai sepadan (selisih ≤25%) sementara harga nyaris diam (≤0,6%), minimal salah satunya whale. Ini **indikasi dari selisih broker summary**, bukan data papan negosiasi.
  Pembanding minimal 1 menit dan maksimal 20 menit (lebih tua dianggap baru, jadi alert pertama muncul di scan kedua). Jeda 10 menit per saham per jenis. Muncul sebagai banner, badge, notifikasi Chrome, riwayat alert, dan tab **🐋 Whale** di *Pergerakan market* (net whale hari ini, broker pembeli/penjual, status Acc/Dist, kejadian terakhir 30 menit). Deteksi kejadian yang sudah terjadi, **bukan prediksi** harga.
  **🛡 Filter likuiditas & kualitas** (Pengaturan, default aktif): alert ditolak kalau (a) harga di bawah batas (default Rp50), (b) ARA/ARB terkunci, (c) spread > 4 tick, (d) nilai transaksi hari ini < Rp1 miliar, (e) hanya <50% menit perdagangan yang ada transaksinya (saham "tidur"), atau (f) untuk alert ⚡/🔥: nilai transaksi 3 menit terakhir < separuh *Nilai minimal* (harga bergerak tanpa transaksi berarti). Data yang belum diketahui tidak menolak. Jumlah alert yang disaring dan alasannya tampil di status tab Hot.
  **🧪 Evaluasi alert**: tiap alert dicatat dengan harga saat alert, lalu harga diukur +5 / +15 / +30 menit perdagangan sesudahnya (hanya saat pemantauan berjalan; jeda siang tidak dihitung). *Menang* = harga bergerak searah alert ≥ biaya beli+jual (default 0,4%). Ringkasan per jenis (n, % menang, rata-rata gerak, puncak) ada di bagian *Evaluasi alert*; hasil per alert tampil di Riwayat alert. Alert yang **disaring** filter juga dilacak (chip *Disaring*), jadi bisa dibandingkan: kalau yang disaring ternyata tidak lebih buruk, longgarkan filter. Maks. 400 catatan; sampel <10 belum layak dipercaya; ini ukuran gerak harga, bukan hasil trading nyata (tanpa slippage/antrean).
  **Riwayat alert** tampil 5 per halaman (tombol *Tampilkan 5 lagi*); yang tersimpan maks. 50.
  Pengaturan Hot ada di sub-tab **Pengaturan**, disusun dalam delapan grup kartu yang semuanya langsung terlihat (tanpa lipat/buka) dan mengisi layar seperti masonry, jadi tidak ada ruang kosong di antara kartu: *Sumber & notifikasi*, *Ambang alert*, *Alert tambahan*, *Filter likuiditas*, *Top Gainer/Loser*, *Dekat support*, *TradeBook & arus dana*, dan *Rencana trade*. Opsi on/off memakai tombol geser, perubahan tersimpan otomatis, dan tombol *Kembalikan default* mengembalikan semua pengaturan Hot.
  Alert muncul sebagai banner, angka di tab Hot, badge ikon, dan notifikasi Chrome. Saham di bawah Rp50 diabaikan.
- **Analisis** (satu halaman): isi kode emiten (atau `⤓ Tab`) lalu **Analisa**. Urutan dari atas: ringkasan (harga, arah trend, aksi disarankan) → **Chart** → **Orderbook** → **Analisis teknikal** → **Target & Broker** (kalkulator target, rentang tanggal sendiri). Bar menu lengket di atas untuk lompat antar bagian.
  - Chart: candlestick + volume, MA, RSI, MACD, Net Foreign, S/R, trendline; timeframe 1 Hari (intraday 1/5/15 mnt) sampai All Year. Indikator ada di bagian *Indikator & overlay*.
  - Orderbook: antrean bid/offer (5 level, tombol *Lihat semua* untuk 10), rasio bid vs offer, ARA/ARB, refresh *Live* otomatis (lihat Live otomatis).
- **Watchlist**: *Watchlist Saya* (lokal) + watchlist akun Stockbit (read-only). Klik saham untuk membuka Analisis.
- **History**: hasil Target & Broker tersimpan lokal (maks. 100).
- Indikator di kanan atas menunjukkan status token Stockbit.

## Tampilan
Jarak mengikuti satu skala di `sidepanel.css` (`--pad` 14, `--gap` 16 antar seksi, `--gap-m` 12, `--gap-s` 8, `--gap-xs` 6, tinggi kontrol `--ctl` 36). Hindari `style="margin…"` inline; pakai token itu.

## Struktur
- `background.js` — buka halaman Stracker, tangkap Bearer token Stockbit, dan alarm pemantau lonjakan
- `rules.json` — set header Origin/Referer ke stockbit.com untuk request API
- `lib/calc.js` — rumus target harga
- `lib/stockbit.js` — klien API Stockbit + fungsi `analyze()` + intraday (`/chartbit/{KODE}/price/intraday`)
- `lib/store.js` — watchlist lokal + konfigurasi pemantau
- `lib/market.js` — jam bursa, jeda siang, hitung menit perdagangan
- `lib/hot.js` — scan & deteksi lonjakan, notifikasi, badge
- `lib/pins.js` — pantauan cepat (pin) + deteksi fade
- `lib/momentum.js` — tekanan orderbook (bid/offer, spread tick, ARA/ARB), skor momentum, rencana trade berbasis tick, deteksi transaksi melonjak & jual besar-besaran
- `lib/brokers.js` — daftar broker (Smartmoney/Whale/Retail/Mix)
- `lib/quality.js` — filter likuiditas & kualitas (nilai harian, kontinuitas transaksi, spread, terkunci)
- `lib/outcome.js` — pelacakan & statistik hasil alert (+5/15/30 menit)
- `lib/trend.js` — tren harian ringkas (MA20/MA50) untuk konfirmasi multi-sinyal; tanpa dependensi, aman di service worker
- `lib/tradebook.js` — TradeBook Scanner: slot beli/jual per 5 menit, streak beruntun, transaksi besar, arus HAKA/HAKI; bekerja di atas bar per menit (asli dari running trade, atau perkiraan dari candle)
- `lib/runtrade.js` — running trade asli per saham: ambil, dedup lewat `trade_number`, deteksi transaksi yang terlewat, ledger per menit
- `lib/tape.js` — running trade di tab Analisis: gabung polling tanpa duplikat (`trade_number`), agregasi HAKA/HAKI per menit, CVD, statistik sesi, deteksi transaksi terlewat, simpan/pulihkan per hari
- `lib/whale.js` — deteksi whale masuk / distribusi / pertukaran barang dari selisih broker summary antar scan
- `lib/analysis.js` — S/R, trendline, pattern, arah trend, rencana aksi
- `lib/support.js` — pencari saham mantul / mendekati support (ringkasan level untuk cache + klasifikasi, murni tanpa I/O)
- `lib/supwatch.js` — Pantauan support (tambah otomatis, perbarui harga, keluarkan saat jebol)
- `lib/supscan.js` — ambil & cache riwayat harian untuk pencari support (dipakai halaman Stracker dan scan background)
- `lib/chart.js` — chart candlestick; `lib/vendor/` — TradingView Lightweight Charts v5.2.1 (Apache-2.0, dibundel lokal)
- `sidepanel.*` — UI

## Yang tidak dibawa dari versi web
AI Story (Gemini), dashboard Summary, indikator lain (Bollinger, Stochastic, dll.), data intraday selain chart "1 Hari" (timeframe lain tetap harian; trendline hanya di tampilan harian, S/R tetap tampil di intraday), export PDF, flag emiten, background job, password gate, dan penyimpanan di Supabase.

## Catatan
- Request ke Stockbit dibatasi laju (±3/detik) dan otomatis diulang dengan jeda kalau kena 429 (Too Many Requests). Chart hanya mengambil riwayat sepanjang rentang yang dipilih; pilih 1Y/2Y akan memuat data tambahan.
- Persentase kenaikan di tab Hot/Watchlist dihitung dari penutupan kemarin (diambil sekali per saham per hari) kalau orderbook tidak menyertakannya.
- Chart: kalau Stockbit membalas 400 untuk riwayat harga, Stracker otomatis mencoba limit lebih kecil dan rentang tanggal dipecah. Pesan error kini menyertakan isi respons Stockbit.
- Top gainer/loser market memakai endpoint Stockbit yang path-nya belum terverifikasi (top loser memakai path yang sama dengan `mover_type` `MOVER_TYPE_TOP_LOSER`); kalau gagal, pemantau tetap jalan untuk watchlist dan pesannya tampil di tab Hot. Cek volume per scan naik dari 30 ke 40 saham (watchlist dulu, lalu yang perubahan harganya terbesar), jadi satu scan bisa lebih lama.
- Jam bursa mengikuti aturan BEI: Senin–Kamis 09:00–12:00 dan 13:30–15:49; Jumat 09:00–11:30 dan 14:00–15:49 (WIB, dengan toleransi pra-pembukaan dan pra-penutupan). Saat jeda siang atau di luar jam bursa pemantauan otomatis berhenti dan lanjut sendiri saat sesi berikutnya dibuka; di jeda siang rata-rata volume juga tidak dihitung dari menit istirahat. Hari libur bursa tidak dicek. Pemantauan bisa dibatasi/dilepas di pengaturan tab Hot, atau pakai *Scan sekarang*.
- Token hanya disimpan di browser kamu dan hanya dikirim ke `exodus.api.stockbit.com`.
- Untuk tanggal selain hari ini, harga/bid/offer/ARA/ARB tetap dari orderbook saat ini (versi web mengambilnya dari history Supabase).
- Stracker dikembangkan dan sudah banyak dirombak secara mandiri. Untuk pemakaian pribadi; patuhi ToS Stockbit. Atribusi kode awal ada di `NOTICE.md`.

Chart memakai TradingView Lightweight Charts (Apache License 2.0). Logo TradingView di pojok chart adalah atribusi yang disyaratkan lisensinya, jangan dihapus.


## Perubahan v2.7.8

- **Live otomatis**: Orderbook, Running Trade, dan Footprint menyala sendiri setelah Analisa saham (tidak perlu klik Auto 5s/3s lagi). Jalan hanya saat bursa buka (jam sesi), tab Analisis aktif, dan halaman terlihat; di luar itu tidak ada request. Interval bisa dipilih 1/2/3/5 detik (bawaan 2 detik, disimpan lokal), tombol *Live* untuk jeda/lanjut. Putaran berikutnya dijadwalkan setelah request selesai (tidak menumpuk); gagal berulang -> jeda melebar, 5 kali gagal berturut-turut -> berhenti sampai tombol diklik.
- **DER**: pembacaan neraca lebih longgar (baris "Total ... and Equity" tidak lagi salah terbaca, tabel neraca dari beberapa blok digabung per periode, cadangan baca dari teks sel). Analisa fundamental ikut memakai DER/ROE hasil hitung. Diagnosa tidak lagi tampil di UI, tetapi dicatat di DevTools Console (`[Stracker] ... rasio dari laporan`).
- **Target & Broker**: toolbar selebar panel dengan rentang cepat (Hari ini, 3 hari, 1 minggu, 1 bulan, 3 bulan), tombol Hitung di kanan, dan ringkasan isi hasil saat belum dihitung.
- Teks dihapus: "Detail teknis (data mentah Stockbit)", "Debug: respons mentah", "Otomatis dari candle harian. Alat bantu, bukan rekomendasi investasi."
