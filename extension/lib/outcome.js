// Evaluasi hasil alert: catat harga saat alert, lalu ukur pergerakan +5/+15/+30 menit perdagangan sesudahnya.
// Bagian murni (tanpa I/O) dipisah dari penyimpanan supaya gampang dites.
import { tradingMinutes } from './market.js';

export const HORIZONS = [5, 15, 30];
export const OUT_MAX = 400;          // maks. catatan tersimpan
const GIVE_UP = 45;                  // menit perdagangan; lewat ini tanpa cukup data -> selesai
// arah yang dinilai: +1 = alert bullish, -1 = bearish, 0 = netral (hanya dicatat naik/turunnya)
export const DIR = { jump: 1, hot: 1, vol: 1, whaleIn: 1, dump: -1, whaleDist: -1, surge: 0, swap: 0, supBounce: 1, supNear: 1, supBreak: -1, flowIn: 1, flowOut: -1 };

const wibSec = (ms) => Math.floor(ms / 1000) + 7 * 3600;
const wibDay = (ms) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);

export function newOutcome(a, extra = {}) {
  return {
    id: a.id, t: a.t, symbol: a.symbol, type: a.type, p0: a.price, dir: DIR[a.type] ?? 0, day: wibDay(a.t),
    cp: { 5: null, 15: null, 30: null }, mfe: 0, mae: 0, last: 0, pend: true, ...extra,
  };
}

// Satu langkah pengamatan harga. Mengubah & mengembalikan o.
export function stepOutcome(o, price, now) {
  if (!o.pend) return o;
  const sameDay = wibDay(now) === o.day;
  const age = sameDay ? tradingMinutes(wibSec(o.t), wibSec(now)) : Infinity;
  if (price > 0 && o.p0 > 0 && sameDay) {
    const pct = (price / o.p0 - 1) * 100;
    o.last = pct;
    o.mfe = Math.max(o.mfe, pct); o.mae = Math.min(o.mae, pct);
    for (const h of HORIZONS) if (o.cp[h] == null && age >= h) o.cp[h] = Math.round(pct * 100) / 100;
  }
  if (o.cp[30] != null || age > GIVE_UP || !sameDay) o.pend = false;
  return o;
}

// Statistik per tipe untuk satu horizon. feePct = ambang menang/kalah (biaya beli+jual).
export function outcomeStats(list, { horizon = 15, filtered = false, feePct = 0.4 } = {}) {
  const by = {};
  for (const o of list) {
    if (!!o.filtered !== filtered) continue;
    const v = o.cp[horizon]; if (v == null) continue;
    const s = (by[o.type] ||= { type: o.type, dir: o.dir, n: 0, win: 0, loss: 0, flat: 0, sum: 0, mfe: 0, mae: 0, up: 0, down: 0 });
    s.n++; s.mfe += o.dir < 0 ? -o.mae : o.mfe; s.mae += o.dir < 0 ? -o.mfe : o.mae;
    if (o.dir === 0) { if (v >= feePct) s.up++; else if (v <= -feePct) s.down++; s.sum += v; continue; }
    const m = v * o.dir; s.sum += m;
    if (m >= feePct) s.win++; else if (m <= -feePct) s.loss++; else s.flat++;
  }
  return Object.values(by).map((s) => ({ ...s, avg: s.sum / s.n, avgMfe: s.mfe / s.n, avgMae: s.mae / s.n, hit: s.dir === 0 ? null : s.win / s.n }));
}

// ---- penyimpanan (chrome.storage.local.hotOutcomes) ----
export async function loadOutcomes() { return (await chrome.storage.local.get('hotOutcomes')).hotOutcomes || []; }
export async function saveOutcomes(list) {
  const done = list.filter((o) => !o.pend), pend = list.filter((o) => o.pend);
  const keep = [...pend, ...done.sort((a, b) => b.t - a.t).slice(0, Math.max(0, OUT_MAX - pend.length))].sort((a, b) => b.t - a.t);
  await chrome.storage.local.set({ hotOutcomes: keep });
}
