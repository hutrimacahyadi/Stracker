// Footprint per saham: lot beli (HAKA) dan jual (HAKI) pada setiap LEVEL HARGA di setiap kolom waktu.
// Sumbernya running trade yang sama dengan tape (lib/tape.js), jadi tidak ada request tambahan:
// hasil fetchTape() cukup diteruskan ke mergeFootprint(). Dedup lewat trade_number.
// Data disimpan dalam keranjang dasar 5 menit; kolom 5/15/30/60 menit dibentuk dengan menjumlah keranjang itu.
// Bagian murni (tanpa DOM/I-O) ada di atas, I/O storage di bawah.
import { sessionsFor } from './tape.js';

export const FP_BASE = 5;                    // menit per keranjang dasar
const FULL_PAGE = 70;                        // sama dengan tape.js: halaman penuh tanpa tumpang tindih = ada transaksi terlewat
const STORE_KEY = 'fpStore', STORE_KEEP = 12;
const hmsMin = (hms) => +hms.slice(0, 2) * 60 + +hms.slice(3, 5);

// bins: { keranjang(menit hari, kelipatan 5): { harga: [lotBeli, lotJual] } }
// oc:   { keranjang: [hargaPertama, hargaTerakhir] }  (untuk badan candle di sisi kiri kolom)
export const newFp = (sym) => ({ sym, day: null, bins: {}, oc: {}, maxTn: 0, gaps: 0, firstMin: null, lastSide: null, lastPrice: null });

// parsed = hasil normalizeTape(). Mengubah `fp`, mengembalikan jumlah transaksi baru yang dihitung.
export function mergeFootprint(fp, parsed) {
  if (!parsed) return 0;
  if (parsed.day && fp.day && parsed.day !== fp.day) Object.assign(fp, newFp(fp.sym), { day: parsed.day });
  if (parsed.day) fp.day = parsed.day;
  const fresh = parsed.rows.filter((r) => r.tn > fp.maxTn);
  if (!fresh.length) return 0;
  if (fp.maxTn > 0 && fresh.length === parsed.rows.length && (parsed.raw ?? parsed.rows.length) >= FULL_PAGE) fp.gaps++;
  let n = 0;
  for (const r of fresh.slice().sort((a, b) => a.tn - b.tn)) {      // kronologis: harga pertama/terakhir keranjang benar
    if (r.board !== 'RG' || !r.side) continue;
    const m = hmsMin(r.time), k = m - (m % FP_BASE);
    const lv = (fp.bins[k] ||= {});
    const c = (lv[r.price] ||= [0, 0]);
    c[r.side === 'buy' ? 0 : 1] += r.lot;
    const o = fp.oc[k];
    if (!o) fp.oc[k] = [r.price, r.price]; else o[1] = r.price;
    if (fp.firstMin === null) fp.firstMin = m;                     // menit pertama yang terbaca: keranjang itu bisa terpotong
    fp.lastSide = r.side; fp.lastPrice = r.price;
    n++;
  }
  fp.maxTn = fresh.reduce((m, r) => Math.max(m, r.tn), fp.maxTn);   // tanpa spread: aman untuk ratusan ribu baris
  return n;
}

// Tick size BEI (fraksi harga). Dipakai untuk mengisi baris harga yang tidak ada transaksinya supaya tangga harga utuh.
export function tickSize(p) { return p < 200 ? 1 : p < 500 ? 2 : p < 2000 ? 5 : p < 5000 ? 10 : 25; }

// ESTIMASI untuk menit yang belum terbaca (sebelum Stracker mulai membaca, mis. open sampai panel dibuka).
// Feed running trade hanya memuat 80 transaksi terbaru, jadi harga yang dilewati lebih awal tidak punya data asli.
// Dari candle 1 menit (open/high/low/close + volume) dibuat perkiraan: lot menit itu dibagi rata ke semua level tick
// antara low dan high (sisa ke level close), sisinya mengikuti arah candle (naik = beli, turun = jual, sama = dibagi dua).
// Hasilnya BUKAN transaksi asli dan tidak disimpan; selalu dihitung ulang dari candle. Format sama dengan bins/oc.
// candles = normalizeIntraday() (time = jam dinding WIB dibaca UTC, volume dalam lembar). Hanya menit < beforeMin pada hari `day`.
export function buildEstimate(candles, day, beforeMin) {
  const est = { bins: {}, oc: {}, vol: 0 };
  if (!day || beforeMin == null) return est;
  for (const c of candles || []) {
    if (c.day !== day) continue;
    const raw = Math.floor((c.time % 86400) / 60);
    if (raw >= beforeMin || raw > 960) continue;
    const m = Math.max(raw, 540);                                 // pra-pembukaan (harga open terbentuk di sini) digabung ke 09.00
    const lots = Math.round((c.volume || 0) / 100);
    if (!(lots > 0) || !(c.high >= c.low) || !(c.low > 0)) continue;
    const tk = tickSize(c.low), n = Math.round((c.high - c.low) / tk) + 1;
    if (n < 1 || n > 200) continue;
    const base = Math.floor(lots / n), rem = lots - base * n;
    const k = m - (m % FP_BASE), lv = (est.bins[k] ||= {});
    const side = c.close > c.open ? [1, 0] : c.close < c.open ? [0, 1] : [0.5, 0.5];
    for (let i = 0; i < n; i++) {
      const price = Math.round((c.low + i * tk) * 100) / 100;
      const L = base + (Math.abs(price - c.close) < tk / 2 ? rem : 0);
      if (!L) continue;
      const cell = (lv[price] ||= [0, 0]);
      cell[0] += Math.round(L * side[0]); cell[1] += L - Math.round(L * side[0]);
    }
    const o = est.oc[k];
    if (!o) est.oc[k] = [c.open, c.close]; else o[1] = c.close;
    est.vol += lots;
  }
  return est;
}

// Jumlahkan keranjang dasar menjadi kolom `tf` menit (5/15/30/60). Kolom dihitung dari AWAL SESI (jeda siang tidak ikut),
// jadi kolom 60 menit = 09.00, 10.00, 11.00 lalu 13.30, 14.30, 15.30 (Jumat: 14.00, 15.00).
// est (opsional) = hasil buildEstimate(); bagiannya ditandai terpisah di col.est supaya tampilan bisa membedakan asli vs estimasi.
// Mengembalikan kolom urut waktu: { t, label, lv, est, o, c, buy, sell, delta, vol, estVol, partial }
export function buildColumns(fp, tf, est = null) {
  const sess = sessionsFor(fp.day);
  const colStart = (m) => {
    const q = sess.find((x) => m >= x.s && m <= x.lim) || sess[sess.length - 1];
    return q.s + Math.floor(Math.max(0, m - q.s) / tf) * tf;
  };
  const cols = new Map();
  const add = (bins, oc, isEst) => {
    const ks = Object.keys(bins).map(Number).sort((a, b) => a - b);
    for (const k of ks) {
      const t = colStart(k);
      let col = cols.get(t);
      if (!col) cols.set(t, (col = { t, lv: {}, est: {}, o: null, c: null, buy: 0, sell: 0, estVol: 0, partial: false }));
      for (const [p, [b, s]] of Object.entries(bins[k])) {
        const c = (col.lv[p] ||= [0, 0]); c[0] += b; c[1] += s; col.buy += b; col.sell += s;
        if (isEst) { const e = (col.est[p] ||= [0, 0]); e[0] += b; e[1] += s; col.estVol += b + s; }
      }
      const o = oc[k];
      if (o) { if (col.o === null) col.o = o[0]; col.c = o[1]; }
    }
  };
  if (est) add(est.bins, est.oc, true);                         // estimasi dulu (lebih awal), lalu data asli menimpa open/close
  add(fp.bins, fp.oc, false);
  const out = [...cols.values()].sort((a, b) => a.t - b.t);
  for (const col of out) {
    col.delta = col.buy - col.sell; col.vol = col.buy + col.sell;
    col.label = `${String(Math.floor(col.t / 60)).padStart(2, '0')}.${String(col.t % 60).padStart(2, '0')}`;
  }
  // Kolom pertama terpotong bila data mulai setelah kolom itu dimulai dan tidak ada estimasi yang menutupinya
  if (out.length && fp.firstMin !== null && fp.firstMin - out[0].t > 1 && !out[0].estVol) out[0].partial = true;
  return out;
}

// Tangga harga untuk sekumpulan kolom: dari tertinggi ke terendah. step = kelipatan tick supaya baris tidak lebih dari maxRows.
export function priceLadder(cols, maxRows = 48) {
  let lo = Infinity, hi = -Infinity;
  for (const c of cols) for (const p of Object.keys(c.lv)) { const v = +p; if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!isFinite(lo)) return { rows: [], step: 1 };
  const tick = tickSize(lo);
  let step = tick;
  while ((hi - lo) / step + 1 > maxRows) step += tick;
  const rows = [];
  for (let p = Math.floor(hi / step) * step; p >= Math.floor(lo / step) * step - 1e-9; p -= step) rows.push(Math.round(p * 100) / 100);
  return { rows, step };
}

// Nilai satu sel (harga row, kolom col) dengan penggabungan level di bawah `step` ke baris itu.
export function cellOf(col, row, step) {
  let b = 0, s = 0, e = 0;
  for (const [p, [pb, ps]] of Object.entries(col.lv)) {
    const v = +p;
    if (v >= row && v < row + step) {
      b += pb; s += ps;
      const x = col.est?.[p]; if (x) e += x[0] + x[1];
    }
  }
  return { b, s, d: b - s, v: b + s, e };
}

// Tabel sel untuk tampilan: cells[colIdx][rowIdx], plus POC per kolom (baris dengan volume total terbesar).
export function gridFor(cols, ladder) {
  const { rows, step } = ladder;
  const cells = cols.map((c) => rows.map((r) => cellOf(c, r, step)));
  const poc = cells.map((cs) => { let bi = -1, bv = 0; cs.forEach((x, i) => { if (x.v > bv) { bv = x.v; bi = i; } }); return bi; });
  const max = cells.map((cs) => ({ d: Math.max(1, ...cs.map((x) => Math.abs(x.d))), v: Math.max(1, ...cs.map((x) => x.v)) }));
  return { cells, poc, max };
}

// Ringkasan seluruh kolom yang tampil: kekuatan beli vs jual, POC, dan value area (70% volume di sekitar POC).
export function summarize(cols, ladder) {
  const { rows, step } = ladder;
  const vol = rows.map(() => 0); let buy = 0, sell = 0;
  for (const c of cols) {
    buy += c.buy; sell += c.sell;
    rows.forEach((r, i) => { vol[i] += cellOf(c, r, step).v; });
  }
  const total = buy + sell;
  let pi = -1, pv = 0; vol.forEach((v, i) => { if (v > pv) { pv = v; pi = i; } });
  let vah = null, val = null;
  if (pi >= 0) {
    let lo = pi, hi = pi, acc = vol[pi];
    while (acc < total * 0.7 && (lo > 0 || hi < rows.length - 1)) {
      const up = hi < rows.length - 1 ? vol[hi + 1] : -1, dn = lo > 0 ? vol[lo - 1] : -1;
      if (up >= dn) { hi++; acc += vol[hi]; } else { lo--; acc += vol[lo]; }
    }
    vah = rows[lo]; val = rows[hi];                              // rows menurun: indeks kecil = harga tinggi
  }
  return { buy, sell, total, delta: buy - sell, buyPct: total ? (buy / total) * 100 : null, poc: pi >= 0 ? rows[pi] : null, pocVol: pv, vah, val, step };
}

// ---------- tampilan angka ----------
const nf = (n) => Math.abs(Math.round(n)).toLocaleString('id-ID');
export const fmtLot = (n) => nf(n);
export const fmtDelta = (n) => (n === 0 ? '0' : `${n < 0 ? '−' : '+'}${nf(n)}`);

// ---------- simpan/pulihkan ----------
export const packFp = (fp) => ({ day: fp.day, bins: fp.bins, oc: fp.oc, maxTn: fp.maxTn, gaps: fp.gaps, firstMin: fp.firstMin, lastSide: fp.lastSide, lastPrice: fp.lastPrice, at: Date.now() });
export function restoreFp(sym, e) {
  const f = newFp(sym);
  if (e && e.bins && typeof e.bins === 'object') Object.assign(f, { day: e.day || null, bins: e.bins, oc: e.oc || {}, maxTn: e.maxTn || 0, gaps: e.gaps || 0, firstMin: e.firstMin ?? null, lastSide: e.lastSide ?? null, lastPrice: e.lastPrice ?? null });
  return f;
}
export async function loadFpEntry(sym) {
  const { [STORE_KEY]: st } = await chrome.storage.local.get(STORE_KEY);
  return st?.[sym] || null;
}
export async function saveFpEntry(fp) {
  const { [STORE_KEY]: st = {} } = await chrome.storage.local.get(STORE_KEY);
  st[fp.sym] = packFp(fp);
  for (const k of Object.keys(st)) if (st[k].day && fp.day && st[k].day !== fp.day) delete st[k];
  const keys = Object.keys(st).sort((a, b) => (st[b].at || 0) - (st[a].at || 0));
  for (const k of keys.slice(STORE_KEEP)) delete st[k];
  await chrome.storage.local.set({ [STORE_KEY]: st });
}
