// Deteksi pergerakan whale dari broker summary Stockbit (murni, tanpa I/O supaya gampang dites).
// Sumber data: /marketdetectors/{KODE} untuk hari ini (mode NET: broker muncul di sisi beli ATAU jual).
// Data itu kumulatif sejak pembukaan, jadi sinyal dihitung dari SELISIH antar scan (snapshot sebelumnya vs sekarang).
import { BROKERS } from './brokers.js';

export const WHALE_WIN_MIN = 1 * 60 * 1000;     // snapshot pembanding minimal sudah 1 menit
export const WHALE_WIN_MAX = 20 * 60 * 1000;    // lebih tua dari ini dianggap basi (mis. sebelum jeda siang) -> jadi baseline baru
const SHARE_MIN = 0.2;                          // selisih whale harus >= 20% dari nilai transaksi di jendela itu
const SWAP_MATCH = 0.25;                        // beli vs jual dianggap "sepadan" kalau selisih nilainya <= 25%
const SWAP_MAX_MOVE = 0.6;                      // harga bergeser <= 0,6% selama jendela (barang pindah tangan, harga diam)

const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };

// Whale = broker bertipe Whale atau Smartmoney (lihat lib/brokers.js).
export const isWhale = (code) => { const t = BROKERS[String(code).toUpperCase()]?.type; return t === 'Whale' || t === 'Smartmoney'; };

// md = respons /marketdetectors. Hasil: { brokers: { KODE: [netNilaiRp, netLembar] }, value, accdist, price }
export function snapshotFromDetector(md, price, now = Date.now()) {
  const s = md?.data?.broker_summary, d = md?.data?.bandar_detector;
  const brokers = {};
  for (const b of s?.brokers_buy || []) {
    const c = b.netbs_broker_code; if (!c) continue;
    brokers[c] = [Math.abs(num(b.bval)), Math.abs(num(b.blot)) * 100];
  }
  for (const b of s?.brokers_sell || []) {
    const c = b.netbs_broker_code; if (!c) continue;
    brokers[c] = [-Math.abs(num(b.sval)), -Math.abs(num(b.slot)) * 100];
  }
  if (!Object.keys(brokers).length) return null;
  return { t: now, price: price || 0, value: num(d?.value), accdist: d?.broker_accdist || '-', brokers };
}

// Ringkasan kumulatif hari ini untuk ditampilkan di UI.
export function whaleSummary(snap) {
  if (!snap) return null;
  let buy = 0, sell = 0; const buyers = [], sellers = [];
  for (const [c, [v]] of Object.entries(snap.brokers)) {
    if (!isWhale(c)) continue;
    if (v > 0) { buy += v; buyers.push([c, v]); } else if (v < 0) { sell -= v; sellers.push([c, -v]); }
  }
  const top = (a) => a.sort((x, y) => y[1] - x[1]).slice(0, 3).map((x) => x[0]);
  return { net: buy - sell, buy, sell, buyers: top(buyers), sellers: top(sellers), accdist: snap.accdist };
}

// prev/cur = snapshot (snapshotFromDetector). cfg.whaleMinValue = Rp juta.
// Mengembalikan daftar kejadian: { kind: 'in' | 'dist' | 'swap', value, share, brokers, ... }.
export function detectWhale(prev, cur, cfg) {
  if (!prev || !cur) return [];
  const gap = cur.t - prev.t;
  if (gap < WHALE_WIN_MIN || gap > WHALE_WIN_MAX) return [];
  const winValue = cur.value - prev.value;
  if (!(winValue > 0)) return [];                          // tidak ada transaksi baru (atau hari baru -> total mengecil)
  const minV = cfg.whaleMinValue * 1e6;
  const chg = prev.price > 0 && cur.price > 0 ? ((cur.price - prev.price) / prev.price) * 100 : 0;

  // selisih net per broker di jendela ini (Rp). Positif = makin banyak beli, negatif = makin banyak jual.
  const delta = [];
  for (const c of new Set([...Object.keys(prev.brokers), ...Object.keys(cur.brokers)])) {
    const d = (cur.brokers[c]?.[0] || 0) - (prev.brokers[c]?.[0] || 0);
    const l = (cur.brokers[c]?.[1] || 0) - (prev.brokers[c]?.[1] || 0);
    if (d !== 0) delta.push({ c, d, l, whale: isWhale(c) });
  }
  const ev = [];
  const sum = (a) => a.reduce((s, x) => s + Math.abs(x.d), 0);
  const pick = (a) => [...a].sort((x, y) => Math.abs(y.d) - Math.abs(x.d));

  const wBuy = delta.filter((x) => x.whale && x.d > 0), wSell = delta.filter((x) => x.whale && x.d < 0);
  const inV = sum(wBuy), outV = sum(wSell);
  const base = { winValue, chg: Math.round(chg * 100) / 100 };

  // 1) whale masuk besar tiba-tiba: akumulasi whale di jendela >= batas nilai & >= 20% transaksi, harga tidak jatuh
  if (inV >= minV && inV / winValue >= SHARE_MIN && chg >= -0.5) {
    const top = pick(wBuy).slice(0, 3);
    ev.push({ ...base, kind: 'in', value: inV, share: inV / winValue, brokers: top.map((x) => x.c), lots: Math.round(top.reduce((s, x) => s + x.l, 0) / 100) });
  }
  // 2) distribusi: whale jual bersih besar di jendela, atau status accdist berbalik jadi distribusi dengan whale menjual
  const flipDist = /dist/i.test(cur.accdist) && !/dist/i.test(prev.accdist) && outV >= minV / 2;
  if ((outV >= minV && outV / winValue >= SHARE_MIN) || flipDist) {
    const top = pick(wSell).slice(0, 3);
    ev.push({ ...base, kind: 'dist', value: outV, share: outV / winValue, brokers: top.map((x) => x.c), flip: flipDist, lots: Math.round(Math.abs(top.reduce((s, x) => s + x.l, 0)) / 100) });
  }
  // 3) pertukaran barang (indikasi cross): satu broker beli besar dan satu broker jual besar dengan nilai hampir sama,
  //    harga nyaris tidak bergerak, dan minimal salah satunya whale. Ini heuristik dari selisih broker summary,
  //    bukan data papan negosiasi.
  const buyer = pick(delta.filter((x) => x.d > 0))[0], seller = pick(delta.filter((x) => x.d < 0))[0];
  if (buyer && seller && buyer.c !== seller.c && (buyer.whale || seller.whale)) {
    const a = buyer.d, b = -seller.d;
    if (Math.min(a, b) >= minV && Math.min(a, b) / winValue >= SHARE_MIN && Math.abs(a - b) / Math.max(a, b) <= SWAP_MATCH && Math.abs(chg) <= SWAP_MAX_MOVE) {
      ev.push({ ...base, kind: 'swap', value: Math.min(a, b), share: Math.min(a, b) / winValue, brokers: [buyer.c, seller.c], buyer: buyer.c, seller: seller.c, lots: Math.round(Math.min(buyer.l, -seller.l) / 100) });
    }
  }
    // swap lebih spesifik: kalau broker yang sama sudah terbaca sebagai pertukaran, jangan dobel dengan masuk/distribusi
  const sw = ev.find((e) => e.kind === 'swap');
  return sw ? ev.filter((e) => e.kind === 'swap' || !(sw.brokers.includes(e.brokers[0]) && e.value <= sw.value * 1.3)) : ev;
}

// Broker pembeli/penjual terbesar untuk ditampilkan di TradeBook Scanner & Transaksi besar.
// today  = net beli/jual kumulatif sejak pembukaan (top 3 broker, semua tipe).
// recent = selisih sejak scan sebelumnya (hanya kalau snapshot pembanding <= 20 menit dan selisih >= Rp10 juta).
// PENTING: ini net per broker dari broker summary, BUKAN broker di tiap transaksi besar (data running trade per transaksi
// tidak tersedia). Broker yang tampil adalah yang paling banyak membeli/menjual pada rentang itu, bukan pasti pelaku order tsb.
const RECENT_MIN = 10e6;
export function brokerFlow(prev, cur) {
  if (!cur) return null;
  const top = (map, sign, min = 0) => Object.entries(map)
    .filter(([, v]) => v * sign > min).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3).map(([c, v]) => [c, Math.abs(v)]);
  const now = Object.fromEntries(Object.entries(cur.brokers).map(([c, v]) => [c, v[0]]));
  const out = { today: { buy: top(now, 1), sell: top(now, -1) }, recent: null };
  const gap = prev ? cur.t - prev.t : 0;
  if (prev && gap > 0 && gap <= WHALE_WIN_MAX) {
    const d = {};
    for (const c of new Set([...Object.keys(prev.brokers), ...Object.keys(cur.brokers)])) {
      const dv = (cur.brokers[c]?.[0] || 0) - (prev.brokers[c]?.[0] || 0);
      if (dv) d[c] = dv;
    }
    const buy = top(d, 1, RECENT_MIN), sell = top(d, -1, RECENT_MIN);
    if (buy.length || sell.length) out.recent = { buy, sell, mins: Math.max(1, Math.round(gap / 60000)) };
  }
  return out;
}
