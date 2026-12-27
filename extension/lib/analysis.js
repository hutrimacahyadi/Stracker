// Analisis teknikal otomatis dari candle harian: Support/Resistance, Trendline, Pattern,
// arah trend (pendek/menengah/panjang), dan rencana aksi (entry, stop loss, target).
// Murni hitungan lokal, tanpa API. Ini alat bantu, bukan rekomendasi investasi.

import { getFraksi } from './calc.js';
import { sma, rsi, macd } from './chart.js';
import { detectGaps, detectCandles, patternZone } from './autotools.js';
import { buildZones, zonesOverlay } from './zones.js';

const PIVOT_K = 4;           // candle kiri/kanan untuk swing high/low
const SR_LOOKBACK = 260;     // bar terakhir yang dipakai untuk S/R (~1 tahun bursa)
const TL_LOOKBACK = 160;     // bar terakhir yang dipakai untuk trendline & pattern
const FLAT = 0.035;          // |kemiringan| % per bar yang dianggap datar
const TL_MAXDIST = 0.25;     // trendline yang berakhir lebih jauh dari ini (25%) dari harga tidak berguna sebagai level, dibuang

const tick = (p) => { const f = getFraksi(p); return Math.round(p / f) * f; };
const pct = (a, b) => ((a - b) / b) * 100;
const last = (a) => a[a.length - 1];

function atr(c, n = 14) {
  if (c.length <= n) return null;
  const tr = (i) => Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
  let a = 0;
  for (let i = 1; i <= n; i++) a += tr(i);
  a /= n;
  for (let i = n + 1; i < c.length; i++) a = (a * (n - 1) + tr(i)) / n;
  return a;
}

function findPivots(c, from, k = PIVOT_K) {
  const highs = [], lows = [];
  for (let i = Math.max(k, from); i < c.length - k; i++) {
    let isH = true, isL = true;
    for (let j = 1; j <= k; j++) {
      if (c[i].high <= c[i - j].high || c[i].high < c[i + j].high) isH = false;
      if (c[i].low >= c[i - j].low || c[i].low > c[i + j].low) isL = false;
      if (!isH && !isL) break;
    }
    if (isH) highs.push({ i, price: c[i].high, time: c[i].time });
    if (isL) lows.push({ i, price: c[i].low, time: c[i].time });
  }
  return { highs, lows };
}

/* ---------- Support & Resistance ---------- */
function findLevels(c, price, atrv) {
  const from = Math.max(0, c.length - SR_LOOKBACK);
  const { highs, lows } = findPivots(c, from);
  const pts = [...highs, ...lows].sort((a, b) => a.price - b.price);
  const tol = Math.max(price * 0.012, (atrv || 0) * 0.6);
  const span = c.length - from;

  const clusters = [];
  for (const p of pts) {
    const cl = clusters[clusters.length - 1];
    if (cl && p.price - cl.sum / cl.n <= tol) { cl.sum += p.price; cl.n++; cl.last = Math.max(cl.last, p.i); }
    else clusters.push({ sum: p.price, n: 1, last: p.i });
  }
  let levels = clusters
    .map((cl) => ({ price: cl.sum / cl.n, touches: cl.n, recency: (cl.last - from) / span }))
    .filter((l) => l.touches >= 2 || l.recency > 0.8)
    .map((l) => ({ ...l, score: l.touches * 2 + l.recency * 2 }));

  // cadangan: high/low periode kalau satu sisi kosong
  const win = c.slice(from);
  const hi = Math.max(...win.map((x) => x.high)), lo = Math.min(...win.map((x) => x.low));
  const hasAbove = levels.some((l) => l.price > price * 1.002), hasBelow = levels.some((l) => l.price < price * 0.998);
  if (!hasAbove && hi > price * 1.002) levels.push({ price: hi, touches: 1, recency: 0.5, score: 2, note: 'High periode' });
  if (!hasBelow && lo < price * 0.998) levels.push({ price: lo, touches: 1, recency: 0.5, score: 2, note: 'Low periode' });

  const pick = (arr) => {
    const out = [];
    for (const l of arr) {
      if (out.every((o) => Math.abs(o.price - l.price) > tol)) out.push(l);
      if (out.length === 3) break;
    }
    return out.map((l) => ({ price: tick(l.price), touches: l.touches, note: l.note || '' }));
  };
  const supports = pick(levels.filter((l) => l.price < price * 0.998).sort((a, b) => b.price - a.price));
  const resistances = pick(levels.filter((l) => l.price > price * 1.002).sort((a, b) => a.price - b.price));
  return { supports, resistances };
}

/* ---------- Trendline ---------- */
function fitLine(piv, c, type, price) {
  if (piv.length < 2) return null;
  const n = c.length, end = n - 1;
  let best = null;
  for (let a = 0; a < piv.length - 1; a++) {
    for (let b = a + 1; b < piv.length; b++) {
      const pa = piv[a], pb = piv[b];
      if (pb.i - pa.i < 8) continue;
      const slope = (pb.price - pa.price) / (pb.i - pa.i);
      const at = (i) => pa.price + slope * (i - pa.i);
      let ok = true;
      for (let i = pa.i; i <= end; i++) {
        const lim = at(i);
        if (type === 'low' ? c[i].close < lim * 0.99 : c[i].close > lim * 1.01) { ok = false; break; }
      }
      if (!ok) continue;
      const vEnd = at(end), dist = Math.abs(vEnd / price - 1);
      if (!(vEnd > 0) || dist > TL_MAXDIST) continue;            // garis yang berakhir jauh dari harga bukan resistance/support yang relevan
      const touches = piv.filter((p) => p.i >= pa.i && Math.abs(p.price - at(p.i)) / at(p.i) <= 0.012).length;
      const score = touches * 3 + ((pb.i - pa.i) / TL_LOOKBACK) * 2 + (pb.i / n) * 2 - dist * 4;   // dekat harga sedikit diutamakan
      if (!best || score > best.score) best = { score, pa, pb, slope, touches, at };
    }
  }
  if (!best) return null;
  const v2 = best.at(end);
  if (v2 <= 0) return null;
  return {
    type, touches: best.touches,
    slopePct: (best.slope / v2) * 100,                       // % per bar
    p1: { time: best.pa.time, value: Math.round(best.pa.price) },
    p2: { time: c[end].time, value: Math.round(v2) },
    valueNow: Math.round(v2),
    startGap: best.pa.price,
  };
}

/* ---------- Pattern ---------- */
function detectPatterns(c, pivH, pivL, upper, lower, price) {
  const out = [];
  const n = c.length;

  // Double Top / Double Bottom dari dua swing terakhir
  if (pivH.length >= 2) {
    const [h1, h2] = pivH.slice(-2);
    if (n - h2.i <= 80 && h2.i - h1.i >= 10 && Math.abs(h1.price - h2.price) / h1.price <= 0.02) {
      const trough = Math.min(...c.slice(h1.i, h2.i + 1).map((x) => x.low));
      const top = Math.min(h1.price, h2.price);
      if ((top - trough) / top >= 0.05) {
        const broken = price < trough;
        out.push({ name: 'Double Top', bias: 'bear', level: tick(trough),
          short: broken ? `Neckline ${tick(trough)} tembus` : `Konfirmasi: close < ${tick(trough)}`,
          note: broken ? `Neckline ${tick(trough)} sudah ditembus: konfirmasi pembalikan turun.` : `Dua puncak ±${tick(top)}. Konfirmasi bila close di bawah neckline ${tick(trough)}.` });
      }
    }
  }
  if (pivL.length >= 2) {
    const [l1, l2] = pivL.slice(-2);
    if (n - l2.i <= 80 && l2.i - l1.i >= 10 && Math.abs(l1.price - l2.price) / l1.price <= 0.02) {
      const peak = Math.max(...c.slice(l1.i, l2.i + 1).map((x) => x.high));
      const bot = Math.max(l1.price, l2.price);
      if ((peak - bot) / bot >= 0.05) {
        const broken = price > peak;
        out.push({ name: 'Double Bottom', bias: 'bull', level: tick(peak),
          short: broken ? `Neckline ${tick(peak)} tembus` : `Konfirmasi: close > ${tick(peak)}`,
          note: broken ? `Neckline ${tick(peak)} sudah ditembus: konfirmasi pembalikan naik.` : `Dua dasar ±${tick(bot)}. Konfirmasi bila close di atas neckline ${tick(peak)}.` });
      }
    }
  }

  // Pola dari pasangan trendline atas/bawah
  if (upper && lower) {
    const su = upper.slopePct, sl = lower.slopePct;
    const gapStart = Math.abs(upper.p1.value - lower.p1.value) || 1;
    const gapNow = upper.valueNow - lower.valueNow;
    const converge = gapNow > 0 && gapNow < gapStart * 0.85 && su < sl;
    const flatU = Math.abs(su) < FLAT, flatL = Math.abs(sl) < FLAT;
    const up = (s) => s >= FLAT, dn = (s) => s <= -FLAT;
    const r = (v) => v.toLocaleString('id-ID');
    if (gapNow > 0) {
      if (converge && flatU && up(sl)) out.push({ name: 'Ascending Triangle', bias: 'bull', level: upper.valueNow, short: `Breakout: close > ${r(upper.valueNow)}`, note: `Resistance datar ±${r(upper.valueNow)}, low makin tinggi. Cenderung breakout naik bila close di atas ${r(upper.valueNow)}.` });
      else if (converge && flatL && dn(su)) out.push({ name: 'Descending Triangle', bias: 'bear', level: lower.valueNow, short: `Breakdown: close < ${r(lower.valueNow)}`, note: `Support datar ±${r(lower.valueNow)}, high makin rendah. Cenderung breakdown bila close di bawah ${r(lower.valueNow)}.` });
      else if (converge && dn(su) && up(sl)) out.push({ name: 'Symmetrical Triangle', bias: 'side', level: null, short: `${r(lower.valueNow)}–${r(upper.valueNow)}, tunggu breakout`, note: `Range menyempit (${r(lower.valueNow)}–${r(upper.valueNow)}). Tunggu breakout; arah mengikuti tembusan.` });
      else if (converge && up(su) && up(sl)) out.push({ name: 'Rising Wedge', bias: 'bear', level: lower.valueNow, short: `Bearish bila close < ${r(lower.valueNow)}`, note: `Naik tapi menyempit. Sering berakhir turun bila support baji (${r(lower.valueNow)}) ditembus.` });
      else if (converge && dn(su) && dn(sl)) out.push({ name: 'Falling Wedge', bias: 'bull', level: upper.valueNow, short: `Bullish bila close > ${r(upper.valueNow)}`, note: `Turun tapi menyempit. Sering berakhir naik bila resistance baji (${r(upper.valueNow)}) ditembus.` });
      else if (flatU && flatL) out.push({ name: 'Range Sideways', bias: 'side', level: null, short: `${r(lower.valueNow)}–${r(upper.valueNow)}, tunggu breakout`, note: `Bergerak di ${r(lower.valueNow)}–${r(upper.valueNow)}. Beli dekat bawah, jual dekat atas, atau tunggu breakout.` });
      else if (up(su) && up(sl)) out.push({ name: 'Channel Naik', bias: 'bull', level: lower.valueNow, short: `Support ${r(lower.valueNow)} · atas ${r(upper.valueNow)}`, note: `Harga naik di dalam channel. Support channel ±${r(lower.valueNow)}, atas ±${r(upper.valueNow)}.` });
      else if (dn(su) && dn(sl)) out.push({ name: 'Channel Turun', bias: 'bear', level: upper.valueNow, short: `Resist ${r(upper.valueNow)} · bawah ${r(lower.valueNow)}`, note: `Harga turun di dalam channel. Resistance channel ±${r(upper.valueNow)}, bawah ±${r(lower.valueNow)}.` });
    }
  }
  // Pola yang levelnya sudah ditembus tidak boleh masih tertulis "bila close ..."
  const SIDE = { 'Falling Wedge': 1, 'Ascending Triangle': 1, 'Rising Wedge': -1, 'Descending Triangle': -1 };
  for (const p of out) {
    const d = SIDE[p.name];
    if (!d || (price - p.level) * d <= 0) continue;
    const at = `${d > 0 ? 'di atas' : 'di bawah'} ${p.level.toLocaleString('id-ID')}`;
    p.short = `Sudah ditembus: close ${at}`;
    p.note = `Harga sudah ditutup ${at}. ${d > 0 ? 'Penembusan naik' : 'Penembusan turun'} terjadi; pantau apakah bertahan.`;
  }
  return out;
}

/* ---------- Arah trend per horizon ---------- */
function horizon(price, maNow, maPrev) {
  if (maNow === null) return null;
  const slope = maPrev ? pct(maNow, maPrev) : 0;
  const above = price > maNow;
  if (above && slope > 0.15) return { dir: 'Naik', cls: 'pos' };
  if (!above && slope < -0.15) return { dir: 'Turun', cls: 'neg' };
  return { dir: 'Sideways', cls: 'muted' };
}

/* ---------- Utama ---------- */
export function analyzeTechnical(c) {
  if (!c || c.length < 60) return { ok: false, reason: 'Data kurang dari 60 hari bursa, analisis teknikal belum bisa dihitung.' };

  const price = last(c).close;
  const atrv = atr(c) || price * 0.02;
  const ma20 = sma(c, 20), ma50 = sma(c, 50), ma200 = sma(c, 200);
  const m20 = last(ma20).value, m50 = last(ma50).value;
  const m200 = ma200.length ? last(ma200).value : null;
  const prev = (arr, k) => (arr.length > k ? arr[arr.length - 1 - k].value : null);
  const r = rsi(c), rsiNow = r.length ? last(r).value : null;
  const mc = macd(c), hasMacd = mc.signal.length > 3;

  const levels = findLevels(c, price, atrv);
  const tlFrom = Math.max(0, c.length - TL_LOOKBACK);
  const { highs: pivH, lows: pivL } = findPivots(c, tlFrom);
  const upper = fitLine(pivH, c, 'high', price);
  const lower = fitLine(pivL, c, 'low', price);
  const patterns = detectPatterns(c, pivH, pivL, upper, lower, price);
  const gaps = detectGaps(c, price);

  /* skor tren */
  const signals = [];
  let score = 0;
  const add = (s, text, short) => { score += s; signals.push({ s, text, short: short || text }); };

  add(price > m20 ? 8 : -8, `Harga ${price > m20 ? 'di atas' : 'di bawah'} MA20 (${Math.round(m20).toLocaleString('id-ID')})`, `MA20 ${Math.round(m20).toLocaleString('id-ID')}`);
  add(price > m50 ? 10 : -10, `Harga ${price > m50 ? 'di atas' : 'di bawah'} MA50 (${Math.round(m50).toLocaleString('id-ID')})`, `MA50 ${Math.round(m50).toLocaleString('id-ID')}`);
  if (m200 !== null) {
    add(price > m200 ? 12 : -12, `Harga ${price > m200 ? 'di atas' : 'di bawah'} MA200 (${Math.round(m200).toLocaleString('id-ID')})`, `MA200 ${Math.round(m200).toLocaleString('id-ID')}`);
    if (m20 > m50 && m50 > m200) add(12, 'MA20 > MA50 > MA200 (susunan bullish)', 'MA 20>50>200');
    else if (m20 < m50 && m50 < m200) add(-12, 'MA20 < MA50 < MA200 (susunan bearish)', 'MA 20<50<200');
  } else if (m20 !== m50) {
    add(m20 > m50 ? 8 : -8, `MA20 ${m20 > m50 ? 'di atas' : 'di bawah'} MA50`, `MA20 ${m20 > m50 ? '>' : '<'} MA50`);
  }
  const m50p = prev(ma50, 10);
  if (m50p) { const sl = pct(m50, m50p); if (Math.abs(sl) > 0.3) add(sl > 0 ? 6 : -6, `Kemiringan MA50 ${sl > 0 ? 'naik' : 'turun'}`, `MA50 ${sl > 0 ? 'naik' : 'turun'}`); }

  // struktur swing
  if (pivH.length >= 2 && pivL.length >= 2) {
    const [h1, h2] = pivH.slice(-2), [l1, l2] = pivL.slice(-2);
    const hh = h2.price > h1.price, hl = l2.price > l1.price;
    if (hh && hl) add(16, 'Struktur Higher High + Higher Low', 'HH + HL');
    else if (!hh && !hl) add(-16, 'Struktur Lower High + Lower Low', 'LH + LL');
    else signals.push({ s: 0, text: hh ? 'Swing melebar (HH tapi LL): volatil' : 'Swing menyempit (LH tapi HL): konsolidasi', short: hh ? 'Swing melebar' : 'Swing menyempit' });
  }

  // momentum
  if (rsiNow !== null) {
    if (rsiNow >= 70) add(2, `RSI ${rsiNow.toFixed(0)}: kuat tapi jenuh beli`, `RSI ${rsiNow.toFixed(0)} jenuh beli`);
    else if (rsiNow >= 55) add(6, `RSI ${rsiNow.toFixed(0)}: momentum naik`, `RSI ${rsiNow.toFixed(0)} menguat`);
    else if (rsiNow >= 45) signals.push({ s: 0, text: `RSI ${rsiNow.toFixed(0)}: netral`, short: `RSI ${rsiNow.toFixed(0)} netral` });
    else if (rsiNow > 30) add(-6, `RSI ${rsiNow.toFixed(0)}: momentum lemah`, `RSI ${rsiNow.toFixed(0)} melemah`);
    else add(-2, `RSI ${rsiNow.toFixed(0)}: jenuh jual`, `RSI ${rsiNow.toFixed(0)} jenuh jual`);
  }
  if (hasMacd) {
    const ml = last(mc.line).value, ms = last(mc.signal).value, mh = last(mc.hist).value;
    const mhp = prev(mc.hist, 3);
    let s = ml > ms ? 6 : -6;
    s += ml > 0 ? 4 : -4;
    if (mhp !== null) s += mh > mhp ? 4 : -4;
    add(s, `MACD ${ml > ms ? 'di atas' : 'di bawah'} sinyal dan ${ml > 0 ? 'di atas' : 'di bawah'} garis nol, histogram ${mhp !== null && mh > mhp ? 'menguat' : 'melemah'}`,
      `MACD ${ml > ms ? 'bullish' : 'bearish'} · hist ${mhp !== null && mh > mhp ? '↑' : '↓'}`);
  }

  // volume: rata-rata volume hari naik vs hari turun (20 bar)
  const w = c.slice(-20);
  const upV = w.filter((x) => x.close >= x.open).map((x) => x.volume), dnV = w.filter((x) => x.close < x.open).map((x) => x.volume);
  if (upV.length && dnV.length) {
    const ua = upV.reduce((a, b) => a + b, 0) / upV.length, da = dnV.reduce((a, b) => a + b, 0) / dnV.length;
    if (da > 0) {
      const ratio = ua / da;
      if (ratio > 1.2) add(6, `Volume hari naik lebih besar (${ratio.toFixed(1)}x): akumulasi`, `Volume akumulasi ${ratio.toFixed(1)}x`);
      else if (ratio < 0.8) add(-6, `Volume hari turun lebih besar (${(1 / ratio).toFixed(1)}x): distribusi`, `Volume distribusi ${(1 / ratio).toFixed(1)}x`);
    }
  }
  const nf = c.slice(-10).filter((x) => x.netForeign !== null);
  if (nf.length >= 5) { const sum = nf.reduce((a, b) => a + b.netForeign, 0); if (sum !== 0) add(sum > 0 ? 4 : -4, `Net foreign 10 hari ${sum > 0 ? 'positif' : 'negatif'}`, `Asing 10h net ${sum > 0 ? 'beli' : 'jual'}`); }

  // breakout / breakdown 20 hari
  const base = c.slice(-23, -3);
  if (base.length >= 15) {
    const hi = Math.max(...base.map((x) => x.high)), lo = Math.min(...base.map((x) => x.low));
    if (price > hi) add(8, `Breakout di atas high 20 hari (${Math.round(hi).toLocaleString('id-ID')})`, 'Breakout high 20h');
    else if (price < lo) add(-8, `Breakdown di bawah low 20 hari (${Math.round(lo).toLocaleString('id-ID')})`, 'Breakdown low 20h');
  }

  score = Math.max(-100, Math.min(100, score));
  const bias = score >= 20 ? 'bull' : score <= -20 ? 'bear' : 'side';
  const label = score >= 45 ? 'Uptrend kuat' : score >= 20 ? 'Uptrend' : score <= -45 ? 'Downtrend kuat' : score <= -20 ? 'Downtrend' : 'Sideways / netral';

  const trends = {
    short: horizon(price, m20, prev(ma20, 5)),
    mid: horizon(price, m50, prev(ma50, 10)),
    long: horizon(price, m200, m200 !== null ? prev(ma200, 20) : null),
  };

  /* rencana aksi */
  const S = levels.supports, R = levels.resistances;
  const nearS = S[0] || null, nearR = R[0] || null;
  const distS = nearS ? ((price - nearS.price) / price) * 100 : null;
  const distR = nearR ? ((nearR.price - price) / price) * 100 : null;
  const warnings = [];
  if (rsiNow !== null && rsiNow >= 75) warnings.push(`RSI ${rsiNow.toFixed(0)} sangat jenuh beli: rawan koreksi, jangan kejar harga.`);
  if (rsiNow !== null && rsiNow <= 25) warnings.push(`RSI ${rsiNow.toFixed(0)} sangat jenuh jual: rebound teknikal mungkin, tapi tren tetap menentukan.`);
  if (distR !== null && distR < 1.5) warnings.push(`Harga menempel resistance ${nearR.price.toLocaleString('id-ID')} (${distR.toFixed(1)}%).`);
  if (distS !== null && distS < 1.5) warnings.push(`Harga menempel support ${nearS.price.toLocaleString('id-ID')} (${distS.toFixed(1)}%).`);

  const fmtP = (v) => v.toLocaleString('id-ID');
  const sl = (ref) => tick(Math.max(1, ref - atrv * 0.5));
  const action = { title: '', tone: bias, note: '', entry: null, stop: null, tp1: null, tp2: null, rr: null };

  const buildPlan = (entryLo, entryHi, stopRef) => {
    const mid = (entryLo + entryHi) / 2;
    action.entry = [tick(entryLo), tick(entryHi)];
    action.stop = sl(stopRef);
    action.tp1 = nearR && nearR.price > mid ? nearR.price : tick(mid + atrv * 2);
    action.tp2 = R[1] && R[1].price > action.tp1 ? R[1].price : tick(action.tp1 + atrv * 2);
    const risk = mid - action.stop;
    action.rr = risk > 0 ? (action.tp1 - mid) / risk : null;
  };

  if (bias === 'bull') {
    const hot = (rsiNow !== null && rsiNow >= 75) || (distR !== null && distR < 1.5);
    if (hot) {
      action.title = 'Tahan, jangan kejar';
      action.note = 'Tren naik, tapi harga dekat resistance / jenuh beli. Yang sudah punya: tahan, geser stop loss naik. Yang belum: tunggu pullback ke support atau breakout valid (close di atas resistance disertai volume).';
      const ref = nearS ? nearS.price : m20;
      buildPlan(ref, ref + atrv * 0.5, ref);
    } else if (distS !== null && distS <= 4) {
      action.title = 'Beli bertahap (akumulasi)';
      action.note = `Tren naik dan harga dekat support ${fmtP(nearS.price)}. Cicil beli, stop loss di bawah support.`;
      buildPlan(nearS.price, price, nearS.price);
    } else {
      action.title = 'Buy on pullback';
      const ref = nearS ? nearS.price : m20;
      action.note = `Tren naik tapi harga sudah agak jauh dari support. Lebih aman menunggu koreksi ke area ${fmtP(tick(ref))}.`;
      buildPlan(ref, ref + atrv * 0.5, ref);
    }
  } else if (bias === 'side') {
    if (distS !== null && distS <= 3 && (rsiNow === null || rsiNow < 50)) {
      action.title = 'Swing cepat dekat support';
      action.note = `Tren belum jelas. Boleh beli kecil di dekat support ${fmtP(nearS.price)} dengan stop loss ketat, target resistance.`;
      buildPlan(nearS.price, price, nearS.price);
    } else if (distR !== null && distR <= 3) {
      action.title = 'Jangan beli, ambil untung';
      action.note = `Harga dekat resistance ${fmtP(nearR.price)} di tren sideways. Kalau sudah untung, amankan sebagian.`;
    } else {
      action.title = 'Wait & see';
      action.note = nearS && nearR
        ? `Tren belum jelas. Tunggu harga ke support ${fmtP(nearS.price)} atau breakout di atas ${fmtP(nearR.price)}.`
        : 'Tren belum jelas. Tunggu konfirmasi arah.';
    }
  } else {
    const lastHigh = pivH.length ? last(pivH).price : null;
    if (rsiNow !== null && rsiNow <= 30 && distS !== null && distS <= 3) {
      action.title = 'Hindari, rebound hanya spekulatif';
      action.note = `Tren turun, tapi jenuh jual dekat support ${fmtP(nearS.price)}. Hanya rebound trade kecil dengan stop loss di bawah support.`;
      buildPlan(nearS.price, price, nearS.price);
    } else {
      action.title = score <= -45 ? 'Hindari / kurangi posisi' : 'Hindari, jangan average down';
      action.note = (nearS ? `Kalau sudah punya: kurangi bila close di bawah support ${fmtP(nearS.price)}. ` : '')
        + (lastHigh ? `Tren baru dianggap berbalik naik bila close di atas ${fmtP(tick(lastHigh))} (lower high terakhir).` : 'Tunggu pembalikan: close di atas MA50.');
    }
  }

  // zona pushback (ambil untung) dan pullback (beli): confluence S/R, Fibonacci, volume profile, gap, MA, trendline
  const wide = findPivots(c, Math.max(0, c.length - 220));
  const zones = buildZones({ c, price, atr: atrv, levels, lines: { upper, lower }, ma: { ma20: m20, ma50: m50, ma200: m200 }, gaps, pivH: wide.highs, pivL: wide.lows, bias });

  return {
    ok: true, price, score, bias, label, trends, action, signals, patterns, warnings, zones,
    levels, rsi: rsiNow, atr: atrv, ma: { ma20: m20, ma50: m50, ma200: m200 },
    lines: { upper, lower },
    overlay: {
      supports: S, resistances: R,
      gaps, candles: detectCandles(c), trade: zonesOverlay(zones), pattern: patternZone(c, patterns, upper, lower, levels, price),
      lines: [upper && { kind: 'upper', points: [upper.p1, upper.p2] }, lower && { kind: 'lower', points: [lower.p1, lower.p2] }].filter(Boolean),
    },
  };
}
