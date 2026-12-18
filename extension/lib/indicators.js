// Ringkasan teknikal: MA, MACD, CCI, RSI, StochRSI, Fisher, tren volume. Murni hitungan lokal dari candle harian.
const sma = (a, n, end = a.length) => { let s = 0; for (let i = end - n; i < end; i++) s += a[i]; return s / n; };

function emaSeries(a, n) {
  const k = 2 / (n + 1), out = [];
  let e = null;
  for (let i = 0; i < a.length; i++) {
    if (i < n - 1) { out.push(null); continue; }
    e = e === null ? sma(a, n, i + 1) : a[i] * k + e * (1 - k);
    out.push(e);
  }
  return out;
}

// RSI Wilder -> larik sepanjang input (null di awal)
export function rsiSeries(close, n = 14) {
  const out = Array(close.length).fill(null);
  if (close.length <= n) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = close[i] - close[i - 1]; if (d >= 0) g += d; else l -= d; }
  g /= n; l /= n;
  out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < close.length; i++) {
    const d = close[i] - close[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
}

export function macd(close, fast = 12, slow = 26, sig = 9) {
  const ef = emaSeries(close, fast), es = emaSeries(close, slow);
  const line = close.map((_, i) => (ef[i] !== null && es[i] !== null ? ef[i] - es[i] : null));
  const first = line.findIndex((v) => v !== null);
  if (first < 0) return null;
  const sigS = emaSeries(line.slice(first), sig);
  const m = line.at(-1), s = sigS.at(-1);
  return m === null || s === null ? null : { macd: m, signal: s };
}

export function cci(c, n = 20) {
  if (c.length < n) return null;
  const tp = c.map((x) => (x.high + x.low + x.close) / 3);
  const w = tp.slice(-n), m = w.reduce((a, b) => a + b, 0) / n;
  const md = w.reduce((a, b) => a + Math.abs(b - m), 0) / n;
  return md === 0 ? 0 : (tp.at(-1) - m) / (0.015 * md);
}

// StochRSI %K (14,14,3) dalam skala 0-100
export function stochRsi(close, n = 14, k = 3) {
  const r = rsiSeries(close, n).filter((v) => v !== null);
  if (r.length < n + k) return null;
  const raw = [];
  for (let i = n - 1; i < r.length; i++) {
    const w = r.slice(i - n + 1, i + 1), lo = Math.min(...w), hi = Math.max(...w);
    raw.push(hi === lo ? 0 : ((r[i] - lo) / (hi - lo)) * 100);
  }
  return raw.slice(-k).reduce((a, b) => a + b, 0) / k;
}

// Fisher Transform (Ehlers), periode 9
export function fisher(c, n = 9) {
  if (c.length < n + 5) return null;
  let v = 0, f = 0;
  for (let i = n - 1; i < c.length; i++) {
    const w = c.slice(i - n + 1, i + 1), hi = Math.max(...w.map((x) => x.high)), lo = Math.min(...w.map((x) => x.low));
    const mid = (c[i].high + c[i].low) / 2;
    const x = hi === lo ? 0 : (mid - lo) / (hi - lo) - 0.5;
    v = Math.max(-0.999, Math.min(0.999, 0.66 * x + 0.67 * v));
    f = 0.5 * Math.log((1 + v) / (1 - v)) + 0.5 * f;
  }
  return f;
}

// volume rata-rata 20 hari terakhir dibanding 20 hari sebelumnya (%)
export function volumeTrend(c) {
  if (c.length < 40 || !c.slice(-40).some((x) => x.volume > 0)) return null;
  const a = c.slice(-20).reduce((s, x) => s + x.volume, 0) / 20, b = c.slice(-40, -20).reduce((s, x) => s + x.volume, 0) / 20;
  return b > 0 ? (a / b - 1) * 100 : null;
}

// -> baris tampilan: { label, value, text, cls, sub } (cls: pos | neg | warnc | muted)
export function techSummary(c) {
  if (!c || c.length < 30) return null;
  const close = c.map((x) => x.close), price = close.at(-1), rows = [];
  for (const n of [20, 50, 200]) {
    if (c.length < n) { rows.push({ label: `MA ${n}`, value: null, grp: 'Tren', text: 'Data kurang', cls: 'muted', novote: true }); continue; }
    const v = sma(close, n);
    rows.push({ label: `MA ${n}`, value: v, delta: (price / v - 1) * 100, grp: 'Tren', tip: `Harga ${price >= v ? 'di atas' : 'di bawah'} MA ${n} sebesar ${Math.abs((price / v - 1) * 100).toFixed(1)}%`, text: price >= v ? 'Bullish' : 'Bearish', cls: price >= v ? 'pos' : 'neg' });
  }
  const m = macd(close);
  if (m) {
    rows.push({ label: 'MACD (12,26,9)', value: m.macd, grp: 'Momentum', tip: `Histogram ${(m.macd - m.signal).toFixed(1)} (MACD − garis sinyal)`, text: m.macd >= m.signal ? 'Bullish' : 'Bearish', cls: m.macd >= m.signal ? 'pos' : 'neg' });
    rows.push({ label: 'Garis sinyal', value: m.signal, text: m.macd >= m.signal ? 'Di atas ↑' : 'Di bawah ↓', cls: m.macd >= m.signal ? 'pos' : 'neg', sub: true, novote: true, grp: 'Momentum' });
  }
  const ext = (v, hi, lo) => (v >= hi ? ['Jenuh beli', 'warnc'] : v <= lo ? ['Jenuh jual', 'warnc'] : ['Netral', 'muted']);
  const cc = cci(c); if (cc !== null) { const [t, k] = ext(cc, 100, -100); rows.push({ label: 'CCI (20)', value: cc, text: t, cls: k, sub: true, grp: 'Momentum' }); }
  const rs = rsiSeries(close).at(-1); if (rs !== null) { const [t, k] = ext(rs, 70, 30); rows.push({ label: 'RSI (14)', value: rs, text: t, cls: k, sub: true, grp: 'Momentum' }); }
  const sr = stochRsi(close); if (sr !== null) { const [t, k] = ext(sr, 80, 20); rows.push({ label: 'StochRSI', value: sr, text: t, cls: k, sub: true, grp: 'Momentum' }); }
  const fi = fisher(c); if (fi !== null) { const [t, k] = ext(fi, 2, -2); rows.push({ label: 'Fisher (9)', value: fi, text: t, cls: k, sub: true, dec: 2, grp: 'Momentum' }); }
  const vt = volumeTrend(c);
  if (vt !== null) rows.push({ label: 'Tren volume', value: null, delta: vt, grp: 'Lainnya', text: vt >= 15 ? 'Meningkat' : vt <= -15 ? 'Menurun' : 'Stabil', cls: vt >= 15 ? 'pos' : vt <= -15 ? 'warnc' : 'muted', tip: `Volume rata-rata 20 hari ${vt >= 0 ? '+' : ''}${vt.toFixed(0)}% dibanding 20 hari sebelumnya` });
  rows.push({ label: 'Sampel data', value: null, text: `${c.length} hari`, cls: '', grp: 'Lainnya', meta: true });
  return rows;
}
