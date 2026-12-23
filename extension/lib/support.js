// Pencari saham yang mantul dari support atau mendekati support.
// Murni hitungan (tanpa I/O dan tanpa window), jadi gampang dites. Level support-nya datang dari analyzeTechnical()
// (lib/analysis.js); modul ini hanya meringkasnya jadi entri kecil (untuk cache harian) lalu menilai posisi harga.
// Ini penyaring teknikal, bukan prediksi: support bisa jebol kapan saja.

import { getFraksi } from './calc.js';

const TAIL = 12;                       // candle terakhir yang disimpan di cache
const tick = (p) => { const f = getFraksi(p); return Math.round(p / f) * f; };

// ta = hasil analyzeTechnical(c) (ok: true). -> entri ringkas yang aman disimpan di chrome.storage, atau null
export function buildEntry(c, ta) {
  if (!ta?.ok || !c?.length) return null;
  return {
    tail: c.slice(-TAIL).map((x) => ({ t: x.time, o: x.open, h: x.high, l: x.low, c: x.close })),
    supports: ta.levels.supports.map((s) => ({ price: s.price, touches: s.touches, fallback: !!s.note })),
    resistances: ta.levels.resistances.map((r) => ({ price: r.price })),
    atr: ta.atr, bias: ta.bias, rsi: ta.rsi,
  };
}

// cfg: supNearPct (maks. jarak di atas support, %), supBouncePct (minimal naik dari titik terendah sentuhan, %),
//      supDays (jendela cek sentuhan, hari bursa). livePrice opsional (harga terkini, menggantikan close terakhir).
// -> null kalau tidak dekat support dan tidak habis mantul; selain itu baris hasil.
// liveLow = harga terendah hari ini yang sudah teramati (dari scan background), today = 'YYYY-MM-DD' WIB (hanya diisi saat bursa buka).
// Kalau cache dibuat sebelum candle hari ini ada, harga live dipakai sebagai candle hari ini.
export function classifySupport(symbol, e, cfg, livePrice = null, liveLow = null, today = null) {
  if (!e?.tail?.length || !e.supports?.length) return null;
  const tail = e.tail.map((x) => ({ ...x }));
  if (livePrice > 0 && today && tail[tail.length - 1].t < today) tail.push({ t: today, o: livePrice, h: livePrice, l: livePrice, c: livePrice });
  const lastC = tail[tail.length - 1];
  const price = livePrice > 0 ? livePrice : lastC.c;
  if (livePrice > 0) {                                             // harga live bisa lebih rendah dari low candle tersimpan
    lastC.l = Math.min(lastC.l, livePrice, liveLow > 0 ? liveLow : Infinity);
    lastC.c = livePrice;
  }
  const days = Math.max(1, Math.min(TAIL, Math.round(cfg.supDays || 5)));
  const startIdx = tail.length - days < 0 ? 0 : tail.length - days;
  const win = tail.slice(startIdx);
  const atr = e.atr || price * 0.02;

  let best = null;
  for (const s of e.supports.slice(0, 3)) {
    const S = s.price;
    if (!(S > 0) || price < S) continue;                           // harga sudah di bawah support: bukan mantul / mendekati
    if (s.fallback) continue;                                      // "Low periode" = tidak ada support asli di bawah harga (mis. baru jebol), jangan dianggap support
    const tol = Math.max(S * 0.01, atr * 0.35);                    // seberapa dekat low dianggap "menyentuh" support
    const dist = ((price - S) / price) * 100;

    // sentuhan: low masuk zona support (boleh menembus sedikit, maks. 3% di bawah = false breakdown)
    let touchIdx = -1;
    for (let i = 0; i < win.length; i++) {
      const lo = win[i].l;
      if (lo <= S + tol && lo >= S * 0.97 && (touchIdx < 0 || lo <= win[touchIdx].l)) touchIdx = i;
    }
    let row = null;
    if (touchIdx >= 0) {
      const t = win[touchIdx];
      const heldOk = win.slice(touchIdx).every((x) => x.c >= S * 0.995);   // tidak ada close jebol setelah sentuhan
      const reb = ((price - t.l) / t.l) * 100;
      if (heldOk && reb >= cfg.supBouncePct) {
        const prevC = tail.length > 1 ? tail[tail.length - 2].c : null;
        row = { status: 'bounce', reb, daysAgo: win.length - 1 - touchIdx, touchLow: t.l, green: prevC !== null ? price > prevC : null };
      }
    }
    if (!row && dist <= cfg.supNearPct) row = { status: 'near' };
    if (!row) continue;

    const cand = { ...row, dist, support: S, touches: s.touches };
    const better = !best
      || (cand.status === 'bounce' && best.status !== 'bounce')
      || (cand.status === best.status && (cand.touches > best.touches || (cand.touches === best.touches && cand.dist < best.dist)));
    if (better) best = cand;
  }
  if (!best) return null;

  const stop = tick(Math.max(1, best.support - atr * 0.5));
  const res = (e.resistances || []).find((r) => r.price > price * 1.005);
  const target = res ? res.price : null;
  const risk = price - stop;
  const rr = target && risk > 0 ? (target - price) / risk : null;
  return { symbol, price, ...best, stop, stopPct: ((price - stop) / price) * 100, target, rr, bias: e.bias, rsi: e.rsi ?? null };
}

// urut: mantul dulu, lalu support yang paling sering diuji, lalu yang paling dekat
export const sortSupport = (a, b) => (a.status === b.status ? 0 : a.status === 'bounce' ? -1 : 1)
  || b.touches - a.touches || a.dist - b.dist;

// Penilaian cepat satu baris hasil classifySupport: seberapa layak dilirik. Murni heuristik dari data yang sudah ada
// (R:R, tren harian, jumlah uji, RSI, jarak stop), BUKAN prediksi. why = alasan kenapa nilainya turun (untuk ditampilkan).
export function setupGrade(r) {
  let s = 0; const why = [];
  if (r.rr == null) why.push('tanpa target');
  else if (r.rr >= 2) s += 2;
  else if (r.rr >= 1.3) s += 1;
  else if (r.rr < 1) { s -= 1; why.push('R:R tipis'); }
  if (r.bias === 'bull') s += 1;
  else if (r.bias === 'bear') { s -= 2; why.push('tren turun'); }
  if (r.touches >= 3) s += 1;
  if (r.status === 'bounce') { s += 1; if (r.green === false) { s -= 1; why.push('turun vs kemarin'); } }
  if (r.stopPct > 6) { s -= 1; why.push('stop jauh'); }
  if (r.rsi != null && r.rsi >= 70) { s -= 1; why.push('RSI tinggi'); }
  const level = s >= 4 ? 'good' : s >= 2 ? 'ok' : 'weak';
  return { score: s, level, label: level === 'good' ? 'Menarik' : level === 'ok' ? 'Cukup' : 'Hati-hati', why };
}
// urut tampilan Hot: nilai setup tertinggi dulu, sisanya pakai urutan bawaan
export const sortSupportGraded = (a, b) => setupGrade(b).score - setupGrade(a).score || sortSupport(a, b);

// kunci kejadian: alert hanya dikirim sekali per kejadian (mantul dari titik terendah yang sama / mendekati support yang sama)
export const supKey = (r) => (r.status === 'bounce' ? `b|${r.support}|${r.touchLow}` : `n|${r.support}`);

// teks satu baris untuk notifikasi dan riwayat alert
const fmtN = (n) => Number(n).toLocaleString('id-ID');
export const supLine = (a) => (a.type === 'supBreak'
  ? `jebol support ${fmtN(a.support)}, dikeluarkan dari pantauan`
  : (a.type === 'supBounce'
    ? `mantul dari support ${fmtN(a.support)} (+${a.reb.toFixed(1)}% dari ${fmtN(a.touchLow)})`
    : `mendekati support ${fmtN(a.support)} (${a.dist.toFixed(1)}% di atas)`) + (a.bias === 'bear' ? ', tren turun' : ''));
