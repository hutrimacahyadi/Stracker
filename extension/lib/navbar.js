/* Navbar ikon + penanda aktif.
   Murni presentasi: logika pindah tab tetap di app.js (showTab). Modul ini hanya
   - menggeser penanda (garis tipis + sapuan warna aksen) ke tab aktif; gerakannya dari transisi CSS,
   - mengarahkan animasi masuk panel (kanan/kiri sesuai urutan tab),
   - menyembunyikan navbar bawah saat keyboard HP terbuka. */

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const isField = (el) => !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !['checkbox', 'radio', 'button'].includes(el.type);

export function initNavbar(nav = document.getElementById('mainTabs')) {
  const ind = nav?.querySelector('.nv-ind');
  if (!nav || !ind) return () => {};
  const tabs = [...nav.querySelectorAll('.tab')];
  const page = document.querySelector('main.page');
  let curName = null;

  // animate=false: pindah tanpa transisi (penempatan awal, jendela diubah ukurannya)
  function place(btn, animate) {
    if (!btn || !btn.offsetWidth) return;
    if (!animate) ind.style.transition = 'none';
    ind.style.setProperty('--nv-x', `${btn.offsetLeft}px`);
    ind.style.setProperty('--nv-w', `${btn.offsetWidth}px`);
    if (!animate) { void ind.offsetWidth; ind.style.transition = ''; }
  }

  function sync(name, { animate = true } = {}) {
    const btn = tabs.find((b) => b.dataset.tab === name);
    if (!btn) return;                             // mis. tab "history" yang tidak punya tombol
    const idx = tabs.indexOf(btn), prev = tabs.findIndex((b) => b.dataset.tab === curName);
    if (page && prev >= 0 && prev !== idx) page.dataset.dir = idx > prev ? 'r' : 'l';
    tabs.forEach((b) => {
      const on = b === btn;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    place(btn, animate && curName !== null);
    curName = name;
  }

  nav.addEventListener('click', (e) => {
    if (e.target.closest('.tab')) { try { navigator.vibrate?.(8); } catch { /* tidak didukung */ } }
  });

  // Panah kiri/kanan memindah fokus antar tab (pola toolbar)
  nav.addEventListener('keydown', (e) => {
    const k = { ArrowRight: 1, ArrowLeft: -1, Home: 'first', End: 'last' }[e.key];
    if (k === undefined) return;
    const i = tabs.indexOf(document.activeElement); if (i < 0) return;
    const j = k === 'first' ? 0 : k === 'last' ? tabs.length - 1 : (i + k + tabs.length) % tabs.length;
    e.preventDefault(); tabs[j].focus(); tabs[j].click();
  });

  // Lebar/posisi berubah (jendela diubah, font selesai dimuat, pindah desktop <-> HP): tempatkan ulang tanpa animasi
  const replace = () => {
    const b = tabs.find((x) => x.classList.contains('active')) || tabs[0];
    place(b, false); curName = curName ?? b.dataset.tab;
  };
  new ResizeObserver(replace).observe(nav);
  document.fonts?.ready?.then(replace).catch(() => {});

  // Navbar bawah (HP) minggir saat keyboard terbuka supaya tidak menutupi kolom input
  const phone = () => window.matchMedia('(max-width: 767px)').matches;
  document.addEventListener('focusin', (e) => { if (phone() && isField(e.target)) nav.classList.add('nv-away'); });
  document.addEventListener('focusout', () => setTimeout(() => { if (!isField(document.activeElement)) nav.classList.remove('nv-away'); }, 140));

  let tall = window.innerHeight;
  window.addEventListener('resize', () => {
    tall = Math.max(tall, window.innerHeight);
    if (phone() && window.innerHeight > tall - 100) nav.classList.remove('nv-away');
  });

  replace();
  return sync;
}

/* Bilah grup di tab Analisis: Ringkasan | Target | Bubble Tape | Running Trade | Footprint | Broker | Musiman.
   Hanya satu grup tampil sekali waktu (CSS memakai data-grp pada #anBody), jadi halaman tidak lagi sepanjang tujuh grafik bertumpuk. */
export function initGroupBar(bar = document.getElementById('anGrp'), host = document.getElementById('anBody')) {
  const ind = bar?.querySelector('.ag-ind');
  if (!bar || !host || !ind) return { set() {} };

  function place(animate) {
    const b = bar.querySelector('.ag.active');
    if (!b || !b.offsetWidth) return;             // bilah tersembunyi (mode Fundamental): ditempatkan lagi saat terlihat
    if (!animate || reduced()) ind.style.transition = 'none';
    bar.style.setProperty('--x', `${b.offsetLeft}px`);
    bar.style.setProperty('--w', `${b.offsetWidth}px`);
    if (!animate || reduced()) { void ind.offsetWidth; ind.style.transition = ''; }
    else b.scrollIntoView?.({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }

  function set(g, animate = true) {
    host.dataset.grp = g;
    bar.querySelectorAll('.ag').forEach((b) => {
      const on = b.dataset.grp === g;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    place(animate);
  }

  new ResizeObserver(() => place(false)).observe(bar);
  return { set };
}
