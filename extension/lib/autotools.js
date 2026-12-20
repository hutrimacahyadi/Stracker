// Auto Tools chart: gap, pola candle, dan zona pola (segitiga/baji/channel) beserta targetnya.
// Murni hitungan lokal dari candle harian. Alat bantu baca chart, bukan prediksi atau rekomendasi.

const last = (a) => a[a.length - 1];
const GAP_LOOKBACK = 150;
const GAP_MIN_PCT = 1.0;     // gap minimal 1% dari harga penutupan sebelumnya
const GAP_MAX_SHOWN = 4;

const PATTERN_ID = {
  'Ascending Triangle': 'Segitiga naik', 'Descending Triangle': 'Segitiga turun', 'Symmetrical Triangle': 'Segitiga simetris',
  'Rising Wedge': 'Baji naik', 'Falling Wedge': 'Baji turun', 'Range Sideways': 'Range sideways',
  'Channel Naik': 'Channel naik', 'Channel Turun': 'Channel turun',
};

// Gap yang belum tertutup penuh. Gap naik = low hari ini > high kemarin; gap turun kebalikannya.
export function detectGaps(c, price) {
  const out = [];
  const n = c.length;
  for (let i = Math.max(1, n - GAP_LOOKBACK); i < n; i++) {
    const p = c[i - 1], x = c[i];
    let dir = null, top, bottom;
    if (x.low > p.high && ((x.low - p.high) / p.close) * 100 >= GAP_MIN_PCT) { dir = 'up'; bottom = p.high; top = x.low; }
    else if (x.high < p.low && ((p.low - x.high) / p.close) * 100 >= GAP_MIN_PCT) { dir = 'down'; top = p.low; bottom = x.high; }
    if (!dir) continue;
    // sisa gap setelah harga menutup sebagian
    let t = top, b = bottom, filled = false;
    for (let j = i + 1; j < n; j++) {
      if (dir === 'up') { if (c[j].low <= bottom) { filled = true; break; } t = Math.min(t, c[j].low); }
      else { if (c[j].high >= top) { filled = true; break; } b = Math.max(b, c[j].high); }
    }
    if (filled || t - b <= 0) continue;
    out.push({ dir, time: x.time, top: t, bottom: b, fullTop: top, fullBottom: bottom, pctFilled: Math.round((1 - (t - b) / (top - bottom)) * 100) });
  }
  // yang terdekat dengan harga dulu, lalu urut waktu
  return out.sort((a, b) => Math.abs((a.top + a.bottom) / 2 - price) - Math.abs((b.top + b.bottom) / 2 - price)).slice(0, GAP_MAX_SHOWN)
    .sort((a, b) => (a.time < b.time ? -1 : 1));
}

// Pola candle sederhana pada ±40 bar terakhir (konteks tren dari 5 bar sebelumnya).
export function detectCandles(c) {
  const out = [];
  const n = c.length;
  for (let i = Math.max(6, n - 40); i < n; i++) {
    const x = c[i], p = c[i - 1];
    const range = x.high - x.low; if (range <= 0 || range / x.close < 0.008) continue;
    const body = Math.abs(x.close - x.open), upSh = x.high - Math.max(x.open, x.close), loSh = Math.min(x.open, x.close) - x.low;
    const down = x.close < c[i - 5].close, up = x.close > c[i - 5].close;
    const pBody = Math.abs(p.close - p.open);
    let m = null;
    if (down && loSh >= 2 * Math.max(body, range * 0.05) && upSh <= range * 0.15) m = { text: 'Hammer', bull: true };
    else if (up && upSh >= 2 * Math.max(body, range * 0.05) && loSh <= range * 0.15) m = { text: 'Shooting star', bull: false };
    else if (p.close < p.open && x.close > x.open && x.close >= p.open && x.open <= p.close && body > pBody) m = { text: 'Engulfing ↑', bull: true };
    else if (p.close > p.open && x.close < x.open && x.close <= p.open && x.open >= p.close && body > pBody) m = { text: 'Engulfing ↓', bull: false };
    if (m) out.push({ time: x.time, bull: m.bull, text: m.text });
  }
  return out.slice(-8);
}

// Zona pola dari pasangan trendline + target dari support/resistance terdekat.
export function patternZone(c, patterns, upper, lower, levels, price) {
  const n = c.length, end = n - 1;
  const pat = patterns.find((p) => PATTERN_ID[p.name]);
  if (pat && upper && lower) {
    const idx = (t) => c.findIndex((x) => x.time === t);
    const iu = idx(upper.p1.time), il = idx(lower.p1.time);
    if (iu >= 0 && il >= 0 && end > Math.max(iu, il)) {
      const i0 = Math.max(iu, il);
      const at = (ln, i1) => (i) => ln.p1.value + ((ln.p2.value - ln.p1.value) * (i - i1)) / Math.max(1, end - i1);
      const fu = at(upper, iu), fl = at(lower, il);
      const uNow = fu(end), lNow = fl(end);
      let status = 'menunggu tembus';
      if (price > uNow * 1.005) status = 'sudah tembus naik';
      else if (price < lNow * 0.995) status = 'sudah tembus turun';
      const bias = status === 'sudah tembus naik' ? 'bull' : status === 'sudah tembus turun' ? 'bear' : pat.bias;
      const targets = bias === 'bear'
        ? levels.supports.filter((l) => l.price < price).slice(0, 2).map((l, k) => ({ price: l.price, text: `${k ? 'Lalu ke' : 'Bisa turun ke'} ${Math.round(l.price).toLocaleString('id-ID')}` }))
        : bias === 'bull'
          ? levels.resistances.filter((l) => l.price > price).slice(0, 2).map((l, k) => ({ price: l.price, text: `${k ? 'Lalu ke' : 'Bisa naik ke'} ${Math.round(l.price).toLocaleString('id-ID')}` }))
          : [];
      return {
        name: pat.name, label: PATTERN_ID[pat.name], status, bias,
        t0: c[i0].time, t1: c[end].time,
        upper: [fu(i0), uNow], lower: [fl(i0), lNow], targets,
      };
    }
  }
  // Double top/bottom: garis neckline saja
  const dbl = patterns.find((p) => (p.name === 'Double Top' || p.name === 'Double Bottom') && p.level);
  if (dbl) return { name: dbl.name, label: dbl.name === 'Double Top' ? 'Double top' : 'Double bottom', status: 'neckline', bias: dbl.bias, neck: dbl.level, t1: c[end].time, targets: [] };
  return null;
}
