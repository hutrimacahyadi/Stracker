// Tape running trade satu saham untuk tab Analisis: CVD, HAKA vs HAKI, dan daftar transaksi.
// Hasil polling berulang digabung tanpa duplikat (trade_number), nilai beli/jual dijumlah PER MENIT
// (mins) supaya ringan disimpan di chrome.storage.local dan bisa dipotong per jendela waktu.
// Bagian murni (tanpa I/O) gampang dites; I/O storage ada di dua fungsi paling bawah.
export const TAPE_MAX = 300;     // baris terbaru yang disimpan di memori untuk tabel
const FULL_PAGE = 70;            // respons selevel ini (dari limit 80) dianggap "halaman penuh": kalau tidak ada yang tumpang tindih, ada transaksi terlewat
const STORE_KEY = 'tapeStore', STORE_KEEP = 12;

// mins: { menitDalamHari: [nilaiBeli, nilaiJual, lotBeli, lotJual] }, hanya papan reguler dengan sisi jelas.
export const newTape = (sym) => ({ sym, day: null, rows: [], maxTn: 0, gaps: 0, since: null, mins: {} });
const minOfDay = (hms) => +hms.slice(0, 2) * 60 + +hms.slice(3, 5);

// parsed = hasil normalizeTape(). Mengubah `t`, mengembalikan jumlah transaksi baru (yang dihitung ke mins).
export function mergeTape(t, parsed) {
  if (!parsed) return 0;
  if (parsed.day && t.day && parsed.day !== t.day) {            // ganti hari: mulai dari nol
    t.rows = []; t.maxTn = 0; t.gaps = 0; t.since = null; t.mins = {};
  }
  if (parsed.day) t.day = parsed.day;
  for (const r of t.rows) r.fresh = false;
  const fresh = parsed.rows.filter((r) => r.tn > t.maxTn);
  const seed = t.rows.length === 0;                             // pembacaan pertama (atau pulih dari storage): tabel diisi penuh
  if (!fresh.length && !seed) return 0;
  // Feed hanya memuat transaksi terbaru. Halaman penuh yang tidak tumpang tindih dengan yang sudah dibaca = ada yang terlewat.
  if (t.maxTn > 0 && fresh.length && fresh.length === parsed.rows.length && (parsed.raw ?? parsed.rows.length) >= FULL_PAGE) t.gaps++;
  for (const r of fresh) {
    if (r.board !== 'RG' || !r.side) continue;
    const m = (t.mins[minOfDay(r.time)] ||= [0, 0, 0, 0]);
    if (r.side === 'buy') { m[0] += r.value; m[2] += r.lot; } else { m[1] += r.value; m[3] += r.lot; }
  }
  if (fresh.length) {
    if (t.since === null) t.since = fresh[fresh.length - 1].time;
    t.maxTn = Math.max(t.maxTn, fresh[0].tn);
  }
  const add = seed ? parsed.rows : fresh;
  for (const r of add) r.fresh = !seed;
  t.rows = add.concat(t.rows).slice(0, TAPE_MAX);
  return fresh.length;
}

// Sumbu waktu bursa: hanya menit yang benar-benar diperdagangkan (jeda siang dibuang).
// idx(m) = jumlah menit bursa yang sudah lewat sebelum menit m (menit di luar sesi dijepit ke tepi), at(i) = kebalikannya.
export function tradingAxis(day) {
  // slot menit s..e inklusif (menit batas seperti 12.00 dan 16.00 tetap bisa memuat transaksi)
  const segs = sessionsFor(day).map((q) => ({ s: q.s, e: q.lim, len: q.lim - q.s + 1 }));
  const total = segs.reduce((a, q) => a + q.len, 0);
  const idx = (m) => segs.reduce((a, q) => a + Math.max(0, Math.min(m - q.s, q.len)), 0);
  const at = (i) => {
    let r = Math.max(0, Math.min(total - 1, i));
    for (const q of segs) { if (r < q.len) return q.s + r; r -= q.len; }
    return segs[segs.length - 1].e;
  };
  return { segs, total, idx, at };
}

// Menit-menit dalam jendela: n = 0 -> seluruh hari; n > 0 -> n MENIT BURSA terakhir dihitung dari data terbaru (bukan jam dinding),
// jadi jeda siang tidak memakan jendela dan setelah market tutup jendela 60 menit tetap menampilkan 60 menit terakhir sesi. Urut naik.
export function windowMins(t, n = 0) {
  const ks = Object.keys(t.mins).map(Number).sort((a, b) => a - b);
  if (!ks.length) return [];
  const last = ks[ks.length - 1];
  const ax = n ? tradingAxis(t.day) : null, li = n ? ax.idx(last) : 0;
  return ks.filter((k) => !n || li - ax.idx(k) < n).map((k) => {
    const [bv, sv, bl, sl] = t.mins[k];
    return { m: k, bv, sv, bl, sl, net: bv - sv };
  });
}
export const lastMin = (t) => { let l = null; for (const k of Object.keys(t.mins)) if (l === null || +k > l) l = +k; return l; };

// CVD = jumlah kumulatif (HAKA - HAKI). Titik awal (0) ditaruh semenit sebelum data pertama supaya garis mulai dari nol.
export function cvdSeries(list) {
  if (!list.length) return [];
  const out = [{ m: list[0].m - 1, cum: 0 }];
  let cum = 0;
  for (const x of list) { cum += x.net; out.push({ m: x.m, cum }); }
  return out;
}

export function ratioStats(list) {
  const s = list.reduce((a, x) => ({ buyVal: a.buyVal + x.bv, sellVal: a.sellVal + x.sv, buyLot: a.buyLot + x.bl, sellLot: a.sellLot + x.sl }),
    { buyVal: 0, sellVal: 0, buyLot: 0, sellLot: 0 });
  const all = s.buyVal + s.sellVal;
  return { ...s, net: s.buyVal - s.sellVal, share: all > 0 ? (s.buyVal / all) * 100 : null, ratio: s.sellVal > 0 ? s.buyVal / s.sellVal : null };
}

// Menit dengan net HAKA terbesar (best) dan net HAKI terbesar (worst); null kalau tidak ada yang positif/negatif.
export function extremes(list) {
  let best = null, worst = null;
  for (const x of list) {
    if (x.net > 0 && (!best || x.net > best.net)) best = x;
    if (x.net < 0 && (!worst || x.net < worst.net)) worst = x;
  }
  return { best, worst };
}

// Sesi bursa (menit sejak 00:00). Jumat: Sesi I 09.00-11.30, Sesi II 14.00-15.50; lainnya 12.00 dan 13.30.
// lim = batas penjumlahan (Sesi II sampai 16.00 supaya pra-penutupan ikut), end = untuk label.
export function sessionsFor(day) {
  const fri = day ? new Date(`${day}T00:00:00Z`).getUTCDay() === 5 : false;
  return fri ? [{ s: 540, end: 690, lim: 690 }, { s: 840, end: 950, lim: 960 }]
             : [{ s: 540, end: 720, lim: 720 }, { s: 810, end: 950, lim: 960 }];
}
// -> [{ s, end, net, has, started }]; started = data sudah melewati awal sesi itu (untuk "belum mulai").
export function sessionStats(list, day, last) {
  return sessionsFor(day).map((q) => {
    const xs = list.filter((x) => x.m >= q.s && x.m <= q.lim);
    return { s: q.s, end: q.end, net: xs.reduce((a, x) => a + x.net, 0), has: xs.length > 0, started: last !== null && last >= q.s };
  });
}

// ---------- simpan/pulihkan (agar total hari ini tidak hilang saat panel ditutup) ----------
export const packTape = (t) => ({ day: t.day, maxTn: t.maxTn, gaps: t.gaps, since: t.since, mins: t.mins, at: Date.now() });
export function restoreTape(sym, e) {
  const t = newTape(sym);
  if (e && e.mins && typeof e.mins === 'object') { t.day = e.day || null; t.maxTn = e.maxTn || 0; t.gaps = e.gaps || 0; t.since = e.since ?? null; t.mins = e.mins; }
  return t;
}
export async function loadTapeEntry(sym) {
  const { [STORE_KEY]: st } = await chrome.storage.local.get(STORE_KEY);
  return st?.[sym] || null;
}
export async function saveTapeEntry(t) {
  const { [STORE_KEY]: st = {} } = await chrome.storage.local.get(STORE_KEY);
  st[t.sym] = packTape(t);
  for (const k of Object.keys(st)) if (st[k].day && t.day && st[k].day !== t.day) delete st[k];     // hari lain dibuang
  const keys = Object.keys(st).sort((a, b) => (st[b].at || 0) - (st[a].at || 0));
  for (const k of keys.slice(STORE_KEEP)) delete st[k];
  await chrome.storage.local.set({ [STORE_KEY]: st });
}

// Saring daftar transaksi: { minLot, side: 'all' | 'buy' | 'sell' }
export function filterTape(rows, { minLot = 0, side = 'all' } = {}) {
  return rows.filter((r) => r.lot >= minLot && (side === 'all' || r.side === side));
}
