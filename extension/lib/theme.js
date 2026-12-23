// Tema: Sistem (ikut HP/perangkat) | Terang | Gelap.
// - Pilihan disimpan di chrome.storage.local ('theme') dan disalin ke localStorage ('sx_theme') supaya theme-boot.js
//   bisa memasangnya sebelum halaman tampil.
// - Atribut data-theme di <html>: tidak ada = ikut sistem, 'light' / 'dark' = manual. Semua warna di app.css ikut dari situ.
// - Setiap perubahan memicu event 'themechange' (chart dan kanvas membaca ulang warna CSS) dan, di aplikasi Android
//   versi baru, menyelaraskan warna status bar / bar navigasi lewat StrackerNative.setBars.
const KEY = 'sx_theme', PREFS = ['system', 'light', 'dark'];
const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
let pref = 'system';

export const isDark = () => pref === 'dark' || (pref === 'system' && !!mq?.matches);

function syncBars() {
  try {
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (!bg) return;
    let m = document.querySelector('meta[name="theme-color"]');
    if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); }
    m.content = bg;
    window.StrackerNative?.setBars?.(bg, !isDark());   // hanya ada di APK yang lebih baru; yang lama diam saja
  } catch { /* abaikan */ }
}

function paint() {
  document.querySelectorAll('#themeSeg [data-theme-pref]').forEach((b) => {
    const on = b.dataset.themePref === pref;
    b.classList.toggle('active', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  const n = document.getElementById('themeNote');
  if (n) n.textContent = pref === 'system' ? `Mengikuti pengaturan perangkatmu (sekarang ${isDark() ? 'gelap' : 'terang'}).` : pref === 'dark' ? 'Selalu gelap, apa pun pengaturan perangkatmu.' : 'Selalu terang, apa pun pengaturan perangkatmu.';
}

function apply(p, { persist = false } = {}) {
  pref = PREFS.includes(p) ? p : 'system';
  const root = document.documentElement;
  if (pref === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', pref);
  try { if (pref === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, pref); } catch { /* abaikan */ }
  if (persist) Promise.resolve(chrome.storage.local.set({ theme: pref })).catch(() => {});
  syncBars(); paint();
  window.dispatchEvent(new Event('themechange'));
}

export async function initTheme() {
  let saved = null;
  try { saved = (await chrome.storage.local.get('theme')).theme; } catch { /* abaikan */ }
  let ls = null; try { ls = localStorage.getItem(KEY); } catch { /* abaikan */ }
  apply(saved || ls || 'system');
  mq?.addEventListener?.('change', () => { if (pref === 'system') { syncBars(); paint(); window.dispatchEvent(new Event('themechange')); } });
  document.getElementById('themeSeg')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-pref]');
    if (b) apply(b.dataset.themePref, { persist: true });
  });
}
