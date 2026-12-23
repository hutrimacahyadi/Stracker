// Dijalankan sebelum CSS/halaman tampil supaya tema pilihan langsung terpasang (tanpa kedip terang/gelap).
// Sumber lengkapnya ada di lib/theme.js; berkas ini hanya membaca salinan di localStorage.
(function () {
  try {
    var t = localStorage.getItem('sx_theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* localStorage tidak tersedia: ikut sistem */ }
})();
