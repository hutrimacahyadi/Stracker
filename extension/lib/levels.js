// Alert level harga buatan sendiri: "BBCA naik ke ≥ 10.000" atau "BBCA turun ke ≤ 9.500".
// Disimpan di chrome.storage.local.priceAlerts, dicek tiap scan (lib/hot.js), bunyi sekali lalu ditandai tercapai.
// Bagian murni (levelHit, levelLine) dipisah dari penyimpanan supaya gampang dites.
import { isValidSymbol } from './store.js';

export const LEVEL_MAX = 30;        // maks. alert aktif
const DONE_KEEP = 20;               // alert yang sudah tercapai dan masih disimpan (terbaru dulu)
const KEY = 'priceAlerts';
const fmtP = (n) => Number(n).toLocaleString('id-ID');

export async function loadLevels() {
  const { [KEY]: list } = await chrome.storage.local.get(KEY);
  return Array.isArray(list) ? list : [];
}
const save = (list) => chrome.storage.local.set({ [KEY]: list });

// Murni. Alert aktif kena kalau harga sudah menyentuh atau melewati level (termasuk gap lewat pembukaan).
export function levelHit(a, price) {
  if (!a || a.hitAt || !(price > 0)) return false;
  return a.dir === 'above' ? price >= a.price : price <= a.price;
}
export const levelLine = (a) => `${a.levelDir === 'above' ? 'naik mencapai' : 'turun mencapai'} ${fmtP(a.levelPrice)}${a.levelLabel ? ` (${a.levelLabel})` : ''}`;

// base = harga sekarang kalau diketahui; dipakai supaya alert tidak langsung bunyi karena levelnya sudah terlewat.
function checkSide(dir, price, base) {
  if (!(base > 0)) return;
  if (dir === 'above' && price <= base) throw new Error(`Harga sekarang ${fmtP(base)} sudah di atas ${fmtP(price)}. Alert “naik” hanya untuk level di atas harga sekarang.`);
  if (dir === 'below' && price >= base) throw new Error(`Harga sekarang ${fmtP(base)} sudah di bawah ${fmtP(price)}. Alert “turun” hanya untuk level di bawah harga sekarang.`);
}

export async function addLevel({ symbol, dir, price, base = null, label = '' }) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!isValidSymbol(sym)) throw new Error('Kode emiten tidak valid (4–6 karakter huruf/angka).');
  if (dir !== 'above' && dir !== 'below') throw new Error('Arah level tidak dikenal.');
  const p = Math.round(Number(price));
  if (!(p >= 1)) throw new Error('Isi harga level berupa angka bulat, minimal 1.');
  checkSide(dir, p, base);
  const list = await loadLevels();
  const dup = list.find((a) => !a.hitAt && a.symbol === sym && a.dir === dir && a.price === p);
  if (dup) return { list, added: false, alert: dup, symbol: sym, price: p };
  if (list.filter((a) => !a.hitAt).length >= LEVEL_MAX) throw new Error(`Alert level penuh (maks. ${LEVEL_MAX} aktif). Hapus satu dulu.`);
  const alert = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, symbol: sym, dir, price: p, label: String(label || '').slice(0, 12), created: Date.now(), base: base > 0 ? base : null };
  const active = [alert, ...list.filter((a) => !a.hitAt)];
  const done = list.filter((a) => a.hitAt).sort((a, b) => b.hitAt - a.hitAt).slice(0, DONE_KEEP);
  const next = [...active, ...done];
  await save(next);
  return { list: next, added: true, alert, symbol: sym, price: p };
}

export async function removeLevel(id) {
  const next = (await loadLevels()).filter((a) => a.id !== id);
  await save(next);
  return next;
}

// Pasang ulang alert yang sudah tercapai. base = harga sekarang (boleh null).
export async function rearmLevel(id, base = null) {
  const list = await loadLevels();
  const a = list.find((x) => x.id === id);
  if (!a) return list;
  checkSide(a.dir, a.price, base);
  const next = list.map((x) => (x.id === id ? { ...x, hitAt: null, hitPrice: null, created: Date.now(), base: base > 0 ? base : null } : x));
  await save(next);
  return next;
}

// Dipanggil scanner: tandai alert yang kena. Baca ulang daftar terbaru dulu supaya tambahan/hapusan
// dari halaman Stracker di tengah scan tidak tertimpa.
export async function markLevelsHit(hits) {
  if (!hits?.length) return;
  const by = new Map(hits.map((h) => [h.id, h]));
  const next = (await loadLevels()).map((a) => (by.has(a.id) && !a.hitAt ? { ...a, hitAt: by.get(a.id).t, hitPrice: by.get(a.id).price } : a));
  await save(next);
}
