// Klien API Stockbit untuk extension. Token diambil dari chrome.storage.local
// (disimpan oleh background.js saat kamu browsing stockbit.com).
import { calculateTargets, parseLot, toLocalISO } from './calc.js';

const BASE = 'https://exodus.api.stockbit.com';

export class TokenError extends Error {
  constructor(msg) { super(msg); this.name = 'TokenError'; }
}

// Error HTTP dari API Stockbit; body respons ikut disimpan supaya penyebab 400 kelihatan.
export class NetworkError extends Error {
  constructor() {
    super('Tidak bisa terhubung ke Stockbit. Periksa koneksi internet, lalu coba lagi.');
    this.name = 'NetworkError';
  }
}

const apiMessage = (status) => (status === 429 ? 'Stockbit membatasi permintaan. Tunggu sebentar, lalu coba lagi'
  : status >= 500 ? 'Server Stockbit sedang bermasalah. Coba lagi sebentar lagi'
  : 'Stockbit menolak permintaan ini') + ` (API ${status}).`;

export class ApiError extends Error {
  constructor(status, path, body) {
    super(apiMessage(status));
    this.name = 'ApiError';
    this.status = status; this.path = path; this.body = body;
  }
}

export function parseJwt(token) {
  try {
    const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      atob(b64).split('').map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')
    );
    return JSON.parse(json);
  } catch { return null; }
}

// Login Google (sb_is_social_logged_in=y) menyimpan token di cookie HttpOnly
// "sb_social_access_token", bukan di header/localStorage. Baca langsung lewat chrome.cookies.
async function cookieToken() {
  try {
    const all = await chrome.cookies.getAll({ name: 'sb_social_access_token' });
    const now = Math.floor(Date.now() / 1000);
    let best = null;
    for (const c of all) {
      if (!/(^|\.)stockbit\.com$/.test(c.domain.replace(/^\./, ''))) continue;
      const d = parseJwt(decodeURIComponent(c.value));
      if (!d) continue;
      if (d.exp && d.exp <= now) continue;
      if (!best || (d.exp || 0) > best.exp) best = { token: decodeURIComponent(c.value), exp: d.exp || 0 };
    }
    return best;
  } catch { return null; }
}

export async function getTokenInfo() {
  const { stockbitToken, stockbitRejected } = await chrome.storage.local.get(['stockbitToken', 'stockbitRejected']);
  const ct = await cookieToken();
  if (ct && ct.token !== stockbitRejected) return { status: 'ok', ...ct, capturedAt: Date.now(), source: 'cookie' };
  if (!stockbitToken?.token) return { status: 'missing' };
  const now = Math.floor(Date.now() / 1000);
  if (stockbitToken.exp && stockbitToken.exp <= now) return { status: 'expired', ...stockbitToken };
  return { status: 'ok', ...stockbitToken };
}

// Pembatas laju: jarak minimal antar request supaya tidak kena 429 (Too Many Requests).
const MIN_GAP_MS = 300;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastStart = 0, gate = Promise.resolve();
function throttle() {
  const turn = gate.then(async () => {
    const wait = Math.max(0, lastStart + MIN_GAP_MS - Date.now());
    if (wait) await sleep(wait);
    lastStart = Date.now();
  });
  gate = turn.catch(() => {});
  return turn;
}

export async function getJson(path, params) {
  const info = await getTokenInfo();
  if (info.status === 'missing') throw new TokenError('Token Stockbit belum ketangkap. Buka stockbit.com (login), lalu refresh halamannya.');
  if (info.status === 'expired') throw new TokenError('Token Stockbit sudah kedaluwarsa. Buka/refresh stockbit.com supaya token baru ketangkap.');

  const url = new URL(BASE + path);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
      else url.searchParams.set(k, v);
    }
  }
  let res;
  for (let attempt = 0; attempt < 5; attempt++) {
    await throttle();
    try {
      res = await fetch(url.toString(), {
        credentials: 'include', // ikut kirim cookie sesi Stockbit
        headers: { accept: 'application/json', authorization: `Bearer ${info.token}` },
      });
    } catch (e) {
      if (e?.name === 'AbortError') throw e;
      throw new NetworkError();
    }
    if (res.status === 429) {
      // 429: tunggu (Retry-After kalau ada, kalau tidak 1s,2s,4s,8s) lalu ulangi
      const ra = Number(res.headers?.get?.('retry-after'));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 15) * 1000 : 1000 * 2 ** attempt);
      continue;
    }
    // 502/503/504 = gerbang Stockbit kehabisan waktu / backend sibuk; biasanya sementara, coba lagi 2x (1,2 s lalu 2,4 s)
    if ([502, 503, 504].includes(res.status) && attempt < 2) { await sleep(1200 * 2 ** attempt); continue; }
    break;
  }
  if (res.status === 401) {
    await chrome.storage.local.set({ stockbitRejected: info.token });
    await chrome.storage.local.remove('stockbitToken');
    throw new TokenError('Token ditolak Stockbit (401). Refresh stockbit.com lalu coba lagi.');
  }
  if (!res.ok) {
    let body = '';
    try { body = (await res.text()).replace(/\s+/g, ' ').trim().slice(0, 200); } catch { /* abaikan */ }
    if (body.includes('proxy:')) throw new NetworkError();   // Android: proxy native gagal menjangkau Stockbit
    throw new ApiError(res.status, path, body);
  }
  return res.json();
}

export const fetchMarketDetector = (emiten, from, to) =>
  getJson(`/marketdetectors/${emiten}`, {
    from, to,
    transaction_type: 'TRANSACTION_TYPE_NET',
    market_board: 'MARKET_BOARD_REGULER',
    investor_type: 'INVESTOR_TYPE_ALL',
    limit: '25',
  });

export const fetchBrokerGross = (emiten, from, to) =>
  getJson(`/marketdetectors/${emiten}`, {
    from, to, transaction_type: 'TRANSACTION_TYPE_GROSS', market_board: 'MARKET_BOARD_REGULER', investor_type: 'INVESTOR_TYPE_ALL', limit: '25',
  });

export const fetchOrderbook = (emiten) => getJson(`/company-price-feed/v2/orderbook/companies/${emiten}`);
export const fetchEmitenInfo = (emiten) => getJson(`/emitten/${emiten}/info`);

export async function fetchWatchlistGroups() {
  const json = await getJson('/watchlist', { page: 1, limit: 500 });
  return Array.isArray(json.data) ? json.data : [];
}

export async function fetchWatchlist(id) {
  const json = await getJson(`/watchlist/${id}`, { page: 1, limit: 500 });
  return (json.data?.result || []).map((i) => ({ ...i, company_code: i.symbol || i.company_code }));
}

export async function fetchKeyStats(emiten) {
  const json = await getJson(`/keystats/ratio/v1/${emiten}`, { year_limit: 10 });
  const cats = json.data?.closure_fin_items_results || [];
  const pick = (name) => (cats.find((c) => c.keystats_name === name)?.fin_name_results || []).map((r) => r.fitem);
  return {
    'Valuasi': pick('Current Valuation'),
    'Profitabilitas': pick('Profitability'),
    'Pertumbuhan': pick('Growth'),
    'Neraca': pick('Balance Sheet'),
  };
}

export function getTopBroker(md) {
  const brokers = md?.data?.broker_summary?.brokers_buy;
  if (!Array.isArray(brokers) || brokers.length === 0) return null;
  const top = [...brokers].sort((a, b) => Number(b.bval) - Number(a.bval))[0];
  return {
    bandar: top.netbs_broker_code,
    barangBandar: Math.round(Number(top.blot)),
    rataRataBandar: Math.round(Number(top.netbs_buy_avg_price)),
  };
}

export function getBrokerSummary(md) {
  const d = md?.data?.bandar_detector;
  const s = md?.data?.broker_summary;
  const empty = { vol: 0, percent: 0, amount: 0, accdist: '-' };
  return {
    detector: {
      top1: d?.top1 || empty, top3: d?.top3 || empty, top5: d?.top5 || empty, avg: d?.avg || empty,
      total_buyer: d?.total_buyer || 0, total_seller: d?.total_seller || 0,
      broker_accdist: d?.broker_accdist || '-',
      volume: d?.volume || 0, value: d?.value || 0, average: d?.average || 0,
    },
    topBuyers: s?.brokers_buy?.slice(0, 10) || [],
    topSellers: s?.brokers_sell?.slice(0, 10) || [],
  };
}

// Analisis lengkap = port dari app/api/stock/route.ts (tanpa Supabase)
export async function analyze(emiten, fromDate, toDate) {
  emiten = emiten.trim().toUpperCase();
  const [md, ob, info] = await Promise.all([
    fetchMarketDetector(emiten, fromDate, toDate),
    fetchOrderbook(emiten),
    fetchEmitenInfo(emiten).catch(() => null),
  ]);

  const broker = getTopBroker(md);
  if (!broker) {
    const e = new Error('Data broker belum tersedia.'); e.code = 'NO_BROKER'; throw e;
  }

  const obData = ob.data || ob;
  if (!obData.total_bid_offer || obData.close === undefined) {
    throw new Error('Struktur respons orderbook tidak valid.');
  }

  const offers = (obData.offer || []).map((o) => Number(o.price));
  const bids = (obData.bid || []).map((b) => Number(b.price));
  const market = {
    harga: Number(obData.close),
    offerTeratas: offers.length ? Math.max(...offers) : Number(ob.data?.high || 0),
    bidTerbawah: bids.length ? Math.min(...bids) : 0,
    totalBid: parseLot(obData.total_bid_offer.bid.lot),
    totalOffer: parseLot(obData.total_bid_offer.offer.lot),
  };

  const calc = calculateTargets(
    broker.rataRataBandar, broker.barangBandar,
    market.offerTeratas, market.bidTerbawah,
    market.totalBid / 100, market.totalOffer / 100, market.harga
  );

  return {
    input: { emiten, fromDate, toDate },
    stockbitData: broker,
    marketData: { ...market, fraksi: calc.fraksi },
    calculated: {
      totalPapan: calc.totalPapan, rataRataBidOfer: calc.rataRataBidOfer,
      a: calc.a, p: calc.p, targetRealistis1: calc.targetRealistis1, targetMax: calc.targetMax,
    },
    brokerSummary: getBrokerSummary(md),
    sector: info?.data?.sector,
    warnings: (offers.length === 0 || bids.length === 0)
      ? ['Orderbook kosong/tidak lengkap (market tutup?). Bid Min, Offer Max, dan target bisa tidak akurat.'] : [],
    analyzedAt: Date.now(),
  };
}

// ---------- Riwayat harga harian (untuk chart) ----------
const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };

function normDate(d) {
  if (!d) return null;
  const m = String(d).match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return null;
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

const pctNum = (v) => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : null; };

// Ubah baris API -> candle bersih, urut naik, tanpa duplikat.
export function normalizeCandles(rows) {
  const byDate = new Map();
  for (const r of rows) {
    const time = normDate(r.date);
    const close = num(r.close);
    if (!time || close <= 0) continue;
    byDate.set(time, { time, close, open: num(r.open), high: num(r.high), low: num(r.low),
      volume: num(r.volume), netForeign: r.net_foreign === undefined ? null : num(r.net_foreign) });
  }
  const out = [...byDate.values()].sort((a, b) => (a.time < b.time ? -1 : 1));
  let prevClose = null;
  for (const c of out) {
    if (c.open <= 0) c.open = prevClose ?? c.close;      // hari tanpa open -> pakai close sebelumnya
    c.high = Math.max(c.high, c.open, c.close);
    c.low = c.low > 0 ? Math.min(c.low, c.open, c.close) : Math.min(c.open, c.close);
    prevClose = c.close;
  }
  return out;
}

// Rencana percobaan: limit besar dulu; kalau Stockbit membalas 400 (limit/rentang terlalu besar),
// turun ke limit lebih kecil dan rentang dipecah per jendela waktu. Rencana yang berhasil diingat.
const HIST_PLANS = [
  { limit: 100, windowDays: 0 },
  { limit: 50, windowDays: 0 },
  { limit: 30, windowDays: 180 },
  { limit: 20, windowDays: 60 },
];
let histPlanIdx = null;   // null = belum dimuat dari storage
async function loadPlanIdx() {
  if (histPlanIdx === null) {
    const { histPlanIdx: v } = await chrome.storage.local.get('histPlanIdx');
    histPlanIdx = Number.isInteger(v) && v >= 0 && v < HIST_PLANS.length ? v : 0;
  }
  return histPlanIdx;
}
const savePlanIdx = (i) => { histPlanIdx = i; chrome.storage.local.set({ histPlanIdx: i }).catch?.(() => {}); };

function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return toLocalISO(new Date(y, m - 1, d + n));
}

// Ambil semua halaman untuk satu rentang. Mengembalikan jumlah baris baru.
async function collectRange(emiten, start, end, limit, maxPages, rows, seen) {
  let got = 0;
  for (let page = 1; page <= maxPages; page++) {
    let json;
    try {
      json = await getJson(`/company-price-feed/historical/summary/${emiten}`, {
        period: 'HS_PERIOD_DAILY', start_date: start, end_date: end, limit, page,
      });
    } catch (e) {
      // 400 di halaman >1 = halaman di luar jangkauan, artinya data sudah habis
      if (e instanceof ApiError && e.status === 400 && page > 1) break;
      throw e;
    }
    const items = json.data?.result || [];
    if (!items.length) break;
    let added = 0;
    for (const it of items) {
      const d = normDate(it.date);
      if (d && !seen.has(d)) { seen.add(d); rows.push(it); added++; }
    }
    got += added;
    if (added === 0) break;                               // halaman berulang -> berhenti
    const oldest = items.map((i) => normDate(i.date)).filter(Boolean).sort()[0];
    if (oldest && oldest <= start) break;                 // sudah sampai batas awal
  }
  return got;
}

export async function fetchHistory(emiten, startDate, endDate, { maxPages = 40 } = {}) {
  let lastErr = null;
  for (let i = await loadPlanIdx(); i < HIST_PLANS.length; i++) {
    const { limit, windowDays } = HIST_PLANS[i];
    const rows = [], seen = new Set();
    try {
      if (!windowDays) {
        await collectRange(emiten, startDate, endDate, limit, maxPages, rows, seen);
      } else {
        let wEnd = endDate;                               // mundur per jendela dari yang terbaru
        while (wEnd >= startDate) {
          let wStart = addDays(wEnd, -(windowDays - 1));
          if (wStart < startDate) wStart = startDate;
          const got = await collectRange(emiten, wStart, wEnd, limit, maxPages, rows, seen);
          if (got === 0 && rows.length) break;            // sebelum listing -> berhenti
          wEnd = addDays(wStart, -1);
        }
      }
      if (i !== histPlanIdx) savePlanIdx(i);
      return normalizeCandles(rows);
    } catch (e) {
      if (e instanceof ApiError && e.status === 400) { lastErr = e; continue; }
      throw e;
    }
  }
  savePlanIdx(0);
  lastErr.message += ' · sudah dicoba beberapa ukuran limit & rentang tanggal';
  throw lastErr;
}

// ---------- Intraday per menit (untuk chart "1 Hari") ----------
// Endpoint: /chartbit/{KODE}/price/intraday?from=<unix sekarang>&to=<unix lebih lama>&limit=0
// Respons: data.chartbit[] urut dari terbaru ke terlama; field: datetime (WIB), open, high, low, close,
// volume (lembar), lot, value, frequency, foreign_buy, foreign_sell, unix_timestamp.
// Waktu candle disimpan sebagai "jam dinding WIB dibaca sebagai UTC" supaya sumbu chart menampilkan jam WIB.
export function normalizeIntraday(rows) {
  const byT = new Map();
  for (const r of rows) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(r.datetime || '');
    if (!m) continue;
    const close = num(r.close);
    if (close <= 0) continue;
    const time = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 1000;
    const open = num(r.open) || close;
    const lo = num(r.low), hi = num(r.high);
    byT.set(time, {
      time, day: `${m[1]}-${m[2]}-${m[3]}`, open, close,
      high: Math.max(hi || close, open, close),
      low: lo > 0 ? Math.min(lo, open, close) : Math.min(open, close),
      volume: num(r.volume) || num(r.lot) * 100,
      value: num(r.value),   // nilai transaksi menit itu (Rp), 0 kalau API tidak mengirim
      net: num(r.foreign_buy) - num(r.foreign_sell),
    });
  }
  return [...byT.values()].sort((a, b) => a.time - b.time);
}

export async function fetchIntraday(emiten) {
  const now = Math.floor(Date.now() / 1000);
  for (const days of [5, 14]) {            // 14 hari cadangan untuk libur panjang
    const json = await getJson(`/chartbit/${emiten}/price/intraday`, { from: now, to: now - days * 86400, limit: 0 });
    const c = normalizeIntraday(json?.data?.chartbit || []);
    if (c.length) return c;
  }
  return [];
}

// Intraday khusus hari ini (WIB): lebih ringan daripada fetchIntraday, dipakai pemantau volume di tab Hot.
export async function fetchIntradayToday(emiten) {
  const now = Math.floor(Date.now() / 1000);
  const midnightWib = Math.floor((now + 7 * 3600) / 86400) * 86400 - 7 * 3600;   // 00:00 WIB hari ini (unix)
  const json = await getJson(`/chartbit/${emiten}/price/intraday`, { from: now, to: midnightWib, limit: 0 });
  return normalizeIntraday(json?.data?.chartbit || []);
}

// Ambil sesi perdagangan terakhir (tanggal terbaru di data)
export function lastSession(c) {
  if (!c.length) return [];
  const d = c[c.length - 1].day;
  return c.filter((x) => x.day === d);
}

// Gabungkan candle 1 menit jadi n menit. Tick pra-pembukaan (sebelum 09:00) digabung ke bar 09:00.
export function aggregateIntraday(c, n) {
  const size = Math.max(1, n) * 60;
  const out = [];
  let cur = null, anyNet = false;
  for (const x of c) {
    const open9 = x.time - (x.time % 86400) + 9 * 3600;
    const bucket = open9 + Math.floor((Math.max(x.time, open9) - open9) / size) * size;
    if (x.net !== 0) anyNet = true;
    if (cur && cur.time === bucket) {
      cur.high = Math.max(cur.high, x.high); cur.low = Math.min(cur.low, x.low);
      cur.close = x.close; cur.volume += x.volume; cur.net += x.net;
    } else {
      cur = { time: bucket, label: new Date(bucket * 1000).toISOString().slice(0, 16).replace('T', ' '),
        open: x.open, high: x.high, low: x.low, close: x.close, volume: x.volume, net: x.net };
      out.push(cur);
    }
  }
  return out.map(({ net, ...rest }) => ({ ...rest, netForeign: anyNet ? net : null }));
}

// ---------- Orderbook ----------
// Field yang pasti ada (dari kode asli): close, high, ara.value, arb.value, bid[], offer[], total_bid_offer.
// Field lain (open/low/previous/persen) dibaca defensif dan disembunyikan kalau tidak ada.
export function normalizeOrderbook(ob, emiten) {
  const d = ob?.data || ob || {};
  const levels = (a) => (Array.isArray(a) ? a : []).map((x) => ({
    price: num(x.price), volume: num(x.volume), freq: num(x.que_num),
  })).filter((x) => x.price > 0);
  const pick = (...keys) => {
    for (const k of keys) if (d[k] !== undefined && d[k] !== null && d[k] !== '') return num(d[k]);
    return null;
  };
  // cari angka persen/penutupan sebelumnya walau nama field berbeda (tahan perubahan format Stockbit)
  const scan = (re) => {
    for (const [k, v] of Object.entries(d)) {
      if (re.test(k) && v !== null && typeof v !== 'object' && v !== '') { const n = pctNum(v); if (n !== null) return n; }
    }
    return null;
  };
  const chgObj = d.change && typeof d.change === 'object' ? d.change : null;
  const pctFound = pick('percentage', 'change_percentage', 'percent') ?? (chgObj ? pctNum(chgObj.percent ?? chgObj.percentage) : null) ?? scan(/^(pct|percent|percentage|chg_?pct|change_?percent(age)?)$/i);
  const prevFound = pick('previous', 'prev_close', 'previous_close') ?? scan(/^(prev|previous|last_?close|prev_?close|close_?prev)$/i);
  const bids = levels(d.bid).sort((a, b) => b.price - a.price);
  const offers = levels(d.offer).sort((a, b) => a.price - b.price);
  const debug = { ...d, bid: (d.bid || []).slice(0, 2), offer: (d.offer || []).slice(0, 2) };
  return {
    symbol: emiten, close: num(d.close), high: pick('high'), low: pick('low'), open: pick('open'),
    prev: prevFound > 0 ? prevFound : null,
    pct: pctFound,
    ara: num(d.ara?.value), arb: num(d.arb?.value),
    bids, offers,
    totalBid: num(d.total_bid_offer?.bid?.lot), totalOffer: num(d.total_bid_offer?.offer?.lot),
    empty: bids.length === 0 && offers.length === 0,
    debug, fetchedAt: Date.now(),
  };
}

export async function fetchOrderbookView(emiten) {
  emiten = emiten.trim().toUpperCase();
  return normalizeOrderbook(await fetchOrderbook(emiten), emiten);
}

// ---------- Quote ringkas (untuk watchlist lokal & pemantau lonjakan) ----------
// Penutupan sebelumnya di-cache per hari (cukup 1 request riwayat per saham per hari).
const prevMem = new Map();
async function getPrevClose(emiten) {
  const today = toLocalISO();
  const hit = prevMem.get(emiten);
  if (hit?.day === today) return hit.close;
  const { prevClose = {} } = await chrome.storage.local.get('prevClose');
  const st = prevClose[emiten];
  if (st?.day === today) { prevMem.set(emiten, st); return st.close; }
  const start = new Date(); start.setDate(start.getDate() - 14);
  const candles = await fetchHistory(emiten, toLocalISO(start), today, { maxPages: 3 });
  if (!candles.length) return null;
  const last = candles.at(-1);
  const prev = last.time < today ? last : candles.at(-2);
  if (!prev) return null;
  const entry = { day: today, close: prev.close };
  prevMem.set(emiten, entry);
  const fresh = { ...prevClose, [emiten]: entry };
  for (const k of Object.keys(fresh)) if (fresh[k].day !== today) delete fresh[k];
  chrome.storage.local.set({ prevClose: fresh });
  return prev.close;
}

// Lengkapi persentase kenaikan harian kalau API tidak memberikannya: (harga - penutupan kemarin) / penutupan kemarin.
export async function withPct(q) {
  if (!q?.price || (q.pct !== null && q.pct !== undefined)) return q;
  try {
    const prev = await getPrevClose(q.symbol);
    if (prev > 0) return { ...q, pct: ((q.price - prev) / prev) * 100 };
  } catch (e) { if (e instanceof TokenError) throw e; }
  return { ...q, pct: null };
}

import { pressure } from './momentum.js';
export async function fetchQuote(emiten) {
  const ob = await fetchOrderbookView(emiten);
  const price = ob.close > 0 ? ob.close : null;
  // hitung sendiri dari penutupan sebelumnya kalau ada (lebih pasti daripada field persen yang satuannya tidak pasti)
  const pct = price && ob.prev > 0 ? ((price - ob.prev) / ob.prev) * 100 : ob.pct;
  return withPct({ symbol: ob.symbol, price, pct, ...pressure(ob) });
}

// ---------- Top gainer & top loser market ----------
// CATATAN: path & parameter di bawah belum terverifikasi (tidak bisa dites dari luar akun Stockbit).
// Beberapa kandidat dicoba berurutan; yang berhasil diingat (per jenis). Top loser memakai path yang sama dengan
// top gainer, hanya mover_type-nya berbeda. Kalau semua gagal, pemantau tetap jalan untuk watchlist dan pesan
// errornya ditampilkan di tab Hot.
const MOVER_PATHS = ['/order-trade/market-mover', '/market-mover', '/market-movers'];
const MOVER_TYPES = { gainer: 'MOVER_TYPE_TOP_GAINER', loser: 'MOVER_TYPE_TOP_LOSER', nfbuy: 'MOVER_TYPE_NET_FOREIGN_BUY', nfsell: 'MOVER_TYPE_NET_FOREIGN_SELL' };
// Semua papan (bukan hanya Utama), sama seperti daftar bawaan Stockbit. {} = cadangan kalau parameter ditolak.
const MOVER_FILTERS = [{ filter_stocks: ['MAIN', 'DEVELOPMENT', 'ACCELERATION', 'NEW_ECONOMY'].map((b) => `FILTER_STOCKS_TYPE_${b}_BOARD`) }, {}];
const moverMem = {                       // { ok: { path, params }, failAt, msg } per jenis
  gainer: { ok: null, failAt: 0, msg: '' },
  loser: { ok: null, failAt: 0, msg: '' },
  nfbuy: { ok: null, failAt: 0, msg: '' },
  nfsell: { ok: null, failAt: 0, msg: '' },
};

export function normalizeMovers(json, kind = 'gainer') {
  const d = json?.data ?? json;
  const list = Array.isArray(d) ? d : d?.mover_list || d?.movers || d?.result || d?.list || [];
  return (Array.isArray(list) ? list : []).map((it) => {
    const symbol = String(it.stock_detail?.code || it.symbol || it.company_code || it.code || '').toUpperCase();
    const price = num(it.price ?? it.last_price ?? it.close ?? it.stock_detail?.price);
    const raw = it.change?.percent ?? it.change?.percentage ?? it.percent ?? it.percentage ?? it.change_percentage ?? it.pct;
    let pct = raw === undefined ? null : pctNum(raw);
    if (kind === 'loser' && pct !== null) pct = -Math.abs(pct);   // top loser selalu turun (jaga-jaga kalau API memberi nilai absolut)
    const nb = it.net_foreign_buy?.raw, ns = it.net_foreign_sell?.raw;
    const foreign = nb === undefined && ns === undefined ? null : Number(nb || 0) - Number(ns || 0);
    return { symbol, price, pct, foreign };
  }).filter((x) => /^[A-Z0-9]{4,6}$/.test(x.symbol) && x.price > 0);
}

async function tryMovers(path, params, kind) {
  const json = await getJson(path, params);
  const out = normalizeMovers(json, kind);
  if (!out.length) {
    const sample = JSON.stringify(json?.data ?? json).slice(0, 160);
    throw new Error(`Format respons market mover tidak dikenali: ${sample}`);
  }
  return out;
}

// kind: 'gainer' | 'loser'
export async function fetchMarketMovers(kind = 'gainer') {
  const m = moverMem[kind] || moverMem.gainer;
  const label = { loser: 'Top loser', nfbuy: 'Net foreign buy', nfsell: 'Net foreign sell' }[kind] || 'Top gainer';
  if (m.ok) {
    try { return await tryMovers(m.ok.path, m.ok.params, kind); }
    catch (e) { if (e instanceof TokenError) throw e; m.ok = null; }
  }
  if (Date.now() - m.failAt < 10 * 60 * 1000) throw new Error(m.msg);
  // path yang sudah terbukti jalan (untuk jenis lain) dicoba duluan
  const paths = [...new Set([moverMem.gainer.ok?.path, moverMem.loser.ok?.path, ...MOVER_PATHS].filter(Boolean))];
  let lastErr = null;
  for (const path of paths) {
    for (const f of MOVER_FILTERS) {
      const params = { mover_type: MOVER_TYPES[kind], ...f };
      try {
        const out = await tryMovers(path, params, kind);
        m.ok = { path, params };
        return out;
      } catch (e) {
        if (e instanceof TokenError) throw e;
        lastErr = e;
      }
    }
  }
  m.failAt = Date.now();
  m.msg = `${label} market tidak tersedia (${lastErr?.message || 'gagal'})`;
  throw new Error(m.msg);
}
