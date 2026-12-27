// Screener: Dividen (dipindai) serta CVD Spike & Combo akumulasi (live, lib/flow.js).
import { fetchHistory, getJson } from './stockbit.js';
import { fetchFinancials } from './financials.js';
import { rsiSeries } from './indicators.js';
import { toNum } from './dividend.js';
import { BASE_UNIVERSE, getExtra } from './qgrowth.js';
import { ambil, cvdSpike, combo } from './flow.js';
import { mountInsider } from './insider.js';

const SEK = {
  Bank: 'BBCA BBRI BMRI BBNI BJTM BJBR BRIS BBTN BNGA BDMN NISP PNBN MEGA BTPN BNII ARTO BBHI BBYB AGRO BSIM MAYA NOBU BACA BABP BVIC INPC SDRA BNLI BTPS AMAR BANK BBKP BGTG BEKS DNAR MCOR AGRS', Telko: 'TLKM ISAT EXCL', Konsumer: 'ICBP INDF UNVR MYOR HMSP SIDO AMRT ACES CPIN',
  Kesehatan: 'KLBF MIKA TSPC', Otomotif: 'ASII AUTO DRMA', Energi: 'ADRO AADI PTBA ITMG PGAS AKRA MEDC', Alat_berat: 'UNTR',
  Logam: 'ANTM INCO MDKA', Semen_Infra: 'SMGR INTP JSMR', Sawit: 'AALI LSIP TAPG DSNG',
};
const SEKTOR = Object.fromEntries(Object.entries(SEK).flatMap(([k, v]) => v.split(' ').map((s) => [s, k.replace('_', ' ')])));
// [risiko regulasi/komoditas, katalis, moat]
const INFO = {
  Bank: ['NIM & kebijakan BI/OJK', 'Rilis kinerja, arah BI rate, RUPS', 'Dana murah & jaringan'],
  Telko: ['Tarif & lelang spektrum', 'ARPU, spin-off aset', 'Infrastruktur & spektrum'],
  Konsumer: ['Cukai & harga bahan baku', 'Lebaran, daya beli', 'Merek & distribusi'],
  Kesehatan: ['Harga BPJS, kurs bahan baku', 'Kapasitas RS/produk baru', 'Merek & izin'],
  Otomotif: ['Pajak kendaraan, EV', 'Data penjualan bulanan', 'Jaringan dealer'],
  Energi: ['Harga komoditas, DMO, royalti', 'Harga batu bara/minyak, proyek baru', 'Cadangan & logistik'],
  'Alat berat': ['Batu bara, izin tambang', 'Penjualan Komatsu, emas', 'Jaringan purna jual'],
  Logam: ['Harga nikel/emas, larangan ekspor', 'Smelter/kapasitas baru', 'Cadangan tambang'],
  'Semen Infra': ['Oversupply, tarif diatur', 'Anggaran infrastruktur', 'Skala & konsesi'],
  Sawit: ['Harga CPO, B40/B50, pungutan', 'Siklus CPO, biodiesel', 'Lahan tertanam'],
};
const BLN = 'Jan Feb Mar Apr Mei Jun Jul Agu Sep Okt Nov Des'.split(' ');

const iso = (d) => d.toISOString().slice(0, 10);
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sum4 = (a, i) => { const v = a.slice(i, i + 4); return v.length === 4 && v.every(Number.isFinite) ? v.reduce((x, y) => x + y, 0) : null; };
const num = (v) => { const s = String(v ?? '').trim(); const neg = s.startsWith('(') || s.startsWith('-'); const n = toNum(s.replace(/[()\-]|IDR|[BMKT]$/gi, '')); if (n === null) return null; const mul = { T: 1e12, B: 1e9, M: 1e6, K: 1e3 }[s.replace(/\)$/, '').slice(-1).toUpperCase()] || 1; return (neg ? -n : n) * mul; };

const hist_ = (sym, days) => fetchHistory(sym, iso(new Date(Date.now() - days * 864e5)), iso(new Date()), { maxPages: 80 });
const tests = (x) => [[x.yld, (v) => v >= 5], [x.cagr, (v) => v >= 0], [x.payout, (v) => v >= 30 && v <= 70], ...(x.sek === 'Bank' ? [] : [[x.lev, (v) => v <= 2]]), [x.pe && x.peMed ? x.pe / x.peMed : null, (v) => v < 1]];
const gugur = (x) => !(x.yld >= 5) || tests(x).some(([v, t]) => Number.isFinite(v) && !t(v));

// Riwayat dividen: bulan bayar rutin, jadwal yang sudah diumumkan, dan CAGR DPS. Nama field dicocokkan dari akhirannya.
async function riwayatDividen(sym) {
  const j = await getJson('/corpaction/dividend', { symbol: sym });
  const objs = [];
  (function walk(o) { if (o && typeof o === 'object') { if (Object.keys(o).some((k) => /(cum|pay(ment)?)_?date$/i.test(k))) objs.push(o); Object.values(o).forEach(walk); } })(j?.data);
  const get = (o, ...res) => { for (const re of res) { const k = Object.keys(o).find((n) => re.test(n) && o[n] !== '' && o[n] != null); if (k) return o[k]; } return null; };
  const ev = objs.filter((o) => !o.company_symbol || o.company_symbol === sym).map((o) => ({
    d: new Date(get(o, /pay(ment)?_?date$/i, /cum_?date$/i)),
    dps: num(get(o, /(dividend|dividen)_?value$/i, /_value$|amount|dps/i, /value_formatted$/i)),
  })).filter((e) => !Number.isNaN(e.d.getTime()));
  const now = new Date(), y = now.getFullYear();
  const next = ev.filter((e) => e.d >= now).map((e) => ({ m: e.d.getMonth() + 1, tgl: e.d.getDate() }));
  const tahun = {};
  ev.filter((e) => e.d < now && e.d.getFullYear() >= y - 3).forEach((e) => (tahun[e.d.getMonth() + 1] ||= new Set()).add(e.d.getFullYear()));
  const months = Object.keys(tahun).filter((m) => tahun[m].size >= 2).map(Number);   // rutin: minimal 2 dari 3-4 tahun
  const dps = {};
  ev.forEach((e) => { if (e.dps > 0) dps[e.d.getFullYear()] = (dps[e.d.getFullYear()] || 0) + e.dps; });
  let cagr = null;
  for (let n = 5; n >= 3 && cagr === null; n--) if (dps[y - 1] && dps[y - 1 - n]) cagr = ((dps[y - 1] / dps[y - 1 - n]) ** (1 / n) - 1) * 100;
  return { months, next, cagr };
}

async function hargaKuartal(sym, ends, c) {
  const key = `qp_${sym}`, old = (await chrome.storage.local.get(key))[key];
  const q = old && Date.now() - old.at < 30 * 864e5 ? old : { at: Date.now(), v: {} };
  for (const end of ends) {
    if (end >= c[0].time) q.v[end] = c.filter((x) => x.time <= end).at(-1)?.close || 0;
    else if (!(end in q.v)) q.v[end] = (await fetchHistory(sym, iso(new Date(Date.parse(end) - 12 * 864e5)), end, { maxPages: 2 })).at(-1)?.close || 0;
  }
  await chrome.storage.local.set({ [key]: q });
  return q.v;
}

async function one(sym) {
  const flat = (j) => (j?.data?.closure_fin_items_results || []).flatMap((g) => (g.fin_name_results || []).map((r) => r.fitem).filter(Boolean));
  const ks = await getJson(`/keystats/ratio/v1/${sym}`, { year_limit: 10 });
  const val = (re) => num(flat(ks).find((i) => re.test(i.name || ''))?.value);
  const y = val(/dividend yield/i), po = val(/payout/i);
  if (!(y >= 5) || (po !== null && (po < 30 || po > 70))) return null;
  const div = await riwayatDividen(sym);
  if (div.cagr !== null && div.cagr < 0) return null;
  const c = await hist_(sym, 420);
  if (c.length < 200) return null;
  const fin = await fetchFinancials(sym);
  const items = flat(ks);
  const k = (...res) => { for (const re of res) { const i = items.find((x) => re.test(x.name || '')); if (i) return num(i.value); } return null; };
  const close = c.map((x) => x.close), price = close.at(-1);
  const ma = (n) => avg(close.slice(-n));
  const r = rsiSeries(close, 14).at(-1);
  const vol = c.map((x) => x.volume);
  const eps = fin.eps || [];
  const ttm = sum4(eps, 0), prev = sum4(eps, 4);
  const hist = [];
  {
    const ends = fin.periods.slice(0, 20).map((p) => iso(new Date(Date.UTC(p.y, p.q * 3, 0))));
    const harga = await hargaKuartal(sym, ends, c);
    ends.forEach((end, i) => { const e = sum4(eps, i); if (e > 0 && harga[end]) hist.push(harga[end] / e); });
  }
  const ebitda = k(/^ebitda.*ttm/i), netDebt = k(/^net debt/i);
  // Cadangan bila baris Net Debt / EBITDA tidak ada: utang - kas, atau EV - market cap; EBITDA = EV / (EV/EBITDA)
  const ev = k(/^enterprise value/i), mc = k(/^market cap/i), evx = k(/ev.*ebitda/i);
  const debt = k(/^total debt/i), cash = k(/^cash( and cash equivalents)?( \(quarter\))?$/i);
  const nd = netDebt ?? (debt !== null && cash !== null ? debt - cash : ev !== null && mc !== null ? ev - mc : null);
  const eb = ebitda ?? (ev !== null && evx > 0 ? ev / evx : null);
  const lev = eb > 0 && nd !== null ? nd / eb : null;
  const levApprox = lev !== null && (netDebt === null || ebitda === null);
  const levFields = lev === null ? items.map((i) => i.name).filter((n) => /debt|ebitda|cash|enterprise|market cap/i.test(n || '')).join(' | ') : '';
  return {
    ...div, at: Date.now(),
    levApprox, levFields,
    sym, sek: SEKTOR[sym] || 'Lainnya', price,
    value: avg(c.slice(-20).map((x) => x.close * x.volume)),
    ma50: ma(50), ma200: ma(200), rsi: typeof r === 'number' ? r : r?.value ?? null,
    surge: avg(vol.slice(-20)) / avg(vol.slice(-60)),
    epsYoy: ttm !== null && prev ? ((ttm - prev) / Math.abs(prev)) * 100 : null,
    cfo: k(/cash (flow )?from operat.*ttm/i, /operating cash flow.*ttm/i), ni: k(/^net income.*ttm/i),
    yld: k(/forward.*dividend.*yield/i, /dividend yield/i), payout: k(/payout/i),
    lev,
    pe: ttm > 0 ? price / ttm : null, peMed: hist.length >= 8 ? median(hist) : null, ttm,
    roe: k(/return on equity.*ttm/i), margin: k(/net profit margin/i), ev: k(/ev.*ebitda/i), der: k(/debt to equity/i),
  };
}

const f = (v, d = 1, s = '') => (Number.isFinite(v) ? v.toLocaleString('id-ID', { maximumFractionDigits: d }) + s : '?');
const table = (head, rows) => (rows.length ? `<div class="qgtbl"><table><thead><tr>${head.map((h) => `<th class="l">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td class="l">${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="muted small">Belum ada saham yang lolos.</p>');
const info = (x) => INFO[x.sek] || ['-', '-', '-'];

let ringkas = '';   // ringkasan di judul

// Dividen: gagal bila ada angka yang melanggar; angka kosong = "perlu cek". Bank tidak memakai Net Debt/EBITDA.
function dividen(all) {
  const ok = all.filter((x) => !gugur(x)).sort((a, b) => b.yld - a.yld);
  const full = (x) => tests(x).every(([v]) => Number.isFinite(v));
  const toRows = (list) => list.map((x) => [x.sym, f(x.yld, 1, '%'), f(x.payout, 0, '%'), f(x.cagr, 1, '%'), x.sek === 'Bank' ? 'n/a (bank)' : Number.isFinite(x.lev) ? `${x.levApprox ? '~' : ''}${f(x.lev, 1, 'x')}` : `<span title="Data Stockbit yang tersedia: ${String(x.levFields || 'tidak ada').replace(/["<>&]/g, '')}">?</span>`, `${f(x.pe)} / ${f(x.peMed)}`, info(x)[0],
    info(x)[2]]);
  const passed = ok.filter(full), partial = ok.filter((x) => !full(x));
  const isi = (x, m) => { const n = x.next?.find((e) => e.m === m); return n ? `<b>${x.sym} (${n.tgl}, terjadwal)</b>` : x.months?.includes(m) ? x.sym : null; };
  const cal = BLN.map((b, i) => [b, passed.map((x) => isi(x, i + 1)).filter(Boolean).join(', ') || 'kosong']);
  const lain = passed.filter((x) => !x.months?.length && !x.next?.length).map((x) => x.sym);
  if (lain.length) cal.push(['Bulan belum diketahui', lain.join(', ')]);
  const HEAD = ['Ticker', 'Yield', 'Payout', 'CAGR Dividen', 'ND/EBITDA', 'P/E vs med 5Y', 'Risiko', 'Thesis'];
  ringkas = `${passed.length} saham lolos · yield ≥ 5% dan valuasi di bawah median · ${partial.length} perlu cek manual`;
  return `<h4>Lolos (${passed.length})</h4>` + table(HEAD, toRows(passed))
    + (partial.length ? `<details><summary class="small muted">Data belum lengkap, cek manual (${partial.length})</summary>${table(HEAD, toRows(partial))}</details>` : '')
    + '<h4>Kalender bayar rutin</h4><p class="muted small">Saham yang lolos. Bulan dari riwayat (rutin); yang tebal sudah diumumkan jadwalnya.</p>' + kalender(cal);
}
// kalender ringkas: 6 kolom di layar lebar, menyusut otomatis; bulan kosong diredupkan
const kalender = (cal) => `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(max(130px,calc(100% / 6 - 6px)),1fr));gap:6px">${cal.map(([b, isi]) => `<div style="border:1px solid var(--border);border-radius:8px;background:var(--bg);padding:6px 10px;${b.length > 3 ? 'grid-column:1/-1;' : ''}${isi === 'kosong' ? 'opacity:.45' : ''}"><div class="small muted">${b}</div><div class="small">${isi === 'kosong' ? '–' : isi}</div></div>`).join('')}</div>`;

const VIEW = { qg: ['Quarter Growth'], div: ['Dividen'], cvd: ['CVD Spike'], combo: ['Combo Akumulasi'], ins: ['Insider'] };
const DESC = {
  div: 'Screening saham pembagi dividen untuk strategi defensif: yield ≥ 5%, payout 30–70%, dividen tidak turun, Net Debt/EBITDA ≤ 2 (kecuali bank), dan P/E di bawah median 5 tahunnya.',
  cvd: 'Lonjakan beli atau jual agresif per 10 menit dibanding kebiasaan saham itu selama dipantau. Harga % dihitung sejak mulai dipantau.',
  combo: 'Tekanan beli (akumulasi) atau jual (distribusi) yang terus berulang pada satu saham, minimal 5x. Diurutkan dari combo terbesar.',
  ins: 'Siapa insider dan pemegang saham di atas 5% yang bertransaksi, terafiliasi ke emiten mana saja, berapa porsinya, plus peringkat insider teratas dan konglo yang sedang aktif akumulasi. Data keterbukaan informasi via Stockbit.',
};
const SUB = { cvd: [['beli', 'Kandidat beli'], ['jual', 'Tekanan jual']], combo: [['', 'Semua'], ['buy', 'Akumulasi'], ['sell', 'Distribusi']] };
const arah = { cvd: 'beli', combo: '' };
let view = 'qg', busy = null, stop = false, show = () => {};

export async function initScreeners(onQG, onOpen) {
  const pane = document.querySelector('#tab-screener');
  if (!pane) return view;
  if (pane.querySelector('#sxNav')) return view;
  const qgBlock = pane.querySelector('.block.qg');
  pane.insertAdjacentHTML('afterbegin', `<div class="mk-seg" id="sxNav" role="tablist" aria-label="Jenis screener">${Object.entries(VIEW).map(([k, v]) => `<button type="button" data-sx="${k}">${v[0]}</button>`).join('')}</div>
    <div class="block qg" id="sx" style="display:none">
      <div class="row between qghead"><div><div class="sectitle"><span id="sxTitle"></span> <span class="muted" id="sxCount"></span></div><div class="small muted qgdesc" id="sxDesc"></div></div>
        <div class="row qgbtns"><button type="button" class="ghost" id="sxScan">Pindai sekarang</button><button type="button" class="ghost" id="sxStop">Berhenti</button></div></div>
      <div class="chips" id="sxSub"></div><div class="muted small" id="sxStat"></div><div class="qgbar" id="sxBar"><span id="sxFill"></span></div><div id="sxOut"></div></div>`);
  const $ = (s) => pane.querySelector(s);
  const data = {};
  const paint = (v, rows) => { ringkas = ''; $('#sxOut').innerHTML = dividen(rows); $('#sxCount').textContent = rows.length ? `· ${ringkas}` : ''; };
  let jalan = false;
  const live = async () => {   // berhenti sendiri saat pindah kategori atau tab
    if (jalan) return;
    jalan = true;
    while (SUB[view] && pane.offsetParent) {
      try {
        const st = await ambil();
        if (!SUB[view]) break;
        $('#sxStat').textContent = st;
        $('#sxOut').innerHTML = (view === 'cvd' ? cvdSpike : combo)(arah[view]);
      } catch (e) { if (SUB[view]) $('#sxStat').textContent = e.message; await new Promise((r) => setTimeout(r, 5000)); }
      await new Promise((r) => setTimeout(r, 50));
    }
    jalan = false;
  };
  const load = async (v) => (data[v] ||= (await chrome.storage.local.get(`sx_${v}`))[`sx_${v}`] || { at: null, rows: [], done: [] });
  show = async () => {
    const v = view;
    pane.querySelectorAll('[data-sx]').forEach((b) => b.classList.toggle('active', b.dataset.sx === v));
    qgBlock.style.display = v === 'qg' ? '' : 'none';
    $('#sx').style.display = v === 'qg' ? 'none' : '';
    if (v === 'qg') { $('#sxOut').innerHTML = ''; return; }
    if (v === 'ins') {
      $('#sxSub').style.display = 'none';
      $('#sxTitle').textContent = VIEW[v][0]; $('#sxDesc').textContent = DESC[v]; $('#sxCount').textContent = ''; $('#sxStat').textContent = '';
      for (const id of ['#sxScan', '#sxStop', '#sxBar']) $(id).style.display = 'none';
      mountInsider($('#sxOut'), onOpen);
      return;
    }
    $('#sxSub').innerHTML = (SUB[v] || []).map(([k, t]) => `<button type="button" class="chip${arah[v] === k ? ' active' : ''}" data-arah="${k}">${t}</button>`).join('');
    $('#sxSub').style.display = SUB[v] ? '' : 'none';
    if (SUB[v]) {
      $('#sxTitle').textContent = VIEW[v][0]; $('#sxDesc').textContent = DESC[v]; $('#sxCount').textContent = '';
      for (const id of ['#sxScan', '#sxStop', '#sxBar']) $(id).style.display = 'none';
      $('#sxOut').innerHTML = (v === 'cvd' ? cvdSpike : combo)(arah[v]); $('#sxStat').textContent = 'Menghubungkan…';
      live(); return;
    }
    $('#sxScan').style.display = '';
    const d = await load(v);
    if (v !== view) return;
    $('#sxTitle').textContent = VIEW[v][0];
    $('#sxDesc').innerHTML = DESC[v];
    paint(v, d.rows);
    $('#sxBar').style.display = busy === v ? '' : 'none';
    $('#sxScan').disabled = !!busy; $('#sxStop').style.display = busy === v ? '' : 'none';
    if (busy !== v) $('#sxStat').textContent = (d.at ? `Diperbarui ${new Date(d.at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })} · ${d.rows.length} kandidat dari ${d.done.length} kode yang dipindai.${d.partial ? ' Belum selesai, klik Pindai sekarang untuk lanjut.' : ''}` : 'Belum ada data. Klik Pindai sekarang.') + (busy ? ` Sedang memindai ${VIEW[busy][0]}.` : '');
  };
  const scan = async () => {
    if (busy || view !== 'div') return;
    const v = view; busy = v; stop = false;
    let failed = 0, why = '';
    try {
      const old = await load(v);
      let list = [...new Set([...BASE_UNIVERSE, ...(await getExtra()), ...Object.keys(SEKTOR)])];
      const resume = old.partial && Date.now() - old.at < 864e5;
      const d = (data[v] = { at: Date.now(), rows: resume ? old.rows : [], done: resume ? old.done : [], partial: true });
      const done = new Set(d.done);
      const save = () => chrome.storage.local.set({ [`sx_${v}`]: d });
      await show();
      const antre = list.filter((sym) => !done.has(sym));
      let n = list.length - antre.length;
      const pekerja = async () => {
        for (let sym; !stop && (sym = antre.shift()); ) {
          try {
            let x = await one(sym);
            if (x) x = gugur(x) ? null : x;
            if (x) d.rows.push(x);
            d.done.push(sym);
          } catch (e) { failed++; why = e.message; if (e.name === 'TokenError') { stop = true; } }
          n++;
          if (view === v) { $('#sxStat').textContent = `Memindai ${n}/${list.length} · ${d.rows.length} kandidat`; $('#sxFill').style.width = `${Math.round((n / list.length) * 100)}%`; }
          if (n % 25 === 0) { await save(); if (view === v) paint(v, d.rows); }
        }
      };
      await Promise.all(Array.from({ length: 4 }, pekerja));   // jeda antar-request tetap dijaga stockbit.js
      d.partial = stop || failed > 0;
      await save();
    } catch (e) { why = e.message; }
    finally {
      busy = null;
      await show();
      if (why && view === v) $('#sxStat').textContent += ` ${failed ? `${failed} kode gagal. ` : ''}${why}`;
    }
  };
  $('#sxNav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sx]'); if (!b) return;
    view = b.dataset.sx; show(); if (view === 'qg') onQG?.();
  });
  $('#sxScan').addEventListener('click', scan);
  $('#sxSub').addEventListener('click', (e) => { const b = e.target.closest('[data-arah]'); if (b) { arah[view] = b.dataset.arah; show(); } });
  $('#sxStop').addEventListener('click', () => { stop = true; });
  await show();
  return view;
}
