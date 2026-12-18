// Bubble Tape: tiap gelembung = satu ORDER AGRESIF (HAKA = beli menyambar offer, HAKI = jual menghantam bid), besar = nilai rupiah.
// Untuk membaca jejak "smart money": order besar yang berulang di sisi yang sama, di mana harga bergerak relatif terhadap VWAP HAKA/HAKI,
// (CVD punya kartu tersendiri di bagian Running Trade).
//
// Sumber data = running trade yang sama dengan Running Trade / Footprint (hasil normalizeTape()), jadi TIDAK ada request tambahan.
// Beda dengan lib/tape.js (yang hanya menyimpan jumlah per menit), di sini transaksi disimpan satu per satu supaya bisa digambar.
//
// "Order agresif" = transaksi berurutan dengan sisi yang sama pada detik yang sama digabung jadi satu (satu sapuan antrean).
// Ini penyederhanaan buatan Stracker: feed Stockbit tidak memberi ID order, jadi sapuan satu order yang pecah di beberapa harga
// dan sapuan beberapa order kecil pada detik yang sama tidak bisa dibedakan.
//
// Penyimpanan dibatasi (BB_CAP transaksi per saham). Kalau penuh, transaksi bernilai kecil dibuang lebih dulu, dan batas nilai
// terkecil yang masih disimpan dicatat di `min` supaya tampilan bisa memberi tahu. Total (VWAP, POC hari ini, jumlah order,
// nilai) dihitung dari SEMUA transaksi lewat penghitung terpisah, jadi tidak ikut terpotong.
// Bagian murni (tanpa DOM/I-O) ada di atas, I/O storage di bawah. Semua heuristik ada di BB_CFG.
import { tradingAxis } from './tape.js';
import { tickSize } from './footprint.js';
import { rpId, rpSigned, idDec } from './rtview.js';

export const BB_CAP = 4000;
export const BB_CFG = {
  big: 100e6,          // order dianggap "besar" (chip >= Rp100 jt, hitungan order besar)
  minValue: 200e6,     // nilai transaksi minimum di jendela supaya fase dinilai (di bawah ini = TENANG)
  minMins: 5,          // minimal menit yang ada transaksi
  maxDraw: 2500,       // gelembung yang digambar paling banyak (yang terbesar dulu)
  breathe: 24,         // order besar (>= big) terbanyak yang "bernapas"
  ripple: 8,           // di antaranya, yang terbesar juga memancarkan cincin
  breatheMs: 2400,
};
const STORE_KEY = 'bubbleStore', STORE_KEEP = 6;
const FULL_PAGE = 70;                         // sama dengan tape.js: halaman penuh tanpa tumpang tindih = ada transaksi terlewat

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const secOf = (hms) => +hms.slice(0, 2) * 3600 + +hms.slice(3, 5) * 60 + +hms.slice(6, 8);
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m) % 60).padStart(2, '0')}`;
export const hmsOf = (s) => `${hm(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
export const pxId = (p) => (Number.isInteger(p) ? p.toLocaleString('id-ID') : p.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const rpS = (v) => rpId(v).replace('Rp ', 'Rp');
const escA = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// trades: [[detik, harga, lot, sisi(1 beli | 0 jual)]] kronologis. lv: { harga: [nilaiBeli, nilaiJual] } semua transaksi.
export const newBubble = (sym) => ({
  sym, day: null, maxTn: 0, gaps: 0, min: 0, trades: [], lv: {},
  bv: 0, sv: 0, bl: 0, sl: 0, nTrx: 0, nOrd: 0, lastSide: -1, lastSec: -1, lastSecAll: null, lastPrice: null, firstPrice: null, hi: 0, lo: 0,
});

// parsed = hasil normalizeTape(). Mengubah `b`, mengembalikan jumlah transaksi baru yang dihitung.
export function mergeBubbles(b, parsed) {
  if (!parsed) return 0;
  if (parsed.day && b.day && parsed.day !== b.day) Object.assign(b, newBubble(b.sym), { day: parsed.day });
  if (parsed.day) b.day = parsed.day;
  const fresh = parsed.rows.filter((r) => r.tn > b.maxTn);
  if (!fresh.length) return 0;
  if (b.maxTn > 0 && fresh.length === parsed.rows.length && (parsed.raw ?? parsed.rows.length) >= FULL_PAGE) b.gaps++;
  let n = 0, maxTn = b.maxTn;
  for (const r of fresh.slice().sort((a, c) => a.tn - c.tn)) {          // kronologis
    if (r.tn > maxTn) maxTn = r.tn;
    if (r.board !== 'RG' || !r.side) continue;
    const sec = secOf(r.time), buy = r.side === 'buy' ? 1 : 0;
    const v = r.value;
    if (buy) { b.bv += v; b.bl += r.lot; } else { b.sv += v; b.sl += r.lot; }
    const cell = (b.lv[r.price] ||= [0, 0]);
    cell[buy ? 0 : 1] += v;
    if (buy !== b.lastSide || sec !== b.lastSec) b.nOrd++;
    b.lastSide = buy; b.lastSec = sec; b.lastSecAll = Math.max(b.lastSecAll ?? 0, sec);
    b.nTrx++;
    if (b.firstPrice === null) { b.firstPrice = r.price; b.hi = r.price; b.lo = r.price; }
    b.lastPrice = r.price;
    if (r.price > b.hi) b.hi = r.price;
    if (r.price < b.lo) b.lo = r.price;
    if (v >= b.min) b.trades.push([sec, r.price, r.lot, buy]);
    n++;
  }
  b.maxTn = maxTn;
  if (b.trades.length > BB_CAP) compact(b);
  return n;
}

// Buang transaksi bernilai kecil sampai muat BB_CAP * 0.8 (urutan kronologis dipertahankan).
function compact(b) {
  const val = (t) => t[1] * t[2] * 100;
  const idx = b.trades.map((_, i) => i).sort((x, y) => val(b.trades[y]) - val(b.trades[x]));
  const keep = new Set(idx.slice(0, Math.floor(BB_CAP * 0.8)));
  const cut = val(b.trades[idx[Math.floor(BB_CAP * 0.8) - 1]]);
  b.min = Math.max(b.min, cut);
  b.trades = b.trades.filter((_, i) => keep.has(i));
}

// ---------- jendela & order ----------
// range = 0 (seluruh hari) | n menit BURSA terakhir dari data terbaru (jeda siang tidak dihitung, sama dengan lib/tape.js).
export function windowSec(b, range) {
  if (!range || b.lastSecAll === null) return 0;
  const ax = tradingAxis(b.day), last = Math.floor(b.lastSecAll / 60);
  return ax.at(ax.idx(last) - (range - 1)) * 60;
}

// Gabungkan transaksi berurutan (sisi sama, detik sama) menjadi satu order. minValue menyaring SETELAH digabung.
export function buildOrders(b, { fromSec = 0, minValue = 0 } = {}) {
  const out = [];
  let cur = null;
  for (const [sec, price, lot, side] of b.trades) {
    if (sec < fromSec) { cur = null; continue; }
    const v = price * lot * 100;
    if (cur && cur.side === side && cur.sec === sec) { cur.value += v; cur.lot += lot; cur.pv += price * v; cur.n++; }
    else { cur = { sec, side, value: v, lot, pv: price * v, n: 1, price }; out.push(cur); }
  }
  for (const o of out) o.price = o.pv / o.value;
  return minValue > 0 ? out.filter((o) => o.value >= minValue) : out;
}

// VWAP HAKA/HAKI dan POC (harga dengan nilai terbesar). Seluruh hari -> dari penghitung (tidak terpotong); jendela -> dari transaksi tersimpan.
export function levels(b, fromSec) {
  let vb, vs, poc = null;
  if (!fromSec) {
    vb = b.bl > 0 ? b.bv / (b.bl * 100) : null;
    vs = b.sl > 0 ? b.sv / (b.sl * 100) : null;
    let best = 0;
    for (const [p, [x, y]] of Object.entries(b.lv)) if (x + y > best) { best = x + y; poc = +p; }
  } else {
    let bq = 0, bvv = 0, sq = 0, svv = 0; const lv = new Map();
    for (const [sec, price, lot, side] of b.trades) {
      if (sec < fromSec) continue;
      const v = price * lot * 100;
      if (side) { bvv += v; bq += lot * 100; } else { svv += v; sq += lot * 100; }
      lv.set(price, (lv.get(price) || 0) + v);
    }
    vb = bq > 0 ? bvv / bq : null; vs = sq > 0 ? svv / sq : null;
    let best = 0;
    for (const [p, v] of lv) if (v > best) { best = v; poc = p; }
  }
  return { vb, vs, poc };
}

// ---------- analisis ----------
export const BB_PHASES = {
  markup: { label: 'MARKUP', cls: 'pos', tip: 'HAKA dominan dan harga sudah naik (>= 1,5%): pembeli agresif sedang mendorong harga.' },
  acc: { label: 'AKUMULASI', cls: 'pos', tip: 'HAKA dominan tetapi harga masih tenang (naik < 1,5%): pembelian besar belum mengangkat harga.' },
  abs: { label: 'DISERAP', cls: 'info', tip: 'HAKI banyak tetapi harga bertahan: jualan agresif diserap pembeli.' },
  dist: { label: 'DISTRIBUSI', cls: 'neg', tip: 'HAKI dominan dan harga ikut turun (<= -0,5%).' },
  mdown: { label: 'MARKDOWN', cls: 'neg', tip: 'HAKI dominan dan harga turun tajam (<= -1,5%): penjual agresif sedang menekan harga.' },
  calm: { label: 'TENANG', cls: 'muted', tip: 'Nilai transaksi atau jumlah menit aktif di jendela ini terlalu kecil untuk dinilai, atau tidak masuk pola mana pun.' },
};

// list = windowMins() dari lib/tape.js; orders = buildOrders() di jendela yang sama.
// Fase + skor 0-100 = kekuatan arus (40) + kekonsistenan menit searah (30) + dominasi order besar searah (30).
export function analyze(list, orders, cfg = BB_CFG) {
  const buy = list.reduce((a, x) => a + x.bv, 0), sell = list.reduce((a, x) => a + x.sv, 0), total = buy + sell;
  const share = total > 0 ? buy / total : null;
  const up = list.filter((x) => x.net > 0).length, down = list.filter((x) => x.net < 0).length, mins = list.length;
  const first = orders.length ? orders[0].price : null, last = orders.length ? orders[orders.length - 1].price : null;
  const chg = first && last ? (last / first - 1) * 100 : 0;
  let bigBuy = 0, bigSell = 0, nBigBuy = 0, nBigSell = 0;
  for (const o of orders) if (o.value >= cfg.big) { if (o.side) { bigBuy += o.value; nBigBuy++; } else { bigSell += o.value; nBigSell++; } }
  let phase = 'calm';
  if (share !== null && total >= cfg.minValue && mins >= cfg.minMins) {
    if (share >= 0.55 && chg >= 1.5) phase = 'markup';
    else if (share >= 0.58 && chg >= -1 && chg < 1.5) phase = 'acc';
    else if (share <= 0.42 && chg <= -1.5) phase = 'mdown';
    else if (share <= 0.45 && chg <= -0.5) phase = 'dist';
    else if (share <= 0.45 && chg > -0.5) phase = 'abs';
  }
  const dirBuy = share !== null && share >= 0.5;
  const aligned = dirBuy ? up : down;
  const bigTot = bigBuy + bigSell, bigShare = bigTot > 0 ? bigBuy / bigTot : 0.5;
  const bigAgree = dirBuy ? bigShare > 0.5 : bigShare < 0.5;
  let score = 0;
  if (phase !== 'calm') {
    const flow = clamp01(Math.abs(share - 0.5) / 0.25) * 40;
    const pers = clamp01(((mins ? aligned / mins : 0) - 0.4) / 0.4) * 30;
    const bigPts = bigAgree ? clamp01(Math.abs(bigShare - 0.5) / 0.25) * 30 : 0;
    score = Math.round(flow + pers + bigPts);
  }
  return { phase, score, share, chg, buy, sell, up, down, mins, aligned, dirBuy, bigBuy, bigSell, nBigBuy, nBigSell, first, last };
}

// Kalimat bacaan singkat (maks. 4) dari angka yang sama dengan lencana. Bukan rekomendasi: murni deskripsi kondisi arus.
export function insights(a, lv, orders, list, poc = lv.poc) {
  const out = [];
  const last = a.last;
  if (last && lv.vb) {
    if (last > lv.vb) out.push({ tone: 'pos', text: `Harga ${pxId(last)} di atas VWAP HAKA ${pxId(lv.vb)}: rata-rata pembeli agresif sedang untung, tekanan beli masih dominan.` });
    else out.push({ tone: lv.vs && last < lv.vs ? 'neg' : 'warn', text: `Harga ${pxId(last)} di bawah VWAP HAKA ${pxId(lv.vb)}${lv.vs && last < lv.vs ? ` dan VWAP HAKI ${pxId(lv.vs)}: penjual agresif memegang kendali` : ': pembeli agresif rata-rata sedang rugi, momentum beli melemah'}.` });
  }
  const tail = list.slice(-30), tnet = tail.reduce((s, x) => s + x.net, 0);
  const tailOrders = orders.filter((o) => o.sec >= (tail.length ? tail[0].m * 60 : 0));
  const tChg = tailOrders.length > 1 ? (tailOrders[tailOrders.length - 1].price / tailOrders[0].price - 1) * 100 : 0;
  if (tail.length >= 10) {
    if (tChg >= 0.5 && tnet < 0) out.push({ tone: 'neg', text: `Divergensi: harga naik ${idDec(tChg, 1)}% dalam ${tail.length} menit terakhir, tetapi HAKI lebih besar (net ${rpSigned(tnet)}). Waspada distribusi ke pembeli ritel.` });
    else if (tChg <= -0.5 && tnet > 0) out.push({ tone: 'pos', text: `Divergensi: harga turun ${idDec(Math.abs(tChg), 1)}% dalam ${tail.length} menit terakhir, tetapi HAKA lebih besar (net ${rpSigned(tnet)}). Kemungkinan ada yang menyerap penurunan.` });
  }
  if (a.nBigBuy + a.nBigSell > 0) {
    const cmp = a.bigBuy >= a.bigSell ? 'pos' : 'neg';
    out.push({ tone: cmp, text: `${a.nBigBuy + a.nBigSell} order besar (≥ ${rpS(BB_CFG.big)}): ${a.nBigBuy} HAKA senilai ${rpS(a.bigBuy)} vs ${a.nBigSell} HAKI senilai ${rpS(a.bigSell)}.` });
  }
  if (poc && last) {
    const t = tickSize(poc);
    if (last > poc + t) out.push({ tone: 'muted', text: `POC ${pxId(poc)} (harga dengan transaksi paling ramai) ada di bawah harga: area itu berpotensi jadi support.` });
    else if (last < poc - t) out.push({ tone: 'muted', text: `POC ${pxId(poc)} ada di atas harga: area itu berpotensi jadi resisten.` });
    else out.push({ tone: 'muted', text: `Harga sedang berada di POC ${pxId(poc)}, area dengan transaksi paling ramai.` });
  }
  return out.slice(0, 4);
}

// ---------- grafik (SVG sebagai string; kelas dipoles di app.css) ----------
export function bbGeom(width) {
  const W = Math.max(320, Math.floor(width || 720));
  const H = Math.round(Math.min(470, Math.max(290, W * 0.37)));
  return { W, H, x0: 6, x1: W - 64, y0: 16, y1: H - 26, ly: H - 8 };
}

// Pemetaan waktu -> x untuk grafik gelembung.
function makeX(day, range, lastMin, g) {
  const ax = tradingAxis(day);
  const a = range ? ax.at(ax.idx(lastMin) - (range - 1)) : ax.segs[0].s;
  const b = range ? lastMin + 1 : ax.segs[ax.segs.length - 1].e + 1;
  const ia = ax.idx(a), tot = Math.max(1, ax.idx(b) - ia), pw = g.x1 - g.x0;
  const xs = (m) => g.x0 + clamp01((ax.idx(m) - ia) / tot) * pw;
  let seam = null;
  const [s1, s2] = ax.segs;
  if (s2 && a < s1.e && b > s2.s) seam = xs(s1.e);
  return { ax, a, b, xs, seam };
}

function xTicks(X, range, g) {
  const { ax, a, b, xs, seam } = X;
  const ts = [];
  if (!range) ax.segs.forEach((q, qi) => { ts.push(q.s); for (let t = Math.ceil((q.s + 1) / 60) * 60; t <= q.e; t += 60) if (qi === ax.segs.length - 1 || t < q.e) ts.push(t); });
  else { const step = range >= 60 ? 15 : 10; for (let t = Math.ceil(a / step) * step; t <= b; t += step) if (ax.segs.some((q) => t >= q.s && t <= q.e)) ts.push(t); }
  let prev = -1e9;
  const out = [];
  for (const t of ts) {
    const x = xs(t);
    if (seam !== null && Math.abs(x - seam) < 34) continue;
    if (x - prev < 40 || x > g.x1 - 14) continue;
    prev = x; out.push({ x: Math.max(g.x0 + 14, x), label: hm(t) });
  }
  if (seam !== null) out.push({ x: seam, label: 'istirahat', seam: true });
  return out;
}

function priceTicks(lo, hi, tk, want = 6) {
  let step = (hi - lo) / want;
  const mag = 10 ** Math.floor(Math.log10(step || 1));
  step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step) || mag * 10;
  step = Math.max(tk, Math.ceil(step / tk - 1e-9) * tk);
  const out = [];
  for (let p = Math.ceil(lo / step - 1e-9) * step; p <= hi + 1e-9; p += step) out.push(Math.round(p * 100) / 100);
  return out;
}

// Garis harga: VWAP per keranjang waktu, dihaluskan dengan kurva monoton (tidak melewati titik data, jadi tidak ada puncak palsu).
// Diputus di jeda siang. orders urut waktu -> string atribut `d` untuk <path>.
export function priceLine(orders, xs, ys, stepSec, breakSec) {
  const segs = [[]];
  let key = null, pv = 0, v = 0, sx = 0, after = false;
  const flush = () => { if (v > 0) segs[segs.length - 1].push([xs(sx / v / 60), ys(pv / v)]); pv = v = sx = 0; };
  for (const o of orders) {
    const late = breakSec != null && o.sec > breakSec, k = `${late}:${Math.floor(o.sec / stepSec)}`;
    if (k !== key) { flush(); key = k; if (late && !after) { after = true; segs.push([]); } }
    pv += o.price * o.value; sx += o.sec * o.value; v += o.value;
  }
  flush();
  const f = (n) => n.toFixed(1);
  return segs.filter((p) => p.length > 1).map((p) => {
    const d = p.slice(1).map((q, i) => (q[1] - p[i][1]) / ((q[0] - p[i][0]) || 1));      // kemiringan antar titik
    const m = p.map((_, i) => {
      const a = d[i - 1] ?? d[i], c = d[i] ?? d[i - 1];
      return a * c <= 0 ? 0 : (2 * a * c) / (a + c);                                    // rata-rata harmonik (monoton)
    });
    return `M${f(p[0][0])},${f(p[0][1])}` + p.slice(1).map((q, i) => {
      const h = (q[0] - p[i][0]) / 3;
      return `C${f(p[i][0] + h)},${f(p[i][1] + m[i] * h)} ${f(q[0] - h)},${f(q[1] - m[i + 1] * h)} ${f(q[0])},${f(q[1])}`;
    }).join('');
  }).join('');
}

// orders: seluruh order di jendela (urut waktu). o = { day, range, width, cut (detik | null), lv, last, lastMin, minValue }
// -> { svg, hits, geom }. `cut` dipakai Putar ulang sesi: hanya order sampai detik itu yang digambar, skala tetap dari seluruh jendela.
export function bubbleChart(orders, o) {
  const g = bbGeom(o.width);
  const X = makeX(o.day, o.range, o.lastMin, g);
  const { xs, seam } = X;
  const pool = o.minValue ? orders.filter((x) => x.value >= o.minValue) : orders;
  if (!pool.length) return { svg: '', hits: [], geom: g, empty: true };

  const tk = tickSize(o.last || pool[0].price);
  const prices = pool.map((x) => x.price);
  for (const p of [o.lv.vb, o.lv.vs, o.lv.poc, o.last]) if (p) prices.push(p);
  let lo = Math.min(...prices), hi = Math.max(...prices);
  if (hi - lo < tk * 4) { const mid = (hi + lo) / 2; lo = mid - tk * 3; hi = mid + tk * 3; }
  const padv = (hi - lo) * 0.07; lo -= padv; hi += padv;
  const ys = (p) => g.y1 - ((p - lo) / (hi - lo)) * (g.y1 - g.y0);
  const vmax = Math.max(...pool.map((x) => x.value));
  const dens = Math.max(0.5, Math.min(1, Math.sqrt(1200 / pool.length)));     // makin banyak order, makin kecil gelembung terbesar
  const rMax = Math.max(14, Math.min(36, (g.y1 - g.y0) * 0.1)) * dens;
  const rOf = (v) => 2.2 + (rMax - 2.2) * Math.sqrt(v / vmax);

  const drawn = (o.cut == null ? pool : pool.filter((x) => x.sec <= o.cut))
    .slice().sort((p, q) => q.value - p.value).slice(0, BB_CFG.maxDraw);
  let topB = null, topS = null;
  for (const x of drawn) { if (x.side) { if (!topB || x.value > topB.value) topB = x; } else if (!topS || x.value > topS.value) topS = x; }

  // grid & sumbu harga
  const grid = priceTicks(lo, hi, tk).map((p) => `<line class="bb-gl" x1="${g.x0}" x2="${g.x1}" y1="${ys(p).toFixed(1)}" y2="${ys(p).toFixed(1)}"/><text class="bb-yl" x="${g.x1 + 8}" y="${(ys(p) + 4).toFixed(1)}">${pxId(p)}</text>`).join('');
  const seamBand = seam !== null ? `<rect class="bb-seam" x="${(seam - 16).toFixed(1)}" y="${g.y0}" width="32" height="${g.y1 - g.y0}"/>` : '';
  const xa = Math.max(g.x0, Math.min(g.x1 - 4, xs(Math.min(...pool.map((x) => x.sec)) / 60) - 4));   // garis acuan mulai dari data pertama, bukan dari tepi kiri
  let poc = '';
  if (o.lv.poc) { const y1 = ys(o.lv.poc + tk / 2), y2 = ys(o.lv.poc - tk / 2), h = Math.max(6, y2 - y1); poc = `<rect class="bb-poc" x="${xa.toFixed(1)}" y="${(ys(o.lv.poc) - h / 2).toFixed(1)}" width="${(g.x1 - xa).toFixed(1)}" height="${h.toFixed(1)}"/>`; }
  const vline = (p, cls) => (p ? `<line class="${cls}" x1="${xa.toFixed(1)}" x2="${g.x1}" y1="${ys(p).toFixed(1)}" y2="${ys(p).toFixed(1)}"/>` : '');

  // gelembung: yang besar di bawah supaya yang kecil tetap terlihat
  const hits = [];
  // napas: hanya order besar teratas. Jeda negatif diambil dari jam, jadi gambar ulang tiap refresh tidak mengulang animasi dari awal.
  const now = Date.now(), ripples = [];
  const bubbles = drawn.map((x, i) => {
    const cx = xs(x.sec / 60), cy = ys(x.price), r = rOf(x.value);
    hits.push({ x: cx, y: cy, r, side: x.side, sec: x.sec, price: x.price, lot: x.lot, value: x.value, n: x.n });
    const side = x.side ? 'bb-haka' : 'bb-haki';
    const at = `cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}"`;
    if (!o.breathe || i >= BB_CFG.breathe || x.value < BB_CFG.big) return `<circle class="bb ${side}" ${at}/>`;
    const delay = `animation-delay:-${((now + x.sec * 137) % BB_CFG.breatheMs) / 1000}s`;
    if (i < BB_CFG.ripple) ripples.push(`<circle class="bb-ripple ${x.side ? 'buy' : 'sell'}" ${at} style="${delay}"/>`);
    const amp = (1.1 + 0.14 * Math.sqrt(x.value / vmax)).toFixed(3);       // makin besar nilainya, makin dalam napasnya
    return `<circle class="bb ${side} bb-breathe" ${at} style="--bbs:${amp};${delay}"/>`;
  }).join('');

  // garis harga dihitung dari SEMUA order (tidak ikut filter >= Rp100 jt), mengikuti Putar ulang
  const d = o.line ? priceLine(o.cut == null ? orders : orders.filter((x) => x.sec <= o.cut), xs, ys, o.range ? 60 : 180, seam !== null ? X.ax.segs[0].e * 60 + 59 : null) : '';
  const line = d ? `<path class="bb-px-bg" d="${d}"/><path class="bb-px" d="${d}"/>` : '';

  // sorotan + label untuk HAKA/HAKI terbesar
  const mark = (t, cls, name) => {
    if (!t) return '';
    const cx = xs(t.sec / 60), cy = ys(t.price), r = rOf(t.value);
    const lblW = 150;
    const tx = Math.max(g.x0 + lblW / 2, Math.min(g.x1 - lblW / 2, cx));
    let ty = cy - r - 7; if (ty < g.y0 + 8) ty = cy + r + 14;
    const halo = `<circle class="bb-halo ${cls}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r + 7).toFixed(1)}"/>`;
    return `${halo}<text class="bb-lbl ${cls}" x="${tx.toFixed(1)}" y="${ty.toFixed(1)}">${name} ${rpS(t.value)} · ${hm(t.sec / 60)}</text>`;
  };

  // harga terakhir
  const ly = ys(o.last || pool[pool.length - 1].price);
  const lastTag = `<rect class="bb-last" x="${g.x1 + 2}" y="${(ly - 9).toFixed(1)}" width="58" height="18" rx="3"/><text class="bb-lastt" x="${g.x1 + 31}" y="${(ly + 4).toFixed(1)}">${pxId(o.last || pool[pool.length - 1].price)}</text>`;

  const xl = xTicks(X, o.range, g).map((t) => `<text class="bb-xl${t.seam ? ' sm' : ''}" x="${t.x.toFixed(1)}" y="${g.ly}">${t.label}</text>`).join('');
  const cur = o.cut != null ? `<line class="bb-cur" x1="${xs(o.cut / 60).toFixed(1)}" x2="${xs(o.cut / 60).toFixed(1)}" y1="${g.y0}" y2="${g.y1}"/><text class="bb-curt" x="${Math.min(g.x1 - 22, xs(o.cut / 60)).toFixed(1)}" y="${g.y0 - 3}">${hmsOf(Math.floor(o.cut))}</text>` : '';

  const svg = `<svg class="bbsvg" viewBox="0 0 ${g.W} ${g.H}" width="${g.W}" height="${g.H}" role="img" aria-label="Bubble Tape: gelembung order agresif HAKA dan HAKI">
    ${seamBand}${grid}${poc}${vline(o.lv.vs, 'bb-vws')}${vline(o.lv.vb, 'bb-vwb')}${bubbles}${ripples.join('')}${line}${mark(topB, 'buy', 'HAKA')}${mark(topS, 'sell', 'HAKI')}${cur}${lastTag}${xl}
  </svg>`;
  return { svg, hits, geom: g, shown: drawn.length, total: pool.length };
}

// ---------- simpan/pulihkan (agar order hari ini tidak hilang saat panel ditutup) ----------
export const packBubble = (b) => ({ ...b, sym: undefined, at: Date.now() });
export function restoreBubble(sym, e) {
  const b = newBubble(sym);
  if (e && Array.isArray(e.trades) && e.lv && typeof e.lv === 'object') Object.assign(b, e, { sym, at: undefined });
  return b;
}
export async function loadBubbleEntry(sym) {
  const { [STORE_KEY]: st } = await chrome.storage.local.get(STORE_KEY);
  return st?.[sym] || null;
}
export async function saveBubbleEntry(b) {
  const { [STORE_KEY]: st = {} } = await chrome.storage.local.get(STORE_KEY);
  st[b.sym] = packBubble(b);
  for (const k of Object.keys(st)) if (st[k].day && b.day && st[k].day !== b.day) delete st[k];     // hari lain dibuang
  const keys = Object.keys(st).sort((x, y) => (st[y].at || 0) - (st[x].at || 0));
  for (const k of keys.slice(STORE_KEEP)) delete st[k];
  await chrome.storage.local.set({ [STORE_KEY]: st });
}

export { escA };
