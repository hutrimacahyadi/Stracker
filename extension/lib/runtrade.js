// Running trade ASLI per saham (Stockbit: /order-trade/running-trade?symbols=KODE).
// Tiap transaksi membawa sisi beli/jual (action), lot, nilai, dan trade_number yang naik terus, jadi:
//  - HAKA/HAKI dihitung dari data nyata (bukan perkiraan arah candle),
//  - transaksi yang sama tidak dihitung dua kali antar scan (dedup lewat trade_number),
//  - transaksi yang terlewat TERDETEKSI (lihat ingest()), lalu menit itu dikembalikan ke perkiraan candle.
// Hasil per saham disimpan sebagai "ledger" per menit di chrome.storage.local (key rtLedger).
// Bagian murni (normalizeTicks, ingest, realBars) tidak memakai I/O supaya gampang dites.
import { getJson, TokenError } from './stockbit.js';

export const RT_LIMIT = 80;        // limit per request (sama dengan yang dipakai web Stockbit)
const KEEP_MIN = 120;              // menit terakhir yang disimpan per saham (cukup untuk 6 slot x 15 menit)
const FAIL_STOP = 3;               // gagal berturut-turut dalam satu scan -> hentikan sisa request scan itu
const COOLDOWN_MS = 5 * 60 * 1000; // setelah itu istirahat dulu (mis. 403/429 terus-menerus)
const LEDGER_KEY = 'rtLedger';

const toNum = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };

// Respons -> { day, ticks[], minTn, maxTn }. ticks hanya papan reguler (RG) dengan sisi beli/jual yang jelas.
// minTn/maxTn dihitung dari SEMUA baris (untuk deteksi celah), bukan hanya yang lolos filter.
// Waktu = detik dalam hari (jam dinding WIB). Mengembalikan null kalau bentuk respons tidak dikenal.
export function normalizeTicks(json) {
  const d = json?.data;
  const arr = d?.running_trade;
  if (!Array.isArray(arr)) return null;
  const ticks = [];
  let minTn = null, maxTn = null, minSec = null;
  for (const r of arr) {
    const tn = toNum(r.trade_number);
    const m = /^(\d{2}):(\d{2}):(\d{2})$/.exec(r.time || '');
    if (!tn || !m) continue;
    const sec = +m[1] * 3600 + +m[2] * 60 + +m[3];
    if (minTn === null || tn < minTn) { minTn = tn; minSec = sec; }
    if (maxTn === null || tn > maxTn) maxTn = tn;
    const board = String(r.market_board || 'RG').toUpperCase();
    if (board !== 'RG') continue;                       // papan negosiasi/tunai bukan HAKA/HAKI
    const side = String(r.action || '').toLowerCase();
    if (side !== 'buy' && side !== 'sell') continue;
    const price = toNum(r.price), lot = toNum(r.lot);
    const value = toNum(r.value?.raw) || price * lot * 100;   // 1 lot = 100 lembar
    if (!(price > 0) || !(lot > 0) || !(value > 0)) continue;
    ticks.push({ tn, sec, side, price, lot, value });
  }
  return { day: /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date : null, ticks, minTn, maxTn, minSec };
}

const dayStartSec = (day) => { const [y, m, dd] = day.split('-').map(Number); return Date.UTC(y, m - 1, dd) / 1000; };
const minOf = (day, sec) => dayStartSec(day) + Math.floor(sec / 60) * 60;   // detik "jam dinding WIB dibaca UTC", seperti time candle

// Masukkan hasil satu request ke ledger. Mengubah `ledger`, mengembalikan { added, gap }.
// ledger = { day, syms: { KODE: { tn, since, lastMin, at, mins: {menit: [open, close, beliRp, jualRp, beliLot, jualLot]}, gaps: [[dari, sampai]] } } }
//  - tn: trade_number terbesar yang sudah dibaca. Transaksi dengan tn <= ini diabaikan (dedup).
//  - CELAH: feed hanya memuat transaksi terbaru. Kalau baris paling lama di respons masih lebih baru dari tn terakhir,
//    ada transaksi di antaranya yang tidak terambil. Rentang menitnya dicatat di gaps, dan menit itu tidak dipakai sebagai data asli.
//  - since: menit pertama yang ditangkap. Menit itu bisa terpotong (transaksi sebelum scan pertama tidak ada), jadi tidak dipakai.
export function ingest(ledger, sym, parsed, nowSec) {
  if (!parsed) return { added: 0, gap: false };
  const day = parsed.day || ledger.day;
  if (!day) return { added: 0, gap: false };
  if (ledger.day !== day) { ledger.day = day; ledger.syms = {}; }        // hari baru: mulai dari nol
  const L = (ledger.syms[sym] ||= { tn: 0, since: null, lastMin: null, at: 0, mins: {}, gaps: [] });
  let gap = false;
  if (L.tn > 0 && parsed.minTn !== null && parsed.minTn > L.tn) {
    gap = true;
    const from = L.lastMin ?? minOf(day, parsed.minSec);
    L.gaps.push([from, minOf(day, parsed.minSec)]);
  }
  const fresh = parsed.ticks.filter((t) => t.tn > L.tn).sort((a, b) => a.tn - b.tn);
  for (const t of fresh) {
    const k = minOf(day, t.sec);
    if (L.since === null) L.since = k;
    const m = (L.mins[k] ||= [t.price, t.price, 0, 0, 0, 0]);
    m[1] = t.price;
    if (t.side === 'buy') { m[2] += t.value; m[4] += t.lot; } else { m[3] += t.value; m[5] += t.lot; }
    L.lastMin = k;
  }
  if (parsed.maxTn !== null) L.tn = Math.max(L.tn, parsed.maxTn);
  L.at = nowSec;
  const cutoff = (L.lastMin ?? nowSec) - KEEP_MIN * 60;
  for (const k of Object.keys(L.mins)) if (+k < cutoff) delete L.mins[k];
  L.gaps = L.gaps.filter(([, b]) => b >= cutoff);
  return { added: fresh.length, gap };
}

// Menit yang boleh dipakai sebagai data asli -> Map(menit -> bar). Dikecualikan:
//  - menit pertama yang ditangkap (since) dan menit yang berada di rentang celah,
//  - kalau ledger sudah basi (>120 detik sejak update), menit yang belum selesai saat update terakhir.
export function realBars(L, nowSec) {
  const out = new Map();
  if (!L?.mins || L.since == null) return out;
  const fresh = nowSec - L.at <= 120;
  for (const [k, m] of Object.entries(L.mins)) {
    const t = +k;
    if (t <= L.since) continue;
    if (L.gaps?.some(([a, b]) => t >= a && t <= b)) continue;
    if (!fresh && t + 60 > L.at) continue;
    out.set(t, { time: t, o: m[0], c: m[1], buy: m[2], sell: m[3], buyLots: m[4], sellLots: m[5], real: true });
  }
  return out;
}

// ---------- I/O ----------
export async function fetchRunningTrade(sym) {
  const json = await getJson('/order-trade/running-trade', {
    symbols: sym, sort: 'DESC', limit: RT_LIMIT, order_by: 'RUNNING_TRADE_ORDER_BY_TIME',
  });
  const p = normalizeTicks(json);
  if (!p) throw new Error('Format running trade tidak dikenal (field data.running_trade tidak ada).');
  return p;
}

export async function loadLedger() {
  const { rtLedger } = await chrome.storage.local.get(LEDGER_KEY);
  return rtLedger && rtLedger.syms ? rtLedger : { day: null, syms: {} };
}
export const saveLedger = (ledger) => chrome.storage.local.set({ [LEDGER_KEY]: ledger });

// Status satu scan: dipakai bersama oleh semua pullTicks() dalam scan itu.
let coolUntil = 0;
export const newRtState = () => ({ ok: 0, fail: 0, gaps: 0, stop: false, msg: '', dirty: false });

// Ambil running trade satu saham lalu masukkan ke ledger. Tidak pernah melempar error selain TokenError:
// kalau gagal, ledger yang sudah ada tetap dipakai dan sisanya otomatis jatuh ke perkiraan candle.
export async function pullTicks(ledger, sym, st, nowMs = Date.now()) {
  if (st.stop || nowMs < coolUntil) return ledger.syms[sym] || null;
  try {
    const parsed = await fetchRunningTrade(sym);
    const r = ingest(ledger, sym, parsed, Math.floor(nowMs / 1000) + 7 * 3600);
    st.ok++; st.dirty = true; if (r.gap) st.gaps++;
  } catch (e) {
    if (e instanceof TokenError) throw e;
    st.fail++; st.msg ||= e.message;
    if (st.fail >= FAIL_STOP && st.ok === 0) { st.stop = true; coolUntil = nowMs + COOLDOWN_MS; }
  }
  return ledger.syms[sym] || null;
}

// ---------- Tape (tampilan running trade live di tab Analisis) ----------
// Beda dengan normalizeTicks(): semua baris dipertahankan (semua papan, sisi boleh kosong), terbaru dulu.
// Dipakai lib/tape.js. Tidak menyentuh ledger HAKA/HAKI di atas.
export function normalizeTape(json) {
  const d = json?.data;
  const arr = d?.running_trade;
  if (!Array.isArray(arr)) return null;
  const rows = [];
  for (const r of arr) {
    const tn = toNum(r.trade_number);
    const m = /^(\d{2}:\d{2}:\d{2})$/.exec(r.time || '');
    if (!tn || !m) continue;
    const price = toNum(r.price), lot = toNum(r.lot);
    if (!(price > 0) || !(lot > 0)) continue;
    const a = String(r.action || '').toLowerCase();
    rows.push({
      tn, time: m[1], price, lot,
      value: toNum(r.value?.raw) || price * lot * 100,
      side: a === 'buy' || a === 'sell' ? a : null,
      board: String(r.market_board || 'RG').toUpperCase(),
    });
  }
  rows.sort((a, b) => b.tn - a.tn);
  return { day: /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date : null, rows, raw: arr.length };
}

export async function fetchTape(sym, limit = RT_LIMIT) {
  const json = await getJson('/order-trade/running-trade', {
    symbols: sym, sort: 'DESC', limit, order_by: 'RUNNING_TRADE_ORDER_BY_TIME',
  });
  const p = normalizeTape(json);
  if (!p) throw new Error('Format running trade tidak dikenal (field data.running_trade tidak ada).');
  return p;
}

// Mundur ke transaksi yang lebih lama dari 80 terbaru. Paginasi Stockbit (terkonfirmasi dari web mereka):
//   ...&symbols=KODE&sort=DESC&limit=80&order_by=...&trade_number=<trade_number paling lama di halaman sebelumnya>
// Nomor transaksi berlaku untuk seluruh pasar (bukan per saham), jadi lompatannya besar; itu normal.
// Nama parameter lain dicoba hanya sebagai cadangan bila `trade_number` berhenti bekerja. Parameter dianggap berhasil kalau respons
// memuat transaksi LEBIH LAMA dari yang sudah ada (server yang mengabaikan parameter mengembalikan 80 baris yang sama).
// Berhenti bila: tidak ada baris lebih lama, jam mundur melewati batas hari (waktu naik lagi = hari sebelumnya),
// atau maxPages tercapai. onPage(jumlahBaris, jamTerlama) dipanggil tiap halaman untuk indikator progres.
// Mengembalikan { parsed (gabungan, terbaru dulu), via, complete } atau null kalau tidak ada paginasi yang bekerja.
const PAGE_CANDIDATES = [
  ['trade_number', (min) => min], ['last_trade_number', (min) => min], ['before_trade_number', (min) => min],
  ['max_trade_number', (min) => min], ['cursor', (min) => min], ['page', (_m, i) => i + 2], ['offset', (_m, i) => (i + 1) * RT_LIMIT],
];
export async function fetchTapeBack(sym, base, { maxPages = 3000, onPage = null, shouldStop = null, retryMs = 3000 } = {}) {
  if (!base?.rows?.length) return null;
  const minOf = (rows) => rows.reduce((m, r) => Math.min(m, r.tn), Infinity);
  const hms = (t) => +t.slice(0, 2) * 3600 + +t.slice(3, 5) * 60 + +t.slice(6, 8);
  const page = async (extra) => {
    const json = await getJson('/order-trade/running-trade', { symbols: sym, sort: 'DESC', limit: RT_LIMIT, order_by: 'RUNNING_TRADE_ORDER_BY_TIME', ...extra });
    return normalizeTape(json);
  };
  // Satu halaman yang gagal (mis. 429) tidak boleh memotong riwayat: coba lagi dengan jeda yang makin panjang.
  const pageRetry = async (extra) => {
    for (let n = 0; ; n++) {
      try { return await page(extra); }
      catch (e) {
        if (e instanceof TokenError || n >= 4 || shouldStop?.()) throw e;
        await new Promise((r) => setTimeout(r, retryMs * 2 ** n));
      }
    }
  };
  let lastStop = '';
  for (const [name, val] of PAGE_CANDIDATES) {
    const all = new Map(base.rows.map((r) => [r.tn, r]));
    let last = base, ok = false, complete = false, stop = 'batas halaman', pages = 0;
    let floorSec = base.rows.reduce((m, r) => Math.min(m, hms(r.time)), 86400);      // jam terlama yang sudah ada
    for (let i = 0; i < maxPages; i++) {
      if (shouldStop?.()) return null;
      let p;
      try { p = await pageRetry({ [name]: val(minOf(last.rows), i) }); }
      catch (e) { if (e instanceof TokenError) throw e; stop = `error: ${String(e.message || e).slice(0, 90)}`; break; }
      const raw = p?.rows || [];
      const older = raw.filter((r) => !all.has(r.tn) && r.tn < minOf(last.rows));
      if (!older.length) { complete = ok; stop = 'server tidak memberi transaksi lebih lama'; break; }
      // Hari sebelumnya: dideteksi dari tanggal respons; cadangan = mayoritas baris jamnya jauh (30 menit) lebih besar dari batas
      // (waktu seharusnya mundur). Beberapa baris yang jamnya sedikit melenceng tidak menghentikan paginasi.
      const prevDay = (base.day && p.day && p.day !== base.day) || older.filter((r) => hms(r.time) > floorSec + 1800).length > older.length * 0.5;
      if (i === 0) ok = true;
      if (prevDay) { complete = true; stop = 'sudah masuk hari sebelumnya'; break; }
      for (const r of older) all.set(r.tn, r);
      pages++;
      last = { rows: older.slice().sort((a, b) => b.tn - a.tn) };
      floorSec = older.reduce((m, r) => Math.min(m, hms(r.time)), floorSec);
      if (onPage) onPage(all.size, `${String(Math.floor(floorSec / 3600)).padStart(2, '0')}:${String(Math.floor(floorSec % 3600 / 60)).padStart(2, '0')}:${String(floorSec % 60).padStart(2, '0')}`, older);
    }
    if (ok) {
      const rows = [...all.values()].sort((a, b) => b.tn - a.tn);
      return { parsed: { day: base.day, rows, raw: rows.length }, via: name, complete, stop, pages };
    }
    lastStop = stop;
  }
  return null;
}
