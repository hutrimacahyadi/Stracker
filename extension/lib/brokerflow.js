// Broker flow: akumulasi bersih (net) per broker dari hari ke hari, dibandingkan dengan harga.
// Sumber: broker summary Stockbit (/marketdetectors) satu hari per request. Dengan transaction_type NET, tiap respons
// hanya memuat broker net beli dan net jual TERBESAR (maks. 25 per sisi), jadi broker kecil tidak terhitung dan
// kumulatifnya perkiraan, bukan angka resmi. Hari yang sudah lewat tidak berubah, jadi disimpan lokal.
import { fetchMarketDetector, getTopBroker, TokenError } from './stockbit.js';

const KEY = 'bfCache', KEEP_SYMBOLS = 6;
const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };

// -> { KODE: net Rp (+ beli bersih, − jual bersih) }
export function dayNet(md) {
  const s = md?.data?.broker_summary, out = {};
  for (const b of s?.brokers_buy || []) { const c = b.netbs_broker_code; if (c) out[c] = (out[c] || 0) + Math.abs(num(b.bval)); }
  for (const b of s?.brokers_sell || []) { const c = b.netbs_broker_code; if (c) out[c] = (out[c] || 0) - Math.abs(num(b.sval)); }
  return out;
}

// kumulatif per broker sepanjang `dates` -> { totals: [{code, net}] urut |net| terbesar, cum: {KODE: [Rp per tanggal]} }
export function buildFlow(dates, perDay) {
  const codes = new Set();
  for (const d of dates) for (const c of Object.keys(perDay[d] || {})) codes.add(c);
  const cum = {}, totals = [];
  for (const c of codes) {
    let run = 0; cum[c] = dates.map((d) => (run += perDay[d]?.[c] || 0));
    totals.push({ code: c, net: run });
  }
  totals.sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  return { totals, cum };
}

async function loadCache() { return (await chrome.storage.local.get(KEY))[KEY] || {}; }
async function saveCache(all) {
  const keep = Object.entries(all).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, KEEP_SYMBOLS);
  await chrome.storage.local.set({ [KEY]: Object.fromEntries(keep) });
}

// Ambil net harian untuk `dates` (YYYY-MM-DD, urut naik). Hari lama dari cache; hari ini selalu diambil ulang.
export async function fetchBrokerDays(sym, dates, { today, isStale = () => false, onProgress } = {}) {
  const all = await loadCache(), entry = all[sym] || { at: 0, days: {} };
  const perDay = {};
  let failed = 0;
  for (let i = 0; i < dates.length; i++) {
    if (isStale()) return null;
    const d = dates[i];
    if (entry.days[d] && d !== today) { perDay[d] = entry.days[d]; continue; }
    onProgress?.(i + 1, dates.length);
    try {
      perDay[d] = dayNet(await fetchMarketDetector(sym, d, d));
      if (d !== today) entry.days[d] = perDay[d];
    } catch (e) {
      if (e instanceof TokenError) throw e;
      failed++; perDay[d] = {};
    }
  }
  for (const d of Object.keys(entry.days)) if (!dates.includes(d) && d < dates[0]) delete entry.days[d];
  entry.at = Date.now(); all[sym] = entry; await saveCache(all);
  return { perDay, failed };
}

// harga rata-rata bandar (broker net beli terbesar) selama seluruh rentang
export async function fetchAvgBandar(sym, from, to) {
  try { return getTopBroker(await fetchMarketDetector(sym, from, to)); } catch (e) { if (e instanceof TokenError) throw e; return null; }
}

// Zona berdasarkan selisih harga sekarang terhadap harga rata-rata bandar (%)
export function zoneOf(diffPct) {
  if (diffPct === null || !Number.isFinite(diffPct)) return null;
  if (diffPct < 0) return ['DI BAWAH BANDAR', 'warnc'];
  if (diffPct <= 5) return ['ZONA IDEAL', 'pos'];
  if (diffPct <= 15) return ['MULAI NAIK', 'warnc'];
  return ['JAUH DI ATAS BANDAR', 'neg'];
}

export const FLOW_COLORS = ['#3ecf82', '#6b95ff', '#a78bfa', '#f5a524', '#ff6b6b'];

// Grafik garis kumulatif (kiri, miliar Rp) + garis harga putus-putus (kanan). Mengembalikan string SVG.
export function flowSvg(dates, series, prices, { w = 600, h = 300 } = {}) {
  const L = 46, R = 46, T = 12, B = 26, iw = w - L - R, ih = h - T - B;
  const vals = series.flatMap((s) => s.values).map((v) => v / 1e9).concat(0);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 0.01) { hi += 0.5; lo -= 0.5; }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const pv = prices.filter((p) => p > 0);
  const pl = pv.length ? Math.min(...pv) : 0, ph = pv.length ? Math.max(...pv) : 1, pr = ph - pl || 1;
  const x = (i) => L + (dates.length < 2 ? iw / 2 : (i / (dates.length - 1)) * iw);
  const y = (v) => T + (1 - (v / 1e9 - lo) / (hi - lo)) * ih;
  const yp = (p) => T + (1 - (p - pl) / pr) * ih;
  const f = (n) => (Math.round(n * 10) / 10).toString();
  let g = '';
  for (let k = 0; k <= 4; k++) {
    const val = lo + ((hi - lo) * k) / 4, gy = T + (1 - k / 4) * ih;
    g += `<line class="gl" x1="${L}" x2="${w - R}" y1="${f(gy)}" y2="${f(gy)}"/><text x="${L - 6}" y="${f(gy + 3)}" text-anchor="end">${(Math.abs(val) < 1e-9 ? 0 : val).toFixed(Math.abs(hi - lo) < 5 ? 1 : 0)}</text>`;
    if (pv.length) g += `<text x="${w - R + 6}" y="${f(gy + 3)}">${Math.round(pl + (pr * k) / 4).toLocaleString('id-ID')}</text>`;
  }
  const zero = lo < 0 && hi > 0 ? `<line class="zero" x1="${L}" x2="${w - R}" y1="${f(y(0))}" y2="${f(y(0))}"/>` : '';
  const step = Math.max(1, Math.ceil(dates.length / 6));
  const xl = dates.map((d, i) => (i % step === 0 || i === dates.length - 1 ? `<text class="xl" x="${f(x(i))}" y="${h - 8}" text-anchor="middle">${d.slice(5)}</text>` : '')).join('');
  const price = pv.length ? `<polyline class="pl" points="${prices.map((p, i) => (p > 0 ? `${f(x(i))},${f(yp(p))}` : '')).filter(Boolean).join(' ')}"/>` : '';
  const lines = series.map((s) => `<polyline class="ln" style="stroke:${s.color}" points="${s.values.map((v, i) => `${f(x(i))},${f(y(v))}`).join(' ')}"/>`
    + `<circle cx="${f(x(s.values.length - 1))}" cy="${f(y(s.values.at(-1)))}" r="3" fill="${s.color}"/>`).join('');
  return `<svg class="bfsvg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Grafik broker flow">${g}${zero}${xl}${price}${lines}</svg>`;
}
