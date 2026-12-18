// Tekanan orderbook + skor momentum untuk daftar Hot (murni, tanpa I/O).
import { getFraksi } from './calc.js';

// ob = hasil normalizeOrderbook (bids urut naik-harga-turun, offers urut harga-naik).
export function pressure(ob) {
  const bids = ob?.bids || [], offers = ob?.offers || [], price = ob?.close || 0;
  const sum5 = (a) => a.slice(0, 5).reduce((s, x) => s + x.volume, 0);
  const b5 = sum5(bids), o5 = sum5(offers);
  const tick = getFraksi(price || bids[0]?.price || offers[0]?.price || 0);
  const both = bids.length > 0 && offers.length > 0;
  const araLocked = ob?.ara > 0 && price >= ob.ara && offers.length === 0;     // ARA terkunci: antrean jual kosong
  const arbLocked = ob?.arb > 0 && price > 0 && price <= ob.arb && bids.length === 0;   // ARB terkunci: antrean beli kosong
  const bidAsk = !both && !araLocked && !arbLocked ? null : o5 > 0 ? Math.round((b5 / o5) * 100) / 100 : b5 > 0 ? 99 : null;
  return {
    bid: bids[0]?.price ?? null, offer: offers[0]?.price ?? null, ara: ob?.ara || null, arb: ob?.arb || null,   // dipakai rencana trade
    bidAsk,                                                                    // total 5 bid teratas / 5 offer teratas
    spreadTk: both ? Math.round((offers[0].price - bids[0].price) / tick) : null,
    thin: bidAsk !== null && bidAsk >= 2 && !araLocked,                        // offer tipis: sedikit antrean jual di atas harga
    araGap: ob?.ara > 0 && price > 0 ? Math.round(((ob.ara - price) / price) * 1000) / 10 : null,
    araLocked, arbLocked,
  };
}

// Skor 0-100: lonjakan cepat (35) + volume beli anomali (35) + tekanan bid (20) + kenaikan harian (10), minus penalti.
// Null = tidak layak dikejar (ARA terkunci).
export function momentumScore(q, cfg) {
  if (q.araLocked) return null;
  let s = 0;
  s += Math.min(Math.max(q.jump || 0, 0) / cfg.jumpPct, 2) / 2 * 35;
  if (q.vol?.buy) s += Math.min(q.vol.x / cfg.volMult, 2) / 2 * 35;
  if (q.bidAsk != null) s += Math.min(Math.max(q.bidAsk - 1, 0) / 2, 1) * 20;
  if (q.pct > 0) s += Math.min(q.pct / cfg.minPct, 1) * 10;
  if (q.spreadTk > 3) s -= 10;                      // spread lebar = sulit scalping
  if (q.araGap !== null && q.araGap !== undefined && q.araGap < 1) s -= 5;   // ruang naik tinggal sedikit
  return Math.max(0, Math.min(100, Math.round(s)));
}

// Geser harga n tick mengikuti fraksi IDX (fraksi bisa berubah di batas 200/500/2000/5000). `cap` = batas atas (ARA).
function stepPrice(p, n, cap = Infinity) {
  let ticks = 0;
  for (let i = 0; i < Math.abs(n); i++) {
    const next = n > 0 ? p + getFraksi(p) : p - getFraksi(p - 1);
    if (n > 0 ? next > cap : next < 1) break;
    p = next; ticks++;
  }
  return { price: p, ticks };
}

// Rencana scalping berbasis tick: entry di offer terbaik, stop N tick di bawah, target N x R:R tick di atas
// (dibatasi ARA). R:R dihitung bersih setelah biaya round-trip (cfg.feePct, % dari nilai transaksi).
// verdict: 'layak' | 'marginal' | 'skip'. Null = tidak ada rencana (ARA terkunci / harga kosong).
export function tradePlan(q, cfg) {
  if (q.araLocked || !(q.price > 0)) return null;
  const entry = q.offer || q.price;
  const stopTk = Math.max(1, Math.round(cfg.stopTk));
  const stop = stepPrice(entry, -stopTk).price;
  const tp = stepPrice(entry, Math.max(stopTk + 1, Math.round(stopTk * cfg.rr)), q.ara || Infinity);
  const fee = entry * (cfg.feePct / 100);
  const risk = entry - stop + fee, reward = tp.price - entry - fee;
  const rrNet = risk > 0 ? Math.round((reward / risk) * 100) / 100 : 0;
  let verdict = 'layak', reason = '';
  if (tp.ticks < 1) { verdict = 'skip'; reason = 'ruang ke ARA habis'; }
  else if (q.spreadTk > 3) { verdict = 'skip'; reason = 'spread lebar'; }
  else if (rrNet < 0.9) { verdict = 'skip'; reason = 'biaya memakan target'; }
  else if (rrNet < 1.2 || q.spreadTk > 2 || tp.ticks < stopTk) { verdict = 'marginal'; reason = q.spreadTk > 2 ? 'spread ' + q.spreadTk + ' tick' : tp.ticks < stopTk ? 'target dipotong ARA' : 'R:R tipis'; }
  const lots = cfg.riskRp > 0 && risk > 0 ? Math.floor(cfg.riskRp / (risk * 100)) : null;   // 1 lot = 100 lembar
  return { entry, stop, tp: tp.price, stopTk, tpTk: tp.ticks, rrNet, verdict, reason, lots };
}

// ---------- Konfirmasi multi-sinyal ----------
// Menghitung berapa sumber data yang searah: harga (lonjakan ±3 mnt), volume, antrean orderbook, whale, dan tren harian.
// Sumber yang datanya belum ada dilewati (tidak dihitung). BUKAN prediksi: hanya menunjukkan apakah sinyalnya sepakat.
//   kind 'naik'    : >= 3 sumber searah naik dan tidak ada yang berlawanan
//   kind 'turun'   : >= 3 sumber searah turun dan tidak ada yang berlawanan
//   kind 'konflik' : ada sumber yang naik DAN ada yang turun (mis. momentum naik tapi whale distribusi)
// Null = tidak ada yang perlu ditandai.
const CONF_UP = { harga: 'harga naik cepat', volume: 'volume beli', antrean: 'bid tebal', whale: 'whale beli', tren: 'tren harian naik' };
const CONF_DN = { harga: 'harga turun cepat', volume: 'volume jual', antrean: 'offer tebal', whale: 'whale jual', tren: 'tren harian turun' };
export function confluence(q, cfg) {
  const st = {};   // +1 naik, -1 turun, 0 netral; kunci tidak ada = data belum ada
  if (q.jump != null) { const th = Math.max(0.3, cfg.jumpPct / 2); st.harga = q.jump >= th ? 1 : q.jump <= -th ? -1 : 0; }
  if (q.vol) { const th = Math.max(2, cfg.volMult / 2); st.volume = q.vol.x >= th ? (q.vol.buy ? 1 : q.vol.sell ? -1 : 0) : 0; }
  if (q.bidAsk != null && !q.araLocked && !q.arbLocked) st.antrean = q.bidAsk >= 1.5 ? 1 : q.bidAsk <= 0.6 ? -1 : 0;
  if (q.whale) {
    const l = q.whale.last;
    st.whale = l?.type === 'whaleIn' ? 1 : l?.type === 'whaleDist' ? -1
      : Math.abs(q.whale.net) >= cfg.whaleMinValue * 1e6 ? Math.sign(q.whale.net) : 0;
  }
  if (q.trend) st.tren = q.trend.bias === 'bull' ? 1 : q.trend.bias === 'bear' ? -1 : 0;
  const keys = Object.keys(st);
  const pos = keys.filter((k) => st[k] > 0).map((k) => CONF_UP[k]);
  const neg = keys.filter((k) => st[k] < 0).map((k) => CONF_DN[k]);
  const known = keys.length;
  if (pos.length && neg.length) return { kind: 'konflik', pos, neg, known };
  if (pos.length >= 3) return { kind: 'naik', pos, neg, known };
  if (neg.length >= 3) return { kind: 'turun', pos, neg, known };
  return null;
}

// ---------- Lonjakan transaksi & jual besar-besaran (dipakai tab Hot; murni, tanpa I/O) ----------
// q.vol diisi hot.js dari data intraday per menit: { x, lots, value, share, chg, buy, sell }.
//   x = rata-rata volume/menit pada 3 menit terakhir dibanding rata-rata/menit hari ini.

// Transaksi tiba-tiba melonjak (arah apa pun). Null = tidak melonjak.
export function surge(q, cfg) {
  const v = q.vol;
  if (!v || !(q.price >= 50) || v.x < Math.max(2, cfg.volMult / 2)) return null;
  return { x: v.x, lots: v.lots, value: v.value ?? 0, dir: v.buy ? 'buy' : v.sell ? 'sell' : 'mix' };
}

// Skor tekanan jual 0-100: volume jual anomali 45 + antrean offer menekan bid 25 + turun cepat 20 + turun harian 10.
export function dumpScore(q, cfg) {
  let s = 0;
  if (q.vol?.sell) s += Math.min(q.vol.x / cfg.volMult, 2) / 2 * 45;
  if (q.arbLocked) s += 25;
  else if (q.bidAsk != null) s += Math.min(Math.max(1 - q.bidAsk, 0) / 0.7, 1) * 25;
  if ((q.jump || 0) < 0) s += Math.min(-q.jump / cfg.jumpPct, 2) / 2 * 20;
  if ((q.pct ?? 0) < 0) s += Math.min(-q.pct / cfg.minPct, 1) * 10;
  return Math.max(0, Math.min(100, Math.round(s)));
}

// Kandidat "dijual besar-besaran": minimal 2 sinyal dari (volume jual anomali, turun cepat ±3 mnt,
// antrean offer ≥ ~1,7× bid / ARB terkunci, turun harian ≥ 1%). BUKAN prediksi lanjutan turun.
export function dumpSignals(q, cfg) {
  if (!(q.price >= 50)) return null;
  const sig = [];
  if (q.vol?.sell && q.vol.x >= Math.max(2, cfg.volMult / 2)) sig.push(`📉 vol jual ${q.vol.x.toFixed(1)}×`);
  if ((q.jump || 0) <= -Math.max(0.3, cfg.jumpPct / 2)) sig.push(`⚡ ${q.jump.toFixed(1)}%/3 mnt`);
  if (q.arbLocked) sig.push('ARB terkunci');
  else if (q.bidAsk != null && q.bidAsk <= 0.6) sig.push(`offer ${q.bidAsk <= 0 ? '∞' : (1 / q.bidAsk).toFixed(1) + '×'} bid`);
  if ((q.pct ?? 0) <= -1) sig.push(`turun ${Math.abs(q.pct).toFixed(1)}% hari ini`);
  if (sig.length < 2) return null;
  return { signals: sig, score: dumpScore(q, cfg) };
}
