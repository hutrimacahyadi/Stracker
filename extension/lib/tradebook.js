// TradeBook Scanner: pantau dominasi pembeli untuk BANYAK saham sekaligus (tanpa buka satu-satu).
// Murni (tanpa I/O) supaya gampang dites; dipanggil dari lib/hot.js.
//
// SUMBER DATA — semua perhitungan bekerja di atas "bar" per menit: { time, o, c, buy, sell, buyLots, sellLots, real }
//  - real = true : dari running trade ASLI (lib/runtrade.js): sisi beli/jual tiap transaksi diketahui.
//  - real = false: PERKIRAAN dari candle 1 menit: seluruh nilai menit itu dianggap satu sisi, ditentukan arah candle
//    (close > open = beli/HAKA, close < open = jual/HAKI; candle datar dibandingkan dengan close sebelumnya).
// Menit yang tidak punya data asli (saham di luar ±15 teratas, menit sebelum scan pertama, atau menit yang terlewat/celah)
// otomatis memakai perkiraan candle. Tiap hasil membawa `src` ('tick' | 'mix' | 'est') supaya UI bisa menandainya.
import { tradingMinutes } from './market.js';
import { realBars } from './runtrade.js';

export const SLOTS = 6;   // jumlah slot yang ditampilkan

const valOf = (c) => (c.value > 0 ? c.value : c.close * c.volume);

// 'buy' | 'sell' | null (tidak ada transaksi / tidak bisa ditentukan)
export function candleSide(c, prevClose) {
  if (!(c.volume > 0)) return null;
  if (c.close > c.open) return 'buy';
  if (c.close < c.open) return 'sell';
  if (prevClose != null && c.close > prevClose) return 'buy';
  if (prevClose != null && c.close < prevClose) return 'sell';
  return null;
}

// Candle 1 menit hari ini (urut naik; time = detik "jam dinding WIB dibaca UTC") -> bar perkiraan.
export function barsFromCandles(rows) {
  const out = [];
  for (let i = 0; i < (rows?.length || 0); i++) {
    const c = rows[i];
    const side = candleSide(c, i ? rows[i - 1].close : null);
    const v = side ? valOf(c) : 0, lots = side ? c.volume / 100 : 0;
    out.push({
      time: c.time, o: c.open, c: c.close,
      buy: side === 'buy' ? v : 0, sell: side === 'sell' ? v : 0,
      buyLots: side === 'buy' ? lots : 0, sellLots: side === 'sell' ? lots : 0, real: false,
    });
  }
  return out;
}

// Bar asli menimpa bar perkiraan di menit yang sama; menit yang hanya ada di running trade ikut ditambahkan.
export function mergeBars(estBars, L, nowSec) {
  const real = realBars(L, nowSec);
  if (!real.size) return estBars;
  const map = new Map(estBars.map((b) => [b.time, b]));
  for (const [t, b] of real) map.set(t, b);
  return [...map.values()].sort((a, b) => a.time - b.time);
}

// Porsi nilai yang berasal dari data asli sejak `from`: 'tick' (>=95%), 'mix', atau 'est' (tidak ada).
function srcOf(bars, from) {
  let r = 0, t = 0;
  for (const b of bars) { if (b.time < from) continue; const v = b.buy + b.sell; t += v; if (b.real) r += v; }
  return t <= 0 || r <= 0 ? 'est' : r / t >= 0.95 ? 'tick' : 'mix';
}

// bars: urut naik. Sisi satu menit = sisi yang nilainya lebih besar (imbang = dilewati).
const netSide = (b) => (b.buy > b.sell ? 'buy' : b.sell > b.buy ? 'sell' : null);

// -> { slots: 'ssbbbb' (b=beli dominan, s=bukan, -=kosong), streak, sellStreak, buyPct, value, lastT, fase, src } | null
export function tradeBook(bars, cfg) {
  if (!bars?.length) return null;
  const size = Math.max(1, cfg.tbSlotMin) * 60;
  const thr = cfg.tbBuyPct;
  const last = bars[bars.length - 1];
  const buckets = new Map();   // bucket -> { buy, sell }
  for (const x of bars) {
    if (!(x.buy > 0 || x.sell > 0)) continue;
    const b = Math.floor(x.time / size) * size;
    const s = buckets.get(b) || { buy: 0, sell: 0 };
    s.buy += x.buy; s.sell += x.sell;
    buckets.set(b, s);
  }
  // slot terakhir = bucket bar terakhir; mundur, lewati bucket di luar jam perdagangan (istirahat siang / pra-pembukaan)
  const slots = [];
  for (let b = Math.floor(last.time / size) * size, guard = 0; slots.length < SLOTS && guard < 200; b -= size, guard++) {
    if (tradingMinutes(b, b + size) === 0) continue;
    const s = buckets.get(b), tot = s ? s.buy + s.sell : 0;
    const pct = tot > 0 ? (s.buy / tot) * 100 : null;
    slots.unshift({ b, buy: s?.buy || 0, sell: s?.sell || 0, pct, st: pct == null ? '-' : pct >= thr ? 'b' : 's' });
  }
  let streak = 0, buy = 0, sell = 0;
  for (let i = slots.length - 1; i >= 0 && slots[i].st === 'b'; i--) { streak++; buy += slots[i].buy; sell += slots[i].sell; }
  let sellStreak = 0;
  for (let i = slots.length - 1; i >= 0 && slots[i].st === 's'; i--) sellStreak++;
  const buyPct = buy + sell > 0 ? (buy / (buy + sell)) * 100 : null;
  const fase = streak >= cfg.tbMinStreak ? 'Akumulasi' : sellStreak >= cfg.tbMinStreak ? 'Distribusi' : 'Netral';
  return {
    slots: slots.map((s) => s.st).join(''), streak, sellStreak, buyPct, value: buy + sell, lastT: last.time, fase,
    src: srcOf(bars, slots.length ? slots[0].b : last.time),
  };
}

// Transaksi besar per menit (HAKA / HAKI besar) dalam tbBigMin menit terakhir: tiap sisi yang nilainya >= batas jadi satu baris.
// nowSec: detik "jam dinding WIB dibaca UTC" (= Date.now()/1000 + 7*3600).
export function bigTrades(bars, cfg, nowSec) {
  const from = nowSec - cfg.tbBigMin * 60, min = cfg.tbBigValue * 1e6, out = [];
  for (const b of bars) {
    if (b.time < from) continue;
    if (b.buy >= min) out.push({ t: b.time, side: 'haka', lots: Math.round(b.buyLots), value: b.buy, real: b.real });
    if (b.sell >= min) out.push({ t: b.time, side: 'haki', lots: Math.round(b.sellLots), value: b.sell, real: b.real });
  }
  return out;
}

// Arus HAKA/HAKI per saham dalam cfg.flowMin menit terakhir: total HAKA vs HAKI (Rp), net, dan "run" =
// deretan menit terakhir yang sisinya sama (menit tanpa transaksi / imbang dilewati).
// sig: 'in'  = HAKA beruntun + porsi HAKA dominan (akumulasi), 'out' = HAKI beruntun + porsi HAKI dominan (distribusi).
export function flowStats(bars, cfg, nowSec) {
  const from = nowSec - cfg.flowMin * 60;
  let haka = 0, haki = 0, nHaka = 0, nHaki = 0, first = null, lastC = null;
  const seq = [];
  for (const b of bars) {
    if (b.time < from) continue;
    first = first || b; lastC = b;
    haka += b.buy; haki += b.sell;
    const side = netSide(b);
    if (!side) continue;
    seq.push({ side, v: side === 'buy' ? b.buy : b.sell, lots: side === 'buy' ? b.buyLots : b.sellLots });
    if (side === 'buy') nHaka++; else nHaki++;
  }
  if (!seq.length) return null;
  const runSide = seq[seq.length - 1].side;
  let runLen = 0, runVal = 0, runLots = 0;
  for (let i = seq.length - 1; i >= 0 && seq[i].side === runSide; i--) { runLen++; runVal += seq[i].v; runLots += seq[i].lots; }
  const tot = haka + haki, pct = tot > 0 ? (haka / tot) * 100 : null;
  const chg = first.o > 0 ? ((lastC.c - first.o) / first.o) * 100 : null;
  const fase = pct == null ? 'Netral' : pct >= cfg.flowBuyPct ? 'Akumulasi' : pct <= 100 - cfg.flowBuyPct ? 'Distribusi' : 'Netral';
  const long = runLen >= cfg.flowMinRun && runVal >= cfg.flowMinValue * 1e6;
  const sig = long && runSide === 'buy' && fase === 'Akumulasi' ? 'in' : long && runSide === 'sell' && fase === 'Distribusi' ? 'out' : null;
  return {
    haka, haki, net: haka - haki, pct, nHaka, nHaki, runSide: runSide === 'buy' ? 'haka' : 'haki', runLen, runVal,
    runLots: Math.round(runLots), chg, fase, sig, win: cfg.flowMin, src: srcOf(bars, from),
  };
}

// Ringkas untuk disimpan di item hotLast. cfg.tb* diatur di Pengaturan Hot.
// rows: candle 1 menit hari ini; L: entri ledger running trade saham ini (opsional, dari lib/runtrade.js).
export function scanTradeBook(rows, cfg, now = Date.now(), L = null) {
  const nowSec = Math.floor(now / 1000) + 7 * 3600;
  const bars = mergeBars(barsFromCandles(rows), L, nowSec);
  const tb = tradeBook(bars, cfg);
  const fresh = tb && nowSec - tb.lastT <= 10 * 60;   // data basi (>10 menit) tidak dipakai
  const ok = !!(fresh && tb.streak >= cfg.tbMinStreak && tb.value >= cfg.tbMinValue * 1e6);
  return { tb: fresh ? { ...tb, ok } : null, big: fresh ? bigTrades(bars, cfg, nowSec) : [], flow: fresh ? flowStats(bars, cfg, nowSec) : null };
}
