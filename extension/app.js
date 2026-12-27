import { sides, sankeySvg } from './lib/sankey.js';
import { fetchBrokerGross, fetchMarketDetector, getBrokerSummary } from './lib/stockbit.js';
import { pickStats, labelFor, fundamental, range52 } from './lib/fundamental.js';
import { fetchOrderbookView as fetchOb, fetchIntradayToday, analyze, fetchHistory, fetchIntraday, lastSession, aggregateIntraday, fetchOrderbookView, fetchKeyStats, fetchWatchlistGroups, fetchWatchlist, fetchQuote, getTokenInfo, parseJwt, TokenError } from './lib/stockbit.js';
import { getLocalWatchlist, addLocal, removeLocal, getHotCfg, setHotCfg, mapLimit, isValidSymbol } from './lib/store.js';
import { scanOnce, markSeen, detectVolume, whaleLine, flowLine } from './lib/hot.js';
import { outcomeStats, HORIZONS } from './lib/outcome.js';
import { isMarketOpen, marketPhase } from './lib/market.js';
import { getPins, addPin, removePin, fadeCheck, PIN_MAX } from './lib/pins.js';
import { getDefaultDate, toLocalISO } from './lib/calc.js';
import { getBrokerInfo } from './lib/brokers.js';
import { createStockChart, RANGES } from './lib/chart.js';
import { analyzeTechnical } from './lib/analysis.js';
import { tradePlan, pressure, surge, dumpSignals, confluence } from './lib/momentum.js';
import { classifySupport, sortSupportGraded, setupGrade, supLine } from './lib/support.js';
import { fetchTape, fetchTapeBack } from './lib/runtrade.js';
import { newMarket, mergeMarket, fetchMarketTape, fetchMarketHistory, bigTrades } from './lib/markettape.js';
import { buildPhases, listFor, PHASES, CFG as PH_CFG } from './lib/phasemap.js';
import { cvdChart, rpId, rpSigned, rtHm, idDec } from './lib/rtview.js';
import { newFp, mergeFootprint, buildEstimate, buildColumns, priceLadder, gridFor, summarize, fmtLot, fmtDelta, restoreFp, loadFpEntry, saveFpEntry } from './lib/footprint.js';
import { newTape, mergeTape, filterTape, windowMins, lastMin, cvdSeries, ratioStats, extremes, sessionStats, restoreTape, loadTapeEntry, saveTapeEntry, tradingAxis } from './lib/tape.js';
import { newBubble, mergeBubbles, windowSec, buildOrders, levels as bbLevels, analyze as bbAnalyze, insights as bbInsights, bubbleChart, BB_CFG, BB_PHASES, pxId, hmsOf, restoreBubble, loadBubbleEntry, saveBubbleEntry } from './lib/bubble.js';
import { scanRecommendations, loadRec, CACHE_TTL as REC_TTL } from './lib/recommend.js';
import { supFresh, fetchSupEntry, loadSupCache, saveSupEntries, wibDay } from './lib/supscan.js';
import { loadWatch, saveWatch, removeWatch, addCandidates } from './lib/supwatch.js';
import { monthlyReturns, seasonClass, BULAN } from './lib/season.js';
import { scanQuarterGrowth, loadQuarterGrowth, getExtra, setExtra } from './lib/qgrowth.js';
import { initScreeners } from './lib/screeners.js';
import { renderTop } from './lib/pasartop.js';
import { refreshPasarIndex } from './lib/pasarindex.js';
import { renderRadar } from './lib/radar.js';
import { getEmitenMeta, logoUrl } from './lib/emiten.js';
import { loadCandles, saveCandles, mergeCandles, loadData, saveData, savedLabel } from './lib/cache.js';
import { initOnboarding, recheckSession } from './lib/onboarding.js';
import { fetchBrokerDays, fetchAvgBandar, buildFlow, flowSvg, zoneOf, FLOW_COLORS } from './lib/brokerflow.js';
import { fetchFinancials, fetchBalance, deriveRatios, yoy, margins } from './lib/financials.js';
import { getSearchHist, pushSearchHist, removeSearchHist, clearSearchHist } from './lib/searchhist.js';
import { HINTS as DRAW_HINTS } from './lib/draw.js';
import { techSummary } from './lib/indicators.js';
import { analyzeFinancials } from './lib/finanalysis.js';
import { initNavbar, initGroupBar } from './lib/navbar.js';
import { initTheme } from './lib/theme.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n === null || n === undefined || Number.isNaN(Number(n)) ? '-' : Number(n).toLocaleString('id-ID'));
const HISTORY_MAX = 100;

let current = null; // hasil analisis yang sedang tampil

/* ---------- Tabs ---------- */
initTheme();                                  // tema Sistem / Terang / Gelap (lib/theme.js)
const navSync = initNavbar();                 // navbar pil: indikator meluncur + animasi ikon (lib/navbar.js)
function showTab(name, { keep = false } = {}) {   // keep: pemanggil sendiri yang memuat simbol, jangan buka IHSG otomatis
  const changed = activeTab() !== name;
  navSync(name);
  setHeader(name);
  if (changed) window.scrollTo(0, 0);        // tinggi tiap tab beda; tanpa ini posisi gulir terjepit dan layar terasa melompat
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
  if (name !== 'hot') stopPinPoll();
  if (name === 'analisis') { if (!viewSym) { if (!keep) openIndex(); } else { ensureChart(); liveWake(300); } }   // live jalan lagi saat tab Analisis dibuka
  if (name === 'pasar') { refreshPasarIndex(); mkWake(0); }
  if (name !== 'analisis') closeSearchHist();
  if (name === 'hot') initHotTab();
  if (name === 'screener') initScreener();
  if (name === 'history') renderHistory();
}
// Judul header mengikuti halaman; sapaan "Halo, ..." hanya di Pasar.
let userName = 'User';
const HEADERS = {
  hot: ['Peluang', 'Saham yang sedang bergerak'],
  analisis: ['Analisis', 'Grafik, teknikal, dan fundamental'],
  screener: ['Screener', 'Saring saham dari laporan keuangan'],
  settings: ['Pengaturan', 'Akun, tampilan, dan pembaruan'],
  history: ['Riwayat', 'Pencarian terakhir'],
};
function setHeader(name) {
  const h = HEADERS[name] || [`Halo, ${userName}`, new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' })];
  $('#hello').textContent = h[0]; $('#helloSub').textContent = h[1];
}
function activeTab() { return document.querySelector('.tab.active')?.dataset.tab; }
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

/* ---------- Token status ---------- */
// Sapaan header: nama depan dari isi token Stockbit; kalau tidak ada, "User".
function greet(token) {
  const p = token ? parseJwt(token) : null, d = p?.data || p || {};
  const name = String(d.ful || d.fullname || d.name || d.use || d.username || '').trim().split(/\s+/)[0];
  userName = name || 'User';
  setHeader(activeTab() || 'pasar');
}

async function refreshToken() {
  recheckSession();
  const info = await getTokenInfo();
  greet(info.token);
  const el = $('#tokenStatus');
  el.className = 'token';
  if (info.status === 'ok') {
    const mins = Math.max(0, Math.round((info.exp * 1000 - Date.now()) / 60000));
    el.classList.add('ok');
    $('#tokenText').textContent = mins > 120 ? `Token OK (${Math.round(mins / 60)} jam)` : `Token OK (${mins} mnt)`;
  } else if (info.status === 'expired') {
    el.classList.add('bad'); $('#tokenText').textContent = 'Token kedaluwarsa';
  } else {
    el.classList.add('bad'); $('#tokenText').textContent = 'Belum ada token';
  }
}
chrome.storage.onChanged.addListener((c) => { if (c.stockbitToken) refreshToken(); });
initOnboarding();   // gerbang login: layar onboarding sampai sesi valid; tombol Sign out di Pengaturan
setInterval(refreshToken, 60000);

/* ---------- Analisis (satu halaman: chart + orderbook + teknikal + target) ---------- */
const head = { symbol: null, ob: null, ta: null, meta: null };   // bahan untuk kartu ringkasan di atas
const bbv = { bb: null, a: null, range: 0, big: false, saved: 0, replay: null, raf: 0, rz: 0, w: 0, hits: [], geom: { W: 720 }, note: '', line: true, breathe: !matchMedia('(prefers-reduced-motion: reduce)').matches };   // Bubble Tape (lihat bagian di bawah)
let viewSym = null;
const INDEX_SYM = 'IHSG';
const isIndex = (sym) => sym === INDEX_SYM;
// harga & perubahan harian indeks dihitung dari dua candle harian terakhir (indeks tidak punya orderbook)
function idxQuote(sym) {
  const c = chartState.cache.get(sym)?.candles;
  if (!c?.length) return null;
  const last = c.at(-1), prev = c.at(-2);
  return { close: last.close, pct: prev?.close > 0 ? ((last.close - prev.close) / prev.close) * 100 : null, day: last.time };
}

/* ---------- Fundamental: statistik kunci + skor + harga wajar kasar ---------- */
let fundState = null;   // { sym, ks }
const idn = (n, d = 1) => n.toLocaleString('id-ID', { maximumFractionDigits: d });
const srcNote = (k, s) => (s.src?.[k] ? ` <span class="muted">· ${esc(s.src[k])}</span>` : k === 'roe' && s.roeDerived ? ' <span class="muted">· dihitung PBV÷PER</span>' : '');
function renderFund() {
  const box = $('#fundBox'), sym = head.symbol;
  if (!fundState || fundState.sym !== sym) return;
  const hit = chartState.cache.get(sym);
  const price = head.ob?.close ?? hit?.candles?.at(-1)?.close ?? null;
  if (!price) { box.innerHTML = '<div class="muted small"><span class="spin"></span>Menunggu harga…</div>'; return; }
  const s = pickStats(fundState.ks, fundState.extra), f = fundamental(s, price);
  if (!f) { box.innerHTML = '<div class="muted small">Data statistik kunci belum tersedia untuk saham ini.</div>'; return; }
  const ringCls = f.score >= 65 ? 'pos' : f.score >= 40 ? 'warnc' : 'neg';
  const cell = (name, key, val, fmtd, note = '') => { const [t, c] = labelFor(key, val); return `<div class="cell"><span class="l">${name}</span><b>${val === null ? 'n/a' : fmtd}</b><div class="small ${c}">${val === null ? 'Tidak tersedia' : t}${note}</div></div>`; };
  box.innerHTML = `<div class="card">
    <div class="fund-top">
      <div class="ring ${ringCls}" style="--p:${f.score}"><i><b>${f.score}</b><small>/100</small></i></div>
      <div class="grow">
        <span class="badge ${f.verdict[1] === 'pos' ? 'b-acc' : f.verdict[1] === 'neg' ? 'b-dist' : 'b-sdist'}">${f.verdict[0]}</span>
        <div class="small" style="margin-top:6px">${f.pot === null ? 'Harga wajar belum bisa dihitung.' : `Harga wajar kasar <b>${fmt(Math.round(f.fair))}</b> (${f.pot >= 0 ? '+' : ''}${idn(f.pot * 100, 0)}% dari harga sekarang)`}</div>
      </div>
    </div>
    <div class="row between small" style="margin-top:var(--gap-s)"><span class="muted">Kelengkapan data</span><b class="${f.conf === 'Tinggi' ? 'pos' : f.conf === 'Sedang' ? 'warnc' : 'muted'}">${f.conf}</b></div>
    <details class="hdet help"><summary>ⓘ Cara membaca</summary><div class="small muted">
      <p><b>Skor</b> 0–100 menilai tiga hal: murah atau mahalnya harga (PER, PBV), kemampuan perusahaan mencetak laba (ROE, ROA), dan beban utang (DER). Makin tinggi makin sehat. Bila sebagian data tidak tersedia, skor ditarik ke 50 sesuai bagian yang kosong, jadi tidak bisa 100 hanya dari PER dan PBV.</p>
      <p><b>Harga wajar kasar</b> = harga yang didapat bila PER ${idn(12, 0)}× dan PBV ${idn(1.2)}×, lalu dirata-rata. Patokan ini <b>umum, bukan per sektor</b>, jadi bank, tambang, dan sektor lain bisa menyimpang jauh.</p>
      <p>UNDERVALUE = harga wajar kasar ≥ 15% di atas harga sekarang. MAHAL = ≥ 15% di bawahnya. Selain itu WAJAR.</p>
      <p>Ini penyaring, <b>bukan</b> rekomendasi beli atau jual. Murah belum tentu naik.</p></div></details>
    <div class="sectitle">Statistik kunci</div>
    <div class="grid g3">
      ${cell('PER', 'per', s.per, `${idn(s.per ?? 0)}×`)}${cell('PBV', 'pbv', s.pbv, `${idn(s.pbv ?? 0, 2)}×`)}${cell('ROE', 'roe', s.roe, `${idn(s.roe ?? 0)}%`, srcNote('roe', s))}
      ${cell('ROA', 'roa', s.roa, `${idn(s.roa ?? 0)}%`, srcNote('roa', s))}${cell('DER', 'der', s.der, `${idn(s.der ?? 0, 2)}×`, srcNote('der', s))}
      <div class="cell"><span class="l">EPS (perkiraan)</span><b>${f.eps === null ? 'n/a' : idn(f.eps)}</b><div class="small muted">Laba per saham</div></div>
    </div>
    <div class="muted small" style="margin-top:var(--gap-s)">DER tinggi wajar untuk bank dan lembaga keuangan. EPS dihitung dari harga ÷ PER.</div>
  </div>`;
}
async function loadFundamental(sym) {
  const box = $('#fundBox');
  fundState = null; box.innerHTML = '<div class="muted small"><span class="spin"></span>Memuat statistik kunci…</div>';
  const saved = await loadData(`ks:${sym}`);
  const show = (ks, note) => { fundState = { sym, ks, extra: null }; renderFund(); if (note) box.insertAdjacentHTML('afterbegin', `<div class="muted small">${esc(note)}</div>`); };
  if (saved && viewSym === sym) show(saved.data, `${savedLabel(saved.at)}. Memperbarui…`);
  try {
    const ks = await fetchKeyStats(sym);
    saveData(`ks:${sym}`, { at: Date.now(), data: ks });
    if (viewSym === sym) show(ks);              // abaikan kalau saham sudah diganti
  }
  catch (e) {
    if (viewSym !== sym) return;
    if (saved) show(saved.data, `Gagal memperbarui. ${savedLabel(saved.at)}.`);
    else box.innerHTML = `<div class="muted small">Statistik kunci belum tersedia (${esc(e.message)}).</div>`;
  }
}

function rng52Html(sym, close) {
  const r = range52(chartState.cache.get(sym)?.candles);
  if (!r) return '';
  const px = close ?? chartState.cache.get(sym).candles.at(-1).close;
  const pos = Math.max(0, Math.min(100, ((px - r.low) / (r.high - r.low || 1)) * 100));
  return `<div class="sh2-range" title="Posisi harga di rentang 52 minggu: ${idn(pos, 0)}% dari harga terendah">
    <div class="sh-rline"><span class="sh-label">52M</span><b>${fmt(Math.round(r.low))}</b><div class="rngbar"><i style="left:${pos}%"></i></div><b>${fmt(Math.round(r.high))}</b><b class="sh-rbig">${idn(pos, 0)}%</b></div>
  </div>`;
}

function renderHead() {
  renderFund();
  renderBbHead();
  const { ta } = head, sym = head.symbol, idx = isIndex(sym);
  const ob = idx || !(head.ob?.close > 0) ? idxQuote(sym) : head.ob;   // orderbook kosong: pakai candle harian terakhir
  if (!sym || (!ob && !(ta && ta.ok))) { $('#symHead').innerHTML = ''; return; }
  const pct = ob?.pct ?? idxQuote(sym)?.pct ?? null;
  const pctCls = pct == null ? '' : pct >= 0 ? 'pos' : 'neg';
  const cls = ta?.ok ? TREND_CLS[ta.bias] : 'muted';
  const meta = idx ? null : head.meta;
  const logo = idx ? '' : `<div class="sh2-logo"><span>${esc(sym.slice(0, 2))}</span><img src="${esc(meta?.logo || logoUrl(sym))}" alt="" decoding="async" referrerpolicy="no-referrer" /></div>`;
  const co = idx ? 'Indeks Harga Saham Gabungan' + (ob?.day ? ' · ' + ob.day : '') : (meta?.name || '');
  const price = ob?.close;
  const diff = price != null && pct != null ? price - price / (1 + pct / 100) : null;
  const num = (v) => (idx ? v.toLocaleString('id-ID', { maximumFractionDigits: 2 }) : fmt(Math.round(v)));
  $('#symHead').innerHTML = `
    <div class="an-head">
      <div class="an-who">
        ${logo}
        <div class="an-name"><b title="${esc(co)}">${esc(idx ? 'IHSG' : (meta?.name || sym))}</b><span>${idx ? esc(co) : esc(sym)}</span></div>
        ${idx ? '' : `<button type="button" class="star an-follow" data-star="${esc(sym)}">${starText(sym)}</button>`}
      </div>
      ${price == null ? '' : `<div class="an-px">${num(price)}</div>`}
      ${diff == null ? '' : `<div class="an-chg ${pctCls}">${diff >= 0 ? '+' : '−'}${num(Math.abs(diff))} (${Math.abs(pct).toFixed(2)}%) <i>${diff >= 0 ? '↑' : '↓'}</i></div>`}
    </div>`;
  const day = chartState.cache.get(sym)?.candles.at(-1);
  const line = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  $('#anStats').innerHTML = (day ? `<div class="an-ohlc">${line('Data harian', esc(day.time))}${line('Open', num(day.open))}${line('High', num(day.high))}${line('Low', num(day.low))}</div>` : '')
    + rng52Html(sym, price)
    + (ta?.ok ? `<div class="sh2-ta sh-ta ${cls}" title="Analisis teknikal"><span class="sh-trend">${esc(ta.label)}</span><span class="sh-act">${esc(ta.action.title)}</span><span class="sh-score">${ta.score > 0 ? '+' : ''}${ta.score}</span></div>` : '');
}

// logo gagal dimuat -> buang gambar, dua huruf kode di bawahnya tetap tampil
$('#symHead').addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);

/* ---------- Grup Analisis: satu bagian per layar (Ringkasan, Target, Bubble Tape, Running Trade, Footprint, Broker, Musiman) ---------- */
const GRP_STOCK_ONLY = new Set(['target', 'bubble', 'rt', 'fp', 'broker']);
const grpBar = initGroupBar();
let anGrp = 'ringkas';
function syncGrp(idx, animate = true) {
  const eff = idx && GRP_STOCK_ONLY.has(anGrp) ? 'ringkas' : anGrp;   // IHSG tidak punya bagian khusus saham
  grpBar.set(eff, animate);
}
$('#anGrp').addEventListener('click', (e) => {
  const b = e.target.closest('.ag'); if (!b || b.dataset.grp === anGrp) return;
  anGrp = b.dataset.grp;
  syncGrp(isIndex(viewSym));
  // grup yang tadinya tersembunyi berukuran 0: gambar ulang sekarang supaya grafik pas dengan lebarnya
  requestAnimationFrame(() => {
    if (anGrp === 'bubble' || anGrp === 'rt' || anGrp === 'fp') renderTape();
    window.dispatchEvent(new Event('resize'));
  });
});

function setMode(sym) {
  const idx = isIndex(sym);
  $('#anBody').classList.toggle('is-index', idx);
  syncGrp(idx);
}

async function analyzeAll(symArg) {
  let sym = (symArg ?? $('#emiten').value).trim().toUpperCase();
  const msg = $('#msg');
  if (!sym) sym = INDEX_SYM;                   // kolom kosong = tampilkan IHSG
  if (sym !== INDEX_SYM && sym.length < 4) return (msg.innerHTML = `<div class="err">Masukkan kode emiten (min. 4 huruf).</div>`);
  msg.innerHTML = '';
  $('#emiten').value = isIndex(sym) ? '' : sym;
  $('#anBody').hidden = false;
  setMode(sym);
  if (sym !== viewSym) {                      // simbol baru: kosongkan hasil lama
    viewSym = sym; head.symbol = sym; head.ob = null; head.ta = null; head.meta = null; current = null;
    ['#symHead', '#anStats', '#fundBox', '#obView', '#taBox', '#result', '#obMsg', '#rtView', '#rtMsg', '#rtCvd', '#rtRatio', '#rtStat', '#fpSum', '#fpGrid', '#fpMsg', '#fpStat', '#bbHead', '#bbLegend', '#bbChart', '#bbIns', '#bbNote', '#seaBox', '#seaMsg', '#bfChips', '#bfChart', '#bfSum', '#bfMsg', '#bfLegend', '#finBox', '#finMsg', '#finAnalysis', '#techBox'].forEach((id) => { $(id).innerHTML = ''; });
    resetTape(); $('#rtTape').hidden = true;
  }
  chartState.intra.delete(sym);               // Analisa = ambil ulang data intraday terbaru
  tekFor = fundFor = null;                    // Analisa = data kedua tampilan diambil ulang saat dibuka
  syncView();
  if (isIndex(sym)) {
    ensureChart();
    await Promise.allSettled([loadChart(sym), renderRec()]);
    loadSeason(sym);
    return;
  }
  getEmitenMeta(sym).then((m) => { if (head.symbol === sym) { head.meta = m; renderHead(); } }).catch(() => {});   // nama perusahaan + logo di kartu ringkasan
  rec.ctl?.abort();                           // pemindaian rekomendasi berbagi antrean request: beri jalan untuk analisis saham
  await loadView(sym);
}

/* ---------- Teknikal / Fundamental: tiap tampilan baru dimuat saat dibuka ---------- */
let anView = 'tek', tekFor = null, fundFor = null;
const fundShown = () => $('#anBody').classList.contains('view-fund');
function syncView() {
  $('#anBody').classList.toggle('view-fund', anView === 'fund' && !!viewSym && !isIndex(viewSym));
  $('#anView').querySelectorAll('[data-view]').forEach((c) => c.classList.toggle('active', c.dataset.view === anView));
}
const loadView = (sym) => (fundShown() ? loadFund(sym) : loadTek(sym));

async function loadTek(sym) {
  if (tekFor === sym) return;
  tekFor = sym;
  $('#emiten').value = sym;                   // runAnalysis() membaca kolom ini
  ensureChart();
  await Promise.allSettled([loadChart(sym), loadOrderbook(sym), loadTapeNow(sym), runAnalysis()]);
  liveWake(liveCfg.ms);                       // refresh orderbook + running trade berjalan sendiri (saat bursa buka)
  if (chartState.symbol === sym) pushSearchHist(sym).then(renderSearchHist).catch(() => {});   // simpan hanya kalau data saham ini benar-benar ada
  // panel tambahan dimuat setelah yang utama selesai, berurutan supaya tidak berebut antrean request
  if (viewSym !== sym) return;
  await loadSeason(sym);
  await loadBrokerFlow(sym);
}

async function loadFund(sym) {
  if (fundFor === sym) return;
  fundFor = sym;
  // orderbook hanya untuk harga (kartu ringkasan dan harga wajar)
  await Promise.allSettled([loadFundamental(sym), loadOrderbook(sym, { silent: true })]);
  if (viewSym !== sym) return;
  if (fundState?.sym === sym) pushSearchHist(sym).then(renderSearchHist).catch(() => {});
  await loadFinancials(sym);
}

$('#anView').addEventListener('click', (e) => {
  const c = e.target.closest('[data-view]'); if (!c || c.dataset.view === anView) return;
  anView = c.dataset.view;
  syncView();
  if (!viewSym || isIndex(viewSym)) return;
  if (anView === 'tek' && tekFor === viewSym) { renderTape(); liveWake(300); }
  else loadView(viewSym);
});
const openIndex = () => analyzeAll(INDEX_SYM);

/* ---------- Riwayat pencarian (di bawah kolom cari) ---------- */
async function renderSearchHist() {
  const box = $('#searchHist'), h = await getSearchHist();
  if (!h.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<span class="muted small">Terakhir dicari</span>`
    + h.map((x) => `<span class="chip hist-chip${x.sym === viewSym ? ' active' : ''}"><button type="button" class="hist-go" data-hist="${esc(x.sym)}" title="Analisa ${esc(x.sym)} lagi">${esc(x.sym)}</button><button type="button" class="hist-x" data-hist-del="${esc(x.sym)}" title="Hapus dari riwayat" aria-label="Hapus ${esc(x.sym)}">×</button></span>`).join('')
    + `<button type="button" class="ghost hist-clear" id="shClear">Hapus semua</button>`;
}
$('#searchHist').addEventListener('click', async (e) => {
  const go = e.target.closest('[data-hist]'), del = e.target.closest('[data-hist-del]');
  if (go) { openSymbol(go.dataset.hist); return; }
  if (del) { await removeSearchHist(del.dataset.histDel); renderSearchHist(); return; }
  if (e.target.closest('#shClear')) { await clearSearchHist(); renderSearchHist(); }
});
renderSearchHist();

function openSymbol(sym) { $('#emiten').value = sym; $('#emiten').blur(); closeWl(); closeSearchHist(); showTab('analisis', { keep: true }); analyzeAll(sym); }

/* ---------- Pencarian di header (dari tab mana pun) ---------- */
function closeSearchHist() { $('#hdSearch').classList.remove('open'); }
// HP: kolom cari terlipat jadi ikon; ketukan pertama membukanya, bukan langsung mencari.
$('#go').addEventListener('click', (e) => {
  if (!window.matchMedia('(max-width: 767px)').matches || $('#hdSearch').classList.contains('open')) return;
  e.preventDefault(); $('#hdSearch').classList.add('open'); $('#emiten').focus();
});
$('#emiten').addEventListener('focus', () => $('#hdSearch').classList.add('open'));
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#hdSearch')) closeSearchHist(); });
$('#searchHist').addEventListener('pointerdown', (e) => e.preventDefault());   // jaga fokus input supaya klik riwayat tidak hilang

/* ---------- Watchlist: tombol bintang di header ---------- */
function closeWl() { const p = $('#wlPanel'); if (p.hidden) return; p.hidden = true; $('#wlBtn').setAttribute('aria-expanded', 'false'); $('#wlBtn').classList.remove('on'); }
function openWl() { $('#wlPanel').hidden = false; $('#wlBtn').setAttribute('aria-expanded', 'true'); $('#wlBtn').classList.add('on'); loadWatchlist(); }
$('#wlBtn').addEventListener('click', () => ($('#wlPanel').hidden ? openWl() : closeWl()));
$('#wlClose').addEventListener('click', closeWl);
document.addEventListener('pointerdown', (e) => { if (!$('#wlPanel').hidden && !e.target.closest('#wlPanel, #wlBtn')) closeWl(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeWl(); closeSearchHist(); } });

$('#form').addEventListener('submit', (e) => {
  e.preventDefault(); closeSearchHist(); $('#emiten').blur();
  showTab('analisis', { keep: true }); analyzeAll();   // kolom kosong = IHSG (lihat analyzeAll)
});
$('#recalc').addEventListener('click', () => runAnalysis());

// Rentang cepat Target & Broker: isi tanggal, lalu hitung langsung bila kode saham sudah diisi
const presetRange = (days) => {
  const to = getDefaultDate(), d = new Date(`${to}T00:00:00`);
  d.setDate(d.getDate() - days);
  return [toLocalISO(d), to];
};
function markPreset() {
  const from = $('#fromDate').value, to = $('#toDate').value;
  document.querySelectorAll('#tgtPresets .chip').forEach((b) => {
    const [f, t] = presetRange(+b.dataset.days);
    b.classList.toggle('active', f === from && t === to);
  });
}
$('#tgtPresets').addEventListener('click', (e) => {
  const b = e.target.closest('[data-days]'); if (!b) return;
  [$('#fromDate').value, $('#toDate').value] = presetRange(+b.dataset.days);
  markPreset();
  const sym = $('#emiten').value.trim();
  if (sym.length >= 4 && !isIndex(sym.toUpperCase())) runAnalysis();
});
$('#fromDate').addEventListener('change', markPreset);
$('#toDate').addEventListener('change', markPreset);

async function runAnalysis() {
  const emiten = $('#emiten').value.trim().toUpperCase();
  const from = $('#fromDate').value, to = $('#toDate').value;
  const msg = $('#msg'), btn = $('#recalc');
  if (isIndex(emiten)) return;
  if (emiten.length < 4) return (msg.innerHTML = `<div class="err">Masukkan kode emiten (min. 4 huruf).</div>`);
  if (!from || !to) return (msg.innerHTML = `<div class="err">Tanggal belum lengkap.</div>`);
  if (from > to) return (msg.innerHTML = `<div class="err">Tanggal "Dari" tidak boleh setelah "Sampai".</div>`);

  btn.disabled = true; btn.innerHTML = `<span class="spin"></span>Menghitung…`;
  msg.innerHTML = ''; $('#result').innerHTML = '';
  $('#emiten').value = emiten; $('#anBody').hidden = false;
  try {
    const r = await analyze(emiten, from, to);
    current = r;
    renderResult(r);
    if (chartState.api && chartState.symbol === emiten) chartState.api.setLevels(levelsFor(emiten));   // garis target ikut tampil di chart
    const notes = [...(r.warnings || [])];
    if (to !== toLocalISO()) notes.push('Rentang broker mengikuti tanggal yang dipilih, tapi harga, bid/offer & ARA/ARB diambil dari orderbook saat ini.');
    msg.innerHTML = notes.map((n) => `<div class="info">${esc(n)}</div>`).join('');
    await saveHistory(r);
  } catch (err) {
    msg.innerHTML = err.code === 'NO_BROKER' ? `<div class="muted small nobroker">${esc(err.message)}</div>` : `<div class="err">${esc(err.message)}</div>`;
    if (err instanceof TokenError) refreshToken();
  } finally {
    btn.disabled = false; btn.textContent = '↻ Hitung';
  }
}

const gain = (t, h) => { const g = ((t - h) / h) * 100; return `${g >= 0 ? '+' : ''}${g.toFixed(2)}%`; };
const accClass = (s = '') => {
  const l = s.toLowerCase();
  if (l.includes('small dist')) return 'b-sdist';
  if (l.includes('acc') && !l.includes('small')) return 'b-acc';
  if (l.includes('dist')) return 'b-dist';
  return 'b-neutral';
};
const compact = (v) => {
  const n = parseFloat(v); if (Number.isNaN(n)) return '-';
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(1) + 'B';
  if (a >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return n.toFixed(0);
};
const cell = (l, v, cls = '') => `<div class="cell ${cls}"><span class="l">${esc(l)}</span><span class="v">${v}</span></div>`;

function brokerRows(list, side) {
  if (!list.length) return `<tr><td colspan="3" class="muted">-</td></tr>`;
  const vOf = (b) => Math.abs(parseFloat(side === 'buy' ? b.bval : b.sval)) || 0;
  const max = Math.max(...list.map(vOf), 1);
  return list.map((b) => {
    const code = b.netbs_broker_code, info = getBrokerInfo(code);
    const val = side === 'buy' ? b.bval : b.sval;
    const avg = side === 'buy' ? b.netbs_buy_avg_price : b.netbs_sell_avg_price;
    return `<tr class="${side === 'buy' ? 'bb' : 'bs'}" style="--w:${Math.round((vOf(b) / max) * 100)}%" title="${esc(info.name)}"><td><b class="t-${esc(info.type)}">${esc(code)}</b></td><td class="r">${compact(val)}</td><td class="r">${fmt(Math.round(Number(avg)))}</td></tr>`;
  }).join('');
}

function renderResult(r) {
  const { input, stockbitData: s, marketData: m, calculated: c, brokerSummary: bs } = r;
  const bi = getBrokerInfo(s.bandar), d = bs.detector;
  const diff = ((m.harga - s.rataRataBandar) / s.rataRataBandar) * 100;
  const sg = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
  // Tiap sinyal: nilai 1 mendukung, 0 netral, -1 hati-hati
  const accScore = (t) => (/dist/i.test(t) ? -1 : /acc/i.test(t) ? 1 : 0);
  const bidX = m.totalOffer > 0 ? m.totalBid / m.totalOffer : 1;
  const signals = [
    ['Harga vs bandar', diff < -2 || diff > 15 ? -1 : diff <= 5 ? 1 : 0,
      diff < -2 ? `${sg(diff)}, di bawah modal bandar` : diff <= 5 ? `${sg(diff)}, masih dekat modal bandar` : `${sg(diff)}, sudah naik dari modal bandar`],
    ['5 broker teratas', accScore(d.top5.accdist), `${d.top5.accdist} (${(+d.top5.percent).toFixed(1)}%)`],
    ['Semua broker', accScore(d.broker_accdist), `${d.broker_accdist}, ${fmt(d.total_buyer)} pembeli / ${fmt(d.total_seller)} penjual`],
    ['Antrean order', bidX >= 1.2 ? 1 : bidX <= 0.8 ? -1 : 0, `bid ${bidX.toFixed(2)}× offer`],
  ];
  const good = signals.filter((x) => x[1] > 0).length, bad = signals.filter((x) => x[1] < 0).length;
  const [verdict, vc] = good >= 3 && !bad ? ['Sinyal mendukung', 'pos'] : bad >= 2 && bad > good ? ['Banyak sinyal hati-hati', 'neg'] : ['Sinyal campuran, tunggu konfirmasi', 'warnc'];
  const mark = { 1: ['✓', 'pos', 'Mendukung'], 0: ['•', 'muted', 'Netral'], '-1': ['!', 'neg', 'Hati-hati'] };
  const price = (label, v, sub, cls = '') => `<div><span>${label}</span><b class="${cls}">${fmt(v)}</b><small>${sub}</small></div>`;
  const table = (title, cls, rows, side) => `<div><h4 class="${cls}">${title}</h4><table><tr><th>Brk</th><th class="r">Val</th><th class="r">Avg</th></tr>${brokerRows(rows, side)}</table></div>`;

  $('#result').innerHTML = `
  <div class="card tb">
    <div class="head">
      <div><div class="ticker">${esc(input.emiten)}</div><div class="sec">${esc(r.sector || '')} · ${esc(input.fromDate)} s/d ${esc(input.toDate)}</div></div>
      <div class="tb-btns">
        <button class="ghost" id="copyBtn">Copy teks</button>
        <button class="ghost" id="saveTabBtn" title="Hitung ulang dengan data terbaru">↻ Ulangi</button>
        <button class="ghost" data-star="${esc(input.emiten)}">${starText(input.emiten)}</button>
      </div>
    </div>
    <div class="tb-verdict ${vc}"><b>${verdict}</b><span>${good} mendukung · ${bad} hati-hati · dari 4 sinyal</span></div>
    <div class="tb-cols"><div>
    <div class="tb-prices">
      ${price('Harga sekarang', m.harga, `<span class="${mark[signals[0][1]][1]}">${sg(diff)} vs modal bandar</span>`)}
      ${price('Modal bandar', s.rataRataBandar, `<span title="${esc(bi.name)}">${esc(s.bandar)} · ${esc(bi.type)}</span> · ${fmt(s.barangBandar)} lot`)}
      ${price('Target realistis', c.targetRealistis1, gain(c.targetRealistis1, m.harga), 'pos')}
      ${price('Target max', c.targetMax, gain(c.targetMax, m.harga), 'tb-max')}
    </div>
    <ul class="tb-signals">${signals.map(([name, v, text]) => `<li><i class="${mark[v][1]}" title="${mark[v][2]}">${mark[v][0]}</i><span>${name}</span><b>${esc(text)}</b></li>`).join('')}</ul>
    <div class="tb-chips">
      ${[['Top 1', d.top1], ['Top 3', d.top3]].map(([n, t]) => `<span class="badge ${accClass(t.accdist)}" title="${esc(n)} broker: ${esc(t.accdist)}">${n} ${esc(t.accdist)} ${(+t.percent).toFixed(1)}%</span>`).join('')}
      <span class="tb-chip">Value <b>${compact(d.value)}</b></span>
      <span class="tb-chip">Papan <b>${fmt(m.bidTerbawah)} – ${fmt(m.offerTeratas)}</b></span>
      <span class="tb-chip">Bid / Offer <b>${fmt(m.totalBid / 100)} / ${fmt(m.totalOffer / 100)}</b></span>
    </div>
    </div><div>
    <div class="two">${table('Pembeli teratas', 'pos', bs.topBuyers.slice(0, 8), 'buy')}${table('Penjual teratas', 'neg', bs.topSellers.slice(0, 8), 'sell')}</div>
    </div></div>
  </div>`;

  $('#copyBtn').addEventListener('click', copyText);
  $('#saveTabBtn').addEventListener('click', runAnalysis);
}

async function copyText() {
  if (!current) return;
  const { input, stockbitData: s, marketData: m, calculated: c } = current;
  const t = [
    `STRACKER: ${input.emiten}`, `${input.fromDate} s/d ${input.toDate}`, '',
    'TOP BROKER', `Broker: ${s.bandar}`, `∑ Brg: ${fmt(s.barangBandar)} lot`, `Avg Harga: Rp ${fmt(s.rataRataBandar)}`, '',
    'MARKET DATA', `Harga: Rp ${fmt(m.harga)}`, `Offer Max: Rp ${fmt(m.offerTeratas)}`, `Bid Min: Rp ${fmt(m.bidTerbawah)}`,
    `Fraksi: ${fmt(m.fraksi)}`, `∑ Bid: ${fmt(m.totalBid / 100)}`, `∑ Offer: ${fmt(m.totalOffer / 100)}`, '',
    'CALCULATIONS', `∑ Papan: ${fmt(c.totalPapan)}`, `Avg Bid-Offer: ${fmt(c.rataRataBidOfer)}`,
    `a (5% avg bandar): ${fmt(c.a)}`, `p (Brg/Avg Bid-Offer): ${fmt(c.p)}`, '',
    `Target 1: ${c.targetRealistis1} (${gain(c.targetRealistis1, m.harga)})`,
    `Target 2: ${c.targetMax} (${gain(c.targetMax, m.harga)})`,
  ].join('\n');
  await navigator.clipboard.writeText(t);
  const b = $('#copyBtn'); b.textContent = '✓ Tersalin'; setTimeout(() => (b.textContent = 'Copy teks'), 1500);
}

/* ---------- History (chrome.storage.local) ---------- */
async function getHistory() { return (await chrome.storage.local.get('history')).history || []; }
async function saveHistory(r) {
  const key = `${r.input.emiten}|${r.input.fromDate}|${r.input.toDate}`;
  const list = (await getHistory()).filter((h) => `${h.input.emiten}|${h.input.fromDate}|${h.input.toDate}` !== key);
  list.unshift(r);
  await chrome.storage.local.set({ history: list.slice(0, HISTORY_MAX) });
}
let histShown = 5;
async function renderHistory() {
  const list = await getHistory(), box = $('#histList'), more = $('#histMore');
  more.hidden = list.length <= histShown;
  more.textContent = `Tampilkan ${Math.min(5, list.length - histShown)} lagi`;
  if (!list.length) return (box.innerHTML = `<div class="muted small">Belum ada riwayat analisis.</div>`);
  box.innerHTML = list.slice(0, histShown).map((h, i) => `
    <div class="item" data-i="${i}">
      <div><div class="a">${esc(h.input.emiten)}</div><div class="b">${esc(h.input.fromDate)} → ${esc(h.input.toDate)} · ${esc(h.stockbitData.bandar)}</div></div>
      <div class="rt"><div class="pos"><b>${fmt(h.calculated.targetRealistis1)}</b></div><div class="b">Max ${fmt(h.calculated.targetMax)}</div></div>
    </div>`).join('');
  box.querySelectorAll('.item').forEach((el) => el.addEventListener('click', () => {
    const h = list[+el.dataset.i];
    current = h;
    $('#emiten').value = h.input.emiten; $('#fromDate').value = h.input.fromDate; $('#toDate').value = h.input.toDate;
    markPreset();
    showTab('analisis'); $('#anBody').hidden = false; ensureChart(); renderResult(h);
    $('#msg').innerHTML = `<div class="info">Menampilkan hasil tersimpan (${new Date(h.analyzedAt).toLocaleString('id-ID')}). Tekan "Ulangi" untuk data terbaru.</div>`;
  }));
}
$('#histMore').addEventListener('click', () => { histShown += 5; renderHistory(); });
$('#histClear').addEventListener('click', async () => {
  if (confirm('Hapus semua riwayat analisis?')) { await chrome.storage.local.remove('history'); renderHistory(); }
});


/* ---------- Chart ---------- */
/* ---------- Chart: alat gambar (disimpan per saham) + screenshot/bagikan ---------- */
const DRAW_NAMES = { cursor: 'Pilih', trend: 'Garis tren', ray: 'Sinar', hline: 'Horizontal', rect: 'Kotak', fib: 'Fibonacci' };
const drawKey = (sym) => `draw:${sym}`;
function syncDrawUi() {
  const d = chartState.api?.draw; if (!d) return;
  const on = d.isEnabled(), t = d.getTool();
  $('#drawTools').classList.toggle('off', !on);
  document.querySelectorAll('#drawTools [data-draw]').forEach((b) => b.classList.toggle('active', b.dataset.draw === t));
  $('#drawDel').disabled = !d.hasSelection();
  $('#drawHint').textContent = !on ? 'Alat gambar hanya tersedia di tampilan harian (bukan 1 Hari).' : DRAW_HINTS[t] || '';
}
async function loadDrawings(sym) {
  const api = chartState.api; if (!api) return;
  const got = (await chrome.storage.local.get(drawKey(sym)))[drawKey(sym)];
  if (chartState.api === api && chartState.symbol === sym) api.draw.load(got || []);
  syncDrawUi();
}
$('#drawTools').addEventListener('click', (e) => {
  const d = chartState.api?.draw; if (!d) return;
  const t = e.target.closest('[data-draw]'), a = e.target.closest('[data-draw-act]');
  if (t) d.setTool(t.dataset.draw === d.getTool() && t.dataset.draw !== 'cursor' ? 'cursor' : t.dataset.draw);
  else if (a) { const k = a.dataset.drawAct; if (k === 'undo') d.undo(); else if (k === 'del') d.deleteSelected(); else if (k === 'clear' && d.count() && confirm('Hapus semua gambar di saham ini?')) d.clearAll(); }
  syncDrawUi();
});

// Gambar chart Stracker + judul (kode, tanggal) untuk screenshot / bagikan
function chartCanvas() {
  const api = chartState.api, sym = chartState.symbol;
  if (!api || !sym) throw new Error('Chart belum siap.');
  const src = api.screenshot();
  const scale = src.width / Math.max(1, $('#chartBox').clientWidth), hh = Math.round(34 * scale);
  const out = document.createElement('canvas'); out.width = src.width; out.height = src.height + hh;
  const g = out.getContext('2d'), st = getComputedStyle(document.body);
  g.fillStyle = st.backgroundColor || '#111'; g.fillRect(0, 0, out.width, out.height);
  g.fillStyle = st.color || '#fff'; g.textBaseline = 'middle';
  g.font = `600 ${Math.round(15 * scale)}px ${st.fontFamily}`; g.fillText(`${isIndex(sym) ? 'IHSG' : sym} · ${chartState.range}`, 12 * scale, hh / 2);
  g.globalAlpha = 0.6; g.font = `${Math.round(12 * scale)}px ${st.fontFamily}`; g.textAlign = 'right';
  g.fillText(`Stracker · ${toLocalISO()}`, out.width - 12 * scale, hh / 2);
  g.globalAlpha = 1; g.drawImage(src, 0, hh);
  return out;
}
const chartBlob = () => new Promise((res, rej) => chartCanvas().toBlob((b) => (b ? res(b) : rej(new Error('Gagal membuat gambar.'))), 'image/png'));
function setWide(on, save = true) {
  document.body.classList.toggle('chart-wide', on);
  const b = $('#wideBtn'); b.classList.toggle('active', on); b.title = on ? 'Ukuran normal' : 'Lebarkan chart';
  if (save) chrome.storage.local.set({ chartWide: on });
}
chrome.storage.local.get('chartWide').then(({ chartWide }) => { if (chartWide) setWide(true, false); });
let actTimer = null;
function actMsg(t, bad = false) { const el = $('#chartActMsg'); el.textContent = t; el.className = `small ${bad ? 'neg' : 'muted'}`; clearTimeout(actTimer); actTimer = setTimeout(() => { el.textContent = ''; }, 4000); }
const chartFile = (blob) => new File([blob], `stracker-${chartState.symbol}-${toLocalISO()}.png`, { type: 'image/png' });
async function chartAction(act) {
  try {
    if (act === 'wide') { setWide(!document.body.classList.contains('chart-wide')); return; }
    const blob = await chartBlob();
    if (act === 'shot') {
      const f = chartFile(blob), a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000); actMsg('Gambar diunduh.');
    } else if (act === 'copy') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); actMsg('Gambar disalin, tinggal tempel (Ctrl/⌘+V).');
    } else if (act === 'share') {
      const f = chartFile(blob), data = { files: [f], title: `${chartState.symbol} · Stracker`, text: `Chart ${chartState.symbol} (${toLocalISO()})` };
      if (navigator.canShare?.(data)) await navigator.share(data);
      else { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); actMsg('Berbagi langsung tidak didukung browser ini. Gambar disalin, tempel di chat.'); }
    }
  } catch (e) { if (e?.name !== 'AbortError') actMsg(e.message || 'Gagal.', true); }
}
$('#sec-chart').addEventListener('click', (e) => { const b = e.target.closest('[data-chart-act]'); if (b) chartAction(b.dataset.chartAct); });

const chartState = { api: null, symbol: null, range: window.matchMedia('(max-width: 767px)').matches ? '1M' : '1Y', interval: 5, cache: new Map(), intra: new Map(), ta: null, loading: false };
const INTRA_CACHE_MS = 60 * 1000;
// hari kalender yang perlu diambil untuk satu rentang (+300 hari cadangan untuk MA200)
// minimal ±2 tahun supaya analisis teknikal (MA200, S/R, trendline) selalu punya cukup data, apa pun rentang tampilannya
const spanFor = (range) => Math.max(RANGES[range] + 300, 700);
const CACHE_MS = 5 * 60 * 1000;

function levelsFor(symbol) {
  const r = current;
  if (!r || r.input.emiten !== symbol) return null;
  return { emiten: symbol, avg: r.stockbitData.rataRataBandar, t1: r.calculated.targetRealistis1, t2: r.calculated.targetMax };
}

// Ringkasan terbaca di bawah chart (pengganti label panjang di atas candle)
function renderChartSummary(o) {
  const el = $('#chartSummary');
  if (!o) { el.innerHTML = ''; return; }
  const item = (k, v, cls = '') => `<div><span>${k}</span><b class="${cls}">${v}</b></div>`;
  const lv = (l) => (l ? `${fmt(l.price)}${l.touches > 1 ? ` <small>${l.touches}x diuji</small>` : ''}` : '–');
  const p = o.pattern, g = o.gaps?.at(-1);
  el.innerHTML = item('Resistance terdekat', lv(o.resistances[0]), 'neg') + item('Support terdekat', lv(o.supports[0]), 'pos')
    + item('Pola', p ? `${esc(p.label)} <small>${esc(p.status)}</small>` : 'Belum ada')
    + item('Gap terbuka', g ? `${fmt(g.bottom)}–${fmt(g.top)}` : 'Tidak ada');
}

document.addEventListener('click', (e) => document.querySelectorAll('.tv .menu[open]').forEach((m) => { if (!m.contains(e.target)) m.open = false; }));

function renderLegend(c) {
  const el = $('#chartLegend');
  if (!c) { el.innerHTML = '&nbsp;'; return; }
  const cls = c.chg === null ? '' : c.chg >= 0 ? 'pos' : 'neg';
  el.innerHTML = `<b>${esc(c.label || c.time)}</b> &nbsp;O <b>${fmt(c.open)}</b> H <b>${fmt(c.high)}</b> L <b>${fmt(c.low)}</b> C <b>${fmt(c.close)}</b>`
    + (c.chg === null ? '' : ` <span class="${cls}">${c.chg >= 0 ? '+' : ''}${c.chg.toFixed(2)}%</span>`)
    + ` &nbsp;Vol <b>${compact(c.volume / 100)}</b> lot`
    + (c.ma || []).map((m) => ` <span style="color:${m.color}">MA${m.n} ${fmt(Math.round(m.value))}</span>`).join('');
}

// Chart dibuat sekali, setelah container terlihat (lebar 0 kalau dibuat saat tersembunyi).
function saveDrawings(list) {
  const sym = chartState.symbol; if (!sym) return;
  if (list.length) chrome.storage.local.set({ [`draw:${sym}`]: list }); else chrome.storage.local.remove(`draw:${sym}`);
}
function ensureChart() {
  if (chartState.api || $('#anBody').hidden || $('#anBody').classList.contains('view-fund')) return;
  try { chartState.api = createStockChart($('#chartBox'), { onLegend: renderLegend, onDraw: saveDrawings, onDrawTool: syncDrawUi, onOverlay: renderChartSummary }); }
  catch (e) { $('#chartMsg').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  if (chartState.api && window.matchMedia('(max-width: 767px)').matches) cleanChart();
}
// HP: awalnya hanya candle. Garis bantu tetap bisa dinyalakan lewat Indikator / Analisis otomatis.
function cleanChart() {
  document.querySelectorAll('#sec-chart [data-toggle]').forEach((b) => {
    if (b.type === 'checkbox') b.checked = false; else b.classList.remove('active');
    chartState.api.toggle(b.dataset.toggle, false);
  });
}

// Tampilkan data sesuai rentang: "1 Hari" = intraday per menit (sesi terakhir), selain itu candle harian.
async function applyView(seq = chartSeq) {
  const sym = chartState.symbol, hit = chartState.cache.get(sym), api = chartState.api;
  if (!sym || !hit || !api) return;
  const msg = $('#chartMsg'), ta = chartState.ta;
  $('#intervalChips').hidden = chartState.range !== '1D';
  const nfBtn = document.querySelector('[data-toggle="nf"]');
  let note = '';

  if (chartState.range === '1D') {
    try {
      let it = chartState.intra.get(sym);
      if (!it || Date.now() - it.at > INTRA_CACHE_MS) {
        msg.innerHTML = `<div class="muted small"><span class="spin"></span>Memuat data intraday ${esc(sym)}…</div>`;
        it = { at: Date.now(), rows: await fetchIntraday(sym) };
        chartState.intra.set(sym, it);
      }
      if (seq !== chartSeq || chartState.symbol !== sym) return;
      const day = lastSession(it.rows);
      if (!day.length) throw new Error('Data intraday kosong.');
      const bars = aggregateIntraday(day, chartState.interval);
      api.setCandles(sym, bars, { intraday: true });
      syncDrawUi();
      api.setLevels(levelsFor(sym));
      // S/R tetap valid sebagai level harga; trendline harian tidak ditampilkan di intraday
      api.setOverlays(ta?.ok ? { supports: ta.overlay.supports, resistances: ta.overlay.resistances, lines: [], trade: ta.overlay.trade } : null);
      syncPreview();
      nfBtn.style.display = api.hasNetForeign() ? '' : 'none';
      msg.innerHTML = `<div class="muted small">${bars.length} candle ${chartState.interval} menit · sesi ${esc(day[0].day)} · data terakhir ${esc(bars.at(-1).label.slice(11))} WIB · S/R dari data harian</div>`;
      return;
    } catch (e) {
      if (e instanceof TokenError) { msg.innerHTML = `<div class="err">${esc(e.message)}</div>`; refreshToken(); return; }
      note = ` · intraday gagal (${esc(e.message)}), menampilkan harian`;
    }
  }

  api.setCandles(sym, hit.candles);
  loadDrawings(sym);
  api.setLevels(levelsFor(sym));
  api.setOverlays(ta?.ok ? ta.overlay : null);
  syncPreview();
  nfBtn.style.display = api.hasNetForeign() ? '' : 'none';
  const last = hit.candles.at(-1);
  msg.innerHTML = `<div class="${note ? 'err' : 'muted'} small">${hit.candles.length} hari bursa · data terakhir ${esc(last.time)} · candle harian${note}</div>`;
}

let chartSeq = 0;   // request chart terbaru yang menang; request lama (mis. IHSG yang masih memuat) dibuang
async function loadChart(symbol) {
  const msg = $('#chartMsg');
  const seq = ++chartSeq, stale = () => seq !== chartSeq;
  chartState.loading = true;
  $('#sec-chart').classList.remove('chart-failed');
  if (chartState.symbol !== symbol) { chartState.symbol = null; chartState.ta = null; if (chartState.api) { chartState.api.setCandles(symbol, []); chartState.api.draw.load([]); chartState.api.setOverlays(null); chartState.api.setLevels(null); } }   // jangan tampilkan chart simbol lain saat memuat
  msg.innerHTML = `<div class="muted small"><span class="spin"></span>Memuat data ${esc(symbol)}${chartState.range === 'ALL' ? ' (seluruh riwayat, bisa beberapa detik)' : ''}…</div>`;
  try {
    const need = spanFor(chartState.range);
    let hit = chartState.cache.get(symbol) || await loadCandles(symbol);
    if (stale()) return;
    if (hit) chartState.cache.set(symbol, hit);
    const show = async (h) => {
      chartState.symbol = symbol;
      chartState.ta = analyzeTechnical(h.candles);    // analisis selalu dari data harian
      renderTA(chartState.ta);
      renderTech(h.candles);
      head.ta = chartState.ta; renderHead();
      await applyView(seq);
    };
    if (hit && hit.span >= need && Date.now() - hit.at <= CACHE_MS) return void await show(hit);
    const saved = hit?.candles.length && hit.span >= need ? hit : null;
    const savedAt = saved && new Date(saved.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const note = (cls, text) => { msg.innerHTML = `<div class="${cls} small">${esc(text)}</div>`; };
    try {
      if (saved) { await show(saved); if (stale()) return; note('muted', `Data tersimpan ${savedAt}. Memperbarui…`); }
      const end = toLocalISO();
      let candles = null;
      if (saved) {   // cukup ambil hari-hari terbaru
        const from = new Date(saved.candles.at(-1).time); from.setDate(from.getDate() - 10);
        candles = mergeCandles(saved.candles, await fetchHistory(symbol, toLocalISO(from), end, { maxPages: 40 }));
      }
      const span = saved ? saved.span : need;
      if (!candles) {
        const s = new Date(); s.setDate(s.getDate() - span);
        candles = await fetchHistory(symbol, toLocalISO(s), end, { maxPages: chartState.range === 'ALL' ? 70 : 40 });
      }
      if (isIndex(symbol) && !candles.length) throw new Error('Data IHSG belum tersedia dari Stockbit untuk akun ini.');
      if (stale()) return;
      if (!candles.length) { msg.innerHTML = `<div class="err">Tidak ada data harga untuk ${esc(symbol)}.</div>`; $('#taBox').innerHTML = ''; return; }
      hit = { at: Date.now(), candles, span };
      chartState.cache.set(symbol, hit);
      saveCandles(symbol, hit);
      await show(hit);
    } catch (e) {
      if (!saved) throw e;
      if (stale()) return;
      note('err', `Gagal memperbarui (${e.message}). Ini data tersimpan ${savedAt}.`);
      if (e instanceof TokenError) refreshToken();
    }
  } catch (e) {
    if (stale()) return;
    msg.innerHTML = `<div class="err">${esc(e.message)}</div><button type="button" class="ghost retry">Coba lagi</button>`;
    msg.querySelector('.retry').onclick = () => loadChart(symbol);
    if (!chartState.symbol) $('#sec-chart').classList.add('chart-failed');
    $('#taBox').innerHTML = '';
    if (e instanceof TokenError) refreshToken();
  } finally { if (!stale()) chartState.loading = false; }
}

/* ---------- Rekomendasi saham (mode IHSG) ---------- */
const rec = { data: null, filter: 'all', busy: false, ctl: null, shown: 5 };
const hmId = (t) => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

function recCard(r) {
  const pc = r.pct === null ? '' : `<div class="${r.pct >= 0 ? 'pos' : 'neg'} small">${r.pct >= 0 ? '+' : ''}${r.pct.toFixed(2)}%</div>`;
  const cls = r.score >= 45 ? 'pos' : r.score >= 20 ? 'warnc' : 'muted';
  return `<div class="item rec" data-s="${esc(r.symbol)}">
    <div class="grow">
      <div class="a">${esc(r.symbol)}<span class="tag">${esc(r.tag)}</span>${r.inWl ? '<span class="tag">★ watchlist</span>' : ''}<span class="score ${cls}" title="Skor teknikal −100 s/d +100">${r.score > 0 ? '+' : ''}${r.score}</span></div>
      <div class="rec-plan">
        <span><i>Entry</i><b>${fmt(r.entry[0])}–${fmt(r.entry[1])}</b></span>
        <span><i>Stop</i><b class="neg">${fmt(r.stop)}</b></span>
        <span><i>Target</i><b class="pos">${fmt(r.tp1)}</b></span>
        <span><i>R:R</i><b>1 : ${r.rr > 5 ? '5+' : r.rr.toFixed(1)}</b></span>
      </div>
      <div class="b">${esc(r.label)}${r.rsi !== null ? ` · RSI ${r.rsi.toFixed(0)}` : ''}${r.reasons.length ? ' · ' + esc(r.reasons.join(' · ')) : ''}</div>
    </div>
    <div class="rt"><b>${fmt(r.price)}</b>${pc}</div>
  </div>`;
}

function paintRec() {
  const list = $('#recList'), st = $('#recStatus'), d = rec.data;
  if (!d) return;
  const items = d.items.filter((x) => rec.filter === 'all' || x.tag === rec.filter);
  list.innerHTML = items.length ? items.slice(0, rec.shown).map(recCard).join('')
    : `<div class="muted small">${d.items.length ? 'Tidak ada kandidat di kategori ini.' : 'Belum ada saham yang memenuhi syarat saat ini. Ini wajar kalau pasar sedang turun; coba lagi nanti.'}</div>`;
  const more = $('#recMore');
  more.hidden = items.length <= rec.shown;
  more.textContent = `Tampilkan ${Math.min(5, items.length - rec.shown)} lagi`;
  const old = Date.now() - d.at > REC_TTL;
  st.innerHTML = `Dipindai ${d.scanned} saham · ${d.items.length} lolos · diperbarui ${hmId(d.at)}${d.failed ? ` · ${d.failed} gagal dimuat` : ''}${old ? ' · <span class="warnc">data sudah lama, tekan Pindai</span>' : ''}`;
}

async function runRecScan() {
  if (rec.busy) return;
  rec.busy = true;
  const btn = $('#recScan'), st = $('#recStatus');
  btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Memindai…';
  try {
    rec.ctl = new AbortController();
    const res = await scanRecommendations({ signal: rec.ctl.signal, onProgress: (n, total, sym) => { st.innerHTML = `<span class="spin"></span>Memindai ${n}/${total} · ${esc(sym)}`; } });
    if (res) { rec.data = res; paintRec(); }
    else st.innerHTML = 'Pemindaian dihentikan karena kamu membuka saham. Kembali ke IHSG lalu tekan Pindai untuk melanjutkan.';
  } catch (e) {
    st.innerHTML = `<div class="err">${esc(e.message)}</div>`;
    if (e instanceof TokenError) refreshToken();
  } finally { rec.busy = false; rec.ctl = null; btn.disabled = false; btn.textContent = '↻ Pindai'; }
}

async function renderRec() {
  if (rec.busy) return;
  if (!rec.data) rec.data = await loadRec();
  if (rec.data) paintRec();
  if (!rec.data || Date.now() - rec.data.at > REC_TTL) runRecScan();   // belum ada / basi: pindai otomatis
}
$('#recScan').addEventListener('click', runRecScan);
$('#recFilter').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rec]'); if (!b) return;
  rec.filter = b.dataset.rec; rec.shown = 5;
  document.querySelectorAll('#recFilter .chip').forEach((c) => c.classList.toggle('active', c === b));
  paintRec();
});
$('#recMore').addEventListener('click', () => { rec.shown += 5; paintRec(); });
$('#recList').addEventListener('click', (e) => { const it = e.target.closest('.item[data-s]'); if (it) openSymbol(it.dataset.s); });


/* ---------- Pola musiman, Broker flow, Laporan keuangan (bagian bawah halaman Analisis) ---------- */
const seaCache = new Map();   // sym -> { at, candles }
const SEA_TTL = 6 * 3600 * 1000;
async function longHistory(sym) {
  const hit = chartState.cache.get(sym);
  if (hit && hit.span >= 365 * 8) return hit.candles;                 // chart "All Year" sudah memuat cukup panjang
  const c = seaCache.get(sym);
  if (c && Date.now() - c.at < SEA_TTL) return c.candles;
  const s = new Date(); s.setFullYear(s.getFullYear() - 8);
  const candles = await fetchHistory(sym, toLocalISO(s), toLocalISO(), { maxPages: 70 });
  seaCache.set(sym, { at: Date.now(), candles });
  return candles;
}

const pctS = (v, d = 1) => (v === null || v === undefined ? '–' : `${v > 0 ? '+' : ''}${v.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d })}`);

async function loadSeason(sym) {
  const box = $('#seaBox'), msg = $('#seaMsg');
  $('#seaLegend').innerHTML = [['s-kuat', 'Kuat'], ['s-pos', 'Positif'], ['s-neg', 'Negatif'], ['s-lemah', 'Lemah']]
    .map(([c, t]) => `<span class="lg"><i class="${c}"></i>${t}</span>`).join('');
  msg.innerHTML = '<div class="muted small"><span class="spin"></span>Memuat riwayat panjang untuk pola musiman…</div>';
  try {
    const candles = await longHistory(sym);
    if (viewSym !== sym) return;
    const r = monthlyReturns(candles);
    if (!r || r.years.length < 2) { msg.innerHTML = '<div class="muted small">Riwayat belum cukup (minimal 2 tahun) untuk pola musiman.</div>'; box.innerHTML = ''; return; }
    msg.innerHTML = '';
    $('#seaInfo').textContent = `· return bulanan, % · ${r.years[0]}–${r.years.at(-1)} (${r.years.length} tahun)`;
    const cell = (v, extra = '') => `<td class="${seasonClass(v)}${extra}">${v === null ? '–' : pctS(v)}</td>`;
    const head = `<tr><th>Bulan</th>${r.years.map((y) => `<th>${y}</th>`).join('')}<th>AVG</th><th>WIN</th></tr>`;
    const body = BULAN.map((b, m) => `<tr><th class="mo">${b}</th>${r.grid[m].map((v, j) => cell(v, r.partial === `${r.years[j]}-${String(m + 1).padStart(2, '0')}` ? ' part' : '')).join('')}`
      + `${cell(r.avg[m])}<td class="win ${r.win[m] === null ? 's-na' : r.win[m] >= 60 ? 's-kuat' : r.win[m] >= 50 ? 's-pos' : r.win[m] >= 40 ? 's-neg' : 's-lemah'}">${r.win[m] === null ? '–' : Math.round(r.win[m]) + '%'}</td></tr>`).join('');
    const foot = `<tr class="ft"><th class="mo">Rata thn</th>${r.yearAvg.map((v) => cell(v)).join('')}${cell(r.avgAll)}<td class="s-na">–</td></tr>`;
    box.innerHTML = `<table class="sea"><thead>${head}</thead><tbody>${body}${foot}</tbody></table>`
      + `<div class="muted small" style="margin-top:var(--gap-s)">Sel bergaris putus-putus = bulan berjalan (belum final). Pola masa lalu bukan jaminan, dan sampel per bulan hanya ${r.years.length} tahun.</div>`;
  } catch (e) {
    box.innerHTML = ''; msg.innerHTML = `<div class="err">${esc(e.message)}</div>`;
    if (e instanceof TokenError) refreshToken();
  }
}


function renderTech(candles) {
  const box = $('#techBox'), rows = techSummary(candles);
  if (!rows) { box.innerHTML = '<div class="muted small">Data belum cukup (minimal 30 hari) untuk ringkasan teknikal.</div>'; return; }
  const voters = rows.filter((r) => !r.novote && !r.meta && r.grp !== 'Lainnya');
  const n = { pos: 0, neg: 0, other: 0 };
  voters.forEach((r) => { n[r.cls === 'pos' ? 'pos' : r.cls === 'neg' ? 'neg' : 'other']++; });
  const tot = Math.max(1, voters.length);
  const seg = (k) => (n[k] ? `<i class="${k}" style="flex:${n[k]}"></i>` : '');
  const head = `<div class="tk-sum"><div class="tk-bar" role="img" aria-label="${n.pos} bullish, ${n.neg} bearish, ${n.other} netral">${seg('pos')}${seg('other')}${seg('neg')}</div>
    <div class="tk-cnt"><span class="pos">${n.pos} Bullish</span><span class="muted">${n.other} Netral</span><span class="neg">${n.neg} Bearish</span></div></div>`;
  const rowHtml = (r) => {
    const val = r.value === null ? '' : idn(r.value, r.dec ?? 1);
    const dl = r.delta === undefined || r.delta === null ? '' : `${pctS(r.delta, r.grp === 'Lainnya' ? 0 : 1)}%`;
    const dcls = r.grp === 'Tren' ? (r.delta >= 0 ? 'pos' : 'neg') : 'muted';
    if (r.meta) return `<div class="tr meta"><span>${esc(r.label)}</span><span class="tk-meta">${esc(r.text)}</span></div>`;
    return `<div class="tr${r.sub ? ' sub' : ''}"${r.tip ? ` title="${esc(r.tip)}"` : ''}><span class="tk-l">${esc(r.label)}</span><b class="tk-n">${val}</b><span class="tk-d ${dcls}">${dl}</span><em class="tk-b ${r.cls}">${esc(r.text)}</em></div>`;
  };
  let last = null, body = '';
  rows.forEach((r) => {
    if (r.meta) { body += rowHtml(r); return; }
    if (r.grp !== last) { body += `<div class="tk-g">${esc(r.grp)}${r.grp === 'Tren' ? '<span>harga vs rata-rata</span>' : r.grp === 'Lainnya' ? '<span>perubahan 20h</span>' : ''}</div>`; last = r.grp; }
    body += rowHtml(r);
  });
  box.innerHTML = `<div class="tech">${head}${body}</div>`;
}

const bf = { sym: null, dates: [], prices: [], flow: null, sel: [], avg: null };
function paintBf() {
  if (!bf.flow) return;
  const { totals, cum } = bf.flow;
  const chipsOf = (list) => list.slice(0, 10).map((t) => {
    const i = bf.sel.indexOf(t.code), info = getBrokerInfo(t.code);
    return `<button type="button" class="chip bfchip${i >= 0 ? ' active' : ''}" data-bf="${esc(t.code)}" ${i >= 0 ? `style="border-color:${FLOW_COLORS[i]};color:${FLOW_COLORS[i]}"` : ''} title="${esc(info?.name || t.code)}${info?.type ? ' · ' + esc(info.type) : ''} · net ${(t.net / 1e9).toFixed(2)} M">${esc(t.code)}</button>`;
  }).join('');
  $('#bfChips').innerHTML = [['Net beli', 1], ['Net jual', -1]].map(([label, d]) => `<div class="bfrow"><span class="muted small">${label}</span>${chipsOf(totals.filter((t) => t.net * d > 0))}</div>`).join('');
  const series = bf.sel.map((c, i) => ({ code: c, color: FLOW_COLORS[i], values: cum[c] }));
  $('#bfLegend').innerHTML = series.map((s) => `<span class="lg"><i style="background:${s.color}"></i>${esc(s.code)} <b class="${s.values.at(-1) >= 0 ? 'pos' : 'neg'}">${pctS(s.values.at(-1) / 1e9, 2)} M</b></span>`).join('')
    + '<span class="lg"><i class="dash"></i>Harga (kanan)</span>';
  $('#bfChart').innerHTML = series.length ? flowSvg(bf.dates, series, bf.prices) : '<div class="muted small">Pilih minimal satu broker.</div>';
  const px = bf.prices.at(-1), a = bf.avg;
  const diff = a?.rataRataBandar > 0 && px > 0 ? ((px - a.rataRataBandar) / a.rataRataBandar) * 100 : null;
  const z = zoneOf(diff);
  $('#bfSum').innerHTML = a?.rataRataBandar > 0 ? `<div class="bfsum ${z ? z[1] : ''}">
    <div><span class="l">Avg bandar${a.bandar ? ' (' + esc(a.bandar) + ')' : ''}</span><b>${fmt(a.rataRataBandar)}</b></div>
    <div><span class="l">Selisih</span><b class="${diff >= 0 ? 'pos' : 'neg'}">${pctS(diff)}%</b></div>
    ${z ? `<span class="pill ${z[1]}">${z[0]}</span>` : ''}</div>` : '';
}
$('#bfChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-bf]'); if (!b) return;
  const c = b.dataset.bf, i = bf.sel.indexOf(c);
  if (i >= 0) bf.sel.splice(i, 1);
  else if (bf.sel.length < 5) bf.sel.push(c);
  else { $('#bfMsg').innerHTML = '<div class="info">Maksimal 5 broker. Lepas satu dulu.</div>'; return; }
  $('#bfMsg').innerHTML = ''; paintBf();
});

const sk = { n: 5, mode: 'val', md: null, focus: null };
function paintSankey() {
  const fmtV = (v) => (sk.mode === 'lot' ? `${compact(v)} lot` : compact(v));
  const out = sk.md && sankeySvg(sides(sk.md, sk.mode), sk.focus, fmtV);
  $('#skTotal').textContent = out ? `${bf.sym} · ${sk.mode === 'lot' ? '' : 'Rp '}${fmtV(out.total)}` : '';
  $('#skBox').innerHTML = out ? out.svg : '<div class="muted small">Belum ada data transaksi broker.</div>';
}
async function loadSankey(sym, from, to) {
  sk.md = null; sk.focus = null; $('#skTotal').textContent = '';
  $('#skBox').innerHTML = '<div class="muted small"><span class="spin"></span>Memuat aliran broker…</div>';
  const n = sk.n;
  try {
    const md = await fetchBrokerGross(sym, from, to);
    if (viewSym !== sym || n !== sk.n) return;
    sk.md = md; $('#skInfo').textContent = `· pasar reguler · ${from.slice(5)} s/d ${to.slice(5)}`; paintSankey();
  } catch (e) { if (viewSym === sym) $('#skBox').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
}
$('#skMode').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]'); if (!b) return;
  sk.mode = b.dataset.mode; document.querySelectorAll('#skMode .chip').forEach((c) => c.classList.toggle('active', c === b)); paintSankey();
});
$('#skRange').addEventListener('click', (e) => {
  const b = e.target.closest('[data-n]'); if (!b || !viewSym) return;
  sk.n = Number(b.dataset.n); document.querySelectorAll('#skRange .chip').forEach((c) => c.classList.toggle('active', c === b)); loadBrokerFlow(viewSym);
});
$('#skBox').addEventListener('click', (e) => {
  const k = e.target.closest('[data-sk]')?.dataset.sk || null;
  sk.focus = k === sk.focus ? null : k; paintSankey();
});

async function loadBrokerFlow(sym) {
  const msg = $('#bfMsg'), N = sk.n;
  const candles = chartState.cache.get(sym)?.candles;
  if (!candles?.length) { msg.innerHTML = '<div class="muted small">Menunggu data harga…</div>'; return; }
  const rows = candles.slice(-N), dates = rows.map((c) => c.time);
  bf.flow = null; bf.sym = sym; ['#bfChips', '#bfLegend', '#bfChart', '#bfSum'].forEach((s) => { $(s).innerHTML = ''; });
  loadSankey(sym, dates[0], dates.at(-1));
  msg.innerHTML = '<div class="muted small"><span class="spin"></span>Memuat broker summary harian…</div>';
  try {
    const res = await fetchBrokerDays(sym, dates, {
      today: toLocalISO(), isStale: () => viewSym !== sym,
      onProgress: (n, t) => { if (viewSym === sym) msg.innerHTML = `<div class="muted small"><span class="spin"></span>Broker summary ${n}/${t} hari…</div>`; },
    });
    if (!res || viewSym !== sym || N !== sk.n) return;
    const flow = buildFlow(dates, res.perDay);
    if (!flow.totals.length) { msg.innerHTML = '<div class="muted small">Belum ada data broker untuk saham ini.</div>'; return; }
    const avg = await fetchAvgBandar(sym, dates[0], dates.at(-1));
    if (viewSym !== sym || N !== sk.n) return;
    Object.assign(bf, { sym, dates, prices: rows.map((c) => c.close), flow, avg, sel: flow.totals.filter((t) => t.net > 0).slice(0, 5).map((t) => t.code) });
    $('#bfInfo').textContent = `· miliar Rp · ${dates.length} hari bursa`;
    msg.innerHTML = res.failed ? `<div class="info">${res.failed} hari gagal dimuat, kumulatif bisa kurang akurat.</div>` : '';
    paintBf();
  } catch (e) {
    msg.innerHTML = `<div class="err">${esc(e.message)}</div>`;
    if (e instanceof TokenError) refreshToken();
  }
}



/* Format angka laporan keuangan ala Stockbit: "4,545 B", negatif "(136) B", pemisah ribuan koma. t.* dalam juta rupiah. */
function finUnit(t) {
  const big = Math.max(0, ...t.revenue.concat(t.ni).filter((v) => v !== null).map((v) => Math.abs(v) * 1e6));
  return big >= 1e9 ? 'B' : 'M';
}
function fmtMoney(vJuta, unit) {
  if (vJuta === null || vJuta === undefined) return '–';
  const n = Math.round(Math.abs(vJuta) * 1e6 / (unit === 'B' ? 1e9 : 1e6));
  const s = n.toLocaleString('en-US');
  return vJuta < 0 && n !== 0 ? `(${s}) ${unit}` : `${s} ${unit}`;
}
function fmtEps(v) {
  if (v === null || v === undefined) return '–';
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < 0 ? `(${s})` : s;
}

function renderFinAnalysis(t, sym) {
  const stats = fundState && fundState.sym === sym ? pickStats(fundState.ks, fundState.extra) : {};
  const a = analyzeFinancials(t, stats);
  const unit = finUnit(t), f0 = (v) => fmtMoney(v, unit);
  const pc = (v) => (v === null ? '–' : `<b class="${v >= 0 ? 'pos' : 'neg'}">${pctS(v)}%</b>`);
  const cmp = a.cmp.length ? `<div class="fa-sec">Analisa perbandingan kuartal</div>
    <div class="hscroll"><table class="cmp"><thead><tr><th>Perbandingan</th><th class="r">Pendapatan</th><th class="r">Perubahan</th><th class="r">Laba bersih</th><th class="r">Perubahan</th></tr></thead><tbody>
    ${a.cmp.map((c) => `<tr><th>${esc(c.from)} → ${esc(c.to)}</th><td class="r">${f0(c.rev[0])} → ${f0(c.rev[1])}</td><td class="r">${pc(c.revChg)}</td><td class="r">${f0(c.ni[0])} → ${f0(c.ni[1])}</td><td class="r">${pc(c.niChg)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="muted small">Nilai dalam ${unit === 'B' ? 'miliar (B)' : 'juta (M)'} rupiah, negatif dalam kurung; per kuartal, bukan kumulatif. Sumber: laporan keuangan Stockbit.</div>` : '';
  const mom = a.mom ? `<div class="fa-cards">
    <div class="fa-card"><span class="l">${esc(a.mom.label)}</span><b class="${a.mom.now >= 0 ? 'pos' : 'neg'}">${pctS(a.mom.now)}%</b><span class="l">pendapatan antar kuartal</span></div>
    <div class="fa-card"><span class="l">Pola sama tahun lalu</span><b class="${a.mom.prev >= 0 ? 'pos' : 'neg'}">${pctS(a.mom.prev)}%</b><span class="l">${esc(a.mom.prevLabel)}</span></div>
    <div class="fa-card ${a.mom.diff >= 0 ? 'good' : 'bad'}"><span class="l">Selisih terhadap pola tahun lalu</span><b class="${a.mom.diff >= 0 ? 'pos' : 'neg'}">${pctS(a.mom.diff)} poin</b><span class="l">momentum ${a.mom.diff >= 0 ? 'lebih kuat' : 'lebih lemah'} dari tahun lalu</span></div>
  </div>` : '';
  const list = (arr, sym2, cls) => arr.map((x) => `<li class="${cls}"><span class="ta-s">${sym2}</span><span class="ta-t">${esc(x)}</span></li>`).join('');
  const fund = a.score === null ? '' : `<div class="fa-sec fa-fh"><span>Analisa fundamental</span><span class="pill ${a.verdict[1]}">${a.verdict[0]}</span><b class="${a.verdict[1]}">${a.score}/100</b><span class="muted small fa-n">dihitung dari ${a.n} periode</span></div>
    <div class="fa-bar ${a.verdict[1]}"><i style="width:${a.score}%"></i></div>
    ${a.plus.length ? `<div class="muted small">Yang menopang</div><ul class="ta-list fa-list">${list(a.plus, '▲', 'pos')}</ul>` : ''}
    ${a.minus.length ? `<div class="muted small">Yang perlu diwaspadai</div><ul class="ta-list fa-list">${list(a.minus, '▼', 'neg')}</ul>` : ''}
    ${a.chips.length ? `<div class="muted small">Pertumbuhan pendapatan YoY per kuartal</div><div class="chips">${a.chips.map((c) => `<span class="fa-chip ${c.y >= 0 ? 'up' : 'dn'}">${esc(c.label)} ${pctS(c.y, 0)}%</span>`).join('')}</div>` : ''}
    <div class="fa-note small muted">Kesimpulan dihitung otomatis dari angka laporan keuangan: konsistensi pertumbuhan, selisih laju laba terhadap pendapatan, margin${stats.der != null || stats.roe != null ? ', DER, dan ROE' : ''}. Skor dinormalkan terhadap komponen yang datanya tersedia. Bukan saran investasi.</div>`;
  $('#finAnalysis').innerHTML = cmp + mom + fund;
}

// ROE/ROA/DER yang tidak diberi key stats: hitung dari laba 4 kuartal terakhir + neraca (atau tabel rasio laporan)
async function fillFundExtra(sym, fin) {
  let bal = null, diag = '';
  try { bal = await fetchBalance(sym); diag = bal.diag; } catch (e) { diag = `neraca gagal diambil: ${e.message}`; }
  if (viewSym !== sym || !fundState || fundState.sym !== sym) return;
  fundState.extra = deriveRatios(fin, bal);
  fundState.diag = `${diag}\n\nrasio di laporan laba rugi: ${(fin.ratios || []).map((r) => r.name).join(' | ') || '-'}`;
  console.info(`[Stracker] ${sym} rasio dari laporan:`, fundState.extra, '\n' + fundState.diag);   // untuk cek bila DER/ROE masih n/a (DevTools > Console)
  renderFund();
  renderFinAnalysis(fin, sym);                 // skor analisa fundamental ikut memakai DER/ROE hasil hitung
}
async function loadFinancials(sym) {
  const box = $('#finBox'), msg = $('#finMsg');
  msg.innerHTML = '<div class="muted small"><span class="spin"></span>Memuat laporan keuangan…</div>';
  try {
    const t = await fetchFinancials(sym);
    if (viewSym !== sym) return;
    msg.innerHTML = '';
    const P = t.periods.slice(0, 8), n = P.length;
    const rev = t.revenue.slice(0, n), ni = t.ni.slice(0, n), eps = t.eps.slice(0, n);
    // YoY dihitung dari seluruh periode yang ada, lalu dipotong ke kolom yang tampil
    const yRev = yoy(t.revenue, t.periods).slice(0, n), yNi = yoy(t.ni, t.periods).slice(0, n), yEps = yoy(t.eps, t.periods).slice(0, n);
    const mg = margins(t.revenue, t.ni).slice(0, n);
    const unit = finUnit(t), fm = (v) => fmtMoney(v, unit);
    const f = (v) => (v === null ? '–' : v.toLocaleString('id-ID', { maximumFractionDigits: 2 }));
    const g = (y) => (y === null ? '' : y > 0 ? ' up' : y < 0 ? ' dn' : '');
    const line = (name, vals, ys, fmt = f) => `<tr class="v"><th>${name}</th>${vals.map((v, i) => `<td class="${g(ys[i]).trim()}">${fmt(v)}</td>`).join('')}</tr>`
      + `<tr class="y"><th>↳ YoY</th>${ys.map((y) => `<td class="${g(y).trim()}">${y === null ? '–' : pctS(y) + '%'}</td>`).join('')}</tr>`;
    box.innerHTML = `<table class="fin"><thead><tr><th>Indikator</th>${P.map((p) => `<th>${p.label}</th>`).join('')}</tr></thead><tbody>`
      + line('Pendapatan', rev, yRev, fm) + line('Laba bersih', ni, yNi, fm) + line('EPS (Rp)', eps, yEps, fmtEps)
      + `<tr class="v"><th>Margin bersih (%)</th>${mg.map((v) => `<td>${v === null ? '–' : f(v)}</td>`).join('')}</tr></tbody></table>`;
    $('#finInfo').textContent = '· per kuartal';
    renderFinAnalysis(t, sym);
    fillFundExtra(sym, t);
  } catch (e) {
    if (viewSym !== sym) return;
    box.innerHTML = '';
    msg.innerHTML = `<div class="info">${esc(e.message)}${e.detail ? `<details class="hdet help"><summary>Detail teknis</summary><pre class="dbg">${esc(e.detail)}</pre></details>` : ''}</div>`;
    if (e instanceof TokenError) refreshToken();
  }
}

/* ---------- Analisis teknikal (di bawah chart) ---------- */
const TREND_CLS = { bull: 'pos', bear: 'neg', side: 'muted' };
function renderTA(ta) {
  const box = $('#taBox');
  if (!ta || !ta.ok) { box.innerHTML = `<div class="muted small">${esc(ta?.reason || '')}</div>`; return; }
  const a = ta.action, cls = TREND_CLS[ta.bias], idx = isIndex(head.symbol), px = ta.price;
  const dist = (v) => (px && v != null ? `${v >= px ? '+' : ''}${(((v - px) / px) * 100).toFixed(1)}%` : '');
  const sign = (n) => (n > 0 ? '+' : '') + n;

  // Horizon tren: tiga pil dengan titik warna
  const hz = (name, t) => `<div class="ta2-hz ${t ? t.cls : 'muted'}"><i></i><span class="l">${name}</span><b>${t ? esc(t.dir) : 'n/a'}</b></div>`;

  // Rencana transaksi sebagai tangga harga: Target 2 > Target 1 > harga sekarang > entry > stop
  let plan = '';
  if (a.entry && !idx) {
    const rows = [
      { k: 'tp', l: 'Target 2', v: fmt(a.tp2), d: dist(a.tp2) },
      { k: 'tp', l: 'Target 1', v: fmt(a.tp1), d: dist(a.tp1) },
      { k: 'now', l: 'Harga sekarang', v: fmt(px), d: '' },
      { k: 'en', l: 'Area entry', v: `${fmt(a.entry[0])} – ${fmt(a.entry[1])}`, d: dist((a.entry[0] + a.entry[1]) / 2) },
      { k: 'sl', l: 'Stop loss', v: fmt(a.stop), d: dist(a.stop) },
    ];
    const rr = a.rr !== null && a.rr !== undefined ? `1 : ${a.rr > 5 ? '5+' : a.rr.toFixed(1)}` : '-';
    plan = `
      <div class="ta2-sec-t">Rencana transaksi <span class="ta2-rr ${a.rr !== null && a.rr < 1.5 ? 'neg' : 'pos'}" title="Risk:reward ke Target 1">R:R ${rr}</span></div>
      <div class="ta2-plan">${rows.map((r) => `<div class="ta2-pr ${r.k}"><span class="l">${r.l}</span><b>${r.v}</b><span class="d">${r.d}</span></div>`).join('')}</div>
      ${a.rr !== null && a.rr < 1.5 ? '<div class="muted small">Risk:reward kurang menarik; sebaiknya tunggu entry lebih murah.</div>' : ''}`;
  }

  // Tangga S/R: resistance (atas) > harga > support (bawah)
  const lvRow = (l, kind) => `<div class="ta2-lv ${kind === 'S' ? 'sup' : 'res'}"><span class="tg">${kind}${l.n}</span><b>${fmt(l.price)}</b><span class="d">${dist(l.price)}</span><span class="n">${l.touches > 1 ? l.touches + 'x tersentuh' : esc(l.note || 'swing baru')}</span></div>`;
  const res = ta.levels.resistances.map((l, i) => ({ ...l, n: i + 1 })).reverse();
  const sup = ta.levels.supports.map((l, i) => ({ ...l, n: i + 1 }));
  const ladder = (res.length || sup.length)
    ? `<div class="ta2-lad">${res.map((l) => lvRow(l, 'R')).join('')}<div class="ta2-now"><span>Harga</span><b>${fmt(px)}</b></div>${sup.map((l) => lvRow(l, 'S')).join('')}</div>`
    : '<div class="muted small">Tidak ada level terdeteksi</div>';

  // Trendline + pola
  const slopeOf = (l) => (l.slopePct > 0.035 ? 1 : l.slopePct < -0.035 ? -1 : 0);
  const tl = (l, name) => {
    if (!l) return '';
    const d = slopeOf(l);
    return `<div class="ta2-tl"><span class="l">${name}</span><b class="${d > 0 ? 'pos' : d < 0 ? 'neg' : 'muted'}">${d > 0 ? '↗' : d < 0 ? '↘' : '→'}</b><b>${fmt(l.valueNow)}</b></div>`;
  };
  const lines = [tl(ta.lines.upper, 'Resistance'), tl(ta.lines.lower, 'Support')].filter(Boolean);
  const pats = ta.patterns.length
    ? ta.patterns.map((p) => `<div class="ta-pat" title="${esc(p.note)}"><span class="badge ${p.bias === 'bull' ? 'b-acc' : p.bias === 'bear' ? 'b-dist' : 'b-neutral'}">${esc(p.name)}</span><span class="ta-pt">${esc(p.short || p.note)}</span></div>`).join('')
    : '<div class="muted small">Belum ada pola jelas.</div>';

  // Dasar sinyal
  const nPos = ta.signals.filter((x) => x.s > 0).length, nNeg = ta.signals.filter((x) => x.s < 0).length;
  const sig = ta.signals.map((x) => `<span class="ta-c ${x.s > 0 ? 'pos' : x.s < 0 ? 'neg' : 'muted'}" title="${esc(x.text)}"><span class="ta-s">${x.s > 0 ? '▲' : x.s < 0 ? '▼' : '•'}</span>${esc(x.short || x.text)}</span>`).join('');

  // Zona (renderZones membawa judulnya sendiri; dibuang karena sudah ada di summary)
  const zones = renderZones(ta.zones).replace(/<div class="sectitle">[^<]*<\/div>/, '');
  const sec = (title, body, { open = true, meta = '' } = {}) => `
    <details class="ta2-d"${open ? ' open' : ''}><summary><span>${title}</span>${meta}</summary><div class="ta2-db">${body}</div></details>`;

  box.innerHTML = `
    <div class="card ta ta2">
      <div class="ta2-hero ${cls}">
        <div class="ta2-h1">
          <div><div class="ta2-eyebrow">Arah trend</div><div class="ta2-label">${esc(ta.label)}</div></div>
          <div class="ta2-score" title="Skor gabungan -100 s/d +100">${sign(ta.score)}</div>
        </div>
        <div class="ta2-meter" role="img" aria-label="Skor ${ta.score} dari rentang -100 sampai +100"><i style="left:${(ta.score + 100) / 2}%"></i></div>
        <div class="ta2-act">
          <div class="ta2-eyebrow">${idx ? 'Pembacaan teknikal indeks' : 'Aksi yang disarankan'}</div>
          <div class="ta2-atitle">${esc(a.title)}</div>
          <div class="ta2-anote">${esc(a.note)}</div>
        </div>
      </div>

      <div class="ta2-hzs">${hz('Pendek · MA20', ta.trends.short)}${hz('Menengah · MA50', ta.trends.mid)}${hz('Panjang · MA200', ta.trends.long)}</div>

      ${ta.warnings.length ? `<div class="ta-warn small">${ta.warnings.map((w) => '⚠ ' + esc(w)).join('<br>')}</div>` : ''}
      ${plan}

      ${zones ? sec('Zona ambil untung &amp; zona beli', zones, { open: false }) : ''}
      ${sec('Support &amp; resistance', ladder)}
      ${sec('Trendline &amp; pola', `${lines.length ? `<div class="ta2-tls">${lines.join('')}</div>` : ''}${pats}`)}
      ${sec('Dasar sinyal', `<div class="ta-chips">${sig}</div>`, { open: false, meta: `<span class="ta-cnt"><b class="pos">▲ ${nPos}</b><b class="neg">▼ ${nNeg}</b></span>` })}

      <div class="ta2-tools">
        <button type="button" class="primary ta2-tool" id="taShare">📤 Bagikan</button>
        <button type="button" id="taWa" class="wa-btn ta2-tool"><img src="icons/whatsapp.svg" alt="" width="16" height="16">WhatsApp</button>
        <button type="button" class="ghost ta2-tool" data-ta-png="save">Unduh PNG</button>
        <button type="button" class="ghost ta2-tool" data-ta-png="copy">Salin PNG</button>
      </div>
      <div id="taShareMsg" class="muted small"></div>
    </div>`;
}


// Versi ringkas hasil analisis teknikal untuk dibagikan. *teks* = tebal (format WhatsApp).
function taParts(sym, ta) {
  const a = ta.action, idx = isIndex(sym);
  const lv = (name, xs) => [`*${name}*`, ...(xs.length ? xs.map((l, i) => `${name} ${i + 1}: ${fmt(l.price)} (${l.touches > 1 ? `retest ${l.touches - 1}x` : 'belum diretest'})`) : ['-'])];
  const head = [`*${idx ? 'IHSG' : sym}* · ${toLocalISO()}`, `${ta.label} (skor ${ta.score > 0 ? '+' : ''}${ta.score})`, `*${a.title}*`];
  if (a.entry && !idx) head.push('', `Entry: ${fmt(a.entry[0])} – ${fmt(a.entry[1])}`, `Stop loss: ${fmt(a.stop)}`, `Target: ${fmt(a.tp1)} / ${fmt(a.tp2)}`);
  return { head, sup: lv('Support', ta.levels.supports), res: lv('Resistance', ta.levels.resistances), foot: 'Bukan ajakan jual/beli.' };
}
function taShort(sym, ta) {
  const p = taParts(sym, ta);
  return [...p.head, '', ...p.sup, '', ...p.res, '', p.foot].join('\n');
}
$('#taBox').addEventListener('click', async (e) => {
  const png = e.target.closest('[data-ta-png]');
  if (png) return taPng(png.dataset.taPng);
  if (e.target.closest('#taWa')) {
    if (!chartState.ta?.ok) return;
    const url = `https://wa.me/?text=${encodeURIComponent(taShort(chartState.symbol, chartState.ta))}`;
    await taPng('copy');   // wa.me tidak bisa melampirkan file: gambar disalin dulu, lalu ditempel di chat
    window.open(url, '_blank', 'noopener');
    return;
  }
  if (!e.target.closest('#taShare')) return;
  const ta = chartState.ta, msg = $('#taShareMsg');
  if (!ta?.ok) { msg.textContent = 'Analisis belum siap.'; return; }
  const text = taShort(chartState.symbol, ta).replace(/\*/g, '');
  try {
    const file = await taImage(chartState.symbol, ta)
      .then((b) => new File([b], `analisa-${chartState.symbol}-${toLocalISO()}.png`, { type: 'image/png' })).catch(() => null);
    if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text });
    else if (navigator.canShare?.({ text })) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); msg.textContent = '✓ Tersalin'; }
  } catch (e) { if (e?.name !== 'AbortError') msg.textContent = 'Gagal membagikan.'; }
  setTimeout(() => { msg.textContent = ''; }, 3000);
});

// PNG: chart yang sedang tampil + ringkasan analisis di bawahnya
function taImage(sym, ta) {
  const chart = chartCanvas(), s = Math.max(1, chart.width / Math.max(1, $('#chartBox').clientWidth));
  const p = taParts(sym, ta), lh = Math.round(22 * s), pad = Math.round(16 * s);
  const rows = p.head.length + Math.max(p.sup.length, p.res.length) + 3;   // jarak + catatan kaki
  const out = document.createElement('canvas');
  out.width = chart.width; out.height = chart.height + rows * lh + pad * 2;
  const g = out.getContext('2d'), st = getComputedStyle(document.body);
  g.fillStyle = st.backgroundColor || '#111'; g.fillRect(0, 0, out.width, out.height);
  g.drawImage(chart, 0, 0);
  g.fillStyle = st.color || '#fff'; g.textBaseline = 'top';
  const half = out.width / 2;
  const draw = (line, x, row, max) => {
    g.font = `${line.startsWith('*') ? '700 ' : ''}${Math.round(14 * s)}px ${st.fontFamily}`;
    g.fillText(line.replace(/\*/g, ''), x, chart.height + pad + row * lh, max);
  };
  p.head.forEach((l, i) => draw(l, pad, i, out.width - pad * 2));
  const top = p.head.length + 1;   // Support di kiri, Resistance di kanan
  p.sup.forEach((l, i) => draw(l, pad, top + i, half - pad * 2));
  p.res.forEach((l, i) => draw(l, half, top + i, half - pad));
  g.globalAlpha = 0.6; draw(p.foot, pad, rows - 1, out.width - pad * 2); g.globalAlpha = 1;
  return new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('Gagal membuat gambar.'))), 'image/png'));
}
async function taPng(act) {
  const ta = chartState.ta, msg = $('#taShareMsg');
  try {
    if (!ta?.ok) throw new Error('Analisis belum siap.');
    const blob = await taImage(chartState.symbol, ta);
    if (act === 'copy') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      msg.textContent = '✓ Gambar disalin, tempel di chat (Ctrl/⌘+V).';
    } else {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob); link.download = `analisa-${chartState.symbol}-${toLocalISO()}.png`; link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000); msg.textContent = '✓ Gambar diunduh.';
    }
  } catch (e) { msg.textContent = e.message || 'Gagal membuat gambar.'; }
}

/* ---------- Zona ambil untung (pushback) & zona beli (pullback) ---------- */
function renderZones(z) {
  if (!z || (!z.tp.length && !z.buy.length)) return '';
  const stars = (n) => `<span class="tz-st" title="Kekuatan zona ${n}/5">${'●'.repeat(n)}<i>${'●'.repeat(5 - n)}</i></span>`;
  const row = (x) => {
    const d = x.inside ? 'harga di zona ini' : `${x.dist >= 0 ? '+' : ''}${x.dist.toFixed(1)}%`;
    const extra = x.side === 'buy'
      ? `<div class="tz-ex small muted">Stop &lt; <b>${fmt(x.stop)}</b> (−${x.riskPct.toFixed(1)}%)${x.rr != null ? ` · R:R ke TP1 <b>1 : ${x.rr > 5 ? '5+' : x.rr.toFixed(1)}</b>` : ''}${x.counter ? ' · <span class="neg">lawan tren</span>' : ''}</div>` : '';
    return `<div class="tz-row ${x.side} ${x.main ? 'main' : ''} ${x.inside ? 'in' : ''}">
      <div class="tz-top"><span class="tz-tag">${x.id}</span><b>${fmt(x.lo)} – ${fmt(x.hi)}</b>${stars(x.stars)}</div>
      <div class="tz-sub small muted">${esc(d)} · ${esc(x.strength)}${x.main ? ' · utama' : ''}</div>
      <div class="tz-why">${x.reasons.map((r) => `<span class="tz-chip">${esc(r)}</span>`).join('')}</div>${extra}</div>`;
  };
  const col = (title, cls, arr, empty) => `<div class="tz-col"><div class="tz-ct ${cls}">${title}</div>${arr.length ? arr.map(row).join('') : `<div class="muted small">${empty}</div>`}</div>`;
  return `
      <div class="sectitle">Zona ambil untung &amp; zona beli</div>
      <div class="tz-sum ${z.summary.state}"><div class="small">${esc(z.summary.head)}</div><div class="small">${esc(z.summary.buy)}</div></div>
      <div class="grid g2 tz-cols">
        ${col('Pushback · ambil untung', 'warn', z.tp, 'Tidak ada resistance jelas di atas harga.')}
        ${col('Pullback · area beli', 'pos', z.buy, 'Tidak ada support kuat di bawah harga.')}
      </div>
      <div class="muted small">Zona = gabungan S/R, Fibonacci, volume profile${z.poc ? ` (POC ${fmt(z.poc)})` : ''}, gap, MA, dan trendline. ● makin banyak = makin banyak level yang menumpuk. Bukan jaminan harga berbalik; tunggu candle konfirmasi.</div>`;
}

// Di HP, chart di halaman analisis tampil polos; detail lengkap ada di layar penuh.
function syncPreview() {
  chartState.api?.preview(window.matchMedia('(max-width: 767px)').matches && !$('#sec-chart').classList.contains('full'));
  applyRange();
}
function applyRange() { chartState.api?.setRange(chartState.range === '1D' && !$('#intervalChips').hidden ? '1D' : chartState.range === '1D' ? '1W' : chartState.range); }

$('#rangeChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-range]'); if (!b) return;
  chartState.range = b.dataset.range;
  document.querySelectorAll('#rangeChips .chip').forEach((c) => c.classList.toggle('active', c === b));
  const hit = chartState.cache.get(chartState.symbol);
  if (chartState.symbol && hit && hit.span < spanFor(chartState.range)) loadChart(chartState.symbol);   // butuh data harian lebih panjang
  else applyView();
});
$('#intervalChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-interval]'); if (!b) return;
  chartState.interval = Number(b.dataset.interval);
  document.querySelectorAll('#intervalChips .chip').forEach((c) => c.classList.toggle('active', c === b));
  applyView();
});
$('#autoTools').addEventListener('change', (e) => {
  const i = e.target.closest('[data-toggle]'); if (!i || !chartState.api) return;
  chartState.api.toggle(i.dataset.toggle, i.checked);
});
$('#toggleChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-toggle]'); if (!b || !chartState.api) return;
  const on = !b.classList.contains('active');
  b.classList.toggle('active', on);
  chartState.api.toggle(b.dataset.toggle, on);
});
// ketik emiten di Analisis -> chart ikut default saat tab Chart kosong

/* ---------- Orderbook ---------- */
const obState = { symbol: null, busy: false };
const lots = (shares) => fmt(Math.round(shares / 100)); // unit sama seperti total bid/offer di analisis: /100 = lot

async function loadOrderbook(symbol, { silent = false } = {}) {
  if (obState.busy) return;
  obState.busy = true;
  if (!silent) $('#obMsg').innerHTML = `<div class="muted small"><span class="spin"></span>Memuat orderbook ${esc(symbol)}…</div>`;
  try {
    const ob = await fetchOrderbookView(symbol);
    if (viewSym && symbol !== viewSym) return;      // saham sudah diganti selama request berjalan
    obState.symbol = symbol;
    head.ob = ob; renderHead();
    renderOrderbook(ob);
    $('#obMsg').innerHTML = ob.empty
      ? `<div class="info">Orderbook kosong. Biasanya karena market tutup/belum buka, atau saham tidak aktif. Data bid/offer live baru ada saat sesi perdagangan.</div>` : '';
    liveNote(true);
  } catch (e) {
    $('#obMsg').innerHTML = `<div class="err">${esc(e.message)}</div>`;
    liveNote(false, e);
    if (e instanceof TokenError) refreshToken();
  } finally { obState.busy = false; }
}

const OB_ROWS = 5;            // baris bid/offer yang tampil secara default
let obExpanded = false, obLast = null;
function renderOrderbook(ob) {
  obLast = ob;
  const maxVol = Math.max(1, ...ob.bids.map((x) => x.volume), ...ob.offers.map((x) => x.volume));
  const total = Math.max(ob.bids.length, ob.offers.length);
  const n = obExpanded ? total : Math.min(total, OB_ROWS);
  const rows = Array.from({ length: n }, (_, i) => {
    const b = ob.bids[i], o = ob.offers[i];
    const w = (x) => `${Math.round((x.volume / maxVol) * 100)}%`;
    return `<tr>
      ${b ? `<td class="bar bid" colspan="2" style="--w:${w(b)}"><div class="split"><span>${fmt(b.freq)}</span><span>${lots(b.volume)}</span></div></td><td class="pb">${fmt(b.price)}</td>` : '<td colspan="3"></td>'}
      <td class="sep"></td>
      ${o ? `<td class="po">${fmt(o.price)}</td><td class="bar off" colspan="2" style="--w:${w(o)}"><div class="split"><span>${lots(o.volume)}</span><span>${fmt(o.freq)}</span></div></td>` : '<td colspan="3"></td>'}
    </tr>`;
  }).join('');

  const tot = ob.totalBid + ob.totalOffer;
  const pb = tot ? (ob.totalBid / tot) * 100 : 50;
  const pctCls = ob.pct === null ? '' : ob.pct >= 0 ? 'pos' : 'neg';
  const stat = (l, v) => (v === null || v === undefined || v === 0 ? '' : cell(l, fmt(v)));

  $('#obView').innerHTML = `
    <div class="card">
      <div class="muted small">Update ${new Date(ob.fetchedAt).toLocaleTimeString('id-ID')}</div>
      <div class="ob-stats">
        ${stat('Open', ob.open)}${stat('High', ob.high)}${stat('Low', ob.low)}${stat('Prev', ob.prev)}${stat('ARA', ob.ara)}${stat('ARB', ob.arb)}
      </div>
      <div class="ratio-l"><span class="pos"><b>Bid ${lots(ob.totalBid)}</b> lot</span><span class="muted">${pb.toFixed(0)}% : ${(100 - pb).toFixed(0)}%</span><span class="neg"><b>Offer ${lots(ob.totalOffer)}</b> lot</span></div>
      <div class="ratio"><div class="rb" style="width:${pb}%"></div><div class="ro" style="width:${100 - pb}%"></div></div>
      ${n ? `<table class="ob"><thead><tr><th>Freq</th><th class="r">Lot</th><th class="r">Bid</th><th></th><th>Offer</th><th class="r">Lot</th><th class="r">Freq</th></tr></thead><tbody>${rows}</tbody></table>`
          : `<div class="muted small">Tidak ada antrean bid/offer.</div>`}
      ${total > OB_ROWS ? `<button type="button" class="ghost wide-btn" data-ob-toggle>${obExpanded ? 'Ringkas' : `Lihat semua (${total} level)`}</button>` : ''}
    </div>`;
}

$('#obView').addEventListener('click', (e) => {
  if (!e.target.closest('[data-ob-toggle]') || !obLast) return;
  obExpanded = !obExpanded; renderOrderbook(obLast);
});

/* ---------- Live otomatis: Orderbook + Running Trade + Footprint ----------
   Menyala sendiri setelah Analisa saham. Jalan hanya saat bursa buka, tab Analisis aktif, dan halaman terlihat.
   Satu loop setTimeout (bukan setInterval): putaran berikutnya dijadwalkan setelah request selesai, jadi request tidak menumpuk.
   Gagal berturut-turut -> jeda antar putaran melebar (backoff); 5 kali gagal -> berhenti sampai tombol diklik. */
const LIVE_MS = [0, 1000, 2000, 3000, 5000];   // 0 = tanpa jeda
const liveCfg = { on: true, ms: 2000 };
try {
  liveCfg.on = localStorage.getItem('strLiveOn') !== '0';
  const saved = localStorage.getItem('strLiveMs2');   // null = belum pernah memilih (Number(null) = 0 = tanpa jeda)
  if (saved !== null && LIVE_MS.includes(Number(saved))) liveCfg.ms = Number(saved);
} catch { /* localStorage tidak tersedia: pakai bawaan */ }
const live = { timer: null, running: false, fails: 0, state: 'idle', round: null };   // state: idle | run | closed | error
const liveSym = () => (viewSym && !isIndex(viewSym) ? viewSym : null);
const liveNote = (ok, e) => { if (!live.round) return; if (ok) live.round.ok++; else { live.round.fail++; live.round.err = e; } };

function renderLive() {
  const sec = liveCfg.ms / 1000;
  const label = !liveCfg.on ? '⏸ Jeda' : live.state === 'error' ? '⚠ Coba lagi' : live.state === 'closed' ? 'Pasar tutup' : sec ? `● Live ${sec}s` : '● Live';
  const tip = !liveCfg.on ? 'Refresh otomatis dijeda. Klik untuk menyalakan lagi.'
    : live.state === 'error' ? 'Refresh berhenti karena request gagal berulang. Klik untuk mencoba lagi.'
    : live.state === 'closed' ? 'Bursa sedang tutup/istirahat. Refresh lanjut sendiri saat bursa buka. Klik untuk menjeda.'
    : `Refresh otomatis ${sec ? `tiap ${sec} detik` : 'tanpa jeda'} selama bursa buka dan halaman terlihat. Klik untuk menjeda.`;
  for (const b of [$('#obAuto'), $('#rtAuto'), $('#fpAuto')]) {
    b.hidden = live.state === 'closed'; b.textContent = label; b.title = tip; b.dataset.tip = tip;
    b.classList.toggle('active', liveCfg.on); b.classList.toggle('live', liveCfg.on && live.state === 'run');
  }
  document.querySelectorAll('.liveInt').forEach((el) => { el.value = String(liveCfg.ms); });
}

function liveSchedule(delay) {
  if (live.running) return;                       // putaran yang sedang jalan menjadwalkan sendiri di akhir
  clearTimeout(live.timer); live.timer = null;
  if (!liveCfg.on || live.state === 'error') return;
  live.timer = setTimeout(liveStep, delay);
}
function liveWake(delay = 0) {                    // dipanggil saat tab/halaman terlihat lagi atau Analisa selesai
  if (!liveCfg.on) return;
  if (live.state === 'error') return;
  liveSchedule(delay);
}
async function liveStep() {
  live.timer = null;
  const sym = liveSym();
  if (!liveCfg.on || !sym || document.hidden || activeTab() !== 'analisis' || fundShown()) { live.state = 'idle'; renderLive(); return; }   // dibangunkan lagi oleh liveWake
  if (!isMarketOpen()) {
    if (live.state !== 'closed') { live.state = 'closed'; renderLive(); }
    return liveSchedule(20000);                    // hanya cek jam, tanpa request
  }
  if (live.state !== 'run') { live.state = 'run'; renderLive(); }
  live.running = true; live.round = { ok: 0, fail: 0, err: null };
  try { await Promise.allSettled([loadOrderbook(sym, { silent: true }), loadTapeNow(sym, { silent: true })]); }
  finally { live.running = false; }
  const r = live.round; live.round = null;
  if (r.fail && !r.ok) {
    live.fails++;
    if (live.fails >= 5) { live.state = 'error'; renderLive(); return; }
  } else if (r.ok) live.fails = 0;
  liveSchedule(Math.max(liveCfg.ms, live.fails ? 1000 : 50) * (live.fails ? 2 ** Math.min(live.fails, 4) : 1));
}
function setLive(on) {
  liveCfg.on = on;
  try { localStorage.setItem('strLiveOn', on ? '1' : '0'); } catch { /* abaikan */ }
  clearTimeout(live.timer); live.timer = null;
  if (on) { live.fails = 0; live.state = 'idle'; liveSchedule(0); }
  else if (fpv.fp) saveFpEntry(fpv.fp).catch(() => {});
  renderLive();
}
function toggleLive() { setLive(live.state === 'error' ? true : !liveCfg.on); }
document.addEventListener('change', (e) => {
  const sel = e.target.closest?.('.liveInt'); if (!sel) return;
  const ms = Number(sel.value); if (!LIVE_MS.includes(ms)) return;
  liveCfg.ms = ms;
  try { localStorage.setItem('strLiveMs2', String(ms)); } catch { /* abaikan */ }
  renderLive(); liveWake(ms);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) liveWake(300); });
$('#obAuto').addEventListener('click', toggleLive);
renderLive();


/* ---------- Pasar: running trade seluruh saham (lib/markettape.js, lib/phasemap.js) ----------
   Loop setTimeout seperti Live di Analisis: jalan hanya saat tab Pasar aktif, halaman terlihat, dan bursa buka.
   Mode 'all' = feed pasar tanpa filter saham; kalau ditolak / tanpa kode saham -> mode 'list' (watchlist + hasil scan Hot).
   TradeBook Scanner memakai hasil scan Hot (hotLast); klik kode membuka panel "Cek akumulasi" (data tape + TradeBook + broker summary). */
const mkv = { t: newMarket(), mode: 'all', busy: false, timer: null, fails: 0, state: 'idle', on: true, code: '', bigSide: 'buy', bigMin: 20e6, bigAll: false, phTab: 'awasi', phAll: false, ph: null, phPrev: {}, listN: 0, err: '', note: '', minVal: 0, tbMode: 'all', tbAll: false, daySide: 'acc', hot: { items: [], cfg: null, at: 0 }, dcode: null, dBroker: null, alertOn: false, alertTn: 0 };
const MK_SHOW = 150, MK_TB_SHOW = 12;
const PH_HINT = {
  log: 'Terkumpul = semua saham yang pernah masuk Incar/Awasi hari ini. Hanya tercatat selama tab Pasar terbuka.',
  incar: 'Incar = Akumulasi/Diserap dengan skor ≥ 40: arus beli kuat, harga masih tenang.',
  awasi: 'Awasi = saham yang sedang mulai akumulasi (skor 25–39): arus beli mulai masuk tapi belum sekuat Incar. Klik kode untuk cek kondisinya.',
  hindari: 'Hindari = sudah lari/tenaga beli menipis (Habis) atau HAKI dominan dengan harga turun (Distribusi).',
  pindah: 'Pindah fase = saham yang berganti fase dalam 30 menit terakhir.',
  nego: 'Nego = nilai transaksi papan non-reguler (negosiasi/tunai) ≥ Rp300 jt dalam 15 menit terakhir.',
};

async function mkSymbols() {
  const set = new Set(await getLocalWatchlist().catch(() => []));
  for (const q of mkv.hot.items) if (q?.symbol) set.add(q.symbol);
  return [...set].slice(0, 80);
}
async function mkLoadHot() {
  try {
    const [cfg, st] = await Promise.all([getHotCfg(), chrome.storage.local.get(['hotLast', 'dayAcc'])]);
    mkv.day = st.dayAcc || null;
    mkv.hot = { items: st.hotLast?.items || [], cfg, at: st.hotLast?.at || 0 };
  } catch { /* abaikan: TradeBook tampil kosong */ }
}
const mkMatch = (code) => !mkv.code.trim() || code.includes(mkv.code.trim().toUpperCase());

function renderMkAuto() {
  const b = $('#mkAuto');
  if (!b) return;
  const label = !mkv.on ? '⏸ Jeda' : mkv.state === 'error' ? '⚠ Coba lagi' : mkv.state === 'closed' ? '○ Live' : '● Live';
  b.textContent = label; b.classList.toggle('active', mkv.on); b.classList.toggle('live', mkv.on && mkv.state === 'run');
}

const phDot = (p) => `<span class="dot" style="background:${PHASES[p].color}"></span>${PHASES[p].label}`;

function renderPasar() {
  const t = mkv.t, ph = mkv.ph;
  refreshPasarIndex();                                  // kartu IHSG (dibatasi sendiri: 30 dtk buka / 5 mnt tutup)
  renderTop($('#mkTop'), ph ? [...ph.items].filter((x) => x.n > 0).sort((a, b) => b.n - a.n) : []);   // market movers: Gainer, Loser, Asing, Ramai
  $('#mkMsg').innerHTML = mkv.err ? `<div class="err">${esc(mkv.err)}</div>`
    : mkv.note ? `<div class="info">${esc(mkv.note)}</div>`
    : t.sample ? `<div class="info">⚠ Sebagian transaksi terlewat karena feed terlalu ramai; angka HAKA/HAKI adalah batas bawah.</div>`: '';


  // peta fase
  if (ph) {
    const lists = {};
    for (const k of ['incar', 'awasi', 'hindari', 'pindah', 'nego']) lists[k] = listFor(ph, k).filter((x) => mkMatch(x.code) && (k === 'nego' ? x.nego : x.value) >= mkv.minVal);
    const c = ph.counts, tot = Math.max(1, ph.watched);
    const seg = (n, col) => (n > 0 ? `<i style="width:${(n / tot * 100).toFixed(2)}%;background:${col}"></i>` : '');
    $('#mkPhBar').innerHTML = seg(c.incar, 'var(--good)') + seg(c.awasi, '#e8b04a') + seg(c.hindari, '#f08a3c');
    $('#mkPhCalm').textContent = `${nfId(ph.calm)} saham tenang`;
    const TABS = [['incar', 'Incar', 'var(--good)'], ['awasi', 'Awasi', '#e8b04a'], ['hindari', 'Hindari', '#f08a3c'], ['pindah', 'Pindah fase', ''], ['nego', 'Nego', ''], ['log', 'Terkumpul', '']];
    $('#mkPhTabs').innerHTML = TABS.map(([k, l, col]) => `<button type="button" class="chip${mkv.phTab === k ? ' active' : ''}" data-mk-ph="${k}"${col ? ` style="color:${col}"` : ''}>${l} <span class="muted">${k === 'log' ? Object.keys(mkv.log?.day === wibToday() ? mkv.log.syms : {}).length : lists[k].length}</span></button>`).join('');
    $('#mkPhHint').textContent = PH_HINT[mkv.phTab] || '';
    const xs = lists[mkv.phTab] || [], shown = mkv.phAll ? xs : xs.slice(0, 10), nego = mkv.phTab === 'nego';
    $('#mkPh').innerHTML = mkv.phTab === 'log' ? mkLogHtml() : xs.length
      ? `<div class="mk-ph h"><span>Kode</span><span>Fase</span><span>Skor</span><span>${nego ? 'Nilai nego' : 'Nilai'}</span><span>Ubah</span></div>`
        + shown.map((x) => `<div class="mk-ph" title="HAKA ${esc(rpId(x.buy))} · HAKI ${esc(rpId(x.sell))} · net ${esc(rpSigned(x.net))} · ${x.n} transaksi">
            <b class="c" data-mk-sym="${esc(x.code)}">${esc(x.code)}</b>
            <span class="ph">${mkv.phTab === 'pindah' && x.from ? `${esc(PHASES[x.from].label)} → ` : ''}${phDot(x.phase)}</span>
            <span class="sc"><i style="width:${x.score}%"></i><b>${x.score}</b></span>
            <span>${esc(rpId(nego ? x.nego : x.value).replace('Rp ', 'Rp'))}</span>
            <span class="${sgnCls(x.chg)}">${x.chg > 0 ? '+' : x.chg < 0 ? '−' : ''}${idDec(Math.abs(x.chg), 2)}%</span></div>`).join('')
        + (xs.length > 10 ? `<button type="button" class="chip mk-more" data-mk-phall>${mkv.phAll ? 'Ringkas' : `Tampilkan ${xs.length - 10} lainnya`}</button>` : '')
      : `<div class="muted small" style="padding:8px 0">Belum ada saham di kategori ini.${mkv.phTab === 'pindah' ? ' Muncul setelah ada saham yang berganti fase.' : ''}</div>`;
  } else {
    $('#mkPh').innerHTML = `<div class="muted small">Menunggu data…</div>`;
  }

  renderRadar(mkv.ph, mkv.minVal, mkv.code);
  renderMkTb();
  renderMkPress(ph);

  // HAKA/HAKI besar: 10 baris teratas, sisanya lewat tombol
  const big = bigTrades(t, { side: mkv.bigSide, minValue: mkv.bigMin, winMin: 15 }).filter((r) => mkMatch(r.code));
  const cnt = new Map(); for (const r of big) cnt.set(r.code, (cnt.get(r.code) || 0) + 1);
  const phOf = new Map((ph?.items || []).map((x) => [x.code, x.phase]));
  const bshown = mkv.bigAll ? big.slice(0, 200) : big.slice(0, 10);
  $('#mkBig').innerHTML = big.length
    ? `<div class="${mkv.bigAll ? 'mk-bigscroll' : ''}">`
      + bshown.map((r) => {
        const p = phOf.get(r.code), x = cnt.get(r.code);
        return `<div class="mk-big${r.fresh ? ' fresh' : ''}"><span class="t">${esc(r.time)}</span><span class="cd">${p ? `<i class="pd" style="background:${PHASES[p].color}" title="${esc(PHASES[p].label)}"></i>` : ''}<b class="c" data-mk-sym="${esc(r.code)}">${esc(r.code)}</b>${x > 1 ? `<em class="mk-x">${x}×</em>` : ''}${r.fresh ? '<em class="mk-new">baru</em>' : ''}</span><span class="lt">${nfId(r.lot)}</span><b class="${r.side === 'buy' ? 'pos' : 'neg'}">${esc(rpId(r.value))}</b></div>`;
      }).join('') + '</div>'
      + (big.length > 10 ? `<button type="button" class="chip mk-more" data-mk-bigall>${mkv.bigAll ? 'Ringkas' : `Tampilkan ${big.length - 10} lainnya`}</button>` : '')
    : '<div class="muted small">Belum ada transaksi di atas ambang ini.</div>';

  renderMkDetail();
}

/* Ringkasan tekanan: total HAKA vs HAKI seluruh saham yang terbaca (jendela 15 menit, papan reguler) + jalan pintas ke fase */
function renderMkPress(ph) {
  const el = $('#mkPress');
  if (!ph || !ph.items.length) { el.innerHTML = '<div class="muted small mk-pr-empty">Menunggu transaksi…</div>'; return; }
  let buy = 0, sell = 0;
  for (const x of ph.items) { buy += x.buy || 0; sell += x.sell || 0; }
  const tot = buy + sell, pct = tot ? (buy / tot) * 100 : 50, net = buy - sell, c = ph.counts;
  const lead = !tot ? 'Belum ada arus' : Math.abs(pct - 50) < 3 ? 'Seimbang' : pct > 50 ? 'Pembeli unggul' : 'Penjual unggul';
  const go = (k, label, col) => `<button type="button" class="mk-prc" data-mk-goph="${k}"><i style="background:${col}"></i>${label}<b>${nfId(c[k])}</b></button>`;
  el.innerHTML = `<div class="mk-pr-top">
      <div><span class="mk-pr-l">HAKA</span><b class="pos">${esc(rpId(buy))}</b></div>
      <div class="mk-pr-mid"><b class="${sgnCls(net)}">${esc(rpSigned(net))}</b><span class="muted">${lead} · 15 menit</span></div>
      <div class="mk-pr-r"><span class="mk-pr-l">HAKI</span><b class="neg">${esc(rpId(sell))}</b></div>
    </div>
    <div class="mk-pr-bar" role="img" aria-label="Porsi HAKA ${pct.toFixed(0)} persen"><i style="width:${pct.toFixed(1)}%"></i></div>
    <div class="mk-pr-chips">${go('incar', 'Incar', 'var(--good)')}${go('awasi', 'Awasi', '#e8b04a')}${go('hindari', 'Hindari', '#f08a3c')}</div>`;
}

function mkSetView(v) {
  mkv.view = v;
  const f = document.querySelector('.mk-flow'); if (f) f.dataset.view = v;
  document.querySelectorAll('#mkViews [data-mk-view]').forEach((b) => {
    const on = b.dataset.mkView === v;
    b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

function renderMkDay() {
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const rows = Object.entries(mkv.day?.day === today ? mkv.day.syms : {})
    .filter(([k, s]) => (s.side || 'acc') === mkv.daySide && s.value >= mkv.minVal && mkMatch(k))
    .sort((a, b) => (mkv.daySide === 'acc' ? b[1].pct - a[1].pct : a[1].pct - b[1].pct));
  const jam = (t) => new Date(t + 7 * 3600e3).toISOString().slice(11, 16);
  $('#mkDay').innerHTML = rows.length
    ? '<div class="tbr scan head"><span>Kode</span><span>Lolos sejak</span><span class="r">Beli</span><span class="r">Nilai</span><span class="r">Ubah</span></div>'
      + rows.map(([k, s]) => `<div class="tbr scan" data-mk-sym="${esc(k)}" title="Harga saat lolos ${nfId(s.sincePrice)}, sekarang ${nfId(s.price)}"><b>${esc(k)}${rtSrcDot(s.src)}</b><span>${jam(s.since)} @ ${nfId(s.sincePrice)}</span><b class="r ${mkv.daySide === 'acc' ? 'pos' : 'neg'}">${Math.round(s.pct)}%</b><span class="r">${esc(rpId(s.value))}</span><span class="r ${sgnCls(s.chg)}">${s.chg >= 0 ? '+' : '−'}${idDec(Math.abs(s.chg), 2)}%</span></div>`).join('')
    : `<div class="muted small" style="padding:12px var(--pad)">Belum ada saham yang memenuhi ${mkv.daySide === 'acc' ? 'akumulasi' : 'distribusi'} seharian.</div>`;
}

function renderMkTb() {
  renderMkDay();
  const { items, cfg, at } = mkv.hot;
  $('#mkTbRule').textContent = cfg ? `beli ≥ ${cfg.tbBuyPct}% · min ${cfg.tbMinStreak}× · slot ${cfg.tbSlotMin} mnt` : '';
  let rows = items.filter((q) => q.tb?.ok && q.tb.value >= mkv.minVal && mkMatch(q.symbol))
    .sort((a, b) => b.tb.streak - a.tb.streak || (b.tb.buyPct ?? 0) - (a.tb.buyPct ?? 0));
  if (mkv.tbMode === 'zone') rows = rows.filter((q) => q.tb.streak >= 3 && q.tb.streak <= 5);
  const shown = mkv.tbAll ? rows : rows.slice(0, MK_TB_SHOW);
  const stale = !at || Date.now() - at > 10 * 60 * 1000;
  $('#mkTb').innerHTML = rows.length
    ? `<div class="tbr scan head"><span>Kode</span><span>${cfg?.tbSlotMin || 10} mnt × 6 terakhir</span><span class="r">Beruntun</span><span class="r">Beli</span><span class="r">Ubah</span></div>`
      + shown.map((q) => `<div class="tbr scan" data-mk-sym="${esc(q.symbol)}"><b>${esc(q.symbol)}</b>`
        + `<span class="slots" title="kiri = lama, kanan = terbaru">${[...q.tb.slots].map((c) => `<i class="${c === '-' ? '' : c}"></i>`).join('')}</span>`
        + `<b class="r ${q.tb.streak <= 5 ? 'pos mk-zone' : 'pos'}" title="${q.tb.streak <= 5 ? 'Zona entry bertahap (3–5×)' : 'Sudah beruntun lama, rawan telat'}">${q.tb.streak}×</b><span class="r">${q.tb.buyPct == null ? '-' : Math.round(q.tb.buyPct) + '%'}</span>`
        + `<span class="r ${(q.pct ?? 0) >= 0 ? 'pos' : 'neg'}">${q.pct == null ? '' : `${q.pct >= 0 ? '+' : '−'}${idDec(Math.abs(q.pct), 2)}%`}</span></div>`).join('')
      + (rows.length > MK_TB_SHOW ? `<button type="button" class="chip mk-more" data-mk-tball>${mkv.tbAll ? 'Ringkas' : `Tampilkan ${rows.length - MK_TB_SHOW} lainnya`}</button>` : '')
    : `<div class="muted small" style="padding:12px var(--pad)">${!items.length || stale ? 'Belum ada data scan Hot. Jalankan/aktifkan scan di tab Hot (Pantau), lalu data muncul di sini.' : `Belum ada saham dengan ${cfg?.tbMinStreak ?? 3}× slot beli dominan beruntun${mkv.tbMode === 'zone' ? ' di zona 3–5×' : ''}.`}</div>`;
}

/* ----- Panel "Cek akumulasi" (klik kode saham) ----- */
function openMkDetail(code) {
  mkv.dcode = code; mkv.dBroker = { code, state: 'load' };
  renderMkDetail();
  loadMkBroker(code);
}
async function loadMkBroker(code) {
  mkv.dBroker = { code, state: 'load' }; renderMkDetail();
  try {
    const day = wibDay();
    const bs = getBrokerSummary(await fetchMarketDetector(code, day, day));
    if (mkv.dcode === code) mkv.dBroker = { code, state: 'ok', bs };
  } catch (e) {
    if (mkv.dcode === code) mkv.dBroker = { code, state: 'err', msg: e.message };
    if (e instanceof TokenError) refreshToken();
  }
  if (mkv.dcode === code) renderMkDetail();
}
function closeMkDetail() { mkv.dcode = null; mkv.dBroker = null; const d = $('#mkDetail'); d.hidden = true; delete d.dataset.code; }

function mkSlots(code, slotMin) {
  const size = slotMin * 60, by = new Map();
  let lastB = null;
  for (const r of mkv.t.rows) {
    const b = Math.floor(mkSec(r.time) / size);
    if (lastB === null) lastB = b;
    if (r.code !== code || r.board !== 'RG' || !r.side) continue;
    const s = by.get(b) || { buy: 0, sell: 0 };
    if (r.side === 'buy') s.buy += r.value; else s.sell += r.value;
    by.set(b, s);
  }
  if (lastB === null) return [];
  const out = [];
  for (let b = lastB - 5; b <= lastB; b++) { const s = by.get(b) || { buy: 0, sell: 0 }; out.push({ b, ...s, tot: s.buy + s.sell }); }
  return out;
}
const mkSec = (hms) => +hms.slice(0, 2) * 3600 + +hms.slice(3, 5) * 60 + +hms.slice(6, 8);

function renderMkDetail() {
  const el = $('#mkDetail');
  const code = mkv.dcode;
  if (!code) { el.hidden = true; delete el.dataset.code; return; }
  const x = mkv.ph?.items.find((i) => i.code === code) || null;
  const hot = mkv.hot.items.find((q) => q.symbol === code) || null, cfg = mkv.hot.cfg;
  const recent = mkv.t.rows.filter((r) => r.code === code).slice(0, 12);
  const price = x?.last ?? recent[0]?.price ?? null;
  const BK = mkv.dBroker && mkv.dBroker.code === code ? mkv.dBroker : null;
  const det = BK?.state === 'ok' ? BK.bs.detector : null;
  const tbMin = cfg?.tbMinStreak ?? 3;
  const chk = [];
  chk.push(['HAKA dominan (≥ 60%)', x ? `${Math.round(x.share * 100)}% · ${x.n} trx` : '—', x ? x.share >= 0.6 : null]);
  chk.push(['Harga belum lari (−1% s/d +3%)', x ? `${x.chg >= 0 ? '+' : '−'}${idDec(Math.abs(x.chg), 2)}%` : '—', x ? x.chg < 3 && x.chg >= -1 : null]);
  chk.push(['Net HAKA − HAKI positif', x ? rpSigned(x.net) : '—', x ? x.net > 0 : null]);
  chk.push(['Beli masih kuat 5 menit terakhir (≥ 50%)', x?.s5 != null ? `${Math.round(x.s5 * 100)}%` : '—', x?.s5 != null ? x.s5 >= 0.5 : null]);
  chk.push([`TradeBook ${cfg?.tbSlotMin || 10} mnt: ≥ ${tbMin}× beruntun`, hot?.tb ? `${hot.tb.streak}× · ${hot.tb.buyPct == null ? '-' : Math.round(hot.tb.buyPct) + '%'}` : 'belum di scan Hot', hot?.tb ? hot.tb.streak >= tbMin : null]);
  chk.push(['Broker top 3 net beli (hari ini)', det ? `${det.top3.accdist} ${(+det.top3.percent).toFixed(1)}%` : BK?.state === 'load' ? 'memuat…' : '—', det ? accClass(det.top3.accdist) === 'b-acc' : null]);
  const known = chk.filter((c) => c[2] !== null), okN = known.filter((c) => c[2]).length;
  const verdict = !known.length ? ['Menunggu data', 'muted'] : okN >= 5 ? ['Indikasi akumulasi kuat', 'pos'] : okN >= 3 ? ['Indikasi akumulasi sebagian', 'warn'] : ['Belum menunjukkan akumulasi', 'neg'];

  const slotMin = cfg?.tbSlotMin || 10;
  const sl = mkSlots(code, slotMin);
  const hm = (b) => { const m = Math.floor((b * slotMin * 60) / 60); return rtHm(m); };
  const slotsHtml = sl.length ? sl.map((s) => {
    const pct = s.tot > 0 ? s.buy / s.tot : null;
    return `<div class="mk-sl"><span class="t">${hm(s.b)}</span><div class="rbar">${pct == null ? '' : `<i style="width:${(pct * 100).toFixed(0)}%"></i>`}</div><b class="${pct == null ? 'muted' : pct >= (cfg?.tbBuyPct ?? 55) / 100 ? 'pos' : 'neg'}">${pct == null ? '—' : Math.round(pct * 100) + '%'}</b><span class="muted">${s.tot ? esc(rpId(s.tot)) : ''}</span></div>`;
  }).join('') : '<div class="muted small">Belum ada transaksi.</div>';

  let brk = '';
  if (BK?.state === 'ok') {
    const rowsOf = (list, side) => list.slice(0, 3).map((b) => { const c = b.netbs_broker_code, info = getBrokerInfo(c); return `<div class="mk-brk" title="${esc(info.name)}"><b class="t-${esc(info.type)}">${esc(c)}</b><span class="muted">${esc(info.type)}</span><span class="${side === 'buy' ? 'pos' : 'neg'}">${esc(rpId(Math.abs(parseFloat(side === 'buy' ? b.bval : b.sval)) || 0))}</span></div>`; }).join('') || '<div class="muted small">-</div>';
    brk = `<div class="mk-two"><div><h4 class="pos">Pembeli teratas</h4>${rowsOf(BK.bs.topBuyers, 'buy')}</div><div><h4 class="neg">Penjual teratas</h4>${rowsOf(BK.bs.topSellers, 'sell')}</div></div>
      <div class="muted small">Top 1 ${esc(det.top1.accdist)} · Top 3 ${esc(det.top3.accdist)} · Top 5 ${esc(det.top5.accdist)} · ${nfId(det.total_buyer)} pembeli / ${nfId(det.total_seller)} penjual</div>`;
  } else if (BK?.state === 'err') brk = `<div class="err">Broker summary gagal dimuat: ${esc(BK.msg)}</div>`;
  else brk = `<div class="muted small"><span class="spin"></span>Memuat broker summary…</div>`;

  const keepTop = el.dataset.code === code ? (el.querySelector('.mk-dbody')?.scrollTop || 0) : 0;
  el.dataset.code = code;
  el.hidden = false;
  el.innerHTML = `<div class="mk-dh"><div><b class="mk-dcode">${esc(code)}</b> <span class="mk-dpx">${price != null ? nfId(price) : ''}</span> ${x ? `<span class="${sgnCls(x.chg)}">${x.chg >= 0 ? '+' : '−'}${idDec(Math.abs(x.chg), 2)}%</span>` : ''}</div><button type="button" class="chip" data-mk-close aria-label="Tutup">✕</button></div>
    <div class="mk-dbody">
      <div class="mk-verdict ${verdict[1]}"><b>${verdict[0]}</b><span>${okN} dari ${known.length} syarat terpenuhi${x ? ` · fase ${PHASES[x.phase].label}, skor ${x.score}` : ''}</span></div>
      <div class="mk-chk">${chk.map(([l, v, ok]) => `<div><i class="${ok === null ? 'na' : ok ? 'ok' : 'no'}">${ok === null ? '·' : ok ? '✓' : '✗'}</i><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join('')}</div>
      <h4>Slot ${slotMin} menit (beli vs jual)</h4>${slotsHtml}
      <div class="muted small">Dihitung dari transaksi yang terbaca sejak ${esc(mkv.t.since ? mkv.t.since.slice(0, 5) : '—')} WIB; slot sebelum itu kosong.</div>
      <h4>Broker summary hari ini <button type="button" class="chip" data-mk-brk>↻</button></h4>${brk}
      <h4>Transaksi terakhir</h4>
      ${recent.length ? recent.map((r) => `<div class="mk-row ${r.side || ''}"><span class="t">${esc(r.time)}</span><span class="sd">${r.side === 'buy' ? 'B' : r.side === 'sell' ? 'S' : '·'}</span><span class="l">${nfId(r.price)}</span><span class="l">${nfId(r.lot)}</span><span class="v">${esc(rpId(r.value).replace('Rp ', ''))}</span></div>`).join('') : '<div class="muted small">Belum ada transaksi saham ini di feed.</div>'}
      <div class="muted small" style="margin-top:8px">Checklist ini penyaring dari data yang terbaca, bukan jaminan akumulasi atau sinyal beli.</div>
    </div>
    <div class="mk-dfoot"><button type="button" class="mk-open" data-mk-open>Buka Analisis Lengkap</button></div>`;
  // render ulang (data masuk tiap beberapa detik) tidak boleh melempar scroll ke atas: pulihkan posisi kalau saham yang sama
  const nb = el.querySelector('.mk-dbody');
  if (nb && keepTop > 0) nb.scrollTop = keepTop;
}

// Terkumpul: saham yang pernah masuk Incar/Awasi hari ini (disimpan, direset tiap hari)
const wibToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
async function mkSaveLog() {
  const day = wibToday();
  if (mkv.log?.day !== day) {
    const { phLog } = await chrome.storage.local.get('phLog');
    mkv.log = phLog?.day === day ? phLog : { day, syms: {} };
  }
  const now = Date.now(), syms = mkv.log.syms, seen = new Set();
  for (const x of mkv.ph.items) {
    seen.add(x.code);
    const hit = x.tabs.includes('incar') || x.tabs.includes('awasi');
    if (!syms[x.code] && !hit) continue;
    const e = syms[x.code] || (syms[x.code] = { at: now, first: x.last, score: 0 });
    e.last = x.last; e.phase = x.phase;
    if (hit) e.score = Math.max(e.score, x.score);
  }
  for (const [k, e] of Object.entries(syms)) if (!seen.has(k)) e.phase = 'calm';
  await chrome.storage.local.set({ phLog: mkv.log });
}
function mkLogHtml() {
  const rows = Object.entries(mkv.log?.day === wibToday() ? mkv.log.syms : {}).filter(([k]) => mkMatch(k)).sort((a, b) => b[1].at - a[1].at);
  if (!rows.length) return '<div class="muted small" style="padding:8px 0">Belum ada saham yang terkumpul hari ini.</div>';
  return '<div class="mk-ph h"><span>Kode</span><span>Fase kini</span><span>Skor maks</span><span>Masuk</span><span>Sejak masuk</span></div>'
    + rows.map(([k, e]) => {
      const c = e.first > 0 ? ((e.last - e.first) / e.first) * 100 : 0;
      return `<div class="mk-ph" title="Harga masuk ${nfId(e.first)}, terakhir terbaca ${nfId(e.last)}"><b class="c" data-mk-sym="${esc(k)}">${esc(k)}</b><span class="ph">${phDot(e.phase)}</span><span class="sc"><i style="width:${e.score}%"></i><b>${e.score}</b></span><span>${new Date(e.at + 7 * 3600e3).toISOString().slice(11, 16)} @ ${nfId(e.first)}</span><span class="${sgnCls(c)}">${c > 0 ? '+' : c < 0 ? '−' : ''}${idDec(Math.abs(c), 2)}%</span></div>`;
    }).join('');
}

// Simpan transaksi terakhir supaya tab Pasar tidak kosong saat bursa sudah tutup
async function mkSimpan(paksa) {
  if (!mkv.t.total || (!paksa && Date.now() - (mkv.simpanAt || 0) < 15000)) return;
  mkv.simpanAt = Date.now();
  await chrome.storage.local.set({ mkLast: { ...mkv.t, rows: mkv.t.rows.slice(0, 3000) } });
}
async function mkPulihkan() {
  if (mkv.pulih) return;
  mkv.pulih = true;
  const { mkLast } = await chrome.storage.local.get('mkLast');
  if (!mkLast?.rows?.length || mkv.t.total) return;
  mkv.t = mkLast;
  mkv.ph = buildPhases(mkv.t, mkv.phPrev, Date.now()); mkv.phPrev = mkv.ph.prev;
  renderPasar();
}

async function mkStep() {
  mkv.timer = null;
  if (!mkv.on || document.hidden || activeTab() !== 'pasar') { mkv.state = 'idle'; renderMkAuto(); return; }
  await mkLoadHot();
  await mkPulihkan();
  const buka = isMarketOpen();
  if (buka) mkv.sudahTutup = false;
  if (!buka && mkv.sudahTutup) { if (mkv.state !== 'closed') { mkv.state = 'closed'; renderMkAuto(); } renderPasar(); return mkSchedule(20000); }
  mkv.state = buka ? 'run' : 'closed'; renderMkAuto(); mkv.busy = true;
  let ok = false;
  try {
    let syms = [];
    if (mkv.mode === 'list' && Date.now() - mkv.allAt > 120000) mkv.mode = 'all';   // coba lagi feed penuh tiap 2 menit
    if (mkv.mode === 'list') { syms = await mkSymbols(); mkv.listN = syms.length; }
    const r = await fetchMarketTape(mkv.t, { mode: mkv.mode, symbols: syms });
    mergeMarket(mkv.t, r.parsed, { gap: r.gap });
    // Bursa tutup: ambil sekali saja, mundur beberapa halaman supaya transaksi terakhir cukup banyak
    if (!buka && mkv.t.total) {
      await fetchMarketHistory(mkv.t, mkv.mode === 'all' ? {} : { symbols: syms.slice(0, 20) });
      mkv.sudahTutup = true;
    }
    await mkSimpan(!buka);
    mkv.ph = buildPhases(mkv.t, mkv.phPrev, Date.now()); mkv.phPrev = mkv.ph.prev;
    await mkSaveLog();
    mkv.err = ''; mkv.fails = 0; ok = true;
  } catch (e) {
    if (e instanceof TokenError) { mkv.err = e.message; refreshToken(); }
    else if (mkv.mode === 'all' && e.name !== 'NetworkError' && !/API 5\d\d/.test(e.message)) {   // gangguan jaringan cukup diulang; selain itu: coba mode daftar saham
      mkv.mode = 'list'; mkv.allAt = Date.now(); mkv.note = `Feed pasar penuh tidak tersedia (${e.message}). Memakai daftar saham pantauan (watchlist + hasil scan Hot).`; mkv.fails = 0;
      mkv.busy = false; renderPasar(); return mkSchedule(300);
    } else mkv.err = e.message;
    if (!ok) mkv.fails++;
  } finally { mkv.busy = false; }
  if (ok && mkv.mode === 'all') mkv.note = '';
  renderPasar();
  if (mkv.fails >= 5) {
    mkv.state = 'error'; renderMkAuto();
    setTimeout(() => { if (mkv.state === 'error') { mkv.fails = 0; mkv.state = 'idle'; mkSchedule(0); } }, 30000);   // tanpa tombol Live: coba lagi sendiri
    return;
  }
  mkSchedule(mkv.fails ? Math.max(1000, liveCfg.ms) * 2 ** Math.min(mkv.fails, 4) : Math.max(50, liveCfg.ms));
}
function mkSchedule(delay) { if (mkv.busy) return; clearTimeout(mkv.timer); mkv.timer = null; if (!mkv.on || mkv.state === 'error') return; mkv.timer = setTimeout(mkStep, delay); }
if (document.querySelector('.tab.active')?.dataset.tab === 'pasar') refreshPasarIndex(true);   // tab Pasar terbuka saat start: kartu IHSG langsung dimuat
function mkWake(delay = 0) { if (!mkv.on || mkv.state === 'error') return; mkLoadHot().then(renderPasar); mkSchedule(delay); }

const mkSet = (sel, attr, val) => document.querySelectorAll(sel).forEach((b) => b.classList.toggle('active', b.getAttribute(attr) === String(val)));
$('#tab-pasar').addEventListener('click', (e) => {
  const g = (s) => e.target.closest(s);
  let el0;
  if (g('[data-mk-close]')) return closeMkDetail();
  if ((el0 = g('[data-mk-view]'))) return mkSetView(el0.dataset.mkView);
  if ((el0 = g('[data-mk-goph]'))) { mkv.phTab = el0.dataset.mkGoph; mkv.phAll = false; mkSetView('phase'); return renderPasar(); }
  if (g('[data-mk-open]')) { const c = mkv.dcode; closeMkDetail(); return openSymbol(c); }
  if (g('[data-mk-brk]')) return loadMkBroker(mkv.dcode);
  let el;
  if ((el = g('[data-mk-sym]'))) return openMkDetail(el.dataset.mkSym);
  if ((el = g('[data-mk-val]'))) { mkv.minVal = Number(el.dataset.mkVal); mkSet('[data-mk-val]', 'data-mk-val', mkv.minVal); return renderPasar(); }
  if ((el = g('[data-mk-tb]'))) { mkv.tbMode = el.dataset.mkTb; mkv.tbAll = false; mkSet('[data-mk-tb]', 'data-mk-tb', mkv.tbMode); return renderPasar(); }
  if ((el = g('[data-mk-day]'))) { mkv.daySide = el.dataset.mkDay; mkSet('[data-mk-day]', 'data-mk-day', mkv.daySide); return renderPasar(); }
  if ((el = g('[data-mk-ph]'))) { mkv.phTab = el.dataset.mkPh; mkv.phAll = false; return renderPasar(); }
  if (g('[data-mk-phall]')) { mkv.phAll = !mkv.phAll; return renderPasar(); }
  if (g('[data-mk-tball]')) { mkv.tbAll = !mkv.tbAll; return renderPasar(); }
  if (g('[data-mk-bigall]')) { mkv.bigAll = !mkv.bigAll; return renderPasar(); }
  if ((el = g('[data-mk-big]'))) { mkv.bigSide = el.dataset.mkBig; mkv.bigAll = false; mkSet('[data-mk-big]', 'data-mk-big', mkv.bigSide); return renderPasar(); }
});
$('#mkBigMin').addEventListener('input', (e) => { const v = Number(e.target.value); if (v > 0) { mkv.bigMin = v * 1e6; renderPasar(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && mkv.dcode) closeMkDetail(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && activeTab() === 'pasar') mkWake(300); });
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.hotLast && activeTab() === 'pasar') mkLoadHot().then(renderPasar); });
renderMkAuto();

/* ---------- Tooltip penjelasan: teks di atribut data-tip, kotak melayang satu untuk semua (tidak terpotong tepi panel) ---------- */
const tipBox = document.createElement('div');
tipBox.id = 'tipBox'; tipBox.hidden = true; document.body.appendChild(tipBox);
const tipIcon = (text) => `<span class="tip" tabindex="0" data-tip="${esc(text)}">ⓘ</span>`;
function showTip(el) {
  tipBox.textContent = el.dataset.tip; tipBox.hidden = false;
  const r = el.getBoundingClientRect(), w = tipBox.offsetWidth, h = tipBox.offsetHeight;
  const x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
  let y = r.bottom + 6; if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 6);
  tipBox.style.left = `${x}px`; tipBox.style.top = `${y}px`;
}
const hideTip = () => { tipBox.hidden = true; };
// kartu di-render ulang berkala: kalau kursor masih di atas elemen bertooltip, tampilkan lagi; kalau tidak, sembunyikan
const refreshTip = () => { const el = document.querySelector('[data-tip]:hover'); if (el) showTip(el); else hideTip(); };
document.addEventListener('mouseover', (e) => { const el = e.target.closest?.('[data-tip]'); if (el) showTip(el); });
document.addEventListener('mouseout', (e) => { if (e.target.closest?.('[data-tip]')) hideTip(); });
document.addEventListener('focusin', (e) => { const el = e.target.closest?.('[data-tip]'); if (el) showTip(el); });
document.addEventListener('focusout', hideTip);
document.addEventListener('click', (e) => { const el = e.target.closest?.('.tip'); if (el) showTip(el); else if (!e.target.closest?.('[data-tip]')) hideTip(); });   // sentuh/klik
document.addEventListener('scroll', hideTip, true);

/* ---------- Running trade (tape live; parser di lib/runtrade.js, gabung/hitung di lib/tape.js) ---------- */
const rtv = { tape: null, busy: false, seq: 0, side: 'all', minLot: 0, expanded: false, cvdRange: 0, ratioRange: 0, updated: 0 };
const fpv = { fp: null, mode: 'delta', tf: 60, saved: 0, stick: true, sym: null, useEst: true, candles: null, candlesFor: null, est: null, estKey: '', bfFor: null, bf: null, hist: null };
const RT_SHOW = 100;                         // baris yang tampil sebelum "Lihat semua" (daftar bisa di-scroll)
const RT_BIG_LOT = 500, RT_BIG_RP = 100e6;   // baris tebal: lot besar atau nilai besar

const sgnCls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted');

const TIP = {
  cvd: 'CVD (Cumulative Volume Delta): selisih nilai HAKA − HAKI yang dijumlahkan terus dari menit ke menit, dihitung dari running trade papan reguler. Naik = pembelian agresif dominan, turun = penjualan agresif dominan. Makin jauh dari nol, makin kuat tekanan satu sisi. Geser kursor di grafik untuk melihat nilainya per menit. Batang di bawah grafik = net HAKA − HAKI tiap menit. Jeda siang tidak ikut sumbu waktu; bagian yang diarsir belum terbaca Stracker (lihat "terbaca sejak").',
  cvdToday: 'Seluruh transaksi yang terbaca hari ini.',
  cvd60: '60 menit bursa terakhir dari data terbaru (jeda siang tidak dihitung). Grafik mulai dari nol di awal jendela.',
  sesi: 'Net HAKA − HAKI (positif = beli lebih dominan) hanya di dalam sesi itu. Jumat: Sesi 1 berakhir 11.30 dan Sesi 2 mulai 14.00.',
  beli: 'Menit dengan net HAKA − HAKI positif terbesar, yaitu menit pembelian agresif paling kuat.',
  jual: 'Menit dengan net HAKA − HAKI negatif terbesar, yaitu menit penjualan agresif paling kuat.',
  ratio: 'HAKA (Hajar Kanan) = beli yang langsung menyambar antrean jual, HAKI (Hajar Kiri) = jual yang langsung menghantam antrean beli. Persentase = porsi dari total nilai transaksi. Net = HAKA − HAKI. Rasio = nilai HAKA ÷ nilai HAKI (di atas 1× berarti beli lebih dominan). Ini penyaring arah tekanan, bukan prediksi: HAKA besar bisa juga pancingan sebelum distribusi.',
  r30: '30 menit bursa terakhir dari data terbaru (jeda siang tidak dihitung).',
  gap: 'Feed hanya memuat 80 transaksi terbaru. Kalau saham sangat ramai (atau panel lama tidak terbuka) ada transaksi di antara dua pembacaan yang tidak terambil, sehingga total HAKA/HAKI dan CVD bisa kurang dari sebenarnya.',
};

function resetTape() { bbStopReplay(false); bbv.note = ''; fpv.bfFor = null; fpv.hist = null; bbv.bb = null; bbv.a = null; bbv.hits = []; $('#bbBox').hidden = true; rtv.seq++; rtv.busy = false; rtv.tape = null; rtv.expanded = false; fpv.fp = null; fpv.stick = true; fpv.candles = null; fpv.candlesFor = null; fpv.est = null; fpv.estKey = ''; fpv.bfFor = null; fpv.bf = null; }

async function loadTapeNow(symbol, { silent = false } = {}) {
  if (rtv.busy) return;
  rtv.busy = true;
  const my = rtv.seq;
  if (!silent && !rtv.tape) $('#rtMsg').innerHTML = `<div class="muted small"><span class="spin"></span>Memuat running trade ${esc(symbol)}…</div>`;
  try {
    if (!rtv.tape || rtv.tape.sym !== symbol) {                  // pulihkan total hari ini yang tersimpan (kalau ada)
      const saved = await loadTapeEntry(symbol).catch(() => null);
      if (my !== rtv.seq) return;
      rtv.tape = restoreTape(symbol, saved);
    }
    if (!fpv.fp || fpv.fp.sym !== symbol) {                      // footprint memakai running trade yang sama (tanpa request tambahan)
      const savedFp = await loadFpEntry(symbol).catch(() => null);
      if (my !== rtv.seq) return;
      fpv.fp = restoreFp(symbol, savedFp);
    }
    if (!bbv.bb || bbv.bb.sym !== symbol) {                      // Bubble Tape: pulihkan order tersimpan (kalau ada)
      const savedBb = await loadBubbleEntry(symbol).catch(() => null);
      if (my !== rtv.seq) return;
      bbv.bb = restoreBubble(symbol, savedBb);
    }
    if (!bbv.bb.trades.length) bbStatus(`Memuat transaksi ${symbol}…`);
    else if (!silent) renderBubble();                             // data tersimpan langsung digambar, tidak menunggu request
    const parsed = await fetchTape(symbol);
    if (my !== rtv.seq) return;                                  // saham sudah diganti selama request berjalan
    const added = mergeTape(rtv.tape, parsed);
    const fpAdded = mergeFootprint(fpv.fp, parsed);
    const bbAdded = mergeBubbles(bbv.bb, parsed);                // Bubble Tape memakai transaksi yang sama (tanpa request tambahan)
    bbv.note = '';
    if (fpv.hist && parsed.day === fpv.hist.day) for (const r of parsed.rows) fpv.hist.rows.set(r.tn, r);   // transaksi live ikut saat riwayat dibangun ulang
    if (fpv.bfFor !== symbol && parsed.rows.length) { fpv.bfFor = symbol; backfill(symbol, parsed, my); }  // latar belakang: Live tetap jalan
    if (bbAdded && Date.now() - bbv.saved > 5000) { bbv.saved = Date.now(); saveBubbleEntry(bbv.bb).catch(() => {}); }
    if (fpAdded && Date.now() - fpv.saved > 5000) { fpv.saved = Date.now(); saveFpEntry(fpv.fp).catch(() => {}); }
    loadFpCandles(symbol, my);                                   // candle 1 menit untuk estimasi bagian yang belum terbaca (sekali per saham)
    rtv.updated = Date.now();
    if (added) saveTapeEntry(rtv.tape).catch(() => {});
    $('#rtMsg').innerHTML = rtv.tape.rows.length ? '' :
      `<div class="info">Belum ada transaksi. Biasanya karena market tutup/belum buka, atau saham tidak aktif. Running trade fitur berbayar di Stockbit; kalau akunmu tidak punya aksesnya, request akan ditolak.</div>`;
    renderTape();
    liveNote(true);
  } catch (e) {
    if (my !== rtv.seq) return;
    $('#rtMsg').innerHTML = `<div class="err">${esc(e.message)}</div>`;
    if (!bbv.bb?.trades.length) bbStatus(`Gagal memuat transaksi: ${e.message}`);
    liveNote(false, e);
    if (e instanceof TokenError) refreshToken();
  } finally { if (my === rtv.seq) rtv.busy = false; }
}

// Riwayat sejak pagi: mundur 80 transaksi per halaman di latar belakang, lalu tape/footprint/bubble dibangun ulang bertahap.
async function backfill(symbol, base, my) {
  const hist = { day: base.day, rows: new Map(base.rows.map((r) => [r.tn, r])) };
  const minOf = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  let oldest = base.rows[base.rows.length - 1].time, drawn = Date.now();
  fpv.hist = hist; fpv.bf = { n: hist.rows.size, from: oldest.slice(0, 5), busy: true };
  const rebuild = () => {
    const om = minOf(oldest);
    if (fpv.fp.firstMin != null && om > fpv.fp.firstMin) return;   // data tersimpan masih menjangkau lebih awal: jangan ditimpa
    const rows = [...hist.rows.values()].sort((a, b) => b.tn - a.tn), all = { day: hist.day, rows, raw: rows.length };
    fpv.fp = newFp(symbol); rtv.tape = newTape(symbol); bbv.bb = newBubble(symbol);
    mergeTape(rtv.tape, all); mergeFootprint(fpv.fp, all); mergeBubbles(bbv.bb, all);
    for (const r of rtv.tape.rows) r.fresh = false;
    saveTapeEntry(rtv.tape).catch(() => {}); saveFpEntry(fpv.fp).catch(() => {}); saveBubbleEntry(bbv.bb).catch(() => {});
    renderTape();
  };
  try {
    const back = await fetchTapeBack(symbol, base, {
      shouldStop: () => my !== rtv.seq,
      onPage: (n, tm, older) => {
        if (my !== rtv.seq) return;
        for (const r of older) hist.rows.set(r.tn, r);
        oldest = tm; fpv.bf = { n: hist.rows.size, from: tm.slice(0, 5), busy: true };
        $('#fpMsg').innerHTML = `<div class="muted small"><span class="spin"></span>Memuat riwayat transaksi ${esc(symbol)}… ${nfId(hist.rows.size)} transaksi (sampai ${esc(tm.slice(0, 5))}, target 09:00)</div>`;
        if (Date.now() - drawn > 5000) { drawn = Date.now(); rebuild(); }
      },
    });
    if (my !== rtv.seq) return;
    fpv.bf = back ? { n: hist.rows.size, from: oldest.slice(0, 5), stop: back.stop, pages: back.pages } : { n: hist.rows.size, from: oldest.slice(0, 5), denied: true };
    rebuild();
  } catch (e) {
    if (my !== rtv.seq) return;
    fpv.bf = { n: hist.rows.size, from: oldest.slice(0, 5), stop: e.message, pages: 0 };
    rebuild();
    if (e instanceof TokenError) { fpv.bfFor = null; refreshToken(); }    // dicoba lagi setelah token baru
  }
  fpv.hist = null; $('#fpMsg').innerHTML = ''; renderTape();
}

let cvdW = 0;                    // lebar host grafik saat terakhir digambar (untuk render ulang saat ukuran berubah)
let cvdW_geom = { W: 340 };      // geometri grafik terakhir (konversi posisi kursor -> unit SVG)

function renderCvd(t) {
  const list = windowMins(t, rtv.cvdRange), full = lastMin(t);
  if (!list.length) { $('#rtCvd').innerHTML = ''; return; }
  const net = list.reduce((s, x) => s + x.net, 0);
  const ses = sessionStats(list, t.day, full);
  const ex = extremes(list);
  const sesCell = (q, i) => {
    const lbl = q.started || q.has ? `Sesi ${i + 1} · ${rtHm(q.s)}–${rtHm(q.end)}` : `Sesi ${i + 1} · belum mulai`;
    return `<div><span class="l tip" data-tip="${esc(TIP.sesi)}">${lbl}</span><b class="${q.has ? sgnCls(q.net) : 'muted'}">${q.has ? rpSigned(q.net) : '—'}</b></div>`;
  };
  const exCell = (x, label, tip) => `<div><span class="l tip" data-tip="${esc(tip)}">${label}${x ? ` · menit ${rtHm(x.m)}` : ''}</span><b class="${x ? sgnCls(x.net) : 'muted'}">${x ? rpSigned(x.net) : '—'}</b></div>`;
  const host = $('#rtCvd');
  const ch = cvdChart(list, { day: t.day, range: rtv.cvdRange, width: (host.clientWidth || 406) - 34 });
  rtv.cvdPts = ch.pts; cvdW_geom = ch.geom; cvdW = host.clientWidth;
  rtv.cvdNet = rpSigned(net);
  host.innerHTML = `
    <div class="card rtcard">
      <div class="rt-h">
        <div class="rt-t"><span>CVD${tipIcon(TIP.cvd)}</span><span class="big ${sgnCls(net)}" id="cvdNet">${rtv.cvdNet}</span></div>
        <div class="chips" id="cvdRange">
          <button type="button" class="chip${rtv.cvdRange === 0 ? ' active' : ''}" data-cvd="0" data-tip="${esc(TIP.cvdToday)}">Hari ini</button>
          <button type="button" class="chip${rtv.cvdRange === 60 ? ' active' : ''}" data-cvd="60" data-tip="${esc(TIP.cvd60)}">60 mnt</button>
        </div>
      </div>
      <div class="rt-b">
        ${ch.svg}
        <div class="rt-stats">
          ${sesCell(ses[0], 0)}${sesCell(ses[1], 1)}
          ${exCell(ex.best, 'Beli terkuat', TIP.beli)}${exCell(ex.worst, 'Jual terkuat', TIP.jual)}
        </div>
      </div>
    </div>`;
}

function renderRatio(t) {
  const list = windowMins(t, rtv.ratioRange);
  const s = ratioStats(list);
  if (s.share === null) { $('#rtRatio').innerHTML = ''; return; }
  const chip = (n, label, tip) => `<button type="button" class="chip${rtv.ratioRange === n ? ' active' : ''}" data-ratio="${n}"${tip ? ` data-tip="${esc(tip)}"` : ''}>${label}</button>`;
  $('#rtRatio').innerHTML = `
    <div class="card rtcard">
      <div class="rt-h">
        <div class="rt-t"><span>HAKA vs HAKI${tipIcon(TIP.ratio)}</span></div>
        <div class="chips" id="ratioRange">${chip(0, 'Hari ini', TIP.cvdToday)}${chip(60, '60 mnt', TIP.cvd60)}${chip(30, '30 mnt', TIP.r30)}</div>
      </div>
      <div class="rt-b rt-ratio-b">
        <div class="rt-r-main">
          <div class="rt-pct"><span class="pos">HAKA ${idDec(s.share, 1)}%</span><span class="neg">${idDec(100 - s.share, 1)}% HAKI</span></div>
          <div class="ratio"><div class="rb" style="width:${s.share}%"></div><div class="ro" style="width:${100 - s.share}%"></div></div>
          <div class="rt-amt"><span>${rpId(s.buyVal)}</span><span>${rpId(s.sellVal)}</span></div>
        </div>
        <div class="rt-stats">
          <div><span class="l tip" data-tip="Nilai HAKA − HAKI pada jendela ini.">Net</span><b class="${sgnCls(s.net)}">${rpSigned(s.net)}</b></div>
          <div><span class="l tip" data-tip="Nilai HAKA ÷ nilai HAKI. Di atas 1× = beli lebih dominan.">Rasio HAKA ÷ HAKI</span><b class="${s.ratio === null ? 'muted' : s.ratio >= 1 ? 'pos' : 'neg'}">${s.ratio === null ? '—' : `${idDec(s.ratio, 2)}×`}</b></div>
          <div><span class="l">Lot HAKA</span><b>${fmt(s.buyLot)}</b></div>
          <div><span class="l">Lot HAKI</span><b>${fmt(s.sellLot)}</b></div>
        </div>
      </div>
    </div>`;
}

// Data datang per paket; tampilkan satu per satu (tertua dulu) supaya mengalir. Tertinggal > 60 baris -> langsung dikejar.
const aliran = {};
function alirkan(key, els, rows) {
  if (!rows.length) return;
  const a = (aliran[key] ||= { tn: rows[0].tn, list: [], timer: null });
  if (rows[0].tn < a.tn - 100000) a.tn = rows[0].tn;                     // hari baru: nomor transaksi mulai lagi
  a.list = [...els].map((el, i) => [rows[i].tn, el]);
  const gambar = () => a.list.forEach(([tn, el]) => { el.style.display = tn > a.tn ? 'none' : ''; });
  const langkah = () => {
    const antre = a.list.filter(([tn]) => tn > a.tn);
    if (!antre.length) { a.timer = null; return; }
    a.tn = antre.length > 60 ? antre[60][0] : antre[antre.length - 1][0];
    gambar();
    a.timer = setTimeout(langkah, Math.max(20, Math.min(120, 600 / antre.length)));
  };
  gambar();
  if (!a.timer) langkah();
}

function renderTapeTable(t) {
  $('#rtTape').hidden = !t.rows.length;
  if (!t.rows.length) { $('#rtView').innerHTML = ''; return; }
  const keep = $('#rtView .rt-scroll')?.scrollTop || 0;          // posisi gulir dipertahankan saat Auto me-refresh
  const rows = filterTape(t.rows, { minLot: rtv.minLot, side: rtv.side });
  const shown = rtv.expanded ? rows : rows.slice(0, RT_SHOW);
  const body = shown.map((r) => {
    const big = r.lot >= RT_BIG_LOT || r.value >= RT_BIG_RP;
    const cls = `${r.side || ''}${big ? ' big' : ''}${r.fresh ? ' fresh' : ''}`.trim();
    const sd = r.side === 'buy' ? 'HAKA' : r.side === 'sell' ? 'HAKI' : '-';
    return `<tr class="${cls}"><td>${esc(r.time)}</td><td class="r px">${fmt(r.price)}${r.board !== 'RG' ? `<span class="tag">${esc(r.board)}</span>` : ''}</td><td class="r">${fmt(r.lot)}</td><td class="r">${rpId(r.value)}</td><td class="r sd">${sd}</td></tr>`;
  }).join('');
  $('#rtView').innerHTML = shown.length
    ? `<div class="rt-scroll"><table class="rt"><colgroup><col style="width:22%"><col style="width:20%"><col style="width:17%"><col style="width:25%"><col style="width:16%"></colgroup><thead><tr><th>Waktu</th><th class="r">Harga</th><th class="r">Lot</th><th class="r">Nilai</th><th class="r">Sisi</th></tr></thead><tbody>${body}</tbody></table></div>
       ${rows.length > RT_SHOW ? `<button type="button" class="ghost wide-btn rt-more" data-rt-toggle>${rtv.expanded ? 'Ringkas' : `Lihat semua (${rows.length})`}</button>` : ''}`
    : `<div class="muted small rt-empty">Tidak ada transaksi yang cocok dengan filter.</div>`;
  const sc = $('#rtView .rt-scroll'); if (sc) sc.scrollTop = keep;
  alirkan(`rt:${t.sym}`, document.querySelectorAll('#rtView table.rt tbody tr'), shown);
}

// Widget Android: saham terakhir dibuka + 3 saham paling naik dari pemindai Hot
let widgetQuote = { at: 0, sym: '' };
async function pushWidget(t) {
  const N = window.StrackerNative, rows = t.rows.slice(), last = rows[0];
  if (!N?.setWidget || !last) return;
  let haka = 0, haki = 0;
  for (const r of rows) { if (r.side === 'buy') haka += r.value; else if (r.side === 'sell') haki += r.value; }
  if (!(haka + haki)) return;
  if (widgetQuote.sym !== t.sym || Date.now() - widgetQuote.at > 60000) {
    widgetQuote = { at: Date.now(), sym: t.sym, pct: null };
    try { widgetQuote.pct = (await fetchQuote(t.sym)).pct; } catch { /* tampil tanpa persen */ }
  }
  const step = Math.max(1, Math.floor(rows.length / 60));
  N.setWidget(JSON.stringify({ sym: t.sym, price: last.price.toLocaleString('id-ID'), chg: widgetQuote.pct ?? null,
    pct: Math.round(haka / (haka + haki) * 100), haka: fmtRp(haka), haki: fmtRp(haki), net: signRp(haka - haki), up: haka >= haki,
    line: rows.filter((_, i) => i % step === 0).map((r) => r.price).reverse(), at: last.time.slice(0, 5) }));
}
// Token + watchlist untuk penyegaran widget di latar belakang
async function pushWidgetAuth() {
  if (!window.StrackerNative?.setWidget) return;
  const { getTokenInfo } = await import('./lib/stockbit.js');
  const info = await getTokenInfo();
  window.StrackerNative.setWidget(JSON.stringify({ token: info.status === 'ok' ? info.token : '' }));
}
setTimeout(pushWidgetAuth, 3000);
setInterval(pushWidgetAuth, 300000);
function pushWidgetMovers(last) {
  const top = (last?.items || []).filter((q) => q.pct > 0).sort((a, b) => b.pct - a.pct).slice(0, 3);
  const low = (last?.items || []).filter((q) => q.pct < 0).sort((a, b) => a.pct - b.pct).slice(0, 3);
  const slim = (list) => list.map((q) => ({ sym: q.symbol, price: q.price.toLocaleString('id-ID'), pct: q.pct }));
  if (top.length) window.StrackerNative?.setWidget?.(JSON.stringify({ movers: slim(top), losers: slim(low) }));
}
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.hotLast) pushWidgetMovers(c.hotLast.newValue); });
window.strackerOpen = (sym) => openSymbol(sym);   // dipanggil dari notifikasi / widget

function renderTape() {
  const t = rtv.tape;
  if (!t) return;
  pushWidget(t);
  renderCvd(t); renderRatio(t); renderTapeTable(t); renderFp();
  if (!bbv.replay) renderBubble();                               // saat Putar ulang, gambar diatur loop pemutarnya
  $('#rtStat').innerHTML = t.rows.length
    ? `Update ${new Date(rtv.updated || Date.now()).toLocaleTimeString('id-ID')}${t.since ? ` · terbaca sejak ${esc(t.since)}` : ''}${t.gaps ? ` · <span class="rt-gap">⚠ ${t.gaps}× terlewat</span>${tipIcon(TIP.gap)}` : ''}`
    : '';
  refreshTip();
}

$('#rtView').addEventListener('click', (e) => {
  if (!e.target.closest('[data-rt-toggle]')) return;
  rtv.expanded = !rtv.expanded; if (rtv.tape) renderTapeTable(rtv.tape);
});
$('#rtSide').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rt-side]'); if (!b) return;
  rtv.side = b.dataset.rtSide;
  $('#rtSide').querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x === b));
  if (rtv.tape) renderTapeTable(rtv.tape);
});
$('#rtLot').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rt-lot]'); if (!b) return;
  rtv.minLot = Number(b.dataset.rtLot) || 0;
  $('#rtLot').querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x === b));
  if (rtv.tape) renderTapeTable(rtv.tape);
});
$('#rtCvd').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cvd]'); if (!b || !rtv.tape) return;
  rtv.cvdRange = Number(b.dataset.cvd) || 0; renderCvd(rtv.tape); refreshTip();
});
$('#rtRatio').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ratio]'); if (!b || !rtv.tape) return;
  rtv.ratioRange = Number(b.dataset.ratio) || 0; renderRatio(rtv.tape); refreshTip();
});
// geser kursor di grafik CVD -> nilai kumulatif di menit terdekat menggantikan angka di judul sementara
$('#rtCvd').addEventListener('pointermove', (e) => {
  const svg = e.target.closest('svg.cvd'); if (!svg || !rtv.cvdPts?.length) return;
  const r = svg.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * cvdW_geom.W;
  let best = rtv.cvdPts[0];
  for (const p of rtv.cvdPts) if (Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
  const ln = svg.querySelector('#cvdX'), dot = svg.querySelector('#cvdDot');
  ln.setAttribute('x1', best.x); ln.setAttribute('x2', best.x); ln.removeAttribute('hidden');
  dot.setAttribute('cx', best.x); dot.setAttribute('cy', best.y); dot.removeAttribute('hidden');
  const n = $('#cvdNet'); if (n) { n.textContent = `${rtHm(Math.max(best.m, 0))} · ${rpSigned(best.cum)}${best.net ? ` (menit ini ${rpSigned(best.net)})` : ''}`; n.className = `big ${sgnCls(best.cum)}`; }
});
$('#rtCvd').addEventListener('pointerout', (e) => {
  if (e.relatedTarget?.closest?.('svg.cvd')) return;
  const svg = $('#rtCvd svg.cvd'); if (!svg) return;
  svg.querySelector('#cvdX')?.setAttribute('hidden', ''); svg.querySelector('#cvdDot')?.setAttribute('hidden', '');
  const n = $('#cvdNet'); if (n && rtv.tape) { const list = windowMins(rtv.tape, rtv.cvdRange); const net = list.reduce((s, x) => s + x.net, 0); n.textContent = rpSigned(net); n.className = `big ${sgnCls(net)}`; }
});
$('#rtAuto').addEventListener('click', toggleLive);

// lebar kartu berubah (jendela diubah, tab Analisis baru terlihat) -> gambar ulang grafik agar pas 1:1
let cvdRaf = 0;
new ResizeObserver(() => {
  cancelAnimationFrame(cvdRaf);
  cvdRaf = requestAnimationFrame(() => {
    const w = $('#rtCvd').clientWidth;
    if (rtv.tape && w && Math.abs(w - cvdW) > 6) { renderCvd(rtv.tape); refreshTip(); }
  });
}).observe($('#rtCvd'));


/* ---------- Footprint (lot beli/jual per level harga per kolom waktu; hitungan di lib/footprint.js) ---------- */
const FP_TIP = {
  main: 'Footprint = rincian transaksi per LEVEL HARGA di setiap kolom waktu. Hijau = HAKA (beli agresif), merah = HAKI (jual agresif). Mode Lot: lot jual × lot beli di tiap harga. Delta: beli − jual. Volume: total lot. Kotak kuning = harga dengan volume terbesar di kolom itu (POC), area yang paling banyak ditransaksikan. Garis tipis di kiri kolom = pergerakan harga (high–low dan open–close). Lencana di kolom harga = harga transaksi terakhir. Memakai running trade yang sama dengan panel di atas (tanpa request tambahan) dan ikut tombol Auto.',
  est: 'Sebagian angka kolom ini ESTIMASI, bukan transaksi asli: menit sebelum Stracker mulai membaca diisi dari candle 1 menit (lot dibagi rata di rentang low–high, sisi beli/jual mengikuti arah candle). Sel pudar = sebagian besar estimasi. Matikan lewat tombol ≈ Estimasi untuk melihat data asli saja.',
  partial: 'Kolom ini belum utuh: Stracker baru mulai membaca di tengah kolom (panel baru dibuka, atau transaksi terlewat). Feed hanya memuat 80 transaksi terbaru, jadi angka sebelum itu tidak ada.',
  poc: 'POC (Point of Control) = level harga dengan total lot terbesar dari seluruh kolom hari ini: area paling banyak ditransaksikan. Harga sering kembali menguji area ini.',
  va: 'Value Area = rentang harga yang memuat sekitar 70% volume, dihitung melebar dari POC. Harga di dalam area dianggap wajar; di luar area berarti sedang menjauh dari konsensus.',
};

/* ---------- Bubble Tape (lib/bubble.js): gelembung order agresif + CVD; data dari running trade yang sama ---------- */
const rpC = (v) => rpId(v).replace('Rp ', 'Rp');
const BB_REPLAY_MS = 16000;                  // lama Putar ulang sesi dari awal sampai data terbaru

function renderBbHead() {
  const b = bbv.bb, a = bbv.a;
  if (!b || !a || !b.trades.length) { $('#bbHead').innerHTML = ''; return; }
  const ph = BB_PHASES[a.phase];
  const win = bbv.range ? `${bbv.range} menit terakhir` : 'hari ini';
  const dirTxt = a.dirBuy ? 'beli' : 'jual';
  $('#bbHead').innerHTML = `
    <div class="bb-badges">
      <span class="bb-badge ${ph.cls}" data-tip="${esc(`${ph.tip} Dinilai dari jendela ${win}. Heuristik buatan Stracker, bukan sinyal beli/jual.`)}">${ph.label}</span>
      <span class="bb-badge" data-tip="${esc(`Skor 0-100 untuk jendela ${win}: kekuatan arus HAKA vs HAKI (40) + kekonsistenan menit searah (30) + dominasi order besar searah (30). Nol bila fase TENANG. Penyaring, bukan rekomendasi.`)}">Skor ${a.score}</span>
      ${a.mins ? `<span class="bb-badge warn" data-tip="${esc(`Jumlah menit ber-net ${dirTxt} (HAKA − HAKI ${a.dirBuy ? 'positif' : 'negatif'}) dari ${a.mins} menit yang ada transaksi di jendela ${win}.`)}">Net ${dirTxt} ${a.dirBuy ? a.up : a.down}/${a.mins} menit</span>` : ''}
    </div>`;
}

const BB_EMPTY = 'Belum ada transaksi HAKA/HAKI papan reguler yang terbaca. Bisa karena bursa tutup, saham tidak aktif, atau feed Running Trade kosong.';
// Panel tetap terlihat walau belum ada data, dengan alasannya.
function bbStatus(msg) {
  bbv.note = msg;                                                // dipakai lagi saat digambar ulang (mis. ukuran berubah)
  $('#bbBox').hidden = false;
  bbv.hits = []; bbv.a = null;
  ['#bbHead', '#bbLegend', '#bbIns', '#bbNote'].forEach((id) => { $(id).innerHTML = ''; });
  $('#bbChart').innerHTML = `<div class="muted small rt-empty">${esc(msg)}</div>`;
}

function renderBubble() {
  const b = bbv.bb, t = rtv.tape, box = $('#bbBox');
  if (!b || !t) { box.hidden = true; return; }
  if (!b.trades.length) { bbStatus(bbv.note || BB_EMPTY); return; }
  box.hidden = false;
  const range = bbv.range, rp = bbv.replay, cut = rp ? rp.cut : null;
  const from = windowSec(b, range);
  const all = buildOrders(b, { fromSec: from });
  const list = windowMins(t, range);
  const lv = bbLevels(b, from);
  const a = bbAnalyze(list, all);
  bbv.a = a;
  const lastMin = Math.floor(b.lastSecAll / 60);
  const host = $('#bbChart'), width = host.clientWidth || 720;
  const ch = bubbleChart(all, { day: b.day, range, width, cut, lv, last: b.lastPrice, lastMin, minValue: bbv.big ? BB_CFG.big : 0, line: bbv.line, breathe: bbv.breathe });
  bbv.hits = ch.hits; bbv.geom = ch.geom; bbv.w = host.clientWidth;

  renderBbHead();
  host.innerHTML = ch.svg || `<div class="muted small rt-empty">Belum ada order${bbv.big ? ` ≥ ${rpC(BB_CFG.big)}` : ''} di jendela ini.</div>`;
  const lg = (cls, txt) => `<span><i class="bb-sw ${cls}"></i>${txt}</span>`;
  $('#bbLegend').innerHTML = `${lg('haka', 'HAKA (isi)')}${lg('haki', 'HAKI (garis)')}${bbv.line ? lg('px', 'Harga') : ''}`
    + `${lv.vb ? lg('vb', `VWAP HAKA ${pxId(lv.vb)}`) : ''}${lv.vs ? lg('vs', `VWAP HAKI ${pxId(lv.vs)}`) : ''}${lv.poc ? lg('poc', `POC ${pxId(lv.poc)}`) : ''}`;
  $('#bbIns').innerHTML = rp ? '' : bbInsights(a, lv, all, list).map((x) => `<li class="${x.tone}">${esc(x.text)}</li>`).join('');

  const notes = [];
  if (ch.shown != null && ch.shown < ch.total) notes.push(`Menampilkan ${fmt(ch.shown)} order terbesar dari ${fmt(ch.total)}`);
  if (b.min > 0) notes.push(`transaksi di bawah ${rpC(b.min)} tidak disimpan (batas memori; total, VWAP, dan POC hari ini tetap dihitung dari semua transaksi)`);
  if (t.since) notes.push(`terbaca sejak ${esc(t.since)}`);
  if (b.gaps) notes.push(`<span class="rt-gap">⚠ ${b.gaps}× terlewat</span>${tipIcon(TIP.gap)}`);
  if (fpv.bf) notes.push(fpv.bf.busy ? `<span class="spin"></span>memuat riwayat: ${fmt(fpv.bf.n)} transaksi, sudah sampai ${esc(fpv.bf.from)} (target 09:00)`
    : fpv.bf.denied ? 'riwayat lebih lama tidak bisa diambil (hanya transaksi terbaru)'
    : `riwayat ${fmt(fpv.bf.n)} transaksi sejak ${esc(fpv.bf.from)}${fpv.bf.from > '09:01' ? ` <span class="rt-gap">⚠ belum sampai 09:00 (berhenti: ${esc(fpv.bf.stop)})</span>` : ''}`);
  notes.push('mengikuti refresh Running Trade');
  $('#bbNote').innerHTML = notes.join(' · ');
  if (!rp) refreshTip();
}

function bbStopReplay(render) {
  cancelAnimationFrame(bbv.raf); bbv.replay = null;
  const btn = $('#bbPlay'); if (btn) { btn.textContent = '▶ Putar ulang sesi'; btn.classList.remove('active'); }
  if (render && bbv.bb) renderBubble();
}
function bbStartReplay() {
  const b = bbv.bb; if (!b || !b.trades.length) return;
  const ax = tradingAxis(b.day), last = Math.floor(b.lastSecAll / 60);
  const first = bbv.range ? windowSec(b, bbv.range) / 60 : ax.segs[0].s;
  bbv.replay = { t0: performance.now(), i0: ax.idx(first), i1: ax.idx(last) + 1, cut: first * 60, drawn: 0 };
  const btn = $('#bbPlay'); btn.textContent = '■ Berhenti'; btn.classList.add('active');
  const step = (now) => {
    const rp = bbv.replay; if (!rp) return;
    const p = Math.min(1, (now - rp.t0) / BB_REPLAY_MS);
    const idx = rp.i0 + p * (rp.i1 - rp.i0), fl = Math.floor(idx);
    rp.cut = (ax.at(fl) + (idx - fl)) * 60;                      // detik dalam hari; sumbu bursa (jeda siang dilewati)
    if (now - rp.drawn > 40 || p >= 1) { rp.drawn = now; renderBubble(); }
    if (p >= 1) { bbStopReplay(true); return; }
    bbv.raf = requestAnimationFrame(step);
  };
  bbv.raf = requestAnimationFrame(step);
}

$('#bbRange').addEventListener('click', (e) => {
  const x = e.target.closest('[data-bb-range]'); if (!x) return;
  bbStopReplay(false);
  bbv.range = Number(x.dataset.bbRange) || 0;
  $('#bbRange').querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === x));
  renderBubble();
});
$('#bbLine').addEventListener('click', (e) => { bbv.line = !bbv.line; e.currentTarget.classList.toggle('active', bbv.line); renderBubble(); });
$('#bbBreathe').classList.toggle('active', bbv.breathe);
$('#bbBreathe').addEventListener('click', (e) => { bbv.breathe = !bbv.breathe; e.currentTarget.classList.toggle('active', bbv.breathe); renderBubble(); });
$('#bbBig').addEventListener('click', (e) => { bbv.big = !bbv.big; e.currentTarget.classList.toggle('active', bbv.big); renderBubble(); });
$('#bbPlay').addEventListener('click', () => (bbv.replay ? bbStopReplay(true) : bbStartReplay()));

// arahkan kursor ke gelembung -> rincian order
$('#bbChart').addEventListener('pointermove', (e) => {
  const tip = $('#bbTip'), svg = e.target.closest('svg.bbsvg');
  if (!svg || !bbv.hits.length) { tip.hidden = true; return; }
  const r = svg.getBoundingClientRect(), k = bbv.geom.W / r.width;
  const x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
  let best = null, bd = 1e9;
  for (const h of bbv.hits) {                                    // gelembung terkecil yang tercakup menang (yang kecil tertutup yang besar)
    const d = Math.hypot(h.x - x, h.y - y);
    if (d <= h.r + 3 && (best === null || h.r < best.r - 0.01 || (Math.abs(h.r - best.r) <= 0.01 && d < bd))) { best = h; bd = d; }
  }
  if (!best) { tip.hidden = true; return; }
  tip.innerHTML = `<b class="${best.side ? 'buy' : 'sell'}">${best.side ? 'HAKA' : 'HAKI'}</b> <span class="m">${hmsOf(best.sec)}</span><br>Harga <b>${pxId(best.price)}</b><br>${fmt(best.lot)} lot · <b>${rpC(best.value)}</b>${best.n > 1 ? `<br><span class="m">${best.n} transaksi digabung</span>` : ''}`;
  tip.hidden = false;
  const w = tip.parentElement.getBoundingClientRect(), tw = tip.offsetWidth || 160;
  let left = e.clientX - w.left + 14; if (left + tw > w.width) left = e.clientX - w.left - tw - 14;
  tip.style.left = `${Math.max(0, left)}px`; tip.style.top = `${Math.max(0, e.clientY - w.top - 12)}px`;
});
$('#bbChart').addEventListener('pointerleave', () => { $('#bbTip').hidden = true; });

new ResizeObserver(() => {
  cancelAnimationFrame(bbv.rz);
  bbv.rz = requestAnimationFrame(() => { const w = $('#bbChart').clientWidth; if (bbv.bb && !bbv.replay && w && Math.abs(w - bbv.w) > 6) renderBubble(); });
}).observe($('#bbChart'));

// Candle 1 menit hari ini untuk estimasi footprint di menit sebelum Stracker mulai membaca. Sekali per saham; kegagalan diabaikan.
async function loadFpCandles(sym, seq) {
  if (fpv.candlesFor === sym) return;
  fpv.candlesFor = sym;
  try {
    const c = await fetchIntraday(sym);
    if (seq !== rtv.seq || fpv.candlesFor !== sym) return;
    fpv.candles = c; fpv.estKey = '';
    renderFp(); renderBbHead();
  } catch (e) { if (seq === rtv.seq) fpv.candles = []; }
}
const fpPct = (v) => (v == null ? '—' : `${idDec(v, 1)}%`);

function renderFp() {
  const fp = fpv.fp;
  if (!fp) return;
  const grid = $('#fpGrid'), sum = $('#fpSum'), msg = $('#fpMsg');
  if (fpv.useEst && fpv.candles?.length && fp.firstMin != null) {   // estimasi dihitung ulang hanya bila batas data asli berubah
    const key = `${fp.day}|${fp.firstMin}|${fpv.candles.length}`;
    if (fpv.estKey !== key) { fpv.est = buildEstimate(fpv.candles, fp.day, fp.firstMin); fpv.estKey = key; }
  }
  const est = fpv.useEst && fpv.est?.vol ? fpv.est : null;
  const cols = buildColumns(fp, fpv.tf, est);
  if (!cols.length) {
    grid.innerHTML = ''; sum.innerHTML = ''; $('#fpStat').innerHTML = '';
    msg.innerHTML = `<div class="info">Belum ada transaksi papan reguler yang terbaca. Footprint terisi dari running trade; biasanya kosong karena market tutup/belum buka. Terisi otomatis saat bursa buka.</div>`;
    return;
  }
  msg.innerHTML = '';
  const ladder = priceLadder(cols), { rows, step } = ladder;
  const g = gridFor(cols, ladder), S = summarize(cols, ladder);
  const RH = 24, HH = 30;
  const rowOf = (p) => { const i = rows.findIndex((r) => p >= r && p < r + step); return i < 0 ? 0 : i; };
  const lastRow = fp.lastPrice != null ? rowOf(fp.lastPrice) : -1;
  const lastCls = fp.lastSide === 'sell' ? 'neg' : 'pos';
  const lotMode = fpv.mode === 'lot';

  const priceCol = `<div class="fp-px"><div class="fp-h">Harga</div>${rows.map((r, i) => `<div class="fp-p${i === lastRow ? ` cur ${lastCls}` : ''}">${nfId(r)}</div>`).join('')}<div class="fp-f">Σ Δ</div></div>`;

  const colHtml = cols.map((c, ci) => {
    const cs = g.cells[ci], mx = g.max[ci];
    const cells = cs.map((x, ri) => {
      let txt, bars = '', cls = '';
      if (fpv.mode === 'delta') {
        txt = x.v ? fmtDelta(x.d) : '';
        if (x.v) bars = `<i class="${x.d >= 0 ? 'bp' : 'bn'}" style="width:${Math.max(2, (Math.abs(x.d) / mx.d) * 100).toFixed(1)}%"></i>`;
        cls = x.d > 0 ? 'pos' : x.d < 0 ? 'neg' : 'muted';
      } else if (fpv.mode === 'vol') {
        txt = x.v ? fmtLot(x.v) : '';
        if (x.v) bars = `<i class="bv" style="width:${Math.max(2, (x.v / mx.v) * 100).toFixed(1)}%"></i>`;
        cls = x.d > 0 ? 'pos' : x.d < 0 ? 'neg' : '';
      } else {
        txt = x.v ? `${fmtLot(x.s)} × ${fmtLot(x.b)}` : '';
        if (x.v) bars = `<i class="bn l" style="width:${Math.max(1, (x.s / mx.v) * 50).toFixed(1)}%"></i><i class="bp r" style="width:${Math.max(1, (x.b / mx.v) * 50).toFixed(1)}%"></i>`;
        cls = x.d > 0 ? 'pos' : x.d < 0 ? 'neg' : '';
      }
      return `<div class="fp-c${ri === g.poc[ci] ? ' poc' : ''}${lotMode ? ' lot' : ''}${x.e && x.e * 2 > x.v ? ' est' : ''}" data-tip="${esc(`${c.label} · ${nfId(rows[ri])}: beli ${fmtLot(x.b)} · jual ${fmtLot(x.s)} · Δ ${fmtDelta(x.d)}${x.e ? ` · ≈ ${fmtLot(x.e)} lot estimasi dari candle` : ''}`)}">${bars}<span class="${cls}">${txt}</span></div>`;
    }).join('');
    // garis harga di kiri kolom: wick = low..high, badan = open..close
    let wick = '';
    const ps = Object.keys(c.lv).map(Number);
    if (ps.length) {
      const hi = rowOf(Math.max(...ps)), lo = rowOf(Math.min(...ps));
      const top = hi * RH + RH / 2, h = Math.max(2, (lo - hi) * RH);
      const up = (c.c ?? 0) >= (c.o ?? 0), cc = up ? 'pos' : 'neg';
      const ob = rowOf(c.o ?? ps[0]), cb = rowOf(c.c ?? ps[0]);
      const bt = Math.min(ob, cb) * RH + RH / 2, bh = Math.max(3, Math.abs(ob - cb) * RH);
      wick = `<div class="fp-wk ${cc}" style="top:${top}px;height:${h}px"></div><div class="fp-bd ${cc}" style="top:${bt}px;height:${bh}px"></div>`;
    }
    const dcls = c.delta > 0 ? 'pos' : c.delta < 0 ? 'neg' : 'muted';
    const isLast = ci === cols.length - 1;
    return `<div class="fp-col${lotMode ? ' lot' : ''}"><div class="fp-h${isLast ? ' now' : ''}">${c.label}${c.partial ? `<span class="tip" tabindex="0" data-tip="${esc(FP_TIP.partial)}">◐</span>` : ''}${c.estVol ? `<span class="tip" tabindex="0" data-tip="${esc(FP_TIP.est)}">≈</span>` : ''}</div><div class="fp-rows">${cells}${wick}</div><div class="fp-f ${dcls}">${fmtDelta(c.delta)}</div></div>`;
  }).join('');

  const keep = grid.scrollLeft, keepTop = grid.scrollTop;
  grid.innerHTML = `<div class="fp-tbl">${priceCol}${colHtml}</div>`;
  grid.scrollTop = keepTop;
  grid.scrollLeft = fpv.stick ? grid.scrollWidth : keep;

  // ringkasan: kekuatan buyer vs seller + area paling ramai
  const last = cols[cols.length - 1], px = fp.lastPrice;
  const bp = S.buyPct, verdict = bp == null ? '' : bp >= 55 ? ['Buyer dominan', 'pos'] : bp <= 45 ? ['Seller dominan', 'neg'] : ['Seimbang', 'muted'];
  const vsPoc = px != null && S.poc != null ? (px > S.poc + S.step / 2 ? 'di atas POC' : px < S.poc - S.step / 2 ? 'di bawah POC' : 'di area POC') : '';
  const inVa = px != null && S.val != null ? (px >= S.val && px <= S.vah + S.step ? 'di dalam value area' : px > S.vah ? 'di atas value area' : 'di bawah value area') : '';
  sum.innerHTML = `
    <div class="fp-card">
      <div class="fp-ct"><span>Kekuatan buyer vs seller</span>${verdict ? `<b class="${verdict[1]}">${verdict[0]}</b>` : ''}</div>
      <div class="fp-bar"><span class="b" style="width:${(bp ?? 50).toFixed(1)}%"></span><span class="s"></span></div>
      <div class="fp-two"><span class="pos">Buyer ${fpPct(bp)} · ${fmtLot(S.buy)} lot</span><span class="neg">Seller ${fpPct(bp == null ? null : 100 - bp)} · ${fmtLot(S.sell)} lot</span></div>
      ${S.total && cols.some((c) => c.estVol) ? `<div class="fp-sub">≈ ${fpPct((cols.reduce((a, c) => a + c.estVol, 0) / S.total) * 100)} dari angka ini estimasi candle${tipIcon(FP_TIP.est)}</div>` : ''}
      <div class="fp-sub">Net hari ini <b class="${sgnCls(S.delta)}">${fmtDelta(S.delta)} lot</b> · kolom ${last.label} <b class="${sgnCls(last.delta)}">${fmtDelta(last.delta)}</b></div>
    </div>
    <div class="fp-card">
      <div class="fp-ct"><span>Area paling ramai (POC)${tipIcon(FP_TIP.poc)}</span></div>
      <div class="fp-big">${S.poc != null ? nfId(S.poc) : '—'}</div>
      <div class="fp-sub">${fmtLot(S.pocVol)} lot${S.total ? ` · ${fpPct((S.pocVol / S.total) * 100)} dari total` : ''}${vsPoc && px != null ? ` · harga ${nfId(px)} ${vsPoc}` : ''}</div>
    </div>
    <div class="fp-card">
      <div class="fp-ct"><span>Value area 70%${tipIcon(FP_TIP.va)}</span></div>
      <div class="fp-big">${S.val != null ? `${nfId(S.val)} – ${nfId(S.vah)}` : '—'}</div>
      <div class="fp-sub">${inVa ? `Harga ${inVa}` : ''}${step > 1 || rows.length >= 48 ? ` · baris digabung per ${nfId(step)}` : ''}</div>
    </div>`;

  $('#fpStat').innerHTML = `lot · per ${fpv.tf} menit · hari ini${fp.firstMin != null ? ` · terbaca sejak ${rtHm(fp.firstMin).replace('.', ':')}` : ''}${fp.gaps ? ` · <span class="rt-gap">⚠ ${fp.gaps}× terlewat</span>${tipIcon(TIP.gap)}` : ''}${fpv.bf ? (fpv.bf.denied ? ' · backfill gagal (paginasi tidak bekerja, hanya 80 transaksi terakhir)' : ` · backfill ${nfId(fpv.bf.n)} transaksi sejak ${fpv.bf.from}${fpv.bf.via ? ` (paginasi: ${fpv.bf.via})` : ''}`) : ''}`;
  refreshTip();
}
const nfId = (n) => Number(n).toLocaleString('id-ID');

$('#sec-fp').addEventListener('click', (e) => {
  const m = e.target.closest('[data-fp-mode]'), t = e.target.closest('[data-fp-tf]'), es = e.target.closest('[data-fp-est]');
  if (es) { fpv.useEst = !fpv.useEst; es.classList.toggle('active', fpv.useEst); }
  else if (m) { fpv.mode = m.dataset.fpMode; for (const b of $('#fpMode').children) b.classList.toggle('active', b === m); }
  else if (t) { fpv.tf = Number(t.dataset.fpTf) || 60; fpv.stick = true; for (const b of $('#fpTf').children) b.classList.toggle('active', b === t); }
  else return;
  renderFp();
});
$('#fpAuto').addEventListener('click', () => $('#rtAuto').click());
// gulir ke kanan = ikuti kolom terbaru; gulir menjauh = posisi dipertahankan saat data masuk
$('#fpGrid').addEventListener('scroll', (e) => { const el = e.currentTarget; fpv.stick = el.scrollWidth - el.scrollLeft - el.clientWidth < 24; }, { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden && fpv.fp) saveFpEntry(fpv.fp).catch(() => {}); if (document.hidden && bbv.bb?.trades.length) saveBubbleEntry(bbv.bb).catch(() => {}); });

/* ---------- Watchlist ---------- */
const LOCAL = '__local';
let groupsLoaded = false, groupsError = '', wlToken = 0;
let localWl = new Set();   // salinan watchlist lokal di memori (untuk tombol bintang)

const starText = (sym, short = false) => (localWl.has(sym) ? (short ? '★' : '★ Di watchlist') : (short ? '☆' : '☆ Watchlist'));
const refreshStars = () => document.querySelectorAll('[data-star]').forEach((b) => { b.textContent = starText(b.dataset.star, !!b.dataset.short); });

async function loadLocalSet() { localWl = new Set(await getLocalWatchlist()); refreshStars(); }

// bintang di mana saja (hasil analisis, orderbook) -> tambah/hapus watchlist lokal
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-star]'); if (!b) return;
  const sym = b.dataset.star;
  try { if (localWl.has(sym)) await removeLocal(sym); else await addLocal(sym); } catch (err) { alert(err.message); }
});

function wlItemLocal(sym) {
  return `<div class="item" data-s="${esc(sym)}">
    <div><div class="a">${esc(sym)}</div><div class="b" data-name>Memuat…</div></div>
    <div class="rt" data-quote><span class="muted small">…</span></div>
    <button class="x" data-del="${esc(sym)}" title="Hapus dari watchlist">✕</button>
  </div>`;
}

let wlShown = 5;
function wlMoreBtn(total) {
  const b = $('#wlMore');
  b.hidden = total <= wlShown;
  b.textContent = `Tampilkan ${Math.min(5, total - wlShown)} lagi`;
}
async function renderLocalWatchlist() {
  const all = await getLocalWatchlist(), box = $('#wlList'), msg = $('#wlMsg');
  localWl = new Set(all);   // seluruh watchlist tetap dipakai untuk status bintang
  const list = all.slice(0, wlShown);
  wlMoreBtn(all.length);
  msg.innerHTML = groupsError ? `<div class="info">Watchlist akun Stockbit tidak dimuat: ${esc(groupsError)}</div>` : '';
  if (!list.length) { box.innerHTML = `<div class="muted small">Watchlist masih kosong. Ketik kode saham di atas lalu tekan <b>+ Tambah</b>.</div>`; return; }
  box.innerHTML = list.map(wlItemLocal).join('');
  const token = ++wlToken;
  await mapLimit(list, 4, async (s) => {
    try {
      const q = await fetchQuote(s);
      if (token !== wlToken) return;
      const el = box.querySelector(`.item[data-s="${s}"]`); if (!el) return;
      el.querySelector('[data-name]').textContent = q.pct === null ? '' : 'Harga terakhir';
      const cls = (q.pct ?? 0) >= 0 ? 'pos' : 'neg';
      el.querySelector('[data-quote]').innerHTML = `<div><b>${q.price ? fmt(q.price) : '-'}</b></div>`
        + (q.pct === null ? '' : `<div class="${cls} small">${q.pct >= 0 ? '+' : ''}${q.pct.toFixed(2)}%</div>`);
    } catch (e) {
      if (token !== wlToken) return;
      const el = box.querySelector(`.item[data-s="${s}"]`);
      if (el) el.querySelector('[data-name]').textContent = e instanceof TokenError ? 'Token belum siap' : 'Gagal memuat';
      if (e instanceof TokenError) refreshToken();
    }
  });
}

async function loadWatchlist() {
  const sel = $('#wlGroup'), msg = $('#wlMsg');
  if (!groupsLoaded) {
    const prev = sel.value || LOCAL;
    sel.innerHTML = `<option value="${LOCAL}">⭐ Watchlist Saya</option>`;
    groupsLoaded = true; groupsError = '';
    try {
      const groups = await fetchWatchlistGroups();
      sel.insertAdjacentHTML('beforeend', groups.map((g) => `<option value="${esc(g.watchlist_id)}">Stockbit: ${esc(g.name || 'Watchlist')}${g.is_default ? ' ★' : ''}</option>`).join(''));
    } catch (e) { groupsError = e.message; if (e instanceof TokenError) refreshToken(); }
    sel.value = [...sel.options].some((o) => o.value === prev) ? prev : LOCAL;
  }
  if (sel.value === LOCAL) return renderLocalWatchlist();

  try {
    msg.innerHTML = `<div class="muted small"><span class="spin"></span>Memuat saham…</div>`;
    const items = await fetchWatchlist(sel.value);
    window.StrackerNative?.setWidget?.(JSON.stringify({ watch: items.slice(0, 6).map((i) => i.company_code),
      rows: items.slice(0, 6).map((i) => ({ sym: i.company_code, price: fmt(i.last_price), pct: Number(i.percent ?? i.change_percentage ?? 0) })),
      rowsAt: new Date().toTimeString().slice(0, 5) }));
    msg.innerHTML = '';
    wlMoreBtn(items.length);
    $('#wlList').innerHTML = items.slice(0, wlShown).map((i) => {
      const pct = Number(i.percent ?? i.change_percentage ?? 0);
      return `<div class="item" data-s="${esc(i.company_code)}">
        <div><div class="a">${esc(i.company_code)}</div><div class="b">${esc((i.company_name || '').slice(0, 28))}</div></div>
        <div class="rt"><div><b>${fmt(i.last_price)}</b></div><div class="${pct >= 0 ? 'pos' : 'neg'} small">${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%</div></div>
      </div>`;
    }).join('') || `<div class="muted small">Watchlist kosong.</div>`;
  } catch (e) {
    msg.innerHTML = `<div class="err">${esc(e.message)}</div>`;
    if (e instanceof TokenError) refreshToken();
  }
}

// klik item = analisis; klik ✕ = hapus dari watchlist lokal
$('#wlList').addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]');
  if (del) { e.stopPropagation(); await removeLocal(del.dataset.del); return renderLocalWatchlist(); }
  const it = e.target.closest('.item[data-s]');
  if (it) openSymbol(it.dataset.s);
});
$('#wlGroup').addEventListener('change', () => { wlShown = 5; loadWatchlist(); });
$('#wlReload').addEventListener('click', () => { groupsLoaded = false; wlShown = 5; loadWatchlist(); });
$('#wlMore').addEventListener('click', () => { wlShown += 5; loadWatchlist(); });
$('#wlAddForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const inp = $('#wlAddSymbol');
  try {
    const r = await addLocal(inp.value);
    inp.value = '';
    $('#wlGroup').value = LOCAL;
    await renderLocalWatchlist();
    if (!r.added) $('#wlMsg').innerHTML = `<div class="info">${esc(r.symbol)} sudah ada di watchlist.</div>`;
  } catch (err) { $('#wlMsg').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
});

/* ---------- Hot: pemantau lonjakan harga ---------- */
const numOr = (v, min, max, def) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const alertTxt = (a) => (a.type === 'jump'
  ? `⚡ +${a.jump.toFixed(1)}% dalam ±3 mnt`
  : a.type === 'vol'
    ? `📈 Volume beli ${a.volX.toFixed(1)}× normal · ${fmt(a.volLots)} lot`
    : a.type === 'dump'
      ? `🔻 Jual besar-besaran: volume jual ${a.volX.toFixed(1)}× normal · ${fmt(a.volLots)} lot`
      : a.type === 'surge'
        ? `💥 Transaksi melonjak ${a.volX.toFixed(1)}× normal · ${fmt(a.volLots)} lot`
        : a.type === 'whaleIn' ? `🐋 ${whaleLine(a)}`
        : a.type === 'whaleDist' ? `📤 ${whaleLine(a)}`
        : a.type === 'swap' ? `🔄 ${whaleLine(a)}`
        : a.type === 'flowIn' ? `🟢 ${flowLine(a)}`
        : a.type === 'flowOut' ? `🔴 ${flowLine(a)}`
        : a.type === 'supBounce' ? `↗ ${supLine(a)}`
        : a.type === 'supNear' ? `🎯 ${supLine(a)}`
        : a.type === 'supBreak' ? `⛔ ${supLine(a)}`
        : `🔥 +${(a.pct ?? 0).toFixed(1)}% hari ini`);
let lastAlertT = 0;
const HOT_STEP = 5;           // tampilkan 5 teratas dulu, tombol untuk menambah
let hotShown = HOT_STEP;
let alertsShown = HOT_STEP;
let hotSort = 'score';
const scoreCls = (n) => (n === null || n === undefined ? 'muted' : n >= 60 ? 'pos' : n >= 35 ? 'warnc' : 'muted');
const srcTag = (q) => (q.src === 'market' ? 'top gainer' : q.src === 'loser' ? 'top loser' : 'watchlist');
const pctTxt = (p) => (p == null ? 'n/a' : `${p >= 0 ? '+' : ''}${p.toFixed(2)}%`);
const fmtRp = (v) => (v >= 1e9 ? `Rp${(v / 1e9).toFixed(1)} M` : `Rp${Math.round(v / 1e6)} jt`);
const VERDICT = { layak: ['pos', 'Layak'], marginal: ['warnc', 'Marginal'], skip: ['neg', 'Skip'] };
function hotPlan(q, cfg) {
  const p = tradePlan(q, cfg); if (!p) return '';
  const [cls, label] = VERDICT[p.verdict];
  return `Entry <b>${fmt(p.entry)}</b> · SL <b class="neg">${fmt(p.stop)}</b> (−${p.stopTk}t) · TP <b class="pos">${fmt(p.tp)}</b> (+${p.tpTk}t) · R:R ${p.rrNet.toFixed(1)}`
    + (p.lots !== null && p.verdict !== 'skip' ? ` · ${fmt(p.lots)} lot` : '')
    + ` <span class="${cls}"><b>${label}</b>${p.reason ? ` (${esc(p.reason)})` : ''}</span>`;
}
// penanda singkat kenapa saham itu masuk daftar (tekanan orderbook, spread, ruang ke ARA)
function hotTags(q) {
  const t = [];
  if (q.araLocked) t.push('<span class="neg">ARA terkunci</span>');
  if (q.bidAsk != null && !q.araLocked) t.push(`<span class="${q.bidAsk >= 2 ? 'pos' : q.bidAsk < 0.7 ? 'neg' : ''}">Bid ${q.bidAsk >= 99 ? '∞' : q.bidAsk.toFixed(1) + '×'}</span>`);
  if (q.thin) t.push('<span class="pos">offer tipis</span>');
  if (q.spreadTk != null) t.push(`<span class="${q.spreadTk > 3 ? 'neg' : ''}">spread ${q.spreadTk} tick</span>`);
  if (q.araGap != null && q.araGap < 3 && !q.araLocked) t.push(`<span class="warnc">ARA ${q.araGap.toFixed(1)}%</span>`);
  return t.join(' · ');
}

// Konfirmasi multi-sinyal: berapa sumber (harga, volume, antrean, whale, tren harian) yang searah atau bertabrakan.
const CONF_TITLE = 'Jumlah sumber data yang searah: harga, volume, antrean bid/offer, whale, dan tren harian (MA20/MA50). Ini bukan prediksi harga.';
function confTag(q, cfg) {
  const c = confluence(q, cfg); if (!c) return '';
  if (c.kind === 'konflik') return `<span class="conf warnc" title="${CONF_TITLE}">⚠ Bertabrakan: ${esc(c.pos.join(', '))}, tapi ${esc(c.neg.join(', '))}</span>`;
  const up = c.kind === 'naik', arr = up ? c.pos : c.neg;
  return `<span class="conf ${up ? 'pos' : 'neg'}" title="${CONF_TITLE}">${up ? '✅ Selaras naik' : '🔻 Selaras turun'} ${arr.length}/${c.known}: ${esc(arr.join(', '))}</span>`;
}
// Bahasa awam untuk kartu: kondisi singkat + daftar tanda ✅/⚠ yang hanya tampil di "Lihat detail".
const EASY = { 'bid tebal': 'antrean beli tebal', 'offer tebal': 'antrean jual tebal' };
const easy = (t) => EASY[t] || t;
function condOf(q, cfg) {
  const c = confluence(q, cfg);
  if (!c) return { cls: 'muted', label: 'Netral', c };
  if (c.kind === 'konflik') return { cls: 'warnc', label: '⚠ Hati-hati', c };
  return c.kind === 'naik' ? { cls: 'pos', label: '✅ Kuat', c } : { cls: 'neg', label: '🔻 Melemah', c };
}
const meter = (n) => `<span class="meter" title="Kekuatan ${n} dari 100"><i style="width:${Math.max(0, Math.min(100, n))}%"></i></span>`;
function condRows(c) {
  if (!c) return '<div class="muted small">Belum ada tanda yang jelas searah atau berlawanan.</div>';
  return c.pos.map((t) => `<div class="small">✅ ${esc(easy(t))}</div>`).join('') + c.neg.map((t) => `<div class="small">⚠ ${esc(easy(t))}</div>`).join('');
}
const detail = (inner) => `<details class="hdet" data-nopen><summary>Lihat detail</summary>${inner}</details>`;
const withConf = (tags, q, cfg) => { const c = confTag(q, cfg); return c ? `${tags}${tags ? '<br>' : ''}${c}` : tags; };

/* ---------- Dekat support: mantul / mendekati ---------- */
// Dihitung di halaman Stracker (analysis.js butuh window), hanya saat tombol "Cari sekarang" ditekan. Riwayat harian tiap saham
// di-cache (storage.local.supCache) jadi pencarian berikutnya cepat; tampilan dihitung ulang dari cache memakai setelan terkini.
const SUP_MAX = 150;                 // maks. saham per pencarian manual (watchlist dulu)
let supTab = 'all', supShown = HOT_STEP, supBusy = false, supCacheMem = null, supErr = '';
const BIAS_TXT = { bull: ['pos', 'tren naik'], bear: ['neg', 'tren turun'], side: ['muted', 'tren sideways'] };

/* ---------- Peluang: ringkasan angka + saklar Ramai / Support ---------- */
let plView = 'now';
const plStat = { now: null, sup: null };
function renderPlSum() {
  const el = $('#plSum'); if (!el) return;
  const n = plStat.now, u = plStat.sup, v = (x) => (x == null ? '–' : x);
  const tiles = [
    ['now', '🔥', 'Ramai', n ? n.n : null, n ? `${n.strong} kuat` : 'menunggu scan', plView === 'now'],
    ['sup:good', '✓', 'Menarik', u ? u.good : null, u ? `dari ${u.all} setup` : 'tekan Cari', plView === 'sup' && supTab === 'good'],
    ['sup:bounce', '↗', 'Mantul', u ? u.bounce : null, 'baru naik dari support', plView === 'sup' && supTab === 'bounce'],
    ['sup:near', '🎯', 'Mendekati', u ? u.near : null, 'tinggal sedikit lagi', plView === 'sup' && supTab === 'near'],
  ];
  el.innerHTML = tiles.map(([k, ic, l, val, sub, on]) => `<button type="button" class="pl-t${on ? ' active' : ''}" data-pl-tile="${k}"><span class="pl-l"><span class="pl-ic">${ic}</span>${l}</span><b>${v(val)}</b><em>${sub}</em></button>`).join('');
}
function applyPlView() {
  const box = document.querySelector('.hsub[data-hsub="radar"]'); if (box) box.dataset.pl = plView;
  document.querySelectorAll('#plSeg [data-pl-go]').forEach((b) => { const on = b.dataset.plGo === plView; b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
  renderPlSum();
}
function setPlView(view, tab) {
  plView = view === 'sup' ? 'sup' : 'now';
  if (tab) { supTab = tab; supShown = HOT_STEP; }
  applyPlView();
  chrome.storage.local.set({ hotPl: plView });
  if (tab) renderHot();
}
const pkCell = (l, v, cls = '', sub = '') => `<div class="sp-c" data-l="${l}"><b class="${cls}">${v}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
// Satu kesimpulan per kartu: rencana trade (skip) mengalahkan tanda pasar, tanda berlawanan menurunkan "Layak".
function pkVerdict(q, cfg, cd) {
  const p = tradePlan(q, cfg);
  if (!p) return cd.c ? { cls: cd.cls, label: cd.label } : null;
  if (p.verdict === 'skip') return { cls: 'neg', label: 'Skip' };
  if (cd.cls === 'neg' || cd.cls === 'warnc') return { cls: 'warnc', label: '⚠ Hati-hati' };
  const [cls, label] = VERDICT[p.verdict];
  return { cls, label };
}
// rencana trade selalu tampak di kartu (dulu tersembunyi di "Lihat detail")
function pkPlan(q, cfg) {
  const p = tradePlan(q, cfg); if (!p) return '';
  return `<div class="pk-plan"><div class="sp-nums">${pkCell('Entry', fmt(p.entry))}${pkCell('Stop', fmt(p.stop), 'neg', `−${p.stopTk} tick`)}${pkCell('Target', fmt(p.tp), 'pos', `+${p.tpTk} tick`)}${pkCell('R:R', p.rrNet.toFixed(1), p.rrNet >= 1.3 ? 'pos' : 'neg')}</div>`
    + `<div class="pk-vd">${[p.lots !== null && p.verdict !== 'skip' ? `${fmt(p.lots)} lot` : '', p.reason ? esc(p.reason) : ''].filter(Boolean).join(' · ')}</div></div>`;
}

async function renderSupport(cfg, st) {
  const list = $('#supList'), more = $('#supMore'), info = $('#supInfo');
  document.querySelectorAll('#supTabs .chip').forEach((c) => c.classList.toggle('active', c.dataset.sup === supTab));
  $('#supNote').innerHTML = `<p>Daftar diurutkan dari <b>setup paling menarik</b>. Penilaian (✓ Menarik / Cukup / Hati-hati) adalah heuristik dari R:R, tren harian, jumlah uji support, RSI, dan jarak stop. Bukan ramalan.</p><ul><li><b>Mantul</b> = dalam ${cfg.supDays} hari bursa terakhir harga menyentuh area support lalu naik ≥ ${cfg.supBouncePct}%.</li><li><b>Mendekati</b> = harga maksimal ${cfg.supNearPct}% di atas support.</li><li><b>Stop</b> = sedikit di bawah support, <b>Target</b> = resistance terdekat, <b>R:R</b> = potensi untung dibanding risiko.</li></ul><p>Support dihitung dari teknikal harian dan bisa jebol, terutama saat tren turun.</p>`;
  const note = (t) => { list.innerHTML = `<div class="muted small">${t}</div>`; more.hidden = true; info.textContent = ''; };
  const last = st.supLast;
  if (!last?.symbols?.length) {
    if (!supBusy) $('#supStatus').innerHTML = supErr ? `<div class="err">${esc(supErr)}</div>` : '';
    return note('Tekan “Cari sekarang” untuk memeriksa watchlist saya' + (cfg.supUseMarket ? ' dan saham hasil scan Hot' : '') + '. Memakai data harian, jadi bisa dipakai juga di luar jam bursa.');
  }
  if (!supCacheMem) supCacheMem = await loadSupCache();
  const hl = st.hotLast, live = new Map(), pcts = new Map();
  for (const q of hl?.items || []) pcts.set(q.symbol, q.pct);
  if (isMarketOpen() && hl && Date.now() - hl.at < 10 * 60 * 1000) for (const q of hl.items || []) if (q.price > 0) live.set(q.symbol, q.price);
  const today = isMarketOpen() ? wibDay() : null, lows = st.hotState?.supLow || {};
  const all = last.symbols.map((s) => classifySupport(s, supCacheMem[s], cfg, live.get(s) || null, lows[s]?.day === today ? lows[s].low : null, live.has(s) ? today : null))
    .filter((r) => r && r.price >= cfg.minPrice).map((r) => ({ ...r, grade: setupGrade(r) })).sort(sortSupportGraded);
  const ng = all.filter((r) => r.grade.level === 'good').length;
  const nb = all.filter((r) => r.status === 'bounce').length, nn = all.length - nb;
  plStat.sup = { all: all.length, good: ng, bounce: nb, near: nn }; renderPlSum();
  document.querySelectorAll('#supTabs .chip').forEach((c) => {
    c.textContent = c.dataset.sup === 'good' ? `✓ Menarik (${ng})` : c.dataset.sup === 'bounce' ? `↗ Mantul (${nb})` : c.dataset.sup === 'near' ? `🎯 Mendekati (${nn})` : `Semua (${all.length})`;
  });
  const rows = supTab === 'all' ? all : supTab === 'good' ? all.filter((r) => r.grade.level === 'good') : all.filter((r) => r.status === supTab);
  if (!supBusy) {
    if (supErr) $('#supStatus').innerHTML = `<div class="err">${esc(supErr)}</div>`;
    else $('#supStatus').textContent = `Terakhir dicek pukul ${timeHM(last.at)} · ${last.symbols.length} saham diperiksa${last.failed ? ` · ${last.failed} gagal diambil` : ''}${last.pending ? ` · ${last.pending} menunggu data` : ''}${last.bg ? ' · otomatis di latar belakang' : ''}.`;
  }
  info.textContent = rows.length ? `· ${Math.min(supShown, rows.length)} dari ${rows.length}` : '';
  if (!rows.length) return note(supTab === 'good' ? 'Belum ada setup yang nilainya menarik. Cek tab Semua untuk yang masih layak dipantau.' : supTab === 'bounce' ? 'Belum ada saham yang baru mantul dari support.' : supTab === 'near' ? 'Belum ada saham yang mendekati support.' : `Belum ada saham dekat support dari ${last.symbols.length} saham yang diperiksa.`);
  more.hidden = rows.length <= supShown;
  more.textContent = `Tampilkan ${Math.min(HOT_STEP, rows.length - supShown)} lagi`;
  const cell = (l, v, cls = '', sub = '') => `<div class="sp-c" data-l="${l}"><b class="${cls}">${v}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
  // bar mini: posisi harga di antara stop (kiri, merah) dan target (kanan, hijau); garis tipis = support
  const bar = (r) => {
    if (!r.target || !(r.target > r.stop)) return '<div class="sp-bar none" title="Target belum ada">–</div>';
    const rg = r.target - r.stop, pos = (v) => Math.max(0, Math.min(100, ((v - r.stop) / rg) * 100));
    const x = pos(r.price), sx = pos(r.support);
    return `<div class="sp-bar" title="Stop ${fmt(r.stop)} · harga ${fmt(r.price)} · target ${fmt(r.target)}"><i class="r" style="width:${x.toFixed(1)}%"></i><i class="g" style="width:${(100 - x).toFixed(1)}%"></i><u class="s" style="left:${sx.toFixed(1)}%"></u><u class="p" style="left:${x.toFixed(1)}%"></u></div>`;
  };
  const head = '<div class="sp-head"><span>Saham</span><span>Harga</span><span>Support</span><span>Stop</span><span>Target</span><span>R:R</span><span>Stop ▸ Target</span><span></span></div>';
  list.innerHTML = head + rows.slice(0, supShown).map((r) => {
    const [bc, bt] = BIAS_TXT[r.bias] || ['muted', ''];
    const p = pcts.get(r.symbol), g = r.grade;
    const gcls = g.level === 'good' ? 'pos' : g.level === 'ok' ? 'warnc' : 'neg';
    const when = r.status === 'bounce'
      ? `mantul <b class="pos">+${r.reb.toFixed(1)}%</b> dari ${fmt(r.touchLow)} · ${r.daysAgo === 0 ? 'hari ini' : `${r.daysAgo} hr lalu`}`
      : `<b class="warnc">${r.dist.toFixed(1)}%</b> di atas support`;
    const meta = [`${r.touches}× diuji`, bt ? `<span class="${bc}">${bt}</span>` : '', r.rsi != null ? `RSI ${r.rsi.toFixed(0)}` : ''].filter(Boolean).join(' · ');
    return `
    <div class="item sup g-${g.level}" data-s="${esc(r.symbol)}">
      <div class="sp-id">
        <div class="sp-top"><b class="a">${esc(r.symbol)}</b><span class="tag">${r.status === 'bounce' ? '↗ mantul' : '🎯 dekat'}</span><span class="sgrade ${gcls}" title="${g.why.length ? esc('Catatan: ' + g.why.join(', ')) : 'Tidak ada catatan negatif'}">● ${g.label}</span></div>
        <div class="sp-ctx">${when} · ${meta}${g.why.length && g.level !== 'good' ? ` · <span class="${gcls}">⚠ ${esc(g.why.join(', '))}</span>` : ''}</div>
      </div>
      <div class="sp-px"><b>${fmt(r.price)}</b><span class="${(p ?? 0) >= 0 ? 'pos' : 'neg'}">${p == null ? '' : pctTxt(p)}</span></div>
      <div class="sp-nums">
        ${cell('Support', fmt(r.support))}
        ${cell('Stop', fmt(r.stop), 'neg', `−${r.stopPct.toFixed(1)}%`)}
        ${cell('Target', r.target ? fmt(r.target) : 'n/a', r.target ? 'pos' : 'muted', r.target ? `+${((r.target / r.price - 1) * 100).toFixed(1)}%` : '')}
        ${cell('R:R', r.rr != null ? r.rr.toFixed(1) : 'n/a', r.rr == null ? 'muted' : r.rr >= 1.3 ? 'pos' : 'neg')}
      </div>
      ${bar(r)}
      <button class="x pinbtn" data-pin="${esc(r.symbol)}" title="Pin ke pantauan cepat">📌</button>
    </div>`;
  }).join('');
}

/* ---------- TradeBook Scanner & transaksi besar (running trade asli kalau ada, selain itu perkiraan candle; lihat lib/tradebook.js) ---------- */
// Penanda sumber data: tick = running trade asli, mix = sebagian asli, est = perkiraan dari candle.
const RT_SRC = { tick: ['◉', 'asli', 'Dihitung dari running trade asli Stockbit'], mix: ['◐', 'campuran', 'Sebagian menit dari running trade asli, sisanya perkiraan candle'], est: ['○', 'perkiraan', 'Perkiraan dari arah candle 1 menit (tidak ada data running trade)'] };
const rtSrcDot = (src) => (src === 'tick' || src === 'mix' ? ` <span class="muted" title="${RT_SRC[src][2]}">${RT_SRC[src][0]}</span>` : '');
const rtSrcTag = (src) => (RT_SRC[src] ? `<span class="muted" title="${RT_SRC[src][2]}">${RT_SRC[src][0]} ${RT_SRC[src][1]}</span>` : '');
let bigTab = 'haka', tbShown = HOT_STEP;
const hhmm = (t) => new Date(t * 1000).toISOString().slice(11, 16);   // t = jam dinding WIB dibaca UTC
// Broker pembeli/penjual terbesar (dari broker summary, bukan per transaksi): "baru" = sejak scan sebelumnya, kalau tidak ada = net hari ini.
function brkLine(brk, side) {
  if (!brk) return '';
  const k = side === 'haki' ? 'sell' : 'buy';
  const rec = brk.recent?.[k]?.length ? brk.recent : null;
  const list = (rec || brk.today)?.[k] || [];
  if (!list.length) return '';
  const chips = list.map(([c, v]) => {
    const i = getBrokerInfo(c);
    return `<span class="brk ${/whale|smart/i.test(i.type) ? 'hi' : ''}" title="${esc(i.name)} · ${esc(i.type)}"><b>${esc(c)}</b> ${fmtRp(v)}</span>`;
  }).join('');
  return `<div class="tbsub">🏦 ${k === 'buy' ? 'Beli' : 'Jual'} ${rec ? `${brk.recent.mins} mnt terakhir` : 'net hari ini'}: ${chips}</div>`;
}
function renderTradeBook(cfg, last) {
  const items = last?.items || [];
  const stale = !last || Date.now() - last.at > 10 * 60 * 1000;
  document.querySelectorAll('#bigTabs .chip').forEach((c) => c.classList.toggle('active', c.dataset.big === bigTab));
  $('#tbRule').textContent = `beli ≥ ${cfg.tbBuyPct}% · min ${cfg.tbMinStreak}× beruntun · slot ${cfg.tbSlotMin} menit`;
  if (!cfg.tbOn) {
    $('#bigList').innerHTML = $('#tbList').innerHTML = '<div class="tbempty muted small">TradeBook Scanner dimatikan di Pengaturan.</div>';
    $('#tbMore').hidden = true; $('#bigSum').textContent = $('#bigInfo').textContent = $('#tbInfo').textContent = ''; return;
  }
  // transaksi besar
  const side = bigTab;
  const ev = [];
  for (const q of items) for (const b of q.big || []) if (b.side === side) ev.push({ ...b, symbol: q.symbol, fase: q.tb?.fase || 'Netral', brk: q.brk });
  ev.sort((a, b) => b.t - a.t || b.value - a.value);
  const tot = ev.reduce((m, e) => m + e.value, 0);
  $('#bigSum').innerHTML = ev.length ? `<b class="${side === 'haka' ? 'pos' : 'neg'}">${ev.length}× · ${fmtRp(tot)}</b>` : '';
  $('#bigInfo').textContent = `· ≥ ${fmtRp(cfg.tbBigValue * 1e6)} · ${cfg.tbBigMin} menit terakhir`;
  const cls = side === 'haka' ? 'pos' : 'neg';
  $('#bigList').innerHTML = ev.length
    ? `<div class="tbr big head"><span>Waktu</span><span>Kode</span><span>Fase</span><span class="r">Lot</span><span class="r">Nilai</span></div>`
      + ev.slice(0, 10).map((e) => `<div class="tbr big" data-s="${esc(e.symbol)}"><span class="muted">${hhmm(e.t)}</span><b>${esc(e.symbol)}${e.real ? rtSrcDot('tick') : ''}</b>`
        + `<span class="${e.fase === 'Akumulasi' ? 'pos' : e.fase === 'Distribusi' ? 'neg' : 'muted'}">● ${esc(e.fase)}</span><span class="r">${fmt(e.lots)}</span><b class="r ${cls}">${fmtRp(e.value)}</b>${brkLine(e.brk, side)}</div>`).join('')
    : `<div class="tbempty muted small">${stale ? 'Belum ada data. Scan berjalan otomatis saat bursa buka.' : `Belum ada ${side === 'haka' ? 'HAKA' : 'HAKI'} besar di saham yang sedang dipantau.`}</div>`;
  $('#bigNote').textContent = 'HAKA besar = pembelian agresif dalam jumlah besar. HAKI besar = penjualan agresif dalam jumlah besar. ◉ = dari running trade asli (hanya ±15 saham teratas), ○ = perkiraan dari candle 1 menit.';
  $('#brkNote').textContent = '🏦 = broker dengan net beli/jual terbesar sejak scan sebelumnya, bukan broker di tiap transaksi. Garis tebal = broker Whale/Smartmoney.';
  // scanner
  const rows = items.filter((q) => q.tb?.ok).sort((a, b) => b.tb.streak - a.tb.streak || (b.tb.buyPct ?? 0) - (a.tb.buyPct ?? 0));
  $('#tbInfo').textContent = rows.length ? `· ${Math.min(tbShown, rows.length)} dari ${rows.length}` : '';
  $('#tbMore').hidden = rows.length <= tbShown;
  $('#tbMore').textContent = `Tampilkan ${Math.min(HOT_STEP, rows.length - tbShown)} lagi`;
  $('#tbList').innerHTML = rows.length
    ? `<div class="tbr scan head"><span>Kode</span><span>${cfg.tbSlotMin} mnt × 6 terakhir</span><span class="r">Beruntun</span><span class="r">Beli</span><span class="r">Ubah</span></div>`
      + rows.slice(0, tbShown).map((q) => `<div class="tbr scan" data-s="${esc(q.symbol)}"><b>${esc(q.symbol)}${rtSrcDot(q.tb.src)}</b>`
        + `<span class="slots" title="kiri = lama, kanan = terbaru">${[...q.tb.slots].map((c) => `<i class="${c === '-' ? '' : c}"></i>`).join('')}</span>`
        + `<b class="r pos">${q.tb.streak}×</b><span class="r">${q.tb.buyPct == null ? '-' : Math.round(q.tb.buyPct) + '%'}</span>`
        + `<span class="r ${(q.pct ?? 0) >= 0 ? 'pos' : 'neg'}">${q.pct == null ? '' : pctTxt(q.pct).replace('.', ',')}</span>${brkLine(q.brk, 'haka')}</div>`).join('')
    : `<div class="tbempty muted small">${stale ? 'Belum ada data.' : `Belum ada saham dengan ${cfg.tbMinStreak}× slot beli dominan beruntun (nilai ≥ ${fmtRp(cfg.tbMinValue * 1e6)}).`}</div>`;
  $('#tbNote').textContent = 'Tiap kotak = satu slot waktu. Hijau = porsi beli cukup tinggi, merah = rendah, kosong = tidak ada transaksi. Beruntun = jumlah slot hijau berturut-turut sampai sekarang. Ini penyaring, bukan prediksi.';
}
$('#bigTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-big]'); if (!b) return; bigTab = b.dataset.big; renderHot(); });
$('#tbMore').addEventListener('click', () => { tbShown += HOT_STEP; renderHot(); });
for (const id of ['#bigList', '#tbList']) $(id).addEventListener('click', (e) => { const r = e.target.closest('[data-s]'); if (r) openSymbol(r.dataset.s); });

/* ---------- HAKA/HAKI beruntun (akumulasi vs distribusi): running trade asli kalau ada, selain itu perkiraan candle ---------- */
let flowTab = 'all', flowShown = HOT_STEP;
const signRp = (v) => `${v >= 0 ? '+' : '−'}${fmtRp(Math.abs(v))}`;
function renderFlow(cfg, last) {
  document.querySelectorAll('#flowTabs .chip').forEach((c) => c.classList.toggle('active', c.dataset.flow === flowTab));
  $('#flowRule').textContent = `≥ ${cfg.flowMinRun} menit beruntun · ≥ ${fmtRp(cfg.flowMinValue * 1e6)} · jendela ${cfg.flowMin} menit · akumulasi bila HAKA ≥ ${cfg.flowBuyPct}%`;
  if (!cfg.tbOn) { $('#flowList').innerHTML = '<div class="tbempty muted small">TradeBook Scanner dimatikan di Pengaturan.</div>'; $('#flowMore').hidden = true; $('#flowInfo').textContent = ''; return; }
  const stale = !last || Date.now() - last.at > 10 * 60 * 1000;
  const all = (last?.items || []).filter((q) => q.flow && q.flow.runLen >= cfg.flowMinRun && q.flow.runVal >= cfg.flowMinValue * 1e6);
  const rows = all.filter((q) => flowTab === 'all' || (flowTab === 'acc' ? q.flow.fase === 'Akumulasi' : q.flow.fase === 'Distribusi'))
    .sort((a, b) => Math.abs(b.flow.net) - Math.abs(a.flow.net));
  $('#flowInfo').textContent = rows.length ? `· ${Math.min(flowShown, rows.length)} dari ${rows.length}` : '';
  $('#flowMore').hidden = rows.length <= flowShown;
  $('#flowMore').textContent = `Tampilkan ${Math.min(HOT_STEP, rows.length - flowShown)} lagi`;
  $('#flowList').innerHTML = rows.length
    ? rows.slice(0, flowShown).map((q) => {
      const f = q.flow, up = f.runSide === 'haka', fc = f.fase === 'Akumulasi' ? 'pos' : f.fase === 'Distribusi' ? 'neg' : 'muted';
      const side = f.fase === 'Distribusi' ? 'haki' : 'haka';
      return `<div class="tbr flow" data-s="${esc(q.symbol)}"><b>${esc(q.symbol)}</b>`
        + `<span class="${up ? 'pos' : 'neg'}"><b>${up ? '▲ HAKA' : '▼ HAKI'} ${f.runLen} mnt</b> · ${fmtRp(f.runVal)}</span><b class="r ${fc}">● ${esc(f.fase)}</b>`
        + `<div class="tbsub"><span>HAKA <b class="pos">${fmtRp(f.haka)}</b></span><span>HAKI <b class="neg">${fmtRp(f.haki)}</b></span>`
        + `<span>Net <b class="${f.net >= 0 ? 'pos' : 'neg'}">${signRp(f.net)}</b></span><span>${f.pct == null ? '-' : Math.round(f.pct)}% HAKA/${f.win} mnt</span>`
        + `${f.chg == null ? '' : `<span>harga ${f.chg >= 0 ? '+' : ''}${f.chg.toFixed(2).replace('.', ',')}%</span>`}<span>${rtSrcTag(f.src)}</span></div>`
        + brkLine(q.brk, side) + `</div>`;
    }).join('')
    : `<div class="tbempty muted small">${stale ? 'Belum ada data. Scan berjalan otomatis saat bursa buka.' : `Belum ada saham dengan ${cfg.flowMinRun} menit HAKA/HAKI beruntun (≥ ${fmtRp(cfg.flowMinValue * 1e6)}).`}</div>`;
  $('#flowNote').textContent = 'HAKA = pembeli agresif, HAKI = penjual agresif. Beruntun = beberapa menit terakhir didominasi sisi yang sama. Akumulasi = HAKA dominan, Distribusi = HAKI dominan. ◉ = dari running trade asli, ○ = perkiraan candle. Belum tentu akumulasi sungguhan (harga bisa sengaja ditarik sebelum dijual), jadi cocokkan dengan broker dan posisi harga.';
}
$('#flowTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-flow]'); if (!b) return; flowTab = b.dataset.flow; flowShown = HOT_STEP; renderHot(); });
$('#flowMore').addEventListener('click', () => { flowShown += HOT_STEP; renderHot(); });
$('#flowList').addEventListener('click', (e) => { const r = e.target.closest('[data-s]'); if (r) openSymbol(r.dataset.s); });

// Pantauan support: saham yang sudah masuk area support (otomatis) dan terus dipantau tiap scan; keluar sendiri kalau support jebol.
let swShown = HOT_STEP;
function renderWatch(cfg, st) {
  const list = $('#swList'), info = $('#swInfo'), swMore = $('#swMore');
  $('#swNote').textContent = `Saham yang masuk area support otomatis ditambahkan di sini dan dicek tiap scan. Kalau harga turun ≤ support −${cfg.supBreakPct}% pada 2 scan berturut-turut, saham dikeluarkan dan muncul alert ⛔.`;
  const w = st.supWatch || [];
  info.textContent = w.length ? `· ${w.length} saham` : '';
  swMore.hidden = true;
  if (!w.length) { list.innerHTML = `<div class="muted small">${cfg.supWatchAuto ? 'Belum ada saham yang dipantau. Saham masuk otomatis saat terdeteksi di area support.' : 'Penambahan otomatis dimatikan di Pengaturan.'}</div>`; return; }
  const hl = st.hotLast, live = new Map();
  if (isMarketOpen() && hl && Date.now() - hl.at < 10 * 60 * 1000) for (const q of hl.items || []) if (q.price > 0) live.set(q.symbol, q.price);
  const rows = w.map((x) => { const p = live.get(x.symbol) ?? x.last; return { ...x, p, dist: ((p - x.support) / p) * 100, chg: ((p - x.addPrice) / x.addPrice) * 100 }; })
    .sort((a, b) => a.dist - b.dist);
  const since = (t) => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  swMore.hidden = rows.length <= swShown;
  swMore.textContent = `Tampilkan ${Math.min(HOT_STEP, rows.length - swShown)} lagi`;
  list.innerHTML = rows.slice(0, swShown).map((x) => {
    const state = x.p < x.support ? `<span class="neg"><b>di bawah support ${Math.abs(x.dist).toFixed(1)}%</b>${x.below ? ' (menunggu konfirmasi jebol)' : ''}</span>`
      : x.dist <= cfg.supNearPct ? `<span class="warnc"><b>di area support</b> (${x.dist.toFixed(1)}% di atas)</span>`
        : `<span class="pos"><b>naik ${x.dist.toFixed(1)}%</b> dari support</span>`;
    return `
    <div class="item" data-s="${esc(x.symbol)}">
      <div class="grow"><div class="a">${esc(x.symbol)}<span class="tag">${x.addStatus === 'bounce' ? '↗ mantul' : '🎯 mendekati'}</span></div>
        <div class="b hottags"><span>Support <b>${fmt(x.support)}</b> (${x.touches}× diuji)</span> · ${state}</div>
        <div class="b">Masuk ${since(x.addedAt)} di ${fmt(x.addPrice)} · <span class="${x.chg >= 0 ? 'pos' : 'neg'}">${pctTxt(x.chg)}</span> sejak masuk</div></div>
      <div class="rt"><div><b>${fmt(x.p)}</b></div></div>
      <button class="x pinbtn" data-pin="${esc(x.symbol)}" title="Pin ke pantauan cepat">📌</button>
      <button class="x" data-swdel="${esc(x.symbol)}" title="Keluarkan dari pantauan">✕</button>
    </div>`;
  }).join('');
}

async function supScan() {
  if (supBusy) return;
  supBusy = true; supErr = '';
  const btn = $('#supScan'), stEl = $('#supStatus');
  btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Mencari…';
  try {
    const cfg = await getHotCfg();
    const { hotLast } = await chrome.storage.local.get('hotLast');
    const wl = await getLocalWatchlist();
    const syms = [...new Set([...wl, ...(cfg.supUseMarket ? (hotLast?.items || []).map((q) => q.symbol) : [])])].filter(isValidSymbol).slice(0, SUP_MAX);
    if (!syms.length) { supErr = 'Watchlist saya masih kosong. Tambahkan saham di tab Watchlist, atau tunggu scan otomatis supaya saham top gainer/loser ikut diperiksa.'; return; }
    const cache = await loadSupCache();
    const now = Date.now();
    const todo = syms.filter((s) => !supFresh(cache[s], now));
    let done = 0, tokenErr = null;
    const got = {};
    const tick = () => { stEl.innerHTML = `<span class="spin"></span>Memeriksa ${done}/${todo.length} saham${todo.length < syms.length ? ` (${syms.length - todo.length} dari cache)` : ''}…`; };
    tick();
    await mapLimit(todo, 2, async (sym) => {
      if (tokenErr) return;
      try { got[sym] = await fetchSupEntry(sym); } catch (err) { if (err instanceof TokenError) tokenErr = err; }
      done++; tick();
    });
    Object.assign(cache, got);
    supCacheMem = await saveSupEntries(got, syms);
    const failed = Object.values(got).filter((e) => e.fail).length;
    if (tokenErr) { supErr = tokenErr.message; return; }
    if (cfg.supWatchAuto) {   // pencarian manual juga memasukkan saham yang sudah di area support ke Pantauan support
      const rows = syms.map((s) => classifySupport(s, cache[s], cfg)).filter((r) => r && r.price >= cfg.minPrice);
      const cur = await loadWatch();
      if (addCandidates(cur, rows).length) await saveWatch(cur);
    }
    supShown = HOT_STEP;
    await chrome.storage.local.set({ supLast: { at: Date.now(), symbols: syms, failed, pending: 0 } });
  } catch (err) {
    supErr = err.message || String(err);
  } finally {
    supBusy = false; btn.disabled = false; btn.textContent = 'Cari sekarang';
    renderHot();
  }
}

/* ---------- Pergerakan market: Top Gainer · Top Loser · Transaksi melonjak · Jual besar-besaran ---------- */
let mktTab = 'gainer', mktShown = HOT_STEP;
const MKT_NOTE = {
  gainer: (c) => `Saham yang naik paling tinggi hari ini${c.mktMaxPct > 0 ? `, dibatasi maksimal +${c.mktMaxPct}%` : ''}.`,
  loser: (c) => `Saham yang turun paling dalam hari ini${c.mktMaxPct > 0 ? `, dibatasi maksimal −${c.mktMaxPct}%` : ''}.`,
  surge: 'Saham yang transaksinya tiba-tiba melonjak dalam beberapa menit terakhir, naik maupun turun.',
  whale: 'Gerakan broker besar (Whale/Smartmoney) sejak scan sebelumnya: masuk besar, keluar, atau saling tukar barang. Ini indikasi, bukan prediksi harga.',
  dump: 'Saham yang sedang ditekan penjual: volume jual besar, turun cepat, atau antrean jual menekan antrean beli.',
};
const MKT_EMPTY = {
  gainer: () => 'Belum ada saham yang naik di data scan terakhir.',
  loser: () => 'Belum ada saham yang turun di data scan terakhir.',
  surge: 'Belum ada lonjakan transaksi terdeteksi. Data volume hanya ada saat bursa buka.',
  dump: 'Belum ada saham yang terdeteksi dijual besar-besaran sekarang.',
  whale: 'Belum ada data whale. Aktifkan “Alert whale” di Pengaturan; data pertama terbaca di scan kedua (butuh pembanding).',
};
const DIR = { buy: ['pos', 'beli dominan'], sell: ['neg', 'jual dominan'], mix: ['muted', 'campuran'] };

function mktRight(q, extra = '') {
  const p = q.pct;
  return `<div class="rt"><div><b>${fmt(q.price)}</b></div>
    <div class="${(p ?? 0) >= 0 ? 'pos' : 'neg'}"><b>${pctTxt(p)}</b></div>${extra}</div>`;
}
function mktRow(q, tags, rightExtra = '', badge = '') {
  return `<div class="item" data-s="${esc(q.symbol)}">
    <div class="grow"><div class="a">${esc(q.symbol)}<span class="tag">${srcTag(q)}</span>${badge}</div>
      <div class="b hottags">${tags}</div></div>
    ${mktRight(q, rightExtra)}
    <button class="x pinbtn" data-pin="${esc(q.symbol)}" title="Pin ke pantauan cepat">📌</button>
  </div>`;
}

function renderMarket(cfg, last) {
  const list = $('#mktList'), more = $('#mktMore'), info = $('#mktInfo');
  document.querySelectorAll('#mktTabs .chip').forEach((c) => c.classList.toggle('active', c.dataset.mkt === mktTab));
  const note = MKT_NOTE[mktTab]; $('#mktNote').textContent = typeof note === 'function' ? note(cfg) : note;
  const say = (t) => { list.innerHTML = `<div class="muted small">${t}</div>`; more.hidden = true; info.textContent = ''; };
  const items = last?.items || [];
  if (!items.length) return say('Belum ada data. Scan berjalan otomatis saat bursa buka.');
  const age = last ? Date.now() - last.at : Infinity;

  let rows;   // [{ html }]
  if (mktTab === 'gainer') {
    rows = items.filter((q) => q.pct > 0 && q.pct <= (cfg.mktMaxPct > 0 ? cfg.mktMaxPct : Infinity)).sort((a, b) => b.pct - a.pct).map((q) => ({
      html: mktRow(q, withConf(hotTags(q), q, cfg),
        (q.jump > 0 ? `<div class="pos small">⚡ +${q.jump.toFixed(1)}% / ±3 mnt</div>` : '')
        + (q.vol && q.vol.x >= 2 ? `<div class="${q.vol.buy ? 'pos' : 'muted'} small">📈 Vol ${q.vol.x.toFixed(1)}×</div>` : '')),
    }));
  } else if (mktTab === 'loser') {
    rows = items.filter((q) => q.pct < 0 && q.pct >= -(cfg.mktMaxPct > 0 ? cfg.mktMaxPct : Infinity)).sort((a, b) => a.pct - b.pct).map((q) => ({
      html: mktRow(q, withConf(hotTags(q), q, cfg),
        (q.jump < 0 ? `<div class="neg small">⚡ ${q.jump.toFixed(1)}% / ±3 mnt</div>` : '')
        + (q.vol && q.vol.x >= 2 ? `<div class="${q.vol.sell ? 'neg' : 'muted'} small">📉 Vol ${q.vol.x.toFixed(1)}×</div>` : '')),
    }));
  } else if (mktTab === 'whale') {
    const WI = { whaleIn: ['🐋', 'pos'], whaleDist: ['📤', 'neg'], swap: ['🔄', 'warnc'] };
    const sRp = (v) => `${v >= 0 ? '+' : '−'}${fmtRp(Math.abs(v))}`;
    rows = items.filter((q) => q.whale).sort((a, b) => (b.whale.last?.t ?? 0) - (a.whale.last?.t ?? 0) || Math.abs(b.whale.net) - Math.abs(a.whale.net)).map((q) => {
      const w = q.whale, l = w.last;
      const ev = l ? `<span class="wrap ${WI[l.type][1]}"><b>${WI[l.type][0]} ${esc(whaleLine({ type: l.type, whaleVal: l.value, whaleShare: l.share, brokers: l.brokers }))}</b> <span class="muted">${new Date(l.t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span></span><br>` : '';
      const tags = `${ev}Whale net <b class="${w.net >= 0 ? 'pos' : 'neg'}">${sRp(w.net)}</b>`
        + (w.buyers.length ? ` · beli ${esc(w.buyers.join(', '))}` : '') + (w.sellers.length ? ` · jual ${esc(w.sellers.join(', '))}` : '')
        + (w.accdist && w.accdist !== '-' ? ` · ${esc(w.accdist)}` : '');
      return { html: mktRow(q, tags) };
    });
  } else if (mktTab === 'surge') {
    rows = items.map((q) => ({ q, s: surge(q, cfg) })).filter((x) => x.s).sort((a, b) => b.s.x - a.s.x).map(({ q, s }) => {
      const [cls, lbl] = DIR[s.dir];
      return { html: mktRow(q, `💥 Vol <b>${s.x.toFixed(1)}×</b> normal · ${fmt(s.lots)} lot · ${fmtRp(s.value)} · <span class="${cls}"><b>${lbl}</b></span>`) };
    });
  } else {
    rows = items.map((q) => ({ q, d: dumpSignals(q, cfg) })).filter((x) => x.d).sort((a, b) => b.d.score - a.d.score).map(({ q, d }) => ({
      html: mktRow(q, d.signals.map(esc).join(' · '), '',
        `<span class="score ${d.score >= 60 ? 'neg' : d.score >= 35 ? 'warnc' : 'muted'}" title="Skor tekanan jual 0-100">${d.score}</span>`),
    }));
  }
  info.textContent = rows.length ? `· ${Math.min(mktShown, rows.length)} dari ${rows.length}` : '';
  if (!rows.length) return say(typeof MKT_EMPTY[mktTab] === 'function' ? MKT_EMPTY[mktTab](cfg) : MKT_EMPTY[mktTab]);
  more.hidden = rows.length <= mktShown;
  more.textContent = `Tampilkan ${Math.min(HOT_STEP, rows.length - mktShown)} lagi`;
  list.innerHTML = rows.slice(0, mktShown).map((r) => r.html).join('')
    + (age > 3 * 60 * 1000 ? `<div class="muted small">Data terakhir ${Math.round(age / 60000)} menit lalu.</div>` : '');
}

/* ---------- Evaluasi hasil alert ---------- */
let evalH = 15, evalF = false;
const TYPE_LBL = { jump: '⚡ Lonjakan harga', hot: '🔥 Naik harian', vol: '📈 Volume beli', dump: '🔻 Jual besar', surge: '💥 Transaksi melonjak', whaleIn: '🐋 Whale masuk', whaleDist: '📤 Distribusi', swap: '🔄 Pertukaran barang', level: '🔔 Level harga', supBounce: '↗ Mantul support', supNear: '🎯 Dekat support', supBreak: '⛔ Jebol support', flowIn: '🟢 HAKA beruntun', flowOut: '🔴 HAKI beruntun' };
const sgn = (v, d = 1) => `${v >= 0 ? '+' : ''}${v.toFixed(d)}%`;
// hasil per alert: pergerakan harga +5/15/30 menit perdagangan sesudah alert (searah alert = hijau)
function outTag(o) {
  if (!o) return '';
  const cells = HORIZONS.filter((h) => o.cp[h] != null).map((h) => {
    const v = o.cp[h], m = v * (o.dir || 1);
    return `<span class="${o.dir === 0 ? 'muted' : m >= 0.4 ? 'pos' : m <= -0.4 ? 'neg' : 'muted'}">${h}m <b>${sgn(v)}</b></span>`;
  });
  return `<div class="b outtag">${cells.length ? cells.join(' · ') : ''}${o.pend ? `${cells.length ? ' · ' : ''}<span class="muted">${cells.length ? 'dilacak…' : 'menunggu hasil…'}</span>` : ''}${o.pend || cells.length ? '' : '<span class="muted">tidak ada data</span>'}</div>`;
}
function renderEval(cfg, outs) {
  document.querySelectorAll('#evalH .chip').forEach((c) => c.classList.toggle('active', Number(c.dataset.h) === evalH));
  document.querySelectorAll('#evalF .chip').forEach((c) => c.classList.toggle('active', (c.dataset.f === '1') === evalF));
  const stats = outcomeStats(outs, { horizon: evalH, filtered: evalF, feePct: cfg.feePct }).sort((a, b) => b.n - a.n);
  const total = outs.filter((o) => !!o.filtered === evalF).length;
  $('#evalInfo').textContent = total ? `· ${total} alert dilacak` : '';
  $('#evalReset').hidden = !outs.length;
  $('#evalNote').textContent = `Alert dihitung menang kalau harga bergerak searah alert minimal ${cfg.feePct}% (setara biaya beli + jual) dalam +${evalH} menit jam perdagangan. Alert netral (💥 🔄) tidak dinilai menang atau kalah, hanya dicatat harganya naik atau turun. Hasil dari kurang dari 10 alert belum cukup untuk dipercaya. Angka ini hanya mengukur gerak harga setelah alert, bukan hasil trading nyata (slippage dan antrean belum dihitung).`;
  if (!stats.length) { $('#evalBox').innerHTML = `<div class="muted small">${total ? `Belum ada hasil untuk +${evalH} menit; alert masih dilacak.` : evalF ? 'Belum ada alert yang disaring.' : 'Belum ada alert yang bisa dievaluasi. Hasil muncul setelah alert dikirim dan waktunya lewat.'}</div>`; return; }
  const pooled = stats.filter((s) => s.hit !== null).reduce((a, s) => ({ n: a.n + s.n, w: a.w + s.win }), { n: 0, w: 0 });
  const rows = stats.map((s) => `<tr>
    <td>${esc(TYPE_LBL[s.type] || s.type)}</td><td class="r">${s.n}${s.n < 10 ? '<span class="muted">*</span>' : ''}</td>
    <td class="r">${s.hit === null ? `<span class="pos">↑${s.up}</span> <span class="neg">↓${s.down}</span>` : `<b class="${s.hit >= 0.55 ? 'pos' : s.hit < 0.4 ? 'neg' : ''}">${Math.round(s.hit * 100)}%</b>`}</td>
    <td class="r ${s.dir === 0 ? 'muted' : s.avg >= 0 ? 'pos' : 'neg'}">${s.dir === 0 ? sgn(s.avg, 2).replace('+', '±') : sgn(s.avg, 2)}</td>
    <td class="r muted">${sgn(s.avgMfe, 1)}</td></tr>`).join('');
  $('#evalBox').innerHTML = `<div class="card evalc"><table>
    <thead><tr><th>Jenis</th><th class="r">n</th><th class="r">Menang</th><th class="r">Rata²</th><th class="r" title="Rata-rata keuntungan maksimum searah alert selama pelacakan">Puncak</th></tr></thead>
    <tbody>${rows}</tbody></table>
    ${pooled.n ? `<div class="small muted">Gabungan alert bertarget arah: <b class="${pooled.w / pooled.n >= 0.5 ? 'pos' : 'neg'}">${Math.round((pooled.w / pooled.n) * 100)}%</b> menang dari ${pooled.n}.${pooled.n < 10 ? ' (sampel kecil)' : ''}</div>` : ''}</div>`;
}
$('#evalH').addEventListener('click', (e) => { const b = e.target.closest('[data-h]'); if (b) { evalH = Number(b.dataset.h); renderHot(); } });
$('#evalF').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { evalF = b.dataset.f === '1'; renderHot(); } });
$('#evalReset').addEventListener('click', async () => { if (confirm('Hapus semua data evaluasi alert?')) { await chrome.storage.local.remove(['hotOutcomes', 'hotFilt']); renderHot(); } });

async function renderHot() {
  const [cfg, st] = await Promise.all([getHotCfg(), chrome.storage.local.get(['hotLast', 'hotAlerts', 'hotStatus', 'hotOutcomes', 'hotFilt', 'supLast', 'hotState', 'supWatch'])]);
  const setVal = (id, v) => { const el = $(id); if (document.activeElement !== el) el.value = v; };
  setVal('#hotMinPct', cfg.minPct); setVal('#hotJumpPct', cfg.jumpPct);
  setVal('#hotFadeTk', cfg.fadeTk);
  setVal('#hotStopTk', cfg.stopTk); setVal('#hotRR', cfg.rr); setVal('#hotFee', cfg.feePct); setVal('#hotRisk', cfg.riskRp);
  setVal('#hotVolMult', cfg.volMult); setVal('#hotVolMin', cfg.volMinValue);
  setVal('#hotSupNear', cfg.supNearPct); setVal('#hotSupBounce', cfg.supBouncePct); setVal('#hotSupDays', cfg.supDays); $('#hotSupMkt').checked = cfg.supUseMarket; $('#hotSupBg').checked = cfg.supBg; $('#hotSupWatch').checked = cfg.supWatchAuto; setVal('#hotSupBreak', cfg.supBreakPct); $('#hotSupAlertNear').checked = cfg.supAlertNear;
  $('#hotUseWhale').checked = cfg.useWhale; $('#hotWhaleCfg').hidden = !cfg.useWhale; setVal('#hotWhaleMin', cfg.whaleMinValue);
  $('#hotUseVol').checked = cfg.useVol; $('#hotUseDump').checked = cfg.useDump; $('#hotVolCfg').hidden = !(cfg.useVol || cfg.useDump);

  const s = st.hotStatus;
  const upd = s?.at ? new Date(s.at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace(':', '.') : null;
  const ph = marketPhase();
  const day = s?.at && new Date(s.at).toDateString() !== new Date().toDateString() ? `${new Date(s.at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })} ` : '';
  const state = ph.open ? '<span class="pos">🟢 Live</span>' : `<span class="muted">${ph.phase === 'break' ? `Istirahat, lanjut ${ph.resume}` : 'Pasar tutup'}</span>`;
  const status = `${state}${upd ? ` · update ${day}${upd}` : ''}${s?.count !== undefined ? ` · ${s.count} saham dipantau` : ''}`;
  const extra = [];
  if (s?.error) extra.push(`<div class="err">${esc(s.error)}</div>`);
  if (s?.note) extra.push(`<div class="info">${esc(s.note)}</div>`);
  (s?.notes || []).forEach((n) => extra.push(`<div class="info">${esc(n)}</div>`));
  $('#hotStatus').innerHTML = `<div>${status}</div>${extra.length ? `<div class="stackm">${extra.join('')}</div>` : ''}`;

  renderTradeBook(cfg, st.hotLast);
  renderFlow(cfg, st.hotLast);
  renderWatch(cfg, st);
  renderSupport(cfg, st).catch((e) => { $('#supList').innerHTML = `<div class="err">${esc(e.message || String(e))}</div>`; });
  renderMarket(cfg, st.hotLast);

  const all = [...(st.hotLast?.items || [])];
  if (hotSort === 'pct') all.sort((a, b) => (b.pct ?? -999) - (a.pct ?? -999));
  else all.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || (b.pct ?? -999) - (a.pct ?? -999));
  document.querySelectorAll('#hotSort .chip').forEach((c) => c.classList.toggle('active', c.dataset.sort === hotSort));
  const items = all.slice(0, hotShown);
  $('#hotNowInfo').textContent = all.length ? `· ${items.length} dari ${all.length}` : '';
  const more = $('#hotMore');
  more.hidden = all.length <= hotShown;
  more.textContent = `Tampilkan ${Math.min(HOT_STEP, all.length - hotShown)} lagi`;
  plStat.now = { n: all.length, strong: all.filter((q) => confluence(q, cfg)?.kind === 'naik').length }; renderPlSum();
  $('#hotNow').innerHTML = items.map((q) => {
    const p = q.pct, hot = p !== null && p >= cfg.minPct, cd = condOf(q, cfg), v = pkVerdict(q, cfg, cd), sc = q.score;
    const why = [hotTags(q), q.jump > 0 ? `<span class="pos">⚡ +${q.jump.toFixed(1)}% / ±3 mnt</span>` : '', q.vol && q.vol.x >= 2 ? `<span class="${q.vol.x >= cfg.volMult ? 'pos' : 'muted'}">📈 Vol ${q.vol.x.toFixed(1)}×</span>` : ''].filter(Boolean).join(' · ');
    return `<div class="item pk pk-${v?.cls || 'muted'}" data-s="${esc(q.symbol)}">
      <div class="pk-ring ${scoreCls(sc)}" style="--v:${sc ?? 0}" title="Kekuatan 0-100"><b>${sc ?? '–'}</b></div>
      <div class="pk-id"><div class="pk-top"><b class="a">${hot ? '🔥 ' : ''}${esc(q.symbol)}</b><span class="tag">${srcTag(q)}</span>${v ? `<span class="pk-v ${v.cls}">${v.label}</span>` : ''}</div>${why ? `<div class="pk-why">${why}</div>` : ''}</div>
      <div class="pk-px"><b>${fmt(q.price)}</b><span class="${(p ?? 0) >= 0 ? 'pos' : 'neg'}">${pctTxt(p)}</span></div>
      <button class="x pinbtn" data-pin="${esc(q.symbol)}" title="Pin ke pantauan cepat">📌</button>
      ${pkPlan(q, cfg)}
      ${cd.c ? detail(condRows(cd.c)) : ''}
    </div>`;
  }).join('') || (st.hotLast ? `<div class="muted small">Belum ada data. Scan berjalan otomatis; tambahkan saham ke watchlist untuk ikut dipantau.</div>` : '');

  const outById = new Map((st.hotOutcomes || []).map((o) => [o.id, o]));
  const allAlerts = st.hotAlerts || [];
  $('#hotAlertsInfo').textContent = allAlerts.length ? `· ${Math.min(alertsShown, allAlerts.length)} dari ${allAlerts.length}` : '';
  const aMore = $('#hotAlertsMore');
  aMore.hidden = allAlerts.length <= alertsShown;
  aMore.textContent = `Tampilkan ${Math.min(HOT_STEP, allAlerts.length - alertsShown)} lagi`;
  $('#hotAlerts').innerHTML = allAlerts.slice(0, alertsShown).map((a) => `
    <div class="item" data-s="${esc(a.symbol)}">
      <div><div class="a">${esc(a.symbol)}</div><div class="b">${new Date(a.t).toLocaleTimeString('id-ID')} · ${esc(alertTxt(a))}</div>${outTag(outById.get(a.id))}</div>
      <div class="rt"><b>${fmt(a.price)}</b></div>
    </div>`).join('') || `<div class="muted small">Belum ada alert.</div>`;
  renderEval(cfg, st.hotOutcomes || []);
}


/* ---------- Sub-kategori tab Hot ---------- */
const HSUBS = ['radar', 'flow', 'sup', 'pantau', 'alert', 'set'];
function showHotSub(name, save = true) {
  if (!document.querySelector(`#hotSub [data-hsub="${name}"]`)) name = 'radar';   // tab lama yang sudah dihapus
  if (!HSUBS.includes(name)) name = 'radar';
  document.querySelectorAll('#hotSub .chip').forEach((c) => c.classList.toggle('active', c.dataset.hsub === name));
  document.querySelectorAll('.hsub').forEach((d) => d.classList.toggle('active', d.dataset.hsub === name));
  if (save) chrome.storage.local.set({ hotSub: name });
}
$('#hotCfgReset').addEventListener('click', async () => { if (confirm('Kembalikan semua pengaturan Hot ke default?')) { await chrome.storage.local.remove('hotCfg'); renderHot(); } });
$('#hotSub').addEventListener('click', (e) => { const b = e.target.closest('[data-hsub]'); if (b) showHotSub(b.dataset.hsub); });
chrome.storage.local.get('hotSub').then(({ hotSub }) => showHotSub(hotSub, false));

async function initHotTab() {
  hideBanner(); await markSeen(); await renderHot(); renderPins(); startPinPoll();
  const { hotLast } = await chrome.storage.local.get('hotLast');
  if (!hotLast || Date.now() - hotLast.at > 40000) listTick({ force: true });       // data basi: segarkan begitu tab dibuka
}

const BANNER_ICON = { vol: '📈', dump: '🔻', surge: '💥', whaleIn: '🐋', whaleDist: '📤', swap: '🔄', level: '🔔', supBounce: '↗', supNear: '🎯', supBreak: '⛔', flowIn: '🟢', flowOut: '🔴' };
const BANNER_SHORT = { whaleIn: 'Whale masuk', whaleDist: 'Distribusi', swap: 'Pertukaran barang' };
function showBanner(alerts) {
  const names = alerts.slice(0, 4).map((a) => (a.type === 'vol'
    ? `${a.symbol} Vol beli ${a.volX.toFixed(1)}×`
    : a.type === 'dump'
      ? `${a.symbol} Jual ${a.volX.toFixed(1)}×`
      : a.type === 'surge'
        ? `${a.symbol} Transaksi ${a.volX.toFixed(1)}×`
        : a.type === 'supBounce' || a.type === 'supNear' || a.type === 'supBreak'
          ? `${a.symbol} ${a.type === 'supBounce' ? 'mantul dari' : a.type === 'supBreak' ? 'jebol' : 'dekat'} support ${fmt(a.support)}`
        : a.type === 'flowIn' || a.type === 'flowOut'
          ? `${a.symbol} ${a.type === 'flowIn' ? 'HAKA' : 'HAKI'} ${a.flowRun} mnt ${fmtRp(a.flowVal)}`
        : BANNER_SHORT[a.type]
          ? `${a.symbol} ${BANNER_SHORT[a.type]} ${fmtRp(a.whaleVal)}`
          : `${a.symbol} +${(a.type === 'jump' ? a.jump : (a.pct ?? 0)).toFixed(1)}%`)).join(' · ');
  const types = new Set(alerts.map((a) => a.type));
  const icon = types.size === 1 && BANNER_ICON[[...types][0]] ? BANNER_ICON[[...types][0]] : '🔥';
  const el = $('#hotBanner');
  el.innerHTML = `<span>${icon} <b>${alerts.length} alert saham</b> · ${esc(names)}</span><button type="button" data-close title="Tutup">✕</button>`;
  el.hidden = false;
}
function hideBanner() { $('#hotBanner').hidden = true; }
$('#hotBanner').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) return hideBanner(); showTab('hot'); showHotSub('alert'); });

async function updateHotCount() {
  const { hotAlerts = [], hotSeenAt = 0 } = await chrome.storage.local.get(['hotAlerts', 'hotSeenAt']);
  const n = hotAlerts.filter((a) => a.t > hotSeenAt).length;
  const el = $('#hotCount'); el.hidden = !n; el.textContent = Math.min(n, 99);
}

$('#hotSort').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sort]'); if (!b) return;
  hotSort = b.dataset.sort; hotShown = HOT_STEP; renderHot();
});
$('#hotFadeTk').addEventListener('change', (e) => setHotCfg({ fadeTk: Math.round(numOr(e.target.value, 1, 20, 2)) }));
$('#hotStopTk').addEventListener('change', (e) => setHotCfg({ stopTk: Math.round(numOr(e.target.value, 1, 30, 3)) }));
$('#hotRR').addEventListener('change', (e) => setHotCfg({ rr: numOr(e.target.value, 1, 5, 1.5) }));
$('#hotFee').addEventListener('change', (e) => setHotCfg({ feePct: numOr(e.target.value, 0, 2, 0.4) }));
$('#hotRisk').addEventListener('change', (e) => setHotCfg({ riskRp: numOr(e.target.value, 0, 1e9, 0) }));
$('#swMore').addEventListener('click', () => { swShown += HOT_STEP; renderHot(); });
$('#supScan').addEventListener('click', supScan);
$('#supMore').addEventListener('click', () => { supShown += HOT_STEP; renderHot(); });
$('#plSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-pl-go]'); if (b) setPlView(b.dataset.plGo); });
$('#plSum').addEventListener('click', (e) => { const b = e.target.closest('[data-pl-tile]'); if (!b) return; const [v, t] = b.dataset.plTile.split(':'); setPlView(v, t); });
chrome.storage.local.get('hotPl').then(({ hotPl }) => { plView = hotPl === 'sup' ? 'sup' : 'now'; applyPlView(); });
$('#supTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-sup]'); if (!b) return; supTab = b.dataset.sup; supShown = HOT_STEP; renderHot(); });
$('#hotSupNear').addEventListener('change', (e) => setHotCfg({ supNearPct: numOr(e.target.value, 0.5, 15, 3) }));
$('#hotSupBounce').addEventListener('change', (e) => setHotCfg({ supBouncePct: numOr(e.target.value, 0.5, 20, 1.5) }));
$('#hotSupDays').addEventListener('change', (e) => setHotCfg({ supDays: Math.round(numOr(e.target.value, 1, 12, 5)) }));
$('#hotSupMkt').addEventListener('change', (e) => setHotCfg({ supUseMarket: e.target.checked }));
$('#hotSupWatch').addEventListener('change', (e) => setHotCfg({ supWatchAuto: e.target.checked }));
$('#hotSupBreak').addEventListener('change', (e) => setHotCfg({ supBreakPct: numOr(e.target.value, 0.2, 10, 1) }));
$('#hotSupBg').addEventListener('change', (e) => setHotCfg({ supBg: e.target.checked }));
$('#hotSupAlertNear').addEventListener('change', (e) => setHotCfg({ supAlertNear: e.target.checked }));
$('#hotAlertsMore').addEventListener('click', () => { alertsShown += HOT_STEP; renderHot(); });
$('#hotMore').addEventListener('click', () => { hotShown += HOT_STEP; renderHot(); });
$('#mktMore').addEventListener('click', () => { mktShown += HOT_STEP; renderHot(); });
$('#mktTabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mkt]'); if (!b) return;
  mktTab = b.dataset.mkt; mktShown = HOT_STEP; renderHot();
});
$('#hotVolMult').addEventListener('change', (e) => setHotCfg({ volMult: numOr(e.target.value, 2, 50, 5) }));
$('#hotWhaleMin').addEventListener('change', (e) => setHotCfg({ whaleMinValue: numOr(e.target.value, 50, 100000, 500) }));
$('#hotVolMin').addEventListener('change', (e) => setHotCfg({ volMinValue: numOr(e.target.value, 10, 100000, 100) }));
$('#hotMinPct').addEventListener('change', (e) => setHotCfg({ minPct: numOr(e.target.value, 0.5, 50, 5) }));
$('#hotJumpPct').addEventListener('change', (e) => setHotCfg({ jumpPct: numOr(e.target.value, 0.2, 20, 1.5) }));
[['#hotUseWhale', 'useWhale'], ['#hotUseVol', 'useVol'], ['#hotUseDump', 'useDump']]
  .forEach(([id, key]) => $(id).addEventListener('change', (e) => setHotCfg({ [key]: e.target.checked })));
$('#tab-hot').addEventListener('click', async (e) => {
  const sw = e.target.closest('[data-swdel]');
  if (sw) { e.stopPropagation(); return void (await removeWatch(sw.dataset.swdel)); }
  const pin = e.target.closest('[data-pin]');
  if (pin) { e.stopPropagation(); return pinSymbol(pin.dataset.pin); }
  const unpin = e.target.closest('[data-unpin]');
  if (unpin) { await removePin(unpin.dataset.unpin); pinData.delete(unpin.dataset.unpin); return renderPins(); }
  const open = e.target.closest('[data-open]');
  if (open) return openSymbol(open.dataset.open);
  if (e.target.closest('details')) return;   // buka/tutup "Lihat detail" tidak membuka analisis
  const it = e.target.closest('.item[data-s]');
  if (it) openSymbol(it.dataset.s);
});

// alert baru masuk -> banner langsung muncul (kalau tidak sedang di tab Hot)
chrome.storage.onChanged.addListener(async (c, area) => {
  if (area !== 'local') return;
  if (c.localWatchlist) { localWl = new Set(c.localWatchlist.newValue || []); refreshStars(); }
  if (c.hotAlerts) {
    const fresh = (c.hotAlerts.newValue || []).filter((a) => a.t > lastAlertT);
    if (fresh.length) {
      lastAlertT = Math.max(...fresh.map((a) => a.t));
      if (activeTab() === 'hot') markSeen(); else showBanner(fresh);
    }
  }
  if (c.supCache) supCacheMem = null;
  if (c.hotAlerts || c.hotSeenAt) updateHotCount();
  if (activeTab() === 'hot' && (c.hotLast || c.hotAlerts || c.hotStatus || c.hotCfg || c.hotOutcomes || c.hotFilt || c.supLast || c.supWatch)) renderHot();
});

const timeHM = (ms) => new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

/* ---------- Pantauan cepat (pin): refresh 5 dtk + peringatan fade ---------- */
const PIN_POLL_MS = 5000, PIN_VOL_MS = 20000, PIN_HIST_MS = 5 * 60 * 1000;
const pinData = new Map();            // simbol -> { hist, ob, press, vol, volAt, fade, err, notifiedAt }
let pinTimer = null, pinBusy = false, pinLast = 0;

async function pinSymbol(sym) {
  try { await addPin(sym); $('#pinMsg').innerHTML = ''; pollPins(true); }
  catch (err) { $('#pinMsg').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  renderPins();
}
$('#pinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const inp = $('#pinSymbol'); const v = inp.value; inp.value = '';
  await pinSymbol(v);
});

function startPinPoll() {
  if (pinTimer) return;
  pollPins(true);
  pinTimer = setInterval(() => pollPins(), PIN_POLL_MS);
}
function stopPinPoll() { clearInterval(pinTimer); pinTimer = null; }

function notifyFade(sym, d) {
  getHotCfg().then((cfg) => {
    if (!cfg.notify || !chrome.notifications) return;
    chrome.notifications.create(`fade-${sym}-${Date.now()}`, {
      type: 'basic', iconUrl: 'icons/icon128.png', priority: 2,
      title: `⚠ ${sym} mulai fade`, message: `${d.fade.reasons.join(' · ')}. Pertimbangkan keluar.`,
    });
  });
}

async function pollPins(force = false) {
  if (pinBusy || document.hidden) return;
  if (!force && !isMarketOpen() && Date.now() - pinLast < 30000) return;   // di luar jam bursa cukup tiap 30 dtk
  const pins = await getPins();
  for (const k of [...pinData.keys()]) if (!pins.includes(k)) pinData.delete(k);
  if (!pins.length) return renderPins();
  pinBusy = true; pinLast = Date.now();
  const cfg = await getHotCfg();
  try {
    await mapLimit(pins, 3, async (s) => {
      const d = pinData.get(s) || { hist: [], ob: null, press: null, vol: null, volAt: 0, fade: null, err: '', notifiedAt: 0 };
      pinData.set(s, d);
      try {
        const ob = await fetchOb(s);
        d.err = ''; d.ob = ob;
        if (!ob.empty && ob.close > 0) {
          d.press = pressure(ob);
          d.hist.push({ t: Date.now(), price: ob.close, bidAsk: d.press.bidAsk });
          const cut = Date.now() - PIN_HIST_MS;
          while (d.hist.length && d.hist[0].t < cut) d.hist.shift();
        }
        if (isMarketOpen() && Date.now() - d.volAt > PIN_VOL_MS) {      // volume intraday tiap ±20 dtk (hemat request)
          d.volAt = Date.now();
          try { d.vol = detectVolume(await fetchIntradayToday(s), cfg); } catch (e) { if (e instanceof TokenError) throw e; }
        }
        const prev = d.fade?.state;
        d.fade = fadeCheck(d.hist, Date.now() - d.volAt < 60000 ? d.vol : null, cfg);
        if (d.fade.state === 'fade' && prev !== 'fade' && Date.now() - d.notifiedAt > 60000) { d.notifiedAt = Date.now(); notifyFade(s, d); }
      } catch (e) {
        d.err = e.message;
        if (e instanceof TokenError) refreshToken();
      }
    });
  } finally { pinBusy = false; renderPins(); }
}

const FADE_UI = {
  fade: ['neg', '⚠ FADE'], waspada: ['warnc', 'Waspada'], kuat: ['pos', 'Kuat'], netral: ['muted', 'Netral'], wait: ['muted', 'Mengumpulkan data…'],
};
function sparkline(hist) {
  if (hist.length < 2) return '';
  const ps = hist.map((h) => h.price), lo = Math.min(...ps), hi = Math.max(...ps), span = hi - lo || 1;
  const pts = hist.map((h, i) => `${((i / (hist.length - 1)) * 118 + 1).toFixed(1)},${(22 - ((h.price - lo) / span) * 20).toFixed(1)}`).join(' ');
  const up = ps.at(-1) >= ps[0];
  return `<svg class="spark" viewBox="0 0 120 24" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="var(${up ? '--good' : '--bad'})" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

async function renderPins() {
  const pins = await getPins(), box = $('#pinList');
  if (!pins.length) { box.innerHTML = `<div class="muted small">Belum ada saham dipin. Tekan 📌 di kartu saham hot (maks. ${PIN_MAX}).</div>`; return; }
  box.innerHTML = pins.map((s) => {
    const d = pinData.get(s), ob = d?.ob;
    const [cls, label] = FADE_UI[d?.fade?.state || 'wait'];
    const state = d?.fade?.state || 'wait';
    const lots = (v) => fmt(Math.round(v / 100));
    const rows = ob && !ob.empty ? Array.from({ length: 3 }, (_, i) => {
      const b = ob.bids[i], o = ob.offers[i];
      return `<tr><td class="r">${b ? lots(b.volume) : ''}</td><td class="pb r">${b ? fmt(b.price) : ''}</td><td class="sep"></td><td class="po">${o ? fmt(o.price) : ''}</td><td>${o ? lots(o.volume) : ''}</td></tr>`;
    }).join('') : '';
    const pct = ob?.pct, p = d?.press;
    const meta = [p?.bidAsk != null ? `Bid ${p.bidAsk >= 99 ? '∞' : p.bidAsk.toFixed(1) + '×'}` : null, p?.spreadTk != null ? `spread ${p.spreadTk} tick` : null].filter(Boolean).join(' · ');
    return `<div class="pin st-${state}">
      <div class="pin-top">
        <div><b class="pin-sym">${esc(s)}</b> <span class="pill ${cls}">${label}</span></div>
        <div class="rt">${ob?.close ? `<b>${fmt(ob.close)}</b>` : '<span class="muted">-</span>'}${pct == null ? '' : ` <span class="${pct >= 0 ? 'pos' : 'neg'} small"><b>${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%</b></span>`}</div>
        <button class="x" data-open="${esc(s)}" title="Buka di Analisis">↗</button>
        <button class="x" data-unpin="${esc(s)}" title="Lepas pin">✕</button>
      </div>
      ${d ? sparkline(d.hist) : ''}
      ${d?.fade?.reasons?.length ? `<div class="small ${cls}">${esc(d.fade.reasons.join(' · '))}</div>` : ''}
      ${d?.err ? `<div class="small neg">${esc(d.err)}</div>` : ob?.empty ? `<div class="small muted">Orderbook kosong (market tutup / belum buka).</div>` : ''}
      ${meta ? `<div class="small muted">${meta}</div>` : ''}
      ${rows ? `<table class="pin-ob"><tbody>${rows}</tbody></table>` : ''}
    </div>`;
  }).join('');
}


/* ---------- Screener: Quarter Growth ---------- */
const QG = { data: null, sort: { k: 'pct', dir: -1 }, filter: 'all', q: '', shown: 50, abort: null, inited: false };
const QG_COLS = [
  { k: 'symbol', t: 'Saham', l: true }, { k: 'price', t: 'Harga' }, { k: 'pct', t: 'Chg' },
  { k: 'labaYoy', t: 'Laba YoY' }, { k: 'omzetYoy', t: 'Omzet YoY' }, { k: 'qkey', t: 'Kuartal' },
];
const qgPct = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? '-' : `${v > 0 ? '+' : ''}${v.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d })}%`);
const qgCls = (v) => (v === null || v === undefined ? 'muted' : v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted');
const qgVal = (it, k) => (k === 'qkey' ? it.y * 10 + it.q : it[k]);

function qgRows() {
  const d = QG.data; if (!d) return [];
  const needle = QG.q.trim().toLowerCase();
  let rows = d.items.filter((it) => {
    if (QG.filter === 'rep' && !it.reported) return false;
    if (QG.filter === 'rev' && !(it.omzetYoy > 0)) return false;
    return !needle || it.symbol.toLowerCase().includes(needle) || it.name.toLowerCase().includes(needle);
  });
  const { k, dir } = QG.sort;
  rows = rows.slice().sort((a, b) => {
    const x = qgVal(a, k), y = qgVal(b, k);
    if (typeof x === 'string' || typeof y === 'string') return dir * String(x).localeCompare(String(y)) * -1;   // kode: dir -1 = A-Z
    if (x === null || x === undefined) return 1;      // data kosong selalu di bawah
    if (y === null || y === undefined) return -1;
    return dir * (x - y) || a.symbol.localeCompare(b.symbol);
  });
  return rows;
}

function renderQG() {
  const d = QG.data;
  const colHead = QG_COLS.map((c) => {
    const on = QG.sort.k === c.k;
    return `<th class="${c.l ? 'l ' : ''}${on ? 'on' : ''}" data-qgs="${c.k}">${c.t} <span class="ar">${on ? (QG.sort.dir < 0 ? '▾' : '▴') : '⇅'}</span></th>`;
  }).join('');
  const head = `<thead><tr><th class="l">#</th>${colHead}<th></th></tr></thead>`;
  if (!d || !d.withData) {
    $('#qgInfo').textContent = '';
    $('#qgTbl').innerHTML = `<div class="qgempty muted small">Belum ada data. Pemindaian laporan keuangan kuartalan berjalan otomatis saat tab ini dibuka; bila belum jalan, klik <b>Pindai sekarang</b> (pemindaian pertama beberapa menit).</div>`;
    $('#qgMore').hidden = true; $('#qgSortInfo').textContent = ''; return;
  }
  const rows = qgRows();
  const tq = d.target ? `Q${d.target.q} ${d.target.y}` : '';
  const rep = d.items.filter((x) => x.reported).length;
  $('#qgInfo').textContent = `· ${fmt(d.items.length)} saham · laba kuartal naik dibanding kuartal sama tahun lalu${tq ? ` · ${fmt(rep)} sudah lapor ${tq}` : ''}`;
  const name = { symbol: 'kode', price: 'harga', pct: 'perubahan harga', labaYoy: 'laba YoY', omzetYoy: 'omzet YoY', qkey: 'kuartal' }[QG.sort.k];
  $('#qgSortInfo').textContent = QG.sort.k === 'symbol' ? 'Urut: kode A–Z' : `Urut: ${name} ${QG.sort.dir < 0 ? 'tertinggi' : 'terendah'}`;
  if (!rows.length) { $('#qgTbl').innerHTML = `<div class="qgempty muted small">Tidak ada saham yang cocok dengan filter.</div>`; $('#qgMore').hidden = true; return; }
  const body = rows.slice(0, QG.shown).map((it, i) => `<tr data-qgsym="${esc(it.symbol)}">
    <td class="n l">${i + 1}</td>
    <td class="l"><div class="qgsym"><div class="qgav"><span>${esc(it.symbol.slice(0, 2))}</span>${it.logo ? `<img src="${esc(it.logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />` : ''}</div><div><b>${esc(it.symbol)}</b>${it.name ? `<span class="nm">${esc(it.name)}</span>` : ''}</div></div></td>
    <td><b>${fmt(it.price)}</b></td>
    <td class="${qgCls(it.pct)}">${qgPct(it.pct, 2)}</td>
    <td class="${qgCls(it.labaYoy)}"><b>${qgPct(it.labaYoy)}</b></td>
    <td class="${qgCls(it.omzetYoy)}">${qgPct(it.omzetYoy)}</td>
    <td class="q${it.reported ? '' : ' old'}" ${it.reported ? '' : 'title="Belum melaporkan kuartal terbaru"'}>${esc(it.label)}</td>
    <td class="st"><button type="button" data-star="${esc(it.symbol)}" data-short="1" title="Tambah/hapus dari watchlist">${starText(it.symbol, true)}</button></td>
  </tr>`).join('');
  $('#qgTbl').innerHTML = `<table>${head}<tbody>${body}</tbody></table>`;
  const left = rows.length - QG.shown;
  $('#qgMore').hidden = left <= 0; $('#qgMore').textContent = `Tampilkan ${Math.min(50, left)} lagi (${fmt(left)} tersisa)`;
}

async function refreshQG() {
  QG.data = await loadQuarterGrowth();
  const at = QG.data.at;
  if (!QG.abort) $('#qgStatus').textContent = at ? `Diperbarui ${new Date(at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })} · ${fmt(QG.data.withData)} saham punya laporan kuartalan dari ${fmt(QG.data.scanned)} kode yang dipindai.` : '';
  renderQG();
}

async function runQG(force = false) {
  if (QG.abort) return;
  const ctl = new AbortController(); QG.abort = ctl;
  $('#qgScan').hidden = true; $('#qgStop').hidden = false; $('#qgBar').hidden = false;
  let lastPaint = 0;
  try {
    const res = await scanQuarterGrowth({
      force, signal: ctl.signal,
      onProgress: (done, total, sym, phase) => {
        $('#qgStatus').textContent = `Membaca ${phase === 'laporan' ? 'laporan keuangan' : 'harga & nama'} ${sym} · ${fmt(done)}/${fmt(total)}`;
        $('#qgBarFill').style.width = `${total ? Math.round((done / total) * 100) : 100}%`;
        if (Date.now() - lastPaint > 4000) { lastPaint = Date.now(); refreshQG().catch(() => {}); }   // daftar terisi bertahap selama scan
      },
    });
    QG.abort = null;
    await refreshQG();
    $('#qgStatus').textContent += res.aborted ? ' · dihentikan, hasil sementara tersimpan.' : res.failed ? ` · ${res.failed} kode gagal dibaca (coba pindai lagi).` : '';
  } catch (e) {
    QG.abort = null; await refreshQG();
    $('#qgStatus').textContent = `Gagal: ${e.message}`;
  } finally {
    QG.abort = null; $('#qgScan').hidden = false; $('#qgStop').hidden = true; $('#qgBar').hidden = true;
  }
}

async function initScreener() {
  const sxCat = await initScreeners(initScreener, openSymbol);
  if (!QG.inited) {
    QG.inited = true;
    $('#qgScan').addEventListener('click', () => runQG(false));
    $('#qgStop').addEventListener('click', () => QG.abort?.abort());
    $('#qgSearch').addEventListener('input', (e) => { QG.q = e.target.value; QG.shown = 50; renderQG(); });
    $('#qgFilter').addEventListener('click', (e) => {
      const b = e.target.closest('[data-qgf]'); if (!b) return;
      QG.filter = b.dataset.qgf; QG.shown = 50;
      document.querySelectorAll('#qgFilter .chip').forEach((c) => c.classList.toggle('active', c === b)); renderQG();
    });
    $('#qgSortReset').addEventListener('click', (e) => { e.preventDefault(); QG.sort = { k: 'pct', dir: -1 }; QG.shown = 50; renderQG(); });
    $('#qgMore').addEventListener('click', () => { QG.shown += 50; renderQG(); });
    // logo gagal dimuat -> buang gambar, inisial di bawahnya tetap tampil (event error tidak bubble, jadi pakai capture)
    $('#qgTbl').addEventListener('error', (e) => {
      const img = e.target; if (img.tagName !== 'IMG') return;
      const std = logoUrl(img.closest('tr')?.dataset.qgsym || '');
      if (img.src !== std && !img.dataset.retry) { img.dataset.retry = '1'; img.src = std; } else img.remove();   // URL dari info rusak -> alamat standar -> inisial
    }, true);
    $('#qgTbl').addEventListener('click', (e) => {
      const th = e.target.closest('[data-qgs]');
      if (th) {
        const k = th.dataset.qgs;
        QG.sort = QG.sort.k === k ? { k, dir: -QG.sort.dir } : { k, dir: -1 };   // klik pertama: terbesar dulu (kode: A–Z)
        QG.shown = 50; return renderQG();
      }
      if (e.target.closest('[data-star]')) return;     // bintang ditangani handler watchlist global
      const tr = e.target.closest('[data-qgsym]'); if (tr) openSymbol(tr.dataset.qgsym);
    });
    $('#qgExtraSave').addEventListener('click', async () => {
      const list = await setExtra($('#qgExtra').value.split(/[\s,;]+/));
      $('#qgExtra').value = list.join(' ');
      $('#qgStatus').textContent = `${list.length} kode tambahan tersimpan. Klik Pindai sekarang untuk memuatnya.`;
    });
    $('#qgExtra').value = (await getExtra()).join(' ');
  }
  await refreshQG();
  const stale = !QG.data?.at || Date.now() - QG.data.at > 12 * 3600 * 1000;
  if (sxCat === 'qg' && stale && !QG.abort) runQG(false);      // data kosong / basi: mulai otomatis begitu tab dibuka
}
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.qgExtra) getExtra().then((l) => { const el = $('#qgExtra'); if (el && document.activeElement !== el) el.value = l.join(' '); }); });

/* ---------- Init ---------- */
(async function init() {
  $('#fromDate').value = $('#toDate').value = getDefaultDate();
  markPreset();
  await refreshToken();
  await loadLocalSet();
  const { hotAlerts = [] } = await chrome.storage.local.get('hotAlerts');
  lastAlertT = Math.max(0, ...hotAlerts.map((a) => a.t));
  updateHotCount();
  showTab('pasar');                          // halaman pertama = Pasar (Hot dimuat saat tabnya dibuka)
})();

/* ---------- Segarkan daftar Hot saat panel terbuka & Pantau OFF ----------
   Kalau Pantau ON, alarm di background.js yang scan (dan hasilnya otomatis muncul di sini lewat storage.onChanged).
   Kalau OFF, panel sendiri menyegarkan daftar (tanpa alert/notifikasi) selama tab Hot terbuka dan bursa buka. */
const LIST_MS = 30000;
async function listTick({ force = false } = {}) {
  if (document.hidden || activeTab() !== 'hot') return;
  if (!force && !isMarketOpen()) return;          // pembukaan tab (force) tetap memuat data terakhir walau bursa tutup
  try {
    const { hotLast } = await chrome.storage.local.get('hotLast');
    if (!hotLast || Date.now() - hotLast.at > 45000) {   // alarm background sudah scan tiap ±30 dtk; ini hanya menutup data basi
      if (!hotLast) $('#hotStatus').innerHTML = '<div class="muted">Memuat data saham…</div>';
      await scanOnce({ manual: true, quiet: true });
      await renderHot();
    }
  } catch { /* status error ditulis scanOnce ke hotStatus */ }
}
setInterval(listTick, LIST_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) listTick(); });

/* ---------- Pengaturan: pembaruan aplikasi (hanya di Android) ---------- */
(() => {
  const N = window.StrackerNative;
  if (!N) return;
  const ver = chrome.runtime.getManifest().version || '';
  const code = (v) => { const [a, b, c] = v.split('.').map(Number); return a * 10000000 + b * 100000 + c; };
  const name = (n) => `${Math.floor(n / 10000000)}.${Math.floor(n / 100000) % 100}.${n % 100000}`;
  const btn = $('#updBtn'), go = $('#updGo'), msg = $('#updMsg');
  let action = null, timer = 0;
  $('#updCard').hidden = false;
  $('#updVer').textContent = `Versi terpasang ${ver}`;
  const offer = (text, label, fn) => { msg.textContent = text; go.textContent = label; go.hidden = false; action = fn; };
  // APK lama belum punya checkUpdate: arahkan pasang APK baru
  if (!N.checkUpdate) { msg.textContent = 'Pasang APK terbaru untuk memakai fitur ini.'; btn.hidden = true; return; }
  function check() {
    btn.disabled = true; go.hidden = true; msg.textContent = 'Memeriksa…';
    clearTimeout(timer);
    timer = setTimeout(() => { btn.disabled = false; msg.textContent = 'Belum ada jawaban. Coba lagi.'; }, 60000);
    N.checkUpdate();
  }
  window.addEventListener('st-update', ({ detail: r }) => {
    clearTimeout(timer); btn.disabled = false;
    if (r.state === 'off') msg.textContent = 'Build ini tidak terhubung ke GitHub.';
    else if (r.state === 'error') msg.textContent = /404/.test(r.why || '')
      ? 'File pembaruan belum ada di rilis GitHub (HTTP 404).'
      : `Gagal memeriksa${r.why ? `: ${r.why}` : ''}. Coba lagi.`;
    else if (r.latest <= code(ver)) msg.textContent = 'Sudah versi terbaru.';
    else if (r.state === 'bad') msg.textContent = `Versi ${name(r.latest)} gagal dibuka di HP ini, jadi dilewati. Tunggu pembaruan berikutnya.`;
    else if (r.state === 'apk') offer(`New Update ${name(r.latest)}: perlu pasang APK baru.`, 'Unduh APK', () => N.openExternal(r.page));
    else offer(`New Update ${name(r.latest)} version siap dipakai.`, 'Terapkan sekarang', () => N.applyUpdate());
  });
  btn.addEventListener('click', check);
  go.addEventListener('click', () => action?.());
  check();
})();

/* ---------- Analisis di HP: grafik + ringkasan harga di atas tombol Teknikal/Fundamental ---------- */
$('#anBack').addEventListener('click', () => showTab('pasar'));
$('#drawBtn').addEventListener('click', (e) => e.currentTarget.setAttribute('aria-pressed', String($('#sec-chart').classList.toggle('drawing'))));
if (window.matchMedia('(max-width: 767px)').matches) {
  document.querySelectorAll('#rangeChips .chip').forEach((c) => c.classList.toggle('active', c.dataset.range === '1M'));
  $('#anHero').append($('#sec-chart'));
  $('#sec-ta').after($('#anStats'));   // analisis langsung di bawah chart, data harga sesudahnya
  window.dispatchEvent(new Event('resize'));
}

/* ---------- Chart: pratinjau -> layar penuh ---------- */
{
  const sec = $('#sec-chart'), mark = document.createComment('chart');
  const head = document.createElement('div'); head.className = 'full-head';
  head.innerHTML = '<b></b><button type="button" aria-label="Tutup layar penuh">✕</button>';
  sec.prepend(head);
  const open = document.createElement('button'); open.type = 'button'; open.id = 'chartOpen';
  open.innerHTML = '<span>⛶ Detail</span>';
  sec.querySelector('.tv').append(open);   // di bawah chart, tidak menimpa candle
  const full = document.createElement('button'); full.type = 'button'; full.className = 'chip'; full.textContent = '⛶';
  full.title = 'Layar penuh'; full.setAttribute('aria-label', 'Layar penuh');
  sec.querySelector('.tv-acts').prepend(full);

  const setFull = (on) => {
    if (on === sec.classList.contains('full')) return false;
    if (on) {
      head.querySelector('b').textContent = isIndex(chartState.symbol) ? 'IHSG' : chartState.symbol || 'Chart';
      sec.before(mark); document.body.append(sec);
    } else {
      chartState.api?.draw.setTool('cursor');
      mark.replaceWith(sec);
    }
    sec.classList.toggle('full', on); document.body.classList.toggle('chart-full', on);
    syncPreview();
    return true;
  };
  open.addEventListener('click', () => setFull(true));
  full.addEventListener('click', () => setFull(!sec.classList.contains('full')));
  head.querySelector('button').addEventListener('click', () => setFull(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setFull(false); });
  window.strackerBack = () => setFull(false) || (activeTab() === 'analisis' && (showTab('pasar'), true));   // tombol kembali Android
}
