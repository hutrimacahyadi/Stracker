// Kartu IHSG di halaman awal tab Pasar: harga, perubahan, chart intraday (area), dan ringkasan OHLC.
// Sumber: candle intraday 1 menit IHSG (chartbit) + candle harian untuk penutupan kemarin. Tanpa data intraday
// (mis. bursa libur panjang atau endpoint kosong), kartu tetap menampilkan harga harian tanpa chart.
import { fetchIntraday, fetchIntradayToday, fetchHistory, lastSession, TokenError } from './stockbit.js';
import { loadData, saveData, savedLabel } from './cache.js';
import { marketPhase } from './market.js';

const SYM = 'IHSG';
const W = 360, H = 196, PL = 8, PR = 52, PT = 10, PB = 22;          // geometri viewBox chart
const LIVE_MS = 2000;                                   // jeda antar pembaruan saat bursa buka
const st = { at: 0, busy: false, data: null, err: '', pts: [], hover: false, fails: 0, timer: null };
const nf = (v, d = 2) => Number(v).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hm = (sec) => { const m = Math.floor((sec % 86400) / 60); return `${String(Math.floor(m / 60)).padStart(2, '0')}.${String(m % 60).padStart(2, '0')}`; };
const big = (v) => (v >= 1e12 ? `${nf(v / 1e12, 2)} T` : v >= 1e9 ? `${nf(v / 1e9, 1)} M` : v >= 1e6 ? `${nf(v / 1e6, 1)} Jt` : nf(v, 0));
const dayLabel = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('id-ID', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });

// Sesi bursa (menit sejak 00:00 WIB). Jumat istirahat lebih panjang. Jeda siang tidak punya lebar di sumbu X.
function sess(dayIso) {
  const fri = new Date(`${dayIso}T00:00:00Z`).getUTCDay() === 5;
  const a = fri ? [540, 690] : [540, 720], b = fri ? [840, 960] : [810, 960];
  return { a, b, total: (a[1] - a[0]) + (b[1] - b[0]) };
}
function frac(m, s) {
  if (m <= s.a[0]) return 0;
  if (m <= s.a[1]) return (m - s.a[0]) / s.total;
  if (m <= s.b[0]) return (s.a[1] - s.a[0]) / s.total;
  return ((s.a[1] - s.a[0]) + Math.min(m, s.b[1]) - s.b[0]) / s.total;
}
const isoDay = (d) => d.toISOString().slice(0, 10);

function summarize(dayIso, day, prev) {
  return {
    dayIso, day, prev, last: day.at(-1).close, open: day[0].open,
    high: Math.max(...day.map((x) => x.high)), low: Math.min(...day.map((x) => x.low)),
    vol: day.reduce((a, x) => a + (x.volume || 0), 0), val: day.reduce((a, x) => a + (x.value || 0), 0),
    lastSec: day.at(-1).time,
  };
}

// Pembaruan live: hanya candle hari ini; digabung per menit ke data yang sudah ada (menit berjalan ditimpa).
async function liveUpdate() {
  const d = st.data;
  const rows = await fetchIntradayToday(SYM);
  const fresh = rows.filter((x) => x.day === d.dayIso);
  if (!fresh.length) return false;
  const m = new Map(d.day.map((x) => [x.time, x]));
  for (const x of fresh) m.set(x.time, x);
  const day = [...m.values()].sort((a, b) => a.time - b.time);
  const next = summarize(d.dayIso, day, d.prev);
  const changed = next.lastSec !== d.lastSec || next.last !== d.last || next.high !== d.high || next.low !== d.low;
  st.data = next;
  return changed;
}

async function load() {
  const today = new Date(), from = new Date(today.getTime() - 14 * 864e5);
  let failed = null;   // salah satu sumber boleh gagal; kalau dua-duanya kosong, tampilkan penyebab aslinya
  const soft = (e) => { if (e instanceof TokenError) throw e; failed = e; return []; };
  const [intra, daily] = await Promise.all([
    fetchIntraday(SYM).catch(soft),
    fetchHistory(SYM, isoDay(from), isoDay(today), { maxPages: 2 }).catch(soft),
  ]);
  const day = lastSession(intra);
  if (day.length) {
    const dayIso = day[0].day;
    const prevC = [...daily].reverse().find((c) => String(c.time).slice(0, 10) < dayIso);
    return summarize(dayIso, day, prevC?.close ?? null);
  }
  if (daily.length) {
    const l = daily.at(-1), p = daily.at(-2);
    return { dayIso: String(l.time).slice(0, 10), day: [], prev: p?.close ?? null, last: l.close, open: l.open, high: l.high, low: l.low, vol: l.volume || 0, val: 0, lastSec: null };
  }
  if (failed) throw failed;
  throw new Error('Data IHSG belum tersedia dari Stockbit untuk akun ini.');
}

function chartSvg(d) {
  const s = sess(d.dayIso), up = d.prev == null || d.last >= d.prev, col = up ? 'var(--good)' : 'var(--bad)';
  const closes = d.day.map((x) => x.close);
  let lo = Math.min(...closes), hi = Math.max(...closes);
  if (d.prev != null) { lo = Math.min(lo, d.prev); hi = Math.max(hi, d.prev); }
  const pad = Math.max((hi - lo) * 0.12, hi * 0.0005);
  lo -= pad; hi += pad;
  const X0 = PL, X1 = W - PR, Y0 = PT, Y1 = H - PB;
  const x = (sec) => X0 + frac(((sec % 86400) / 60), s) * (X1 - X0);
  const y = (v) => Y1 - ((v - lo) / (hi - lo)) * (Y1 - Y0);
  st.pts = d.day.map((c) => ({ x: x(c.time), y: y(c.close), t: c.time, v: c.close }));
  const line = st.pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  const area = `${line}L${st.pts.at(-1).x.toFixed(1)} ${Y1}L${st.pts[0].x.toFixed(1)} ${Y1}Z`;
  const ticks = [lo + (hi - lo) * 0.1, lo + (hi - lo) * 0.37, lo + (hi - lo) * 0.63, lo + (hi - lo) * 0.9];
  const gy = ticks.map((v) => `<line x1="${X0}" x2="${X1}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="mi-grid"/><text x="${W - PR + 6}" y="${(y(v) + 3.5).toFixed(1)}" class="mi-ax">${nf(v, 0)}</text>`).join('');
  const tm = [[540, '09.00'], [600, '10.00'], [660, '11.00'], [s.b[0], hm(s.b[0] * 60)], [900, '15.00'], [960, '16.00']];
  const gx = tm.filter(([m]) => m !== 660 || s.a[1] > 660).map(([m, l], i, a) => {
    const px = X0 + frac(m, s) * (X1 - X0), anchor = i === 0 ? 'start' : i === a.length - 1 ? 'end' : 'middle';
    return `<text x="${px.toFixed(1)}" y="${H - 6}" class="mi-ax" text-anchor="${anchor}">${l}</text>`;
  }).join('');
  const brk = `<line x1="${(X0 + frac(s.a[1], s) * (X1 - X0)).toFixed(1)}" x2="${(X0 + frac(s.a[1], s) * (X1 - X0)).toFixed(1)}" y1="${Y0}" y2="${Y1}" class="mi-brk"/>`;
  const pv = d.prev == null ? '' : `<line x1="${X0}" x2="${X1}" y1="${y(d.prev).toFixed(1)}" y2="${y(d.prev).toFixed(1)}" class="mi-prev"/>
    <rect x="${W - PR + 2}" y="${(y(d.prev) - 8).toFixed(1)}" width="${PR - 4}" height="16" rx="4" class="mi-chip"/><text x="${W - PR / 2}" y="${(y(d.prev) + 3.5).toFixed(1)}" class="mi-chipt" text-anchor="middle">${nf(d.prev, 0)}</text>`;
  const lp = st.pts.at(-1);
  return `<svg class="mi-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik intraday IHSG" style="--c:${col}">
    <defs><linearGradient id="miFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".28"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    ${gy}${brk}${pv}
    <path d="${area}" fill="url(#miFill)"/><path d="${line}" class="mi-line" stroke="${col}"/>
    <circle cx="${lp.x.toFixed(1)}" cy="${lp.y.toFixed(1)}" r="3.4" fill="${col}"/>
    <line id="miCx" class="mi-cx" y1="${Y0}" y2="${Y1}" x1="0" x2="0" visibility="hidden"/><circle id="miCd" r="3.6" fill="${col}" stroke="var(--card)" stroke-width="1.5" visibility="hidden"/>
    ${gx}
  </svg>`;
}

export function renderPasarIndex() {
  const body = document.getElementById('miBody'), stat = document.getElementById('miStatus');
  if (!body) return;
  const ph = marketPhase();
  if (stat) stat.textContent = ph.open ? 'Pasar buka' : ph.phase === 'break' ? `Istirahat · lanjut ${ph.resume}` : 'Pasar tutup';
  stat?.classList.toggle('on', ph.open);
  if (st.hover) return;                                  // jangan menimpa chart yang sedang disentuh
  const d = st.data;
  if (!d) {
    body.innerHTML = st.err ? `<div class="err">${esc(st.err)}</div><button type="button" class="ghost retry" data-mi-retry>Coba lagi</button>` : '<div class="muted small"><span class="spin"></span>Memuat IHSG…</div>';
    return;
  }
  const chg = d.prev != null ? d.last - d.prev : null, pct = d.prev ? (chg / d.prev) * 100 : null;
  const cls = chg == null ? '' : chg >= 0 ? 'pos' : 'neg', sgn = chg >= 0 ? '+' : '−';
  const stat6 = [['Prev close', d.prev != null ? nf(d.prev) : '-'], ['Open', nf(d.open)], ['High', nf(d.high)], ['Low', nf(d.low)],
    ['Volume', d.vol ? `${big(d.vol)} lbr` : '-'], ['Nilai', d.val ? `Rp ${big(d.val)}` : '-']];
  body.innerHTML = `
    <div class="mi-px"><b id="miPx">${nf(d.last)}</b></div>
    <div class="mi-chg ${cls}" id="miChg">${chg == null ? '' : `<span>${sgn}${nf(Math.abs(chg))}</span><span class="mi-pill">${chg >= 0 ? '▲' : '▼'} ${nf(Math.abs(pct))}%</span>`}<span class="muted">${d.lastSec ? `Data ${hm(d.lastSec)} WIB · ` : ''}${dayLabel(d.dayIso)}${st.savedAt ? ` · ${savedLabel(st.savedAt)}` : ''}</span></div>
    ${d.day.length ? `<div class="mi-chart">${chartSvg(d)}</div>` : '<div class="muted small mi-nochart">Chart intraday belum tersedia; menampilkan data harian.</div>'}
    ${d.high > d.low ? `<div class="mi-range"><span>${nf(d.low)}</span><div><i style="left:${Math.min(100, Math.max(0, ((d.last - d.low) / (d.high - d.low)) * 100)).toFixed(1)}%"></i></div><span>${nf(d.high)}</span></div>` : ''}
    <div class="mi-stats">${stat6.map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('')}</div>`;
  bindHover(d);
  const px = document.getElementById('miPx');
  if (px && st.flash) { px.classList.remove('tk-up', 'tk-dn'); void px.offsetWidth; px.classList.add(st.flash > 0 ? 'tk-up' : 'tk-dn'); st.flash = 0; }
}

function bindHover(d) {
  const svg = document.querySelector('#miBody .mi-svg');
  if (!svg || !st.pts.length) return;
  const cx = svg.querySelector('#miCx'), cd = svg.querySelector('#miCd'), px = document.getElementById('miPx'), chgEl = document.getElementById('miChg');
  const base = chgEl.innerHTML, basePx = px.textContent;
  const hide = () => { st.hover = false; cx.setAttribute('visibility', 'hidden'); cd.setAttribute('visibility', 'hidden'); px.textContent = basePx; chgEl.innerHTML = base; setTimeout(renderPasarIndex, 0); };
  const move = (e) => {
    st.hover = true;
    const r = svg.getBoundingClientRect(), vx = ((e.clientX - r.left) / r.width) * W;
    let best = st.pts[0];
    for (const p of st.pts) if (Math.abs(p.x - vx) < Math.abs(best.x - vx)) best = p;
    cx.setAttribute('x1', best.x); cx.setAttribute('x2', best.x); cd.setAttribute('cx', best.x); cd.setAttribute('cy', best.y);
    cx.setAttribute('visibility', 'visible'); cd.setAttribute('visibility', 'visible');
    px.textContent = nf(best.v);
    const c = d.prev != null ? best.v - d.prev : null;
    chgEl.innerHTML = `${c == null ? '' : `<span class="${c >= 0 ? 'pos' : 'neg'}">${c >= 0 ? '+' : '−'}${nf(Math.abs(c))} (${nf(Math.abs((c / d.prev) * 100))}%)</span>`}<span class="muted">${hm(best.t)} WIB</span>`;
  };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') hide(); });
}

/** Segarkan data IHSG. Pertama kali: muat penuh. Setelah itu saat bursa buka: pembaruan live tiap LIVE_MS; saat tutup: tiap 5 menit. */
export async function refreshPasarIndex(force = false) {
  if (!document.getElementById('miBody')) return;
  if (!st.data && !st.busy && !st.err) renderPasarIndex();
  if (!st.data) {
    const c = await loadData('ihsg');
    if (c && !st.data) { st.data = c.data; st.savedAt = c.at; renderPasarIndex(); }
  }
  const open = marketPhase().open;
  const every = !st.data || st.savedAt ? 15000 : open ? LIVE_MS : 300000;
  if (st.busy || (!force && Date.now() - st.at < every * (1 + Math.min(st.fails, 4)))) return;
  st.busy = true; st.at = Date.now();
  try {
    const before = st.data?.last;
    if (st.data && !st.savedAt && open) {
      const changed = await liveUpdate();
      if (!changed) return;
      st.flash = Math.sign(st.data.last - before);
    } else { st.data = await load(); st.savedAt = 0; }
    if (Date.now() - (st.stored || 0) > 60000) { st.stored = Date.now(); saveData('ihsg', { at: st.stored, data: st.data }); }
    st.err = ''; st.fails = 0;
  } catch (e) {
    st.fails++;
    if (!st.data) st.err = e.message || 'Gagal memuat IHSG';   // sudah ada data: tetap tampilkan, coba lagi pelan-pelan
  } finally { st.busy = false; }
  renderPasarIndex();
}

if (typeof document !== 'undefined') document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-mi-retry]')) return;
  st.err = ''; st.fails = 0;
  refreshPasarIndex(true);
});

// Pewaktu sendiri supaya kartu tetap live walau loop order flow lambat. Hanya jalan saat tab Pasar terlihat dan tombol Live aktif.
function tick() {
  const live = document.getElementById('mkAuto')?.classList.contains('active') !== false;
  if (!document.hidden && live && document.getElementById('tab-pasar')?.classList.contains('active')) refreshPasarIndex();
}
if (typeof document !== 'undefined' && !st.timer) st.timer = setInterval(tick, 1000);
