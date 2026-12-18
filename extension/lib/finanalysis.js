// Analisa dari laporan keuangan: perbandingan kuartal (YoY & antar kuartal) dan skor fundamental berbasis aturan.
// Semua dihitung lokal dari angka laporan; bukan saran investasi.
import { yoy, margins } from './financials.js';

const f1 = (v) => v.toFixed(1).replace('.', ','), f2 = (v) => v.toFixed(2).replace('.', ',');
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const find = (P, y, q) => P.findIndex((p) => p.y === y && p.q === q);
const chg = (a, b) => (a === null || b === null || b === 0 ? null : ((a - b) / Math.abs(b)) * 100);

// t = hasil parseTable (periode terbaru dulu); stats = { roe, der } opsional dari key stats
export function analyzeFinancials(t, stats = {}) {
  const P = t.periods, n = P.length;
  const yRev = yoy(t.revenue, P), yNi = yoy(t.ni, P), yEps = yoy(t.eps, P), mg = margins(t.revenue, t.ni);

  // 1) perbandingan kuartal yang sama (dua kuartal terbaru yang punya pembanding), urut lama -> baru
  const cmp = [];
  for (let i = 0; i < n && cmp.length < 2; i++) {
    const j = find(P, P[i].y - 1, P[i].q);
    if (j < 0) continue;
    cmp.unshift({ from: P[j].label, to: P[i].label, rev: [t.revenue[j], t.revenue[i]], revChg: yRev[i], ni: [t.ni[j], t.ni[i]], niChg: yNi[i] });
  }

  // 2) momentum antar kuartal vs pola tahun lalu (kuartal sebelumnya; untuk Q1 = Q4 tahun lalu)
  let mom = null;
  const prevQ = (p) => (p.q > 1 ? { y: p.y, q: p.q - 1 } : { y: p.y - 1, q: 4 });
  const L = P[0], pl = prevQ(L), pyl = { y: L.y - 1, q: L.q }, pypl = prevQ(pyl);
  const pq = find(P, pl.y, pl.q), ly = find(P, pyl.y, pyl.q), lyp = find(P, pypl.y, pypl.q);
  if (pq >= 0 && ly >= 0 && lyp >= 0) {
    const now = chg(t.revenue[0], t.revenue[pq]), prev = chg(t.revenue[ly], t.revenue[lyp]);
    if (now !== null && prev !== null) mom = { label: `${P[pq].label} → ${L.label}`, now, prevLabel: `${P[lyp].label} → ${P[ly].label}`, prev, diff: now - prev };
  }

  // 3) skor fundamental berbasis aturan (dinormalkan terhadap komponen yang datanya ada)
  const plus = [], minus = [];
  let got = 0, max = 0;
  const add = (m, v) => { max += m; got += v; };
  const idxY = P.map((_, i) => i).filter((i) => yRev[i] !== null).slice(0, 4);
  if (idxY.length) {
    const up = idxY.filter((i) => yRev[i] > 0).length, a = avg(idxY.map((i) => yRev[i]));
    add(25, (up / idxY.length) * 25);
    if (up === idxY.length) plus.push(`Pendapatan tumbuh di seluruh ${idxY.length} kuartal terakhir, rata-rata ${f1(a)}% YoY`);
    else minus.push(`Pendapatan turun YoY di ${idxY.length - up} dari ${idxY.length} kuartal terakhir (rata-rata ${f1(a)}%)`);
  }
  if (yRev[0] !== null && yNi[0] !== null) {
    if (yNi[0] > yRev[0] && yNi[0] > 0) { add(20, 20); plus.push(`Laba tumbuh ${f1(yNi[0])}% melampaui pendapatan ${f1(yRev[0])}% — efisiensi membaik`); }
    else if (yNi[0] > 0) { add(20, 10); plus.push(`Laba tumbuh ${f1(yNi[0])}%, tapi lebih lambat dari pendapatan ${f1(yRev[0])}%`); }
    else { add(20, 0); minus.push(`Laba turun ${f1(Math.abs(yNi[0]))}% dibanding kuartal yang sama tahun lalu`); }
  }
  if (mg[0] !== null) {
    const m = mg[0];
    if (m >= 20) { add(20, 20); plus.push(`Margin bersih ${f1(m)}% tergolong tebal`); }
    else if (m >= 10) { add(20, 12); plus.push(`Margin bersih ${f1(m)}% tergolong sedang`); }
    else if (m > 0) { add(20, 5); minus.push(`Margin bersih ${f1(m)}% tergolong tipis`); }
    else { add(20, 0); minus.push('Perusahaan rugi pada periode terbaru'); }
    const j = find(P, P[0].y - 1, P[0].q);
    if (j >= 0 && mg[j] !== null) {
      const d = m - mg[j];
      add(15, d >= 0 ? 15 : 0);
      (d >= 0 ? plus : minus).push(`Margin ${d >= 0 ? 'naik' : 'turun'} ${f1(Math.abs(d))} poin dibanding tahun lalu`);
    }
  }
  if (yEps[0] !== null) { add(10, yEps[0] > 0 ? 10 : 0); if (yEps[0] <= 0) minus.push(`EPS turun ${f1(Math.abs(yEps[0]))}% YoY`); }
  if (stats.roe != null) {
    add(10, stats.roe >= 15 ? 10 : stats.roe >= 8 ? 5 : 0);
    (stats.roe >= 15 ? plus : stats.roe < 8 ? minus : []).push(`ROE ${f1(stats.roe)}% ${stats.roe >= 15 ? 'tinggi' : 'rendah'}`);
  }
  if (stats.der != null) {
    add(10, stats.der <= 1.5 ? 10 : stats.der <= 3 ? 5 : 0);
    if (stats.der > 3) minus.push(`DER ${f2(stats.der)}× tinggi (wajar untuk bank/lembaga keuangan)`);
    else if (stats.der <= 1.5) plus.push(`DER ${f2(stats.der)}× rendah, beban utang ringan`);
  }
  const score = max ? Math.round((got / max) * 100) : null;
  const verdict = score === null ? null : score >= 75 ? ['FUNDAMENTAL KUAT', 'pos'] : score >= 50 ? ['FUNDAMENTAL CUKUP', 'warnc'] : score >= 30 ? ['FUNDAMENTAL LEMAH', 'warnc'] : ['FUNDAMENTAL BURUK', 'neg'];
  const chips = idxY.map((i) => ({ label: P[i].label, y: yRev[i] })).reverse();
  return { cmp, mom, score, verdict, plus, minus, chips, n };
}
