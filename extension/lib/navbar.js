/* Navbar pil melayang + bilah grup Analisis.
   Murni presentasi: logika pindah tab tetap di app.js (showTab). Modul ini hanya
   - menggeser indikator hijau (efek jelly: memanjang saat meluncur, lalu mengenyal di tujuan),
   - memicu animasi ikon (digambar ulang) dan takik oranye,
   - mengarahkan animasi masuk panel (kanan/kiri sesuai urutan tab),
   - menyembunyikan navbar bawah saat keyboard HP terbuka. */

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const isField = (el) => !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !['checkbox', 'radio', 'button'].includes(el.type);

export function initNavbar(nav = document.getElementById('mainTabs')) {
  const ind = nav?.querySelector('.nv-ind');
  if (!nav || !ind) return () => {};
  const tabs = [...nav.querySelectorAll('.tab')];
  const page = document.querySelector('main.page');
  let curX = null, curName = null, anim = null, popTimer = 0;

  const setX = (x) => ind.style.setProperty('--nv-x', `${x}px`);

  function burst(btn) {
    tabs.forEach((b) => b.classList.remove('pop'));
    ind.classList.remove('land');
    void nav.offsetWidth;                         // paksa reflow supaya animasi CSS mulai ulang
    btn.classList.add('pop'); ind.classList.add('land');
    clearTimeout(popTimer);
    popTimer = setTimeout(() => { btn.classList.remove('pop'); ind.classList.remove('land'); }, 750);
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
    const changed = curName !== null && curName !== name;
    curName = name;
    const to = btn.offsetLeft;
    if (curX === null || !changed || reduced() || !ind.animate) {
      anim?.cancel(); setX(to); curX = to;
      if (changed && !reduced()) burst(btn);
      return;
    }
    if (!animate) { anim?.cancel(); setX(to); curX = to; return; }
    const from = curX, dist = Math.abs(to - from);
    curX = to; setX(to);                          // nilai akhir sudah terpasang; animasi hanya "perjalanannya"
    anim?.cancel();
    const sx = Math.min(1.75, 1 + dist / (btn.offsetWidth * 3.4)), sy = 1 / Math.sqrt(sx);
    anim = ind.animate([
      { transform: `translateX(${from}px) scale(1, 1)`, offset: 0 },
      { transform: `translateX(${from + (to - from) * 0.5}px) scale(${sx}, ${sy})`, offset: 0.45 },
      { transform: `translateX(${to}px) scale(1, 1)`, offset: 1 },
    ], { duration: 400 + Math.min(180, dist * 0.5), easing: 'cubic-bezier(.3, 1.3, .5, 1)' });
    burst(btn);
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
    anim?.cancel(); curX = b.offsetLeft; setX(curX); curName = curName ?? b.dataset.tab;
  };
  new ResizeObserver(replace).observe(nav);
  document.fonts?.ready?.then(replace).catch(() => {});

  // Navbar bawah (HP) minggir saat keyboard terbuka supaya tidak menutupi kolom input
  const phone = () => window.matchMedia('(max-width: 720px)').matches;
  document.addEventListener('focusin', (e) => { if (phone() && isField(e.target)) nav.classList.add('nv-away'); });
  document.addEventListener('focusout', () => setTimeout(() => { if (!isField(document.activeElement)) nav.classList.remove('nv-away'); }, 140));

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
