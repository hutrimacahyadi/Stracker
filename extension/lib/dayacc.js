// Akumulasi Seharian: total beli vs jual sejak pembukaan. Terpisah dari TradeBook Scanner (slot beruntun) dan Peta Fase (15 menit).
// Yang disimpan hanya saham yang MASIH memenuhi syarat (chrome.storage.local, key dayAcc), direset tiap hari.
import { barsFromCandles, mergeBars } from './tradebook.js';

export const DAY_CFG = {
  buyPct: 60,        // porsi nilai beli seharian minimal (%)
  minValue: 1e9,     // total nilai beli + jual minimal (Rp)
  minMinutes: 30,    // minimal jumlah menit yang ada transaksinya
  minChg: -2,        // perubahan dari harga buka hari ini (%): tidak sedang jatuh
  maxChg: 5,         // dan belum lari terlalu jauh
  distBuyPct: 40,    // Distribusi: porsi beli maksimal (%)
  distMaxChg: 1,     // dan harga tidak sedang naik (% dari harga buka)
  maxRecheck: 30,    // maks. saham tersimpan (di luar daftar scan) yang dicek ulang per scan
};

export function dayStats(rows, L, now = Date.now()) {
  if (!rows?.length) return null;
  const bars = mergeBars(barsFromCandles(rows), L, Math.floor(now / 1000) + 7 * 3600);
  let buy = 0, sell = 0, real = 0, minutes = 0;
  for (const b of bars) {
    const v = b.buy + b.sell;
    if (!(v > 0)) continue;
    buy += b.buy; sell += b.sell; minutes++;
    if (b.real) real += v;
  }
  const value = buy + sell, open = rows[0].open, price = rows[rows.length - 1].close;
  if (!(value > 0) || !(open > 0)) return null;
  return {
    buy, sell, value, minutes, price, pct: (buy / value) * 100, chg: ((price - open) / open) * 100,
    src: real <= 0 ? 'est' : real / value >= 0.95 ? 'tick' : 'mix',
  };
}

export const passesDay = (s, c = DAY_CFG) =>
  s.pct >= c.buyPct && s.value >= c.minValue && s.minutes >= c.minMinutes && s.chg >= c.minChg && s.chg <= c.maxChg;

export const passesDist = (s, c = DAY_CFG) =>
  s.pct <= c.distBuyPct && s.value >= c.minValue && s.minutes >= c.minMinutes && s.chg <= c.distMaxChg;

export const daySide = (s) => (passesDay(s) ? 'acc' : passesDist(s) ? 'dist' : null);

// stats: Map kode -> hasil dayStats. Saham tanpa data (gagal dimuat) TIDAK dihapus.
export function updateDay(store, stats, day, now) {
  const syms = store?.day === day ? { ...store.syms } : {};
  for (const [code, s] of stats) {
    if (!s) continue;
    const side = daySide(s);
    if (!side) { delete syms[code]; continue; }
    const old = syms[code]?.side === side ? syms[code] : null;
    syms[code] = { ...s, side, since: old?.since ?? now, sincePrice: old?.sincePrice ?? s.price, at: now };
  }
  return { day, syms };
}

// Saham tersimpan yang belum dicek di scan ini; yang paling lama tidak dicek didahulukan.
export const dueRecheck = (store, day, done) => (store?.day !== day ? [] : Object.keys(store.syms)
  .filter((k) => !done.has(k)).sort((a, b) => store.syms[a].at - store.syms[b].at).slice(0, DAY_CFG.maxRecheck));
