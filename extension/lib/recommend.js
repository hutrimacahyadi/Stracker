// Rekomendasi saham untuk tab Analisis: memindai daftar saham likuid + watchlist lokal,
// menjalankan analisis teknikal harian, lalu mengurutkan kandidat yang punya rencana entry jelas.
// Hasil disimpan di chrome.storage.local (recCache) supaya tidak scan ulang tiap buka tab.
import { fetchHistory, TokenError } from './stockbit.js';
import { analyzeTechnical } from './analysis.js';
import { getLocalWatchlist, mapLimit, isValidSymbol } from './store.js';
import { toLocalISO } from './calc.js';

// Saham likuid yang umum dipantau (indeks besar). Ditambah watchlist lokal pengguna saat scan.
export const UNIVERSE = [
  'BBCA', 'BBRI', 'BMRI', 'BBNI', 'BRIS', 'TLKM', 'ASII', 'ICBP', 'INDF', 'UNVR',
  'KLBF', 'AMRT', 'ADRO', 'PTBA', 'ITMG', 'UNTR', 'ANTM', 'INCO', 'MDKA', 'MBMA',
  'PGAS', 'AKRA', 'CPIN', 'JPFA', 'MAPI', 'EXCL', 'ISAT', 'TOWR', 'SMGR', 'INTP',
  'BRPT', 'TPIA', 'GOTO', 'ACES', 'ESSA', 'MEDC', 'INKP', 'CTRA', 'BSDE', 'PWON',
  'AMMN', 'BREN', 'CUAN', 'HRUM',
];

const CACHE_KEY = 'recCache';
export const CACHE_TTL = 6 * 60 * 60 * 1000;  // 6 jam: data harian, tidak perlu scan ulang sering-sering
const MIN_VALUE = 5e9;                        // nilai transaksi rata-rata 20 hari minimal Rp5 miliar
const MIN_RR = 1.2;

export async function loadRec() {
  const { [CACHE_KEY]: c } = await chrome.storage.local.get(CACHE_KEY);
  return c && Array.isArray(c.items) ? c : null;
}

const SETUPS = {
  'Beli bertahap (akumulasi)': { tag: 'Dekat support', bonus: 12 },
  'Swing cepat dekat support': { tag: 'Swing', bonus: 2 },
  'Buy on pullback': { tag: 'Tunggu pullback', bonus: 4 },
  'Hindari, rebound hanya spekulatif': null,
};

function avgValue(c, n = 20) {
  const s = c.slice(-n);
  if (!s.length) return 0;
  return s.reduce((a, x) => a + x.close * (x.volume || 0), 0) / s.length;
}

// Nilai kandidat dari satu saham; null kalau tidak layak direkomendasikan.
export function evaluate(symbol, candles) {
  const ta = analyzeTechnical(candles);
  if (!ta.ok || ta.bias === 'bear') return null;
  const a = ta.action;
  if (!a.entry || a.rr === null || a.rr < MIN_RR) return null;
  if (!(a.title in SETUPS) || SETUPS[a.title] === null) return null;
  const val = avgValue(candles);
  if (val < MIN_VALUE) return null;
  const { tag, bonus } = SETUPS[a.title];
  const last = candles.at(-1), prev = candles.at(-2);
  const pct = prev?.close > 0 ? ((last.close - prev.close) / prev.close) * 100 : null;
  const rsiPenalty = ta.rsi !== null && ta.rsi > 70 ? 10 : 0;
  const rank = ta.score + Math.min(a.rr, 3) * 5 + bonus - rsiPenalty;
  const reasons = ta.signals.filter((x) => x.s > 0).sort((x, y) => y.s - x.s).slice(0, 2).map((x) => x.text);
  return {
    symbol, price: ta.price, pct, score: ta.score, label: ta.label, bias: ta.bias,
    title: a.title, tag, entry: a.entry, stop: a.stop, tp1: a.tp1, tp2: a.tp2, rr: a.rr,
    rsi: ta.rsi, value: val, reasons, rank,
  };
}

// Scan penuh. onProgress(done, total, symbol) dipanggil tiap saham selesai.
export async function scanRecommendations({ onProgress, signal } = {}) {
  const wl = (await getLocalWatchlist()).filter(isValidSymbol);
  const symbols = [...new Set([...UNIVERSE, ...wl])];
  const end = toLocalISO(), s = new Date(); s.setDate(s.getDate() - 330);
  const start = toLocalISO(s);
  const items = [];
  let done = 0, failed = 0, tokenErr = null;
  await mapLimit(symbols, 3, async (sym) => {
    if (signal?.aborted || tokenErr) return;
    try {
      const candles = await fetchHistory(sym, start, end, { maxPages: 6 });
      const r = candles.length >= 60 ? evaluate(sym, candles) : null;
      if (r) items.push({ ...r, inWl: wl.includes(sym) });
    } catch (e) {
      if (e instanceof TokenError) tokenErr = e; else failed++;
    } finally { done++; onProgress?.(done, symbols.length, sym); }
  });
  if (tokenErr) throw tokenErr;
  if (signal?.aborted) return null;
  items.sort((a, b) => b.rank - a.rank);
  const out = { at: Date.now(), scanned: symbols.length, failed, items: items.slice(0, 12) };
  await chrome.storage.local.set({ [CACHE_KEY]: out });
  return out;
}
