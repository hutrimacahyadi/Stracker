// Pola musiman: return bulanan (%) dari candle harian, per tahun, plus rata-rata & win-rate per bulan.
// Return sebuah bulan = penutupan akhir bulan ÷ penutupan akhir bulan sebelumnya − 1.
// Bulan pertama di data dibandingkan dengan harga buka pertamanya. Bulan berjalan ikut dihitung (belum final).

export const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

// -> { years: [2020..], grid[bulan 0-11][i tahun] = % | null, avg[], win[] (0-100|null), yearAvg[], avgAll, partial: 'YYYY-MM' }
export function monthlyReturns(candles, { maxYears = 7 } = {}) {
  if (!candles?.length) return null;
  const last = new Map(), first = new Map();
  for (const c of candles) {
    const k = c.time.slice(0, 7);
    last.set(k, c.close);
    if (!first.has(k)) first.set(k, c.open > 0 ? c.open : c.close);
  }
  const keys = [...last.keys()].sort();
  const ret = new Map();
  keys.forEach((k, i) => {
    const base = i ? last.get(keys[i - 1]) : first.get(k);
    if (base > 0) ret.set(k, (last.get(k) / base - 1) * 100);
  });
  let years = [...new Set(keys.map((k) => +k.slice(0, 4)))].sort((a, b) => a - b);
  years = years.slice(-maxYears);
  const grid = BULAN.map((_, m) => years.map((y) => ret.get(`${y}-${String(m + 1).padStart(2, '0')}`) ?? null));
  const avg = grid.map((row) => mean(row.filter((v) => v !== null)));
  const win = grid.map((row) => { const v = row.filter((x) => x !== null); return v.length ? (v.filter((x) => x > 0).length / v.length) * 100 : null; });
  const yearAvg = years.map((_, j) => mean(grid.map((row) => row[j]).filter((v) => v !== null)));
  return { years, grid, avg, win, yearAvg, avgAll: mean(avg.filter((v) => v !== null)), partial: keys.at(-1) };
}

// kelas warna sel: kuat (≥ +5), positif, negatif, lemah (≤ −5), nol, kosong
export function seasonClass(v) {
  if (v === null || v === undefined) return 's-na';
  const r = Math.round(v * 10) / 10;
  if (r === 0) return 's-zero';
  return r >= 5 ? 's-kuat' : r > 0 ? 's-pos' : r > -5 ? 's-neg' : 's-lemah';
}
