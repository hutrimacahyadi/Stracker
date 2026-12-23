// Tren harian ringkas dari candle harian (hasil normalizeCandles). Murni, tanpa I/O dan tanpa dependensi,
// jadi aman diimpor service worker (lib/analysis.js dan lib/chart.js butuh `window`, jadi tidak dipakai di sini).
// Ini versi singkat dari skor tren di analysis.js: hanya posisi harga terhadap MA20/MA50 dan kemiringan MA20.

const avg = (c, n, end) => { let s = 0; for (let i = end - n; i < end; i++) s += c[i].close; return s / n; };

// -> { bias: 'bull' | 'bear' | 'side', ma20, ma50, score } atau null kalau data kurang dari 55 hari bursa
export function dailyTrend(c) {
  if (!c || c.length < 55) return null;
  const n = c.length, price = c[n - 1].close;
  const m20 = avg(c, 20, n), m50 = avg(c, 50, n), m20p = avg(c, 20, n - 5);
  let s = 0;
  s += price > m20 ? 1 : -1;
  s += price > m50 ? 1 : -1;
  s += m20 > m50 ? 1 : -1;
  const slope = m20p > 0 ? (m20 / m20p - 1) * 100 : 0;      // kemiringan MA20 dalam 5 hari, %
  if (Math.abs(slope) >= 0.2) s += slope > 0 ? 1 : -1;
  const bias = s >= 3 ? 'bull' : s <= -3 ? 'bear' : 'side';
  return { bias, ma20: Math.round(m20), ma50: Math.round(m50), score: s };
}
