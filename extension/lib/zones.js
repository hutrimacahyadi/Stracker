// Zona pushback (area ambil untung) dan zona pullback (area beli) dari confluence beberapa level:
// support/resistance, Fibonacci retracement/extension, volume profile (POC & area padat), gap, MA, trendline,
// swing terakhir, angka bulat. Level yang saling berdekatan digabung jadi satu zona; makin banyak jenis level yang
// menumpuk, makin kuat zonanya. Murni hitungan lokal dari candle harian (tanpa I/O dan tanpa window), gampang dites.
// Ini alat bantu baca chart, bukan prediksi: zona bisa jebol kapan saja.

import { getFraksi } from './calc.js';

const FIB_LOOKBACK = 200;      // bar terakhir untuk mencari leg Fibonacci
const VP_LOOKBACK = 160;       // bar terakhir untuk volume profile
const VP_BINS = 48;
const MAIN_LEG_MIN = 0.15;     // leg utama minimal 15% dari puncaknya
const SUB_LEG_MIN = 0.08;      // leg lanjutan minimal 8%
const NEAR_MAX = 0.30;         // zona lebih jauh dari 30% dari harga tidak ditampilkan
const MIN_SCORE = 2.0;         // di bawah ini zona dianggap terlalu lemah
const MAX_ZONES = 3;

const tick = (p) => { const f = getFraksi(p); return Math.max(f, Math.round(p / f) * f); };
const fmtP = (n) => Math.round(n).toLocaleString('id-ID');
const fmtRatio = (r) => `${String(+(r * 100).toFixed(1)).replace('.', ',')}%`;

const FIB_W = { 0.382: 1.0, 0.5: 1.2, 0.618: 1.6, 0.786: 0.8 };

/* ---------- pengumpul level ---------- */
// item = { lo, hi, w, kind, text }  (lo = hi untuk level berupa garis)
const line = (p, w, kind, text) => ({ lo: p, hi: p, w, kind, text });

function fibLegs(c, price) {
  const n = c.length, from = Math.max(0, n - FIB_LOOKBACK);
  let hi = -Infinity, hiI = -1, lo = Infinity, loI = -1;
  for (let i = from; i < n; i++) {
    if (c[i].high > hi) { hi = c[i].high; hiI = i; }
    if (c[i].low < lo) { lo = c[i].low; loI = i; }
  }
  const legs = [];
  if (hiI < 0 || loI < 0 || hiI === loI) return legs;
  const downMain = loI > hiI;
  if ((hi - lo) / hi >= MAIN_LEG_MIN) legs.push(downMain ? { from: hi, to: lo, dir: 'down', w: 1 } : { from: lo, to: hi, dir: 'up', w: 1 });
  const later = Math.max(hiI, loI);
  if (later < n - 2) {
    if (downMain) {                                              // setelah low: leg naik sampai high terbaru
      let h2 = -Infinity;
      for (let i = loI + 1; i < n; i++) if (c[i].high > h2) h2 = c[i].high;
      if ((h2 - lo) / lo >= SUB_LEG_MIN) legs.push({ from: lo, to: h2, dir: 'up', w: 0.9 });
    } else {                                                     // setelah high: leg turun sampai low terbaru
      let l2 = Infinity;
      for (let i = hiI + 1; i < n; i++) if (c[i].low < l2) l2 = c[i].low;
      if ((hi - l2) / hi >= SUB_LEG_MIN) legs.push({ from: hi, to: l2, dir: 'down', w: 0.9 });
    }
  }
  return legs;
}

function fibItems(legs, price) {
  const out = [];
  for (const g of legs) {
    const span = g.to - g.from;                                  // bertanda: naik > 0, turun < 0
    for (const [r, w] of Object.entries(FIB_W)) {
      out.push(line(g.to - span * Number(r), w * g.w, 'fib', `Fib ${fmtRatio(Number(r))}`));
    }
  }
  // harga di dekat/atas puncak leg naik: belum ada retracement di atas harga, pakai proyeksi extension
  const up = legs.filter((g) => g.dir === 'up').pop();
  if (up && price >= up.to * 0.97) {
    const span = up.to - up.from;
    out.push(line(up.from + span * 1.272, 1.0 * up.w, 'fib', 'Fib ext 127,2%'));
    out.push(line(up.from + span * 1.618, 1.0 * up.w, 'fib', 'Fib ext 161,8%'));
  }
  return out;
}

function volumeProfile(c) {
  const win = c.slice(-VP_LOOKBACK).filter((x) => x.volume > 0 && x.high >= x.low);
  if (win.length < 30) return { items: [], poc: null };
  const lo = Math.min(...win.map((x) => x.low)), hi = Math.max(...win.map((x) => x.high));
  if (!(hi > lo)) return { items: [], poc: null };
  const bh = (hi - lo) / VP_BINS;
  const vol = new Array(VP_BINS).fill(0);
  for (const x of win) {
    const a = Math.min(VP_BINS - 1, Math.floor((x.low - lo) / bh)), b = Math.min(VP_BINS - 1, Math.floor((x.high - lo) / bh));
    const share = x.volume / (b - a + 1);
    for (let i = a; i <= b; i++) vol[i] += share;
  }
  const s = vol.map((v, i) => (((vol[i - 1] ?? v) + 2 * v + (vol[i + 1] ?? v)) / 4));
  const max = Math.max(...s);
  const center = (i) => lo + bh * (i + 0.5);
  const pocI = s.indexOf(max);
  const items = [{ lo: center(pocI) - bh / 2, hi: center(pocI) + bh / 2, w: 2.0, kind: 'vp', text: 'POC volume' }];
  for (let i = 1; i < VP_BINS - 1; i++) {
    if (i === pocI || s[i] < s[i - 1] || s[i] < s[i + 1] || s[i] < 0.55 * max) continue;
    items.push({ lo: center(i) - bh / 2, hi: center(i) + bh / 2, w: 0.8 + 0.8 * (s[i] / max), kind: 'vp', text: 'Volume padat' });
  }
  return { items, poc: Math.round(center(pocI)) };
}

function roundItems(price) {
  const step = price < 500 ? 50 : price < 1000 ? 100 : price < 5000 ? 500 : 1000;
  const out = [];
  for (let p = Math.ceil(price * 0.85 / step) * step; p <= price * 1.15; p += step) out.push(line(p, 0.5, 'round', 'Angka bulat'));
  return out;
}

/* ---------- gabung jadi zona ---------- */
function cluster(items, price, atr) {
  const tol = Math.max(price * 0.012, atr * 0.6);
  const sorted = [...items].sort((a, b) => (a.lo + a.hi) - (b.lo + b.hi));
  const groups = [];
  for (const it of sorted) {
    const mid = (it.lo + it.hi) / 2;
    const g = groups[groups.length - 1];
    if (g && mid - g.mean <= tol && mid - g.minMid <= tol * 2) {
      g.items.push(it); g.wsum += it.w; g.msum += mid * it.w; g.mean = g.msum / g.wsum;
    } else groups.push({ items: [it], wsum: it.w, msum: mid * it.w, mean: mid, minMid: mid });
  }
  const minW = Math.max(atr * 0.4, price * 0.006);
  return groups.map((g) => {
    let lo = Math.min(...g.items.map((i) => i.lo)), hi = Math.max(...g.items.map((i) => i.hi));
    lo = Math.max(lo, g.mean - atr * 2.5); hi = Math.min(hi, g.mean + atr * 2.5);
    if (hi - lo < minW) { lo = g.mean - minW / 2; hi = g.mean + minW / 2; }
    const kinds = new Set(g.items.map((i) => i.kind));
    const score = g.wsum + 0.6 * (kinds.size - 1);
    // alasan: satu per teks, urut bobot
    const byText = new Map();
    for (const i of g.items) byText.set(i.text, (byText.get(i.text) || 0) + i.w);
    const reasons = [...byText.entries()].sort((a, b) => b[1] - a[1]).map(([text]) => text);
    return { lo: tick(lo), hi: Math.max(tick(hi), tick(lo) + getFraksi(lo)), mean: g.mean, score, kinds: [...kinds], reasons };
  });
}

const starsOf = (s) => (s < 2.0 ? 1 : s < 3.2 ? 2 : s < 4.6 ? 3 : s < 6.2 ? 4 : 5);
const labelOf = (st) => (st >= 4 ? 'Kuat' : st === 3 ? 'Sedang' : 'Lemah');

/* ---------- utama ---------- */
// ctx: { c, price, atr, levels:{supports,resistances}, lines:{upper,lower}, ma:{ma20,ma50,ma200}, gaps, pivH, pivL, bias }
export function buildZones(ctx) {
  const { c, price, atr, levels, lines, ma, gaps = [], pivH = [], pivL = [], bias } = ctx;
  if (!c?.length || !(price > 0) || !(atr > 0)) return null;
  const items = [];

  // support & resistance hasil clustering swing
  for (const l of [...(levels?.supports || []), ...(levels?.resistances || [])]) {
    const w = l.note ? 1.0 : Math.min(3.5, 0.9 + l.touches * 0.8);
    items.push(line(l.price, w, 'sr', l.note || `S/R ${l.touches}x`));
  }
  // swing terdekat di atas dan di bawah harga
  const recentH = pivH.filter((p) => p.price > price).slice(-1)[0];
  const recentL = pivL.filter((p) => p.price < price).slice(-1)[0];
  if (recentH) items.push(line(recentH.price, 0.8, 'swing', 'Swing high'));
  if (recentL) items.push(line(recentL.price, 0.8, 'swing', 'Swing low'));

  const legs = fibLegs(c, price);
  items.push(...fibItems(legs, price));

  const vp = volumeProfile(c);
  items.push(...vp.items);

  for (const g of gaps) {
    if (g.dir === 'down' && g.bottom > price) items.push({ lo: g.bottom, hi: g.top, w: 1.8, kind: 'gap', text: 'Gap turun' });
    else if (g.dir === 'up' && g.top < price) items.push({ lo: g.bottom, hi: g.top, w: 1.8, kind: 'gap', text: 'Gap naik' });
  }
  const maW = { ma20: 1.0, ma50: 1.3, ma200: 1.5 };
  for (const [k, v] of Object.entries(ma || {})) if (v > 0 && Math.abs(v / price - 1) <= 0.15) items.push(line(v, maW[k] || 1, 'ma', k.toUpperCase().replace('MA', 'MA')));
  if (lines?.upper) items.push(line(lines.upper.valueNow, 1.5, 'tl', 'Trendline atas'));
  if (lines?.lower) items.push(line(lines.lower.valueNow, 1.5, 'tl', 'Trendline bawah'));
  items.push(...roundItems(price));

  const valid = items.filter((i) => i.lo > 0 && i.hi > 0 && Math.abs((i.lo + i.hi) / 2 / price - 1) <= NEAR_MAX);
  let zones = cluster(valid, price, atr)
    .filter((z) => !(z.kinds.length === 1 && z.kinds[0] === 'round'))
    .map((z) => {
      const mid = (z.lo + z.hi) / 2, stars = starsOf(z.score);
      return { lo: z.lo, hi: z.hi, mid, score: z.score, stars, strength: labelOf(stars), reasons: z.reasons.slice(0, 4), kinds: z.kinds,
        inside: price >= z.lo && price <= z.hi, dist: ((mid - price) / price) * 100 };
    });

  const strong = (z) => z.score >= MIN_SCORE;
  const pick = (arr) => {
    const good = arr.filter(strong).slice(0, MAX_ZONES);
    return good.length ? good : arr.sort((a, b) => b.score - a.score).slice(0, 1);
  };
  const above = zones.filter((z) => z.mid >= price).sort((a, b) => a.mid - b.mid);
  const below = zones.filter((z) => z.mid < price).sort((a, b) => b.mid - a.mid);

  const tp = pick(above).map((z, i) => ({ ...z, id: `TP${i + 1}`, side: 'tp' }));
  const buy = pick(below).map((z, i) => ({ ...z, id: `B${i + 1}`, side: 'buy' }));

  // zona beli: stop di bawah dasar zona, R:R ke zona TP pertama
  const tp1 = tp[0];
  for (const z of buy) {
    z.stop = tick(Math.max(1, z.lo - atr * 0.5));
    z.riskPct = ((z.mid - z.stop) / z.mid) * 100;
    z.rr = tp1 && tp1.lo > z.mid && z.mid > z.stop ? (tp1.lo - z.mid) / (z.mid - z.stop) : null;
    z.counter = bias === 'bear';
  }
  // zona utama: TP = yang terdekat dengan kekuatan >= 3 bintang; beli = skor tertinggi dikurangi penalti jarak
  const mainTp = tp.find((z) => z.stars >= 3) || tp[0];
  if (mainTp) mainTp.main = true;
  if (buy.length) {
    let best = buy[0], bs = -Infinity;
    for (const z of buy) { const s = z.score + z.dist * 0.12; if (s > bs) { bs = s; best = z; } }   // dist negatif untuk zona di bawah
    best.main = true;
  }

  return { tp, buy, poc: vp.poc, summary: summarize({ tp, buy, price, bias }) };
}

function summarize({ tp, buy, price, bias }) {
  const rng = (z) => `${fmtP(z.lo)}–${fmtP(z.hi)}`;
  const inTp = tp.find((z) => z.inside), inBuy = buy.find((z) => z.inside);
  const nextTp = tp.find((z) => !z.inside);
  const mainBuy = buy.find((z) => z.main) || buy[0];
  let state = 'mid', head;
  if (inTp) {
    state = 'in-tp';
    head = `Harga ada di zona pushback ${rng(inTp)} (${inTp.strength.toLowerCase()}). Rawan tertahan atau koreksi: kalau sudah untung, amankan sebagian di sini${nextTp ? `, sisanya ke ${rng(nextTp)} bila tembus` : ''}.`;
  } else if (inBuy) {
    state = 'in-buy';
    head = `Harga sedang di zona pullback ${rng(inBuy)} (${inBuy.strength.toLowerCase()}). Area pantulan potensial; tunggu candle konfirmasi sebelum masuk.`;
  } else if (tp[0]) {
    const z = tp.find((x) => x.main) || tp[0];
    const far = z.dist > 15 || z.stars <= 1;
    state = z.dist <= 4 ? 'near-tp' : 'mid';
    head = far
      ? `Belum ada resistance kuat dekat harga. Zona pushback terdekat ${rng(z)} (${z.dist.toFixed(1)}% di atas, ${z.strength.toLowerCase()}): jangan jadi satu-satunya target, pakai trailing stop.`
      : `Pushback terdekat ${rng(z)} (${z.dist.toFixed(1)}% di atas, ${z.strength.toLowerCase()}). Siapkan jual bertahap di zona ini.`;
  } else {
    head = 'Tidak ada zona pushback yang jelas di atas harga (mendekati level tertinggi). Pakai trailing stop, jangan kejar.';
  }
  let buyLine;
  if (mainBuy && !mainBuy.inside) {
    buyLine = `Untuk entry baru tunggu pullback ke ${rng(mainBuy)} (${Math.abs(mainBuy.dist).toFixed(1)}% di bawah), stop di bawah ${fmtP(mainBuy.stop)}${mainBuy.rr ? `, R:R ke ${tp[0].id} ≈ 1 : ${mainBuy.rr > 5 ? '5+' : mainBuy.rr.toFixed(1)}` : ''}.`;
  } else if (mainBuy) {
    buyLine = `Stop di bawah ${fmtP(mainBuy.stop)} bila masuk di zona ini${mainBuy.rr != null && mainBuy.rr < 1.5 ? ` (R:R ke ${tp[0].id} hanya ≈ 1 : ${mainBuy.rr.toFixed(1)}, tipis)` : ''}.`;
  } else {
    buyLine = 'Belum ada zona pullback yang kuat di bawah harga: lebih aman menunggu.';
  }
  if (bias === 'bear' && mainBuy) buyLine += ' Tren turun: ini beli melawan tren, ukuran kecil dan stop ketat.';
  return { state, head, buy: buyLine };
}

// data ringan untuk digambar di chart
export function zonesOverlay(z) {
  if (!z) return null;
  return { zones: [...z.tp.slice(0, 2), ...z.buy.slice(0, 2)].map((x) => ({ side: x.side, tag: x.id, lo: x.lo, hi: x.hi, stars: x.stars, main: !!x.main })) };
}
