// Ringkasan fundamental: statistik kunci beserta label awam, skor 0-100, dan estimasi harga wajar KASAR.
// Murni hitungan lokal dari data key stats Stockbit. Patokan di bawah bersifat umum (bukan per sektor),
// jadi hasilnya hanya alat bantu menyaring, bukan penilaian wajar sebenarnya atau rekomendasi.

export const FAIR_PER = 12;    // PER patokan umum
export const FAIR_PBV = 1.2;   // PBV patokan umum

// "1,234.5" / "1.234,5" / "12.3%" / "(4.2)" / "-" -> angka atau null
export function parseNum(v) {
  if (v === null || v === undefined) return null;
  let s = String(v).trim();
  if (!s || /^[-–—]+$/.test(s) || /^n\/?a$/i.test(s)) return null;
  const neg = /^\(.*\)$/.test(s) || s.startsWith('-');
  s = s.replace(/[^0-9.,]/g, '');
  if (!s) return null;
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc >= 0 && ld >= 0) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (lc >= 0) s = /,\d{1,2}$/.test(s) && s.split(',').length === 2 ? s.replace(',', '.') : s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

// Ambil angka dari hasil fetchKeyStats() ({kategori: [{name, value}]}) dengan pencocokan nama yang longgar.
export function pickStats(ks, extra = null) {
  const all = Object.values(ks || {}).flat();
  const find = (...res) => {
    for (const re of res) {
      for (const it of all) {
        if (!re.test(it?.name || '')) continue;
        const n = parseNum(it.value);
        if (n !== null) return n;
      }
    }
    return null;
  };
  const per = find(/pe ratio.*\(ttm\)/i, /pe ratio.*annuali[sz]ed/i, /\bpe ratio\b/i, /\bp\/?e\b.*(ttm|annual)/i, /^per\b/i);
  const pbv = find(/price to book/i, /\bp\/?bv?\b/i, /^pbv\b/i);
  let roe = find(/return on (avg\.? |average |common )?equity.*\(ttm\)/i, /return on (avg\.? |average |common )?equity/i, /\broe\b/i);
  let roa = find(/return on (avg\.? |average |total )?assets.*\(ttm\)/i, /return on (avg\.? |average |total )?assets/i, /\broa\b/i);
  let der = find(/debt to equity.*\(quarter\)/i, /debt.{0,6}equity/i, /\bder\b/i);
  // lengkapi dari laporan keuangan (neraca + laba 4 kuartal) bila Stockbit key stats tidak memberi
  const src = {};
  const vals = { roe, roa, der };
  if (extra) for (const k of ['roe', 'roa', 'der']) if (vals[k] === null && extra[k] != null) { vals[k] = extra[k]; src[k] = extra.src?.[k] || 'laporan keuangan'; }
  ({ roe, roa, der } = vals);
  // ROE = laba/ekuitas = (harga/ekuitas) / (harga/laba) = PBV / PER. Dipakai bila Stockbit tidak memberi ROE.
  let roeDerived = false;
  if (roe === null && per > 0 && pbv > 0) { roe = (pbv / per) * 100; roeDerived = true; }
  return { per, pbv, roe, roa, der, mcap: find(/market cap/i), roeDerived, src };
}

// Label awam per metrik: [teks, kelas warna]
export function labelFor(key, v) {
  if (v === null) return ['n/a', 'muted'];
  const pick = (rules) => rules.find(([max]) => v < max) || rules[rules.length - 1];
  switch (key) {
    case 'per': return v <= 0 ? ['Rugi', 'neg'] : pick([[8, ['Sangat murah', 'pos']], [15, ['Wajar', 'pos']], [25, ['Agak mahal', 'warnc']], [Infinity, ['Mahal', 'neg']]])[1];
    case 'pbv': return v <= 0 ? ['Ekuitas negatif', 'neg'] : pick([[1, ['Bawah buku', 'pos']], [2, ['Wajar', 'pos']], [4, ['Agak mahal', 'warnc']], [Infinity, ['Mahal', 'neg']]])[1];
    case 'roe': return pick([[0, ['Rugi', 'neg']], [8, ['Rendah', 'warnc']], [15, ['Cukup', 'muted']], [Infinity, ['Bagus', 'pos']]])[1];
    case 'roa': return pick([[0, ['Rugi', 'neg']], [3, ['Rendah', 'warnc']], [5, ['Cukup', 'muted']], [Infinity, ['Baik', 'pos']]])[1];
    case 'der': return pick([[0.3, ['Bebas utang', 'pos']], [1, ['Aman', 'pos']], [2, ['Cukup tinggi', 'warnc']], [Infinity, ['Utang tinggi', 'neg']]])[1];
    default: return ['', 'muted'];
  }
}

const lo = (x, good, bad) => Math.max(0, Math.min(1, (bad - x) / (bad - good)));   // makin kecil makin bagus
const hi = (x, bad, good) => Math.max(0, Math.min(1, (x - bad) / (good - bad)));   // makin besar makin bagus

export function fundamental(s, price) {
  const parts = [];   // [bobot, nilai 0..1]
  if (s.per !== null) parts.push([22, s.per <= 0 ? 0 : lo(s.per, 6, 25)]);
  if (s.pbv !== null) parts.push([23, s.pbv <= 0 ? 0 : lo(s.pbv, 0.8, 3.5)]);
  if (s.roe !== null) parts.push([20, hi(s.roe, 0, 20)]);
  if (s.roa !== null) parts.push([15, hi(s.roa, 0, 8)]);
  if (s.der !== null) parts.push([20, s.der < 0 ? 0 : lo(s.der, 0.3, 2.5)]);
  if (!parts.length) return null;
  const wsum = parts.reduce((a, [w]) => a + w, 0);
  const raw = (parts.reduce((a, [w, v]) => a + w * v, 0) / wsum) * 100;
  const cov = wsum / 100;                                // bobot yang datanya ada (maks 100)
  const score = Math.round(raw * cov + 50 * (1 - cov));  // data sedikit -> skor ditarik ke tengah, bukan 100 dari dua angka

  const fairs = [];
  if (price > 0 && s.per > 0) fairs.push(price * FAIR_PER / s.per);
  if (price > 0 && s.pbv > 0) fairs.push(price * FAIR_PBV / s.pbv);
  const fair = fairs.length ? fairs.reduce((a, b) => a + b, 0) / fairs.length : null;
  const pot = fair ? fair / price - 1 : null;
  const verdict = pot === null ? ['DATA KURANG', 'muted'] : pot >= 0.15 ? ['UNDERVALUE', 'pos'] : pot <= -0.15 ? ['MAHAL', 'neg'] : ['WAJAR', 'warnc'];
  const known = ['per', 'pbv', 'roe', 'roa', 'der'].filter((k) => s[k] !== null).length;
  const conf = known === 5 && fairs.length === 2 ? 'Tinggi' : known >= 3 ? 'Sedang' : 'Rendah';
  return { score, raw: Math.round(raw), cov, fair, pot, verdict, conf, eps: s.per > 0 && price > 0 ? price / s.per : null };
}

// Rentang 52 minggu dari candle harian
export function range52(candles) {
  if (!candles?.length) return null;
  const end = new Date(candles.at(-1).time + 'T00:00:00'); end.setDate(end.getDate() - 365);
  const iso = end.toISOString().slice(0, 10);
  const w = candles.filter((c) => c.time >= iso);
  if (w.length < 20) return null;
  return { low: Math.min(...w.map((c) => c.low)), high: Math.max(...w.map((c) => c.high)) };
}
