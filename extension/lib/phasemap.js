// Peta fase: mengelompokkan SETIAP saham di feed running trade pasar ke satu fase, dari arus HAKA/HAKI + pergerakan harga
// dalam jendela waktu terakhir (bawaan 15 menit). Murni (tanpa I/O). Ini aturan buatan Stracker (heuristik), bukan data resmi:
// ubah angkanya di CFG kalau terlalu longgar/ketat.
//
//   porsi  = nilai HAKA / (HAKA + HAKI)  (papan reguler)        chg = perubahan harga dalam jendela (transaksi terakhir vs awal)
//   Akumulasi : porsi >= 0,60, harga belum lari (chg < 3%)        -> HAKA dominan, harga masih tenang
//   Diserap   : porsi <= 0,45, harga bertahan (chg >= -0,5%)      -> HAKI banyak tapi harga tidak turun (jualan diserap pembeli)
//   Habis     : chg >= 3% dengan HAKA dominan, atau chg >= 1,5% tapi HAKA 5 menit terakhir melemah (<45%)  -> sudah lari / tenaga beli menipis
//   Distribusi: porsi <= 0,40 dan harga turun (chg <= -0,5%)      -> HAKI dominan, harga ikut turun
//   Tenang    : nilai transaksi di bawah ambang atau tidak masuk pola di atas
// Skor 0-100 = kekuatan arus (40) + besar nilai (30) + harga tenang untuk Akumulasi/Diserap, atau besar gerakan harga untuk Habis/Distribusi (30).
export const CFG = { winMin: 15, minValue: 500e6, minTrades: 8, incar: 40, awasi: 25, negoMin: 300e6, moveMs: 30 * 60 * 1000 };
export const PHASES = {
  acc: { label: 'Akumulasi', color: 'var(--good)' },
  abs: { label: 'Diserap', color: 'var(--accent)' },
  exh: { label: 'Habis', color: '#f08a3c' },
  dist: { label: 'Distribusi', color: 'var(--bad)' },
  calm: { label: 'Tenang', color: 'var(--muted)' },
};

const secOf = (hms) => +hms.slice(0, 2) * 3600 + +hms.slice(3, 5) * 60 + +hms.slice(6, 8);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

export function classify(s, cfg = CFG) {
  if (s.value < cfg.minValue || s.n < cfg.minTrades) return 'calm';
  const { share, chg, s5 } = s;
  if ((chg >= 3 && share >= 0.5) || (chg >= 1.5 && share >= 0.5 && s5 !== null && s5 < 0.45)) return 'exh';
  if (share <= 0.40 && chg <= -0.5) return 'dist';
  if (share <= 0.45 && chg >= -0.5) return 'abs';
  if (share >= 0.60 && chg < 3 && chg >= -1) return 'acc';
  return 'calm';
}

export function score(s, phase, cfg = CFG) {
  if (phase === 'calm') return 0;
  const flow = clamp01(Math.abs(s.share - 0.5) * 2) * 40;
  const val = clamp01(Math.log10(s.value / cfg.minValue) / 2) * 30;
  const px = phase === 'acc' || phase === 'abs' ? clamp01(1 - Math.abs(s.chg) / 3) * 30 : clamp01(Math.abs(s.chg) / 5) * 30;
  return Math.round(flow + val + px);
}

// Statistik per saham dalam jendela. t = state dari lib/markettape.js (rows terbaru dulu).
export function windowStats(t, cfg = CFG) {
  const out = new Map();
  if (!t.rows.length) return { stats: out, watched: 0, last: null };
  const last = secOf(t.rows[0].time), from = last - cfg.winMin * 60, from5 = last - 5 * 60;
  const seen = new Set();
  for (const r of t.rows) {
    seen.add(r.code);
    const sec = secOf(r.time);
    if (sec < from) continue;
    const s = out.get(r.code) || { code: r.code, buy: 0, sell: 0, buy5: 0, sell5: 0, n: 0, nego: 0, last: r.price, first: r.price };
    if (r.board !== 'RG') { s.nego += r.value; out.set(r.code, s); continue; }
    s.first = r.price;                                   // baris terbaru dulu: yang terakhir ditemui = harga paling awal di jendela
    if (r.side) {
      s.n++;
      if (r.side === 'buy') { s.buy += r.value; if (sec >= from5) s.buy5 += r.value; } else { s.sell += r.value; if (sec >= from5) s.sell5 += r.value; }
    }
    out.set(r.code, s);
  }
  for (const s of out.values()) {
    s.value = s.buy + s.sell; s.net = s.buy - s.sell;
    s.share = s.value > 0 ? s.buy / s.value : 0.5;
    s.s5 = s.buy5 + s.sell5 > 0 ? s.buy5 / (s.buy5 + s.sell5) : null;
    s.chg = s.first > 0 ? ((s.last - s.first) / s.first) * 100 : 0;
  }
  return { stats: out, watched: seen.size, last };
}

// prev = { KODE: { phase, at, from? } } dari pemanggilan sebelumnya (disimpan pemanggil di memori).
// -> { items[], counts{incar,awasi,hindari,pindah,nego,calm}, watched, passed, prev, last }
export function buildPhases(t, prev = {}, now = Date.now(), cfg = CFG) {
  const { stats, watched, last } = windowStats(t, cfg);
  const next = { ...prev };
  const items = [];
  for (const s of stats.values()) {
    const phase = classify(s, cfg);
    const sc = score(s, phase, cfg);
    const p = next[s.code];
    if (!p) next[s.code] = { phase, at: now };
    else if (p.phase !== phase) next[s.code] = { phase, at: now, from: p.phase };
    const q = next[s.code];
    items.push({ ...s, phase, score: sc, from: q.from, movedAt: q.from ? q.at : 0 });
  }
  const tab = (x) => {
    const tabs = [];
    if ((x.phase === 'acc' || x.phase === 'abs') && x.score >= cfg.incar) tabs.push('incar');
    else if ((x.phase === 'acc' || x.phase === 'abs') && x.score >= cfg.awasi) tabs.push('awasi');
    if (x.phase === 'exh' || x.phase === 'dist') tabs.push('hindari');
    if (x.from && now - x.movedAt <= cfg.moveMs && (x.phase !== 'calm' || x.from !== 'calm')) tabs.push('pindah');
    if (x.nego >= cfg.negoMin) tabs.push('nego');
    return tabs;
  };
  const counts = { incar: 0, awasi: 0, hindari: 0, pindah: 0, nego: 0 };
  for (const x of items) { x.tabs = tab(x); for (const k of x.tabs) counts[k]++; }
  const passed = items.filter((x) => x.phase !== 'calm').length;
  return { items, counts, watched, passed, calm: Math.max(0, watched - passed), prev: next, last };
}

// Daftar untuk satu tab, urut skor (Pindah fase: terbaru dulu; Nego: nilai nego terbesar).
export function listFor(res, tabName) {
  const xs = res.items.filter((x) => x.tabs.includes(tabName));
  if (tabName === 'pindah') return xs.sort((a, b) => b.movedAt - a.movedAt || b.score - a.score);
  if (tabName === 'nego') return xs.sort((a, b) => b.nego - a.nego);
  return xs.sort((a, b) => b.score - a.score || b.value - a.value);
}
