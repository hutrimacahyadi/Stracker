// Pemantau lonjakan harga saham "hot".
// Sumber: watchlist lokal (orderbook Stockbit) + top gainer market. Dipanggil dari background.js
// (alarm tiap 30 detik, jalan walau halaman Stracker ditutup) dan dari tombol "Scan sekarang".
import { fetchQuote, fetchMarketMovers, fetchIntradayToday, fetchMarketDetector, fetchHistory, withPct, TokenError } from './stockbit.js';
import { getHotCfg, getLocalWatchlist, mapLimit } from './store.js';
import { momentumScore } from './momentum.js';
import { snapshotFromDetector, whaleSummary, detectWhale, brokerFlow } from './whale.js';
import { liquidity, qualityCheck } from './quality.js';
import { newOutcome, stepOutcome, loadOutcomes, saveOutcomes } from './outcome.js';
import { isMarketOpen, marketPhase, tradingMinutes } from './market.js';
import { dailyTrend } from './trend.js';
import { scanTradeBook } from './tradebook.js';
import { loadLedger, saveLedger, pullTicks, newRtState } from './runtrade.js';
import { classifySupport, supKey, supLine } from './support.js';
import { supFresh, fetchSupEntry, loadSupCache, saveSupEntries } from './supscan.js';
import { loadWatch, saveWatch, addCandidates, stepWatch } from './supwatch.js';
import { toLocalISO } from './calc.js';
import { dayStats, updateDay, dueRecheck } from './dayacc.js';

const MIN_PRICE = 50;               // abaikan saham gocap/sangat murah (terlalu berisik)
const WINDOW_MS = 3 * 60 * 1000;    // jendela pembanding lonjakan (±3 menit)
const JUMP_CD = 3 * 60 * 1000;      // jeda antar alert lonjakan per saham
const HOT_CD = 30 * 60 * 1000;      // jeda antar alert "naik harian" per saham
const ALERT_MAX = 50;
const VOL_CD = 5 * 60 * 1000;      // jeda antar alert volume per saham
const VOL_WIN = 3;                 // menit terakhir yang dibandingkan dengan rata-rata hari ini
const VOL_BASE_MIN = 15;           // minimal menit data pembanding (di luar jendela)
const VOL_MAX_LAG = 10 * 60;       // detik; data intraday lebih tua dari ini dianggap basi
const MOVER_OB = 20;               // top gainer teratas yang juga diambil orderbook-nya (untuk tekanan bid/offer)
const LOSER_OB = 10;               // top loser teratas yang juga diambil orderbook-nya (tekanan jual)
const LOSER_MAX = 30;              // maks. top loser yang dimasukkan ke daftar
const VOL_MAX_SYMBOLS = 40;        // batas saham yang dicek volumenya per scan (1 request per saham)
const RT_MAX = 15;                 // saham teratas (watchlist dulu) yang diambil running trade aslinya per scan (1 request per saham)
const WHALE_MAX = 12;              // batas saham yang dicek broker summary-nya per scan (1 request per saham)
// saham yang lolos TradeBook Scanner / punya HAKA besar didahulukan saat memilih saham yang dicek broker summary-nya
const flowRank = (q) => (q.tb?.ok || q.flow?.sig || q.big?.some((b) => b.side === 'haka') ? 0 : 1);
const FLOW_CD = 10 * 60 * 1000;   // jeda antar alert HAKA/HAKI beruntun per saham per jenis
const WHALE_CD = 10 * 60 * 1000;   // jeda antar alert whale per saham per jenis
const WHALE_LAST_MS = 30 * 60 * 1000;   // kejadian whale terakhir tetap tampil di daftar selama ini
const TREND_TOP = 25;              // saham dengan skor tertinggi yang dicek tren hariannya
const TREND_NEW = 5;               // maks. saham baru yang diambil riwayat hariannya per scan (hasil disimpan seharian)
const TREND_DAYS = 130;            // hari kalender riwayat harian (cukup untuk MA50)
const TREND_RETRY = 15 * 60 * 1000;   // gagal ambil riwayat: coba lagi setelah ini
const SUP_NEW = 3;                 // maks. saham baru yang diambil riwayat hariannya untuk pencari support per scan
const SUP_CD = 30 * 60 * 1000;     // jeda antar alert support per saham (kejadian berbeda tetap lewat kalau Mendekati naik jadi Mantul)
const SUP_ALERT_MAX = 5;           // maks. alert support per scan (sisanya dicatat sebagai sudah dilihat)
const SUP_SEEN_MS = 6 * 86400e3;
const WATCH_FETCH_MAX = 10;        // maks. saham Pantauan support (di luar daftar scan) yang diambil harganya per scan
const RANK = { jump: 0, vol: 1, dump: 1, whaleIn: 1, whaleDist: 1, swap: 1, supBounce: 1, supBreak: 1, flowIn: 1, flowOut: 1, supNear: 2, surge: 2, hot: 3 };
const volObj = (v) => ({ x: v.x, lots: v.lots, value: v.value, share: v.share, chg: v.chg, buy: v.buy, sell: v.sell });
const wibDate = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(ms));   // YYYY-MM-DD

export { isMarketOpen };   // jam bursa & jeda siang: lihat lib/market.js

// Murni (tanpa I/O) supaya gampang dites. Mengubah `state` (snap + cooldown), mengembalikan daftar alert baru.
export function detectSpikes(quotes, state, cfg, now = Date.now()) {
  const alerts = [];
  state.snap = state.snap || {}; state.cooldown = state.cooldown || {};
  for (const q of quotes) {
    if (!(q.price >= MIN_PRICE)) continue;
    const prev = state.snap[q.symbol];
    // pembanding yang terlalu tua (mis. sebelum jeda siang) dibuang, kalau tidak gap harga dianggap "lonjakan 3 menit"
    const ref = prev?.ref?.price > 0 && now - prev.ref.t <= 2 * WINDOW_MS ? prev.ref : null;
    const jump = ref ? ((q.price - ref.price) / ref.price) * 100 : 0;
    const cd = state.cooldown[q.symbol] || {};
    q.jump = Math.round(jump * 100) / 100;     // dipakai UI untuk menampilkan kenaikan cepat

    let type = null;
    if (jump >= cfg.jumpPct && now - (cd.jump || 0) > JUMP_CD) type = 'jump';
    else if (q.pct !== null && q.pct !== undefined && q.pct >= cfg.minPct && now - (cd.hot || 0) > HOT_CD) type = 'hot';
    if (type) {
      alerts.push({ t: now, symbol: q.symbol, price: q.price, pct: q.pct ?? null, jump: Math.round(jump * 100) / 100, type });
      state.cooldown[q.symbol] = { ...cd, [type]: now };
    }
    // harga pembanding digeser tiap jendela habis
    const nextRef = !ref || now - ref.t >= WINDOW_MS ? { price: q.price, t: now } : ref;
    state.snap[q.symbol] = { price: q.price, pct: q.pct ?? null, t: now, ref: nextRef };
  }
  // buang snapshot lama (>6 jam)
  for (const [s, v] of Object.entries(state.snap)) if (now - v.t > 6 * 3600 * 1000) { delete state.snap[s]; delete state.cooldown[s]; }
  alerts.sort((a, b) => (b.type === 'jump') - (a.type === 'jump') || (b.pct ?? 0) - (a.pct ?? 0));
  return alerts;
}

// Deteksi lonjakan volume BELI yang tiba-tiba. Murni (tanpa I/O).
// rows = candle intraday per menit hari ini (normalizeIntraday; volume dalam lembar).
// Membandingkan rata-rata volume/menit pada VOL_WIN menit terakhir dengan rata-rata/menit sebelumnya hari ini.
// "Beli" = harga tidak turun di jendela itu dan >= 55% volumenya terjadi di candle naik (close > open).
export function detectVolume(rows, cfg, now = Date.now()) {
  if (!rows?.length) return null;
  const nowWib = Math.floor(now / 1000) + 7 * 3600;                 // jam dinding WIB (sama seperti sumbu waktu candle)
  const today = new Date(nowWib * 1000).toISOString().slice(0, 10);
  const day = rows.filter((r) => r.day === today);
  if (day.length < VOL_WIN + VOL_BASE_MIN) return null;
  const last = day[day.length - 1];
  if (nowWib - last.time > VOL_MAX_LAG) return null;                // data basi / sesi sudah lewat
  const cut = last.time - VOL_WIN * 60;
  const recent = day.filter((r) => r.time > cut);
  const base = day.filter((r) => r.time <= cut);
  if (!recent.length || base.length < VOL_BASE_MIN) return null;

  // menit tanpa transaksi ikut dihitung, tapi jam istirahat tidak (kalau tidak, rata-rata sesudah jeda siang jadi terlalu kecil)
  const baseMinutes = Math.max(1, tradingMinutes(base[0].time, base[base.length - 1].time + 60));
  const baseAvg = base.reduce((a, r) => a + r.volume, 0) / baseMinutes;
  if (!(baseAvg > 0)) return null;
  const recVol = recent.reduce((a, r) => a + r.volume, 0);
  const x = recVol / VOL_WIN / baseAvg;
  const value = recent.reduce((a, r) => a + r.volume * r.close, 0);
  const upVol = recent.reduce((a, r) => a + (r.close > r.open ? r.volume : r.close === r.open ? r.volume * 0.5 : 0), 0);
  const share = recVol ? upVol / recVol : 0;
  const chg = recent[0].open > 0 ? ((last.close - recent[0].open) / recent[0].open) * 100 : 0;
  const buying = share >= 0.55 && chg >= 0;
  const selling = 1 - share >= 0.55 && chg <= 0;                 // >= 55% volume terjadi di candle turun dan harga tidak naik
  const big = x >= cfg.volMult && value >= cfg.volMinValue * 1e6;  // lonjakan transaksi (arah apa pun)
  return {
    hit: big && buying,            // volume beli anomali
    dump: big && selling,          // jual besar-besaran
    surge: big,                    // transaksi melonjak, arah apa pun
    buy: buying, sell: selling,
    x: Math.round(x * 10) / 10, lots: Math.round(recVol / 100), value, share, chg, price: last.close,
  };
}

const fmtP = (n) => Number(n).toLocaleString('id-ID');

const VOL_TYPES = {   // alert berbasis volume: ikon, judul jamak, teks singkat
  vol: ['📈', 'saham volume beli anomali', 'volume beli anomali'],
  dump: ['🔻', 'saham dijual besar-besaran', 'dijual besar-besaran'],
  surge: ['💥', 'saham transaksi melonjak', 'transaksi melonjak'],
  whaleIn: ['🐋', 'saham dimasuki whale', 'whale masuk besar'],
  whaleDist: ['📤', 'saham didistribusi whale', 'distribusi whale'],
  swap: ['🔄', 'saham pertukaran barang', 'pertukaran barang'],
  level: ['🔔', 'level harga tercapai', 'level harga tercapai'],
  supBounce: ['↗', 'saham mantul dari support', 'mantul dari support'],
  supNear: ['🎯', 'saham mendekati support', 'mendekati support'],
  supBreak: ['⛔', 'saham jebol support', 'jebol support'],
  flowIn: ['🟢', 'saham HAKA beruntun', 'HAKA beruntun (akumulasi)'],
  flowOut: ['🔴', 'saham HAKI beruntun', 'HAKI beruntun (distribusi)'],
};

const fmtRp = (v) => (v >= 1e9 ? `Rp${(v / 1e9).toFixed(1)} M` : `Rp${Math.round(v / 1e6)} jt`);
// teks satu baris untuk notifikasi Chrome dan riwayat alert
export const whaleLine = (a) => (a.type === 'whaleIn'
  ? `whale masuk ${fmtRp(a.whaleVal)} (${a.brokers.join(', ')}) · ${Math.round(a.whaleShare * 100)}% transaksi`
  : a.type === 'whaleDist'
    ? `distribusi whale ${fmtRp(a.whaleVal)} (${a.brokers.join(', ')}) · ${Math.round(a.whaleShare * 100)}% transaksi`
    : `pertukaran barang ${fmtRp(a.whaleVal)}: beli ${a.brokers[0]} ↔ jual ${a.brokers[1]}`);

// HAKA/HAKI beruntun: berapa menit, total nilai deretan, net jendela, porsi HAKA, dan broker terbesar (kalau ada)
export const flowLine = (a) => {
  const inn = a.type === 'flowIn', net = a.flowNet ?? 0;
  return `${inn ? 'HAKA' : 'HAKI'} ${a.flowRun} mnt beruntun ${fmtRp(a.flowVal)} · net ${net >= 0 ? '+' : '−'}${fmtRp(Math.abs(net))}/${a.flowWin} mnt · porsi HAKA ${Math.round(a.flowPct ?? 0)}% → ${inn ? 'akumulasi' : 'distribusi'}${a.brokers?.length ? ` · ${a.brokers.join(', ')}` : ''}`;
};

async function notify(alerts, cfg) {
  if (!cfg.notify || !chrome.notifications) return;
  const lines = alerts.slice(0, 5).map((a) => (a.type === 'jump'
    ? `⚡ ${a.symbol} ${fmtP(a.price)} (+${a.jump.toFixed(1)}% cepat${a.pct !== null ? `, hari ini ${a.pct >= 0 ? '+' : ''}${a.pct.toFixed(1)}%` : ''})`
    : a.type === 'vol'
      ? `📈 ${a.symbol} ${fmtP(a.price)} (volume beli ${a.volX.toFixed(1)}× normal, ${fmtP(a.volLots)} lot)`
      : a.type === 'dump'
        ? `🔻 ${a.symbol} ${fmtP(a.price)} (volume jual ${a.volX.toFixed(1)}× normal, ${fmtP(a.volLots)} lot${a.pct != null ? `, hari ini ${a.pct >= 0 ? '+' : ''}${a.pct.toFixed(1)}%` : ''})`
        : a.type === 'surge'
          ? `💥 ${a.symbol} ${fmtP(a.price)} (transaksi ${a.volX.toFixed(1)}× normal, ${fmtP(a.volLots)} lot)`
          : a.type === 'supBounce' || a.type === 'supNear' || a.type === 'supBreak'
              ? `${VOL_TYPES[a.type][0]} ${a.symbol} ${fmtP(a.price)} (${supLine(a)})`
            : a.type === 'flowIn' || a.type === 'flowOut'
              ? `${VOL_TYPES[a.type][0]} ${a.symbol} ${fmtP(a.price)} (${flowLine(a)})`
            : a.type in VOL_TYPES
            ? `${VOL_TYPES[a.type][0]} ${a.symbol} ${fmtP(a.price)} (${whaleLine(a)})`
            : `🔥 ${a.symbol} ${fmtP(a.price)} (+${(a.pct ?? 0).toFixed(1)}% hari ini)`));
  if (alerts.length > 5) lines.push(`…dan ${alerts.length - 5} lainnya`);
  const types = new Set(alerts.map((a) => a.type));
  const vt = types.size === 1 ? VOL_TYPES[[...types][0]] : null;
  const title = vt
    ? (alerts.length > 1 ? `${vt[0]} ${alerts.length} ${vt[1]}` : `${vt[0]} ${alerts[0].symbol} ${vt[2]}`)
    : (alerts.length > 1 ? `🔥 ${alerts.length} saham melonjak` : `🔥 ${alerts[0].symbol} melonjak`);
  chrome.notifications.create(`hot-${Date.now()}`, {
    type: 'basic', iconUrl: 'icons/icon128.png', priority: 1, title, message: lines.join('\n'),
  });
}

export async function updateBadge() {
  if (!chrome.action) return;
  const { hotAlerts = [], hotSeenAt = 0 } = await chrome.storage.local.get(['hotAlerts', 'hotSeenAt']);
  const n = hotAlerts.filter((a) => a.t > hotSeenAt).length;
  await chrome.action.setBadgeText({ text: n ? String(Math.min(n, 99)) : '' });
  if (n) await chrome.action.setBadgeBackgroundColor({ color: '#d23b3b' });
}
export async function markSeen() {
  await chrome.storage.local.set({ hotSeenAt: Date.now() });
  await updateBadge();
}

// Tren harian (MA20/MA50) untuk saham dengan skor tertinggi. Riwayat harian cukup diambil sekali per saham per hari
// (disimpan di chrome.storage.local.dailyTrend), maks. TREND_NEW saham baru per scan supaya tidak kena batas request.
async function attachTrends(list, now) {
  const day = wibDate(now);
  const cache = (await chrome.storage.local.get('dailyTrend')).dailyTrend || {};
  const top = list.filter((q) => q.price >= MIN_PRICE)
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || (b.pct ?? -999) - (a.pct ?? -999)).slice(0, TREND_TOP);
  const todo = top.filter((q) => { const c = cache[q.symbol]; return !(c && c.day === day && (c.bias || now - (c.failAt || 0) < TREND_RETRY)); }).slice(0, TREND_NEW);
  if (todo.length) {
    const start = toLocalISO(new Date(now - TREND_DAYS * 86400e3)), end = toLocalISO(new Date(now));
    await mapLimit(todo, 2, async (q) => {
      try {
        const t = dailyTrend(await fetchHistory(q.symbol, start, end, { maxPages: 6 }));
        cache[q.symbol] = t ? { day, bias: t.bias, ma20: t.ma20, ma50: t.ma50 } : { day, failAt: now };
      } catch (e) { if (e instanceof TokenError) throw e; cache[q.symbol] = { day, failAt: now }; }
    });
    const oldest = wibDate(now - 3 * 86400e3);
    for (const [sym, v] of Object.entries(cache)) if (!v.day || v.day < oldest) delete cache[sym];
    const keys = Object.keys(cache);
    if (keys.length > 250) keys.sort((a, b) => (cache[a].day < cache[b].day ? -1 : 1)).slice(0, keys.length - 250).forEach((k) => delete cache[k]);
    await chrome.storage.local.set({ dailyTrend: cache });
  }
  for (const q of list) { const c = cache[q.symbol]; if (c?.day === day && c.bias) q.trend = { bias: c.bias, ma20: c.ma20, ma50: c.ma50 }; }
}

// Pencari support di background: ikut tiap scan Hot. Riwayat harian diambil bertahap (maks. SUP_NEW saham baru per scan, hasilnya
// disimpan seharian di supCache); sesudah itu hanya harga live (+ low hari ini yang teramati antar scan) yang dibandingkan dengan
// level support. Alert dikirim sekali per kejadian. Mengubah `state` (supSeen, supLow). quiet: segarkan daftar tanpa alert.
async function supportScan(list, cfg, state, now, quiet) {
  if (!cfg.supBg) return [];
  const uni = list.filter((q) => q.price >= cfg.minPrice && (q.src === 'watchlist' || cfg.supUseMarket))
    .sort((a, b) => (a.src === 'watchlist' ? 0 : 1) - (b.src === 'watchlist' ? 0 : 1));
  const watch0 = await loadWatch();
  if (!uni.length && !watch0.length) return [];
  const cache = await loadSupCache();
  const todo = uni.filter((q) => !supFresh(cache[q.symbol], now, { sameDay: true })).slice(0, SUP_NEW);
  if (todo.length) {
    const got = {};
    await mapLimit(todo, 2, async (q) => { got[q.symbol] = await fetchSupEntry(q.symbol, now); });
    Object.assign(cache, got);
    await saveSupEntries(got, uni.map((q) => q.symbol));
  }
  const today = wibDate(now);
  state.supLow = state.supLow || {}; state.supSeen = state.supSeen || {};
  const out = [], rows = [];
  let pending = 0;
  for (const q of uni) {
    const e = cache[q.symbol];
    if (!e?.tail) { if (!e || !(e.none || e.fail)) pending++; }
    const rec = state.supLow[q.symbol];
    const low = rec?.day === today ? Math.min(rec.low, q.price) : q.price;
    state.supLow[q.symbol] = { day: today, low };
    const r = classifySupport(q.symbol, e, cfg, q.price, low, today);
    if (!r || quiet) continue;
    rows.push(r);
    if (r.status === 'near' && !cfg.supAlertNear) continue;
    const key = supKey(r), seen = state.supSeen[q.symbol];
    if (seen?.k === key) continue;
    const upgrade = seen && seen.k[0] === 'n' && key[0] === 'b';
    if (seen && !upgrade && now - seen.t < SUP_CD) continue;
    state.supSeen[q.symbol] = { k: key, t: now };
    if (out.length >= SUP_ALERT_MAX) continue;
    out.push({ t: now, symbol: q.symbol, price: q.price, pct: q.pct ?? null, jump: 0, type: r.status === 'bounce' ? 'supBounce' : 'supNear',
      support: r.support, touches: r.touches, touchLow: r.touchLow ?? null, reb: r.reb ?? null, dist: r.dist, stop: r.stop, target: r.target, rr: r.rr, bias: r.bias });
  }
  // Pantauan support: tambahkan yang baru masuk area support, perbarui harga yang dipantau, keluarkan yang jebol
  if (!quiet) {
    const px = new Map(list.filter((q) => q.price > 0).map((q) => [q.symbol, q.price]));
    const miss = watch0.map((w) => w.symbol).filter((s) => !px.has(s)).slice(0, WATCH_FETCH_MAX);   // di luar daftar scan: ambil harganya sendiri
    await mapLimit(miss, 3, async (sy) => {
      try { const r = await fetchQuote(sy); if (r.price) px.set(sy, r.price); }
      catch (e) { if (e instanceof TokenError) throw e; }
    });
    const cur = await loadWatch();   // baca ulang tepat sebelum menulis, supaya penghapusan manual dari halaman Stracker tidak tertimpa
    if (cfg.supWatchAuto) addCandidates(cur, rows, now);
    const { broken } = stepWatch(cur, px, cfg, now);
    await saveWatch(cur);
    for (const w of broken) {
      out.push({ t: now, symbol: w.symbol, price: w.last, pct: null, jump: 0, type: 'supBreak', support: w.support, addPrice: w.addPrice, bias: w.bias });
      delete state.supSeen[w.symbol];
    }
  }
  for (const [s, v] of Object.entries(state.supLow)) if (v.day !== today) delete state.supLow[s];
  for (const [s, v] of Object.entries(state.supSeen)) if (now - v.t > SUP_SEEN_MS) delete state.supSeen[s];
  if (uni.length) await chrome.storage.local.set({ supLast: { at: now, symbols: uni.map((q) => q.symbol), failed: 0, pending, bg: true } });
  return out;
}

const setStatus = (s) => chrome.storage.local.set({ hotStatus: s });
let running = false;

// quiet: hanya segarkan daftar (tanpa alert & notifikasi), dipakai saat tab Hot terbuka tapi Pantau OFF.
export async function scanOnce({ manual = false, quiet = false } = {}) {
  if (running) return { skipped: 'busy' };
  running = true;
  try {
    const cfg = await getHotCfg();
    const now = Date.now();
    if (!manual) {
      if (!cfg.enabled) return { skipped: 'off' };
      if (cfg.onlyMarketHours && !isMarketOpen()) {
        const ph = marketPhase();
        await setStatus({ at: now, note: ph.phase === 'break' ? `Jeda istirahat siang — pemantauan lanjut otomatis pukul ${ph.resume} WIB.` : 'Di luar jam bursa — pemantauan menunggu sesi berikutnya.' });
        return { skipped: 'closed' };
      }
    }
    if (!cfg.useWatchlist && !cfg.useMarket) {
      await setStatus({ at: now, error: 'Pilih minimal satu sumber: watchlist atau top gainer.' });
      return { error: 'no-source' };
    }

    const quotes = new Map();
    const notes = [];
    if (cfg.useMarket) {
      const kinds = cfg.useLoser ? ['gainer', 'loser'] : ['gainer'];
      for (const kind of kinds) {
        try {
          const loser = kind === 'loser';
          const raw = (await fetchMarketMovers(kind))
            .sort(loser ? (a, b) => (a.pct ?? 999) - (b.pct ?? 999) : (a, b) => (b.pct ?? -999) - (a.pct ?? -999))
            .slice(0, loser ? LOSER_MAX : Infinity);
          const obN = loser ? LOSER_OB : MOVER_OB;
          const movers = await mapLimit(raw, 3, async (q, i) => {
            if (i < obN) {
              try { const r = await fetchQuote(q.symbol); if (r.price) return { ...q, ...r, src: kind === 'loser' ? 'loser' : 'market' }; }
              catch (e) { if (e instanceof TokenError) throw e; }
            }
            return withPct({ ...q, src: kind === 'loser' ? 'loser' : 'market' });
          });
          for (const q of movers) if (!quotes.has(q.symbol)) quotes.set(q.symbol, q);
        } catch (e) { if (e instanceof TokenError) throw e; notes.push(e.message); }
      }
    }
    if (cfg.useWatchlist) {
      const list = await getLocalWatchlist();
      if (!list.length) notes.push('Watchlist lokal masih kosong.');
      let failed = 0;
      const res = await mapLimit(list, 3, async (s) => {
        try { return { ...(await fetchQuote(s)), src: 'watchlist' }; }
        catch (e) { if (e instanceof TokenError) throw e; failed++; return null; }
      });
      for (const q of res) if (q && q.price) quotes.set(q.symbol, q);   // watchlist menimpa data market
      if (failed) notes.push(`${failed} saham gagal dimuat (kemungkinan dibatasi Stockbit, akan dicoba lagi di scan berikutnya).`);
    }

    const { hotState } = await chrome.storage.local.get('hotState');
    const state = { snap: {}, cooldown: {}, ...(hotState || {}) };
    const list = [...quotes.values()];
    const cdBefore = quiet ? JSON.parse(JSON.stringify(state.cooldown || {})) : null;
    const alerts = detectSpikes(list, state, cfg, now);

    // anomali volume (beli / jual / lonjakan transaksi): cek intraday hari ini, maks. VOL_MAX_SYMBOLS saham
    // (watchlist dulu, lalu yang perubahan harganya paling besar, naik atau turun)
    if (cfg.useVol || cfg.useDump || cfg.useLiq || cfg.tbOn) {
      const cands = [...list].filter((q) => q.price >= MIN_PRICE)
        .sort((a, b) => (a.src === 'watchlist' ? 0 : 1) - (b.src === 'watchlist' ? 0 : 1) || Math.abs(b.pct ?? 0) - Math.abs(a.pct ?? 0))
        .slice(0, VOL_MAX_SYMBOLS);
      // running trade ASLI (HAKA/HAKI per transaksi) untuk RT_MAX saham teratas; sisanya (dan menit yang terlewat) memakai perkiraan candle
      const useRt = !!(cfg.tbOn && cfg.rtOn);
      const rtSyms = new Set(useRt ? cands.slice(0, RT_MAX).map((q) => q.symbol) : []);
      const rtState = newRtState();
      const ledger = useRt ? await loadLedger().then((l) => (l.day === wibDate(now) ? l : { day: null, syms: {} })).catch(() => ({ day: null, syms: {} })) : null;   // ledger hari lain dibuang
      const dayMap = new Map();   // Akumulasi Seharian
      const vols = await mapLimit(cands, 3, async (q) => {
        try {
          const rows = await fetchIntradayToday(q.symbol);
          const L = ledger ? (rtSyms.has(q.symbol) ? await pullTicks(ledger, q.symbol, rtState, now) : ledger.syms[q.symbol] || null) : null;
          if (cfg.tbOn) dayMap.set(q.symbol, dayStats(rows, L, now));
          return { v: detectVolume(rows, cfg, now), liq: liquidity(rows, now), tb: cfg.tbOn ? scanTradeBook(rows, cfg, now, L) : null };
        }
        catch (e) { if (e instanceof TokenError) throw e; return null; }
      });
      if (cfg.tbOn) {
        const { dayAcc } = await chrome.storage.local.get('dayAcc');
        const today = wibDate(now);
        // saham yang sudah masuk daftar tetap dicek walau keluar dari top gainer/loser
        await mapLimit(dueRecheck(dayAcc, today, new Set(dayMap.keys())), 3, async (sym) => {
          try { dayMap.set(sym, dayStats(await fetchIntradayToday(sym), ledger?.syms[sym] || null, now)); }
          catch (e) { if (e instanceof TokenError) throw e; }
        });
        await chrome.storage.local.set({ dayAcc: updateDay(dayAcc, dayMap, today, now) });
      }
      if (ledger && rtState.dirty) await saveLedger(ledger).catch(() => {});
      if (rtState.fail) notes.push(`Running trade asli gagal diambil${rtState.stop ? ' (dihentikan sementara)' : ''}: ${rtState.msg} — memakai perkiraan candle.`);
      cands.forEach((q, i) => {
        const t = vols[i]?.tb;
        if (t?.tb) q.tb = t.tb;                          // TradeBook Scanner (asli dari running trade kalau ada, selain itu perkiraan candle; lihat tb.src)
        if (t?.flow) q.flow = t.flow;                    // arus HAKA/HAKI beruntun
        if (t?.big?.length) q.big = t.big;               // HAKA/HAKI besar menit-menit terakhir
        if (vols[i]?.liq) q.liq = vols[i].liq;           // nilai harian & kontinuitas transaksi, dipakai filter kualitas
        const v = vols[i]?.v; if (!v) return;
        q.vol = volObj(v);   // dipakai UI
        let type = null;
        if (v.hit && cfg.useVol) type = 'vol';
        else if (v.dump && cfg.useDump) type = 'dump';
        else if (v.surge && !v.buy && !v.sell && cfg.useVol) type = 'surge';
        if (!type) return;
        const cd = state.cooldown[q.symbol] || {};
        if (now - (cd[type] || 0) > VOL_CD) {
          alerts.push({ t: now, symbol: q.symbol, price: q.price, pct: q.pct ?? null, jump: q.jump ?? 0, type, volX: v.x, volLots: v.lots });
          state.cooldown[q.symbol] = { ...cd, [type]: now };
        }
      });
      const rank = { jump: 0, vol: 1, dump: 1, surge: 2, hot: 3 };
      alerts.sort((a, b) => rank[a.type] - rank[b.type] || (b.pct ?? 0) - (a.pct ?? 0));
    }
    // whale: bandingkan broker summary hari ini dengan snapshot scan sebelumnya (masuk besar / distribusi / pertukaran barang)
    if (cfg.useWhale || cfg.tbOn) {          // tbOn: broker summary juga dipakai untuk atribusi broker di TradeBook Scanner
      state.whale = state.whale || {}; state.whaleLast = state.whaleLast || {};
      const today = wibDate(now);
      const cands = [...list].filter((q) => q.price >= MIN_PRICE)
        .sort((a, b) => flowRank(a) - flowRank(b) || (a.src === 'watchlist' ? 0 : 1) - (b.src === 'watchlist' ? 0 : 1)
          || (b.vol?.x ?? 0) - (a.vol?.x ?? 0) || Math.abs(b.pct ?? 0) - Math.abs(a.pct ?? 0))
        .slice(0, WHALE_MAX);
      const mds = await mapLimit(cands, 3, async (q) => {
        try { return await fetchMarketDetector(q.symbol, today, today); }
        catch (e) { if (e instanceof TokenError) throw e; return null; }
      });
      cands.forEach((q, i) => {
        const snap = snapshotFromDetector(mds[i], q.price, now); if (!snap) return;
        if (!q.liq && snap.value > 0) q.liq = { value: snap.value, active: null, mins: 0 };
        const prev = state.whale[q.symbol];
        const prevOk = prev && prev.day === today ? prev : null;
        const events = cfg.useWhale && prevOk ? detectWhale(prev, snap, cfg) : [];
        q.brk = brokerFlow(prevOk, snap);                    // broker pembeli/penjual terbesar (dipakai UI)
        if (!quiet) state.whale[q.symbol] = { ...snap, day: today };   // saat quiet baseline tidak digeser, supaya kejadian tidak hilang diam-diam
        for (const e of events) {
          const type = e.kind === 'in' ? 'whaleIn' : e.kind === 'dist' ? 'whaleDist' : 'swap';
          state.whaleLast[q.symbol] = { t: now, type, value: e.value, brokers: e.brokers, share: e.share };
          const cd = state.cooldown[q.symbol] || {};
          if (now - (cd[type] || 0) > WHALE_CD) {
            alerts.push({ t: now, symbol: q.symbol, price: q.price, pct: q.pct ?? null, jump: q.jump ?? 0, type,
              whaleVal: e.value, whaleShare: e.share, brokers: e.brokers, lots: e.lots, flip: !!e.flip });
            state.cooldown[q.symbol] = { ...cd, [type]: now };
          }
        }
        const last = state.whaleLast[q.symbol];
        if (cfg.useWhale) q.whale = { ...whaleSummary(snap), last: last && now - last.t <= WHALE_LAST_MS ? last : null };   // dipakai UI
      });
      for (const [sym, v] of Object.entries(state.whale)) if (now - v.t > 6 * 3600 * 1000) { delete state.whale[sym]; delete state.whaleLast[sym]; }
      const rank = { jump: 0, vol: 1, dump: 1, whaleIn: 1, whaleDist: 1, swap: 1, surge: 2, hot: 3 };
      alerts.sort((a, b) => rank[a.type] - rank[b.type] || (b.pct ?? 0) - (a.pct ?? 0));
    }
    // HAKA/HAKI terus-menerus: alert sekali per kejadian (cooldown), lengkap dengan besaran dan broker terbesar
    if (cfg.tbOn && cfg.flowAlert) {
      for (const q of list) {
        const f = q.flow; if (!f?.sig) continue;
        const type = f.sig === 'in' ? 'flowIn' : 'flowOut', k = f.sig === 'in' ? 'buy' : 'sell';
        const cd = state.cooldown[q.symbol] || {};
        if (now - (cd[type] || 0) <= FLOW_CD) continue;
        const br = (q.brk?.recent?.[k]?.length ? q.brk.recent : q.brk?.today)?.[k] || [];
        alerts.push({ t: now, symbol: q.symbol, price: q.price, pct: q.pct ?? null, jump: q.jump ?? 0, type,
          flowRun: f.runLen, flowVal: f.runVal, flowNet: f.net, flowPct: f.pct, flowWin: f.win, brokers: br.map((x) => x[0]) });
        state.cooldown[q.symbol] = { ...cd, [type]: now };
      }
      alerts.sort((a, b) => RANK[a.type] - RANK[b.type] || (b.pct ?? 0) - (a.pct ?? 0));
    }
    // pencari support (mantul / mendekati): alert ikut melewati filter kualitas & evaluasi di bawah
    try {
      const sup = await supportScan(list, cfg, state, now, quiet);
      if (sup.length) { alerts.push(...sup); alerts.sort((a, b) => RANK[a.type] - RANK[b.type] || (b.pct ?? 0) - (a.pct ?? 0)); }
    } catch (e) { if (e instanceof TokenError) throw e; notes.push(`Pencari support: ${e.message}`); }
    // filter likuiditas & kualitas: alert yang tidak lolos tidak dikirim, tapi tetap dicatat (untuk evaluasi filter)
    const byQ = new Map(list.map((q) => [q.symbol, q]));
    const dropped = [];
    if (cfg.useLiq && alerts.length) {
      // lengkapi data saham beralert yang belum dicek intraday-nya (mis. alert harian/lonjakan di luar 40 kandidat)
      const need = [...new Set(alerts.map((a) => a.symbol))].filter((sy) => !byQ.get(sy)?.liq || !byQ.get(sy)?.vol).slice(0, 8);
      await mapLimit(need, 3, async (sy) => {
        try {
          const rows = await fetchIntradayToday(sy), q = byQ.get(sy); if (!q) return;
          if (!q.liq || q.liq.active == null) q.liq = liquidity(rows, now) || q.liq;
          const v = !q.vol && detectVolume(rows, cfg, now); if (v) q.vol = volObj(v);
        } catch (e) { if (e instanceof TokenError) throw e; }
      });
      const kept = [];
      for (const a of alerts) {
        const reason = a.type === 'supBreak' ? null : qualityCheck(byQ.get(a.symbol), a.type, cfg);   // jebol support selalu dikirim
        if (reason) { a.reason = reason; dropped.push(a); } else kept.push(a);   // cooldown tetap jalan supaya tidak dihitung berulang tiap scan
      }
      alerts.length = 0; alerts.push(...kept);
    }
    for (const a of alerts) a.id = `${a.t}-${a.symbol}-${a.type}`;
    for (const a of dropped) a.id = `${a.t}-${a.symbol}-${a.type}`;
    if (!quiet && dropped.length) {
      const day = wibDate(now);
      const { hotFilt } = await chrome.storage.local.get('hotFilt');
      const f = hotFilt?.day === day ? hotFilt : { day, n: 0, reasons: {} };
      for (const a of dropped) { f.n++; f.reasons[a.reason] = (f.reasons[a.reason] || 0) + 1; }
      await chrome.storage.local.set({ hotFilt: f });
    }
    // evaluasi hasil alert: catat alert baru (lolos & disaring), lalu ukur harga +5/15/30 menit perdagangan
    try {
      const outs = await loadOutcomes();
      const fresh = quiet ? [] : [...alerts.map((a) => newOutcome(a)), ...dropped.slice(0, 10).map((a) => newOutcome(a, { filtered: true, reason: a.reason }))];
      const all = [...fresh, ...outs], pend = all.filter((o) => o.pend);
      if (pend.length) {
        const missing = [...new Set(pend.map((o) => o.symbol))].filter((sy) => !byQ.get(sy)?.price).slice(0, 8);
        const extra = new Map();
        await mapLimit(missing, 3, async (sy) => {
          try { const r = await fetchQuote(sy); if (r.price) extra.set(sy, r.price); }
          catch (e) { if (e instanceof TokenError) throw e; }
        });
        for (const o of pend) { const pr = byQ.get(o.symbol)?.price ?? extra.get(o.symbol); if (pr) stepOutcome(o, pr, now); }
      }
      if (fresh.length || pend.length) await saveOutcomes(all);
    } catch (e) { if (e instanceof TokenError) throw e; }
    if (quiet) { alerts.length = 0; state.cooldown = cdBefore; }
    const fresh = [...alerts];
    for (const q of list) q.score = momentumScore(q, cfg);
    try { await attachTrends(list, now); } catch (e) { if (e instanceof TokenError) throw e; }
    // daftar disimpan: 40 teratas menurut skor + top loser + yang transaksinya paling melonjak
    // (kalau hanya 40 teratas skor, saham yang turun akan terpotong karena skornya rendah)
    const sorted = list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || (b.pct ?? -999) - (a.pct ?? -999));
    const keep = new Set(sorted.slice(0, 40));
    const mx = cfg.mktMaxPct > 0 ? cfg.mktMaxPct : Infinity;   // batas opsional daftar Top Gainer/Loser (0 = tanpa batas)
    sorted.filter((q) => q.pct > 0 && q.pct <= mx).sort((a, b) => b.pct - a.pct).slice(0, 25).forEach((q) => keep.add(q));
    sorted.filter((q) => q.pct < 0 && q.pct >= -mx).sort((a, b) => a.pct - b.pct).slice(0, 25).forEach((q) => keep.add(q));
    sorted.filter((q) => (q.pct ?? 0) < 0).sort((a, b) => a.pct - b.pct).slice(0, 10).forEach((q) => keep.add(q));   // yang turun paling dalam (untuk deteksi jual)
    sorted.filter((q) => q.vol).sort((a, b) => b.vol.x - a.vol.x).slice(0, 25).forEach((q) => keep.add(q));
    sorted.filter((q) => q.whale).forEach((q) => keep.add(q));
    sorted.filter((q) => q.tb || q.big || q.brk || q.flow?.runLen >= cfg.flowMinRun).forEach((q) => keep.add(q));   // TradeBook Scanner & HAKA/HAKI besar
    const items = sorted.filter((q) => keep.has(q));
    const { hotAlerts = [] } = await chrome.storage.local.get('hotAlerts');

    await chrome.storage.local.set({
      hotState: state,
      hotLast: { at: now, items },
      hotAlerts: [...fresh, ...hotAlerts].slice(0, ALERT_MAX),
      hotStatus: { at: now, count: list.length, notes },
    });
    if (fresh.length) await notify(fresh, cfg);
    await updateBadge();
    return { alerts: fresh, count: list.length };
  } catch (e) {
    await setStatus({ at: Date.now(), error: e.message });
    return { error: e.message };
  } finally { running = false; }
}
