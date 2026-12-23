// Running trade SELURUH PASAR (semua saham dalam satu feed), untuk tab Pasar.
// Endpoint sama dengan running trade per saham (/order-trade/running-trade), tapi tanpa parameter `symbols`.
// Kalau Stockbit menolak feed pasar (atau barisnya tidak membawa kode saham), otomatis jatuh ke mode DAFTAR:
// `symbols` diisi daftar saham pantauan (watchlist + hasil scan Hot), dipecah per kelompok.
// Bagian murni (normalizeMarket, mergeMarket, bigTrades, activity) tanpa I/O supaya gampang dites.
import { getJson, TokenError } from './stockbit.js';

export const MK_LIMIT = 80;          // limit per request (batas server)
export const MK_MAX_ROWS = 20000;    // transaksi terbaru yang disimpan di memori
const CATCHUP_PAGES = 6;             // maks. halaman tambahan per refresh untuk menutup celah (trade_number)
const LIST_CHUNK = 20;               // saham per request di mode daftar
const FULL_PAGE = 70;                // halaman >= ini dianggap penuh (kemungkinan masih ada transaksi lebih lama)

const toNum = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const codeOf = (r) => String(r.code || r.symbol || r.emiten || r.stock_code || r.ticker || '').toUpperCase().trim();

// Respons -> { day, rows[] (terbaru dulu), raw, noCode }. Semua papan dipertahankan; `side` null kalau tidak jelas.
export function normalizeMarket(json) {
  const d = json?.data;
  const arr = d?.running_trade;
  if (!Array.isArray(arr)) return null;
  const rows = [];
  let noCode = 0;
  for (const r of arr) {
    const tn = toNum(r.trade_number);
    const m = /^(\d{2}:\d{2}:\d{2})$/.exec(r.time || '');
    if (!tn || !m) continue;
    const price = toNum(r.price), lot = toNum(r.lot);
    if (!(price > 0) || !(lot > 0)) continue;
    const code = codeOf(r);
    if (!code) { noCode++; continue; }
    const a = String(r.action || '').toLowerCase();
    rows.push({
      tn, code, time: m[1], price, lot,
      value: toNum(r.value?.raw) || price * lot * 100,
      side: a === 'buy' || a === 'sell' ? a : null,
      board: String(r.market_board || 'RG').toUpperCase(),
    });
  }
  rows.sort((a, b) => b.tn - a.tn);
  return { day: /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date : null, rows, raw: arr.length, noCode };
}

export const newMarket = () => ({ day: null, rows: [], maxTn: 0, gaps: 0, since: null, total: 0, sample: false });

// Gabungkan hasil polling tanpa duplikat (trade_number). Mengubah `t`, mengembalikan jumlah transaksi baru.
// sample = true kalau ada celah yang tidak tertutup (feed terlalu ramai): angka per saham jadi batas bawah, bukan total.
export function mergeMarket(t, parsed, { gap = false } = {}) {
  if (!parsed) return 0;
  if (parsed.day && t.day && parsed.day !== t.day) Object.assign(t, newMarket());
  if (parsed.day) t.day = parsed.day;
  for (const r of t.rows) r.fresh = false;
  const fresh = parsed.rows.filter((r) => r.tn > t.maxTn);
  if (!fresh.length) return 0;
  if (gap) { t.gaps++; t.sample = true; }
  for (const r of fresh) r.fresh = t.maxTn > 0;
  if (t.since === null) t.since = fresh[fresh.length - 1].time;
  t.maxTn = Math.max(t.maxTn, fresh[0].tn);
  t.total += fresh.length;
  t.rows = fresh.concat(t.rows).slice(0, MK_MAX_ROWS);
  return fresh.length;
}

const secOf = (hms) => +hms.slice(0, 2) * 3600 + +hms.slice(3, 5) * 60 + +hms.slice(6, 8);
export const lastSec = (t) => (t.rows.length ? secOf(t.rows[0].time) : null);

// Transaksi besar dalam `winMin` menit terakhir (dihitung dari transaksi terbaru, bukan jam dinding).
// side: 'buy' (HAKA besar) | 'sell' (HAKI besar). Hanya papan reguler. Terbaru dulu.
export function bigTrades(t, { side = 'buy', minValue = 20e6, winMin = 15 } = {}) {
  const last = lastSec(t);
  if (last === null) return [];
  const from = last - winMin * 60;
  const out = [];
  for (const r of t.rows) {
    if (secOf(r.time) < from) break;
    if (r.board !== 'RG' || r.side !== side || r.value < minValue) continue;
    out.push(r);
  }
  return out;
}

// Ringkasan per saham dalam `winMin` menit terakhir (papan reguler, sisi jelas):
// [{ code, buy, sell, net, buyLots, sellLots, n, share }] urut dari |net| terbesar.
export function activity(t, { winMin = 15, top = 12 } = {}) {
  const last = lastSec(t);
  if (last === null) return [];
  const from = last - winMin * 60, by = new Map();
  for (const r of t.rows) {
    if (secOf(r.time) < from) break;
    if (r.board !== 'RG' || !r.side) continue;
    const a = by.get(r.code) || { code: r.code, buy: 0, sell: 0, buyLots: 0, sellLots: 0, n: 0 };
    if (r.side === 'buy') { a.buy += r.value; a.buyLots += r.lot; } else { a.sell += r.value; a.sellLots += r.lot; }
    a.n++; by.set(r.code, a);
  }
  const list = [...by.values()].map((a) => ({ ...a, net: a.buy - a.sell, share: a.buy + a.sell > 0 ? a.buy / (a.buy + a.sell) : 0.5 }));
  return list.sort((x, y) => Math.abs(y.net) - Math.abs(x.net)).slice(0, top);
}

export function filterMarket(rows, { side = 'all', minLot = 0, code = '' } = {}) {
  const c = code.trim().toUpperCase();
  return rows.filter((r) => (side === 'all' || r.side === side) && r.lot >= minLot && (!c || r.code.includes(c)));
}

// ---------- I/O ----------
const BASE_PARAMS = { sort: 'DESC', limit: MK_LIMIT, order_by: 'RUNNING_TRADE_ORDER_BY_TIME' };
const page = async (extra) => normalizeMarket(await getJson('/order-trade/running-trade', { ...BASE_PARAMS, ...extra }));

// Satu refresh. mode 'all' = feed pasar; 'list' = daftar saham (lihat `symbols`).
// Selain halaman terbaru, mundur lewat paginasi trade_number sampai bertemu transaksi yang sudah terbaca (menutup celah).
// Mengembalikan { parsed (gabungan, terbaru dulu), gap (celah tidak tertutup), mode } atau melempar error.
export async function fetchMarketTape(t, { mode = 'all', symbols = [] } = {}) {
  const chunks = mode === 'list' ? chunk(symbols, LIST_CHUNK) : [null];
  if (mode === 'list' && !chunks.length) throw new Error('Daftar saham pantauan kosong (isi watchlist atau jalankan scan Hot dulu).');
  const parts = await Promise.all(chunks.map((c) => catchUp(t, c ? { symbols: c } : {})));
  const rows = new Map();
  let day = null, gap = false, raw = 0;
  for (const p of parts) {
    if (!p.parsed) continue;
    day = day || p.parsed.day; gap = gap || p.gap; raw += p.parsed.raw;
    for (const r of p.parsed.rows) rows.set(r.tn, r);
  }
  const merged = [...rows.values()].sort((a, b) => b.tn - a.tn);
  return { parsed: { day, rows: merged, raw, noCode: 0 }, gap, mode };
}

async function catchUp(t, extra) {
  let first = await page(extra);
  if (!first) throw new Error('Format running trade tidak dikenal (field data.running_trade tidak ada).');
  if (first.raw > 0 && first.rows.length === 0 && first.noCode > 0) { const e = new Error('Feed pasar tidak membawa kode saham.'); e.noCode = true; throw e; }
  const all = new Map(first.rows.map((r) => [r.tn, r]));
  let oldest = first.rows.length ? first.rows[first.rows.length - 1].tn : 0, gap = false;
  if (t.maxTn > 0 && first.raw >= FULL_PAGE && oldest > t.maxTn) {      // halaman penuh dan semuanya lebih baru dari yang terbaca: mundur
    gap = true;
    for (let i = 0; i < CATCHUP_PAGES; i++) {
      let p;
      try { p = await page({ ...extra, trade_number: oldest }); } catch (e) { if (e instanceof TokenError) throw e; break; }
      const older = (p?.rows || []).filter((r) => r.tn < oldest);
      if (!older.length) break;
      for (const r of older) all.set(r.tn, r);
      oldest = older[older.length - 1].tn;
      if (oldest <= t.maxTn) { gap = false; break; }                    // bertemu data lama: celah tertutup
      if ((p.raw ?? 0) < FULL_PAGE) break;
    }
  }
  return { parsed: { day: first.day, rows: [...all.values()].sort((a, b) => b.tn - a.tn), raw: first.raw, noCode: 0 }, gap };
}

function chunk(a, n) { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; }

// Tambah transaksi yang lebih lama ke `t` (dipakai saat bursa tutup). Gagal di tengah jalan: pakai yang sudah ada.
export async function fetchMarketHistory(t, extra = {}, halaman = 25) {
  for (let i = 0; i < halaman && t.rows.length; i++) {
    const tertua = t.rows[t.rows.length - 1].tn;
    let p;
    try { p = await page({ ...extra, trade_number: tertua }); } catch { break; }
    const lama = (p?.rows || []).filter((r) => r.tn < tertua);
    if (!lama.length) break;
    t.rows.push(...lama); t.total += lama.length;
  }
}
