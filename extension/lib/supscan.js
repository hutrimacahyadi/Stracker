// Ambil & simpan data support harian per saham (cache di chrome.storage.local.supCache).
// Dipakai bersama oleh halaman Stracker (tombol "Cari sekarang") dan scan background (lib/hot.js).
import { fetchHistory, TokenError } from './stockbit.js';
import { analyzeTechnical } from './analysis.js';
import { buildEntry } from './support.js';
import { isMarketOpen } from './market.js';
import { toLocalISO } from './calc.js';

export const SUP_RANGE_DAYS = 400;       // hari kalender riwayat harian (cukup untuk S/R ~1 tahun)
export const SUP_CACHE_MAX = 300;
const TTL_OPEN = 15 * 60 * 1000;         // pencarian manual saat bursa buka: data lebih tua dari ini diambil ulang
const TTL_FAIL = 10 * 60 * 1000;         // gagal ambil: coba lagi setelah ini

export const wibDay = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(ms));

// sameDay: level support tidak berubah sepanjang hari, jadi scan background cukup memakai cache hari ini (harga & low hari ini
// dibaca dari harga live). Pencarian manual lebih ketat (TTL 15 menit saat bursa buka).
export function supFresh(e, now = Date.now(), { sameDay = false } = {}) {
  if (!e || e.day !== wibDay(now)) return false;
  if (e.fail) return now - e.at < TTL_FAIL;
  if (sameDay) return true;
  const open = isMarketOpen(new Date(now));
  if (e.open && !open) return false;
  return !(open && now - e.at > TTL_OPEN);
}

// -> entri cache. TokenError dilempar ulang; error lain jadi entri { fail: true }.
export async function fetchSupEntry(sym, now = Date.now()) {
  const day = wibDay(now);
  try {
    const start = toLocalISO(new Date(now - SUP_RANGE_DAYS * 86400e3)), end = toLocalISO(new Date(now));
    const c = await fetchHistory(sym, start, end, { maxPages: 8 });
    const e = buildEntry(c, analyzeTechnical(c));
    return { ...(e || { none: true }), day, at: Date.now(), open: isMarketOpen() };
  } catch (err) {
    if (err instanceof TokenError) throw err;
    return { fail: true, day, at: Date.now() };
  }
}

export async function loadSupCache() { return (await chrome.storage.local.get('supCache')).supCache || {}; }

// gabungkan entri baru ke cache terbaru (baca-ulang dulu supaya tidak menimpa tulisan halaman Stracker / background lain)
export async function saveSupEntries(entries, keep = []) {
  const cache = await loadSupCache();
  Object.assign(cache, entries);
  const keys = Object.keys(cache);
  if (keys.length > SUP_CACHE_MAX) {
    const k = new Set(keep);
    keys.filter((s) => !k.has(s)).sort((a, b) => (cache[a].at || 0) - (cache[b].at || 0)).slice(0, keys.length - SUP_CACHE_MAX).forEach((s) => delete cache[s]);
  }
  await chrome.storage.local.set({ supCache: cache });
  return cache;
}
