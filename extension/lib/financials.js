// Laporan keuangan per kuartal (pendapatan, laba bersih, EPS, margin) dari Stockbit.
// Endpoint (terverifikasi dari respons asli): GET /findata-view/company/financial?symbol=XXXX&data_type=1&report_type=1&statement_type=1
// Isi respons: data.html_report = potongan HTML berisi dua tabel:
//   #data_table_1               laporan laba rugi; kolom periode terlama -> terbaru (th.periods-list, "Q1 2008" ...),
//                               tiap baris punya td[data-raw] = nilai penuh dalam rupiah ("-" kalau kosong)
//   #data_table_keyratio_1      rasio (EPS (Quarter), Return on Equity (Quarter), ...) dengan kolom periode yang sama
// Angka per kuartal (bukan kumulatif). Di sini nilai rupiah dikonversi ke JUTA rupiah.
import { getJson } from './stockbit.js';

const BLN = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, agu: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, des: 12 };
const qOfMonth = (m) => (m % 3 === 0 ? m / 3 : null);
const JUTA = 1e6;

// "Q2 2026" / "Q226" / "2Q26" / "30/06/2026" / "2026-06-30" / "30 Jun 2026" -> { y, q } | null
export function parsePeriod(s) {
  s = String(s ?? '').trim();
  let m = s.match(/^12M\s*(\d{4})$/i);   // kolom tahunan "12M 2025" -> akhir tahun (Q4)
  if (m) return { y: +m[1], q: 4 };
  m = s.match(/Q\s*([1-4])\s*[-'’/ ]?\s*(\d{4}|\d{2})\b/i) || s.match(/\b([1-4])\s*Q\s*[-'’/ ]?\s*(\d{4}|\d{2})\b/i);
  if (m) { let y = +m[2]; if (y < 100) y += 2000; return { y, q: +m[1] }; }
  let mo = null, y = null;
  if ((m = s.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/))) { y = +m[1]; mo = +m[2]; }
  else if ((m = s.match(/(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/))) { y = +m[3]; mo = +m[2]; }
  else if ((m = s.match(/(jan|feb|mar|apr|may|mei|jun|jul|aug|agu|sep|oct|okt|nov|dec|des)[a-z]*\.?\s*,?\s*(\d{4})/i))) { y = +m[2]; mo = BLN[m[1].toLowerCase()]; }
  if (mo && y && qOfMonth(mo)) return { y, q: qOfMonth(mo) };
  return null;
}

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const rawNum = (td) => {
  const r = td.getAttribute('data-raw');
  if (r === null || r === '' || r === '-') return null;
  const n = Number(r);
  return Number.isFinite(n) ? n : null;
};

// semua baris data sebuah tabel -> [{ name, vals[] }] (baris "total"/"others" dilewati karena menduplikasi induknya)
// textFallback: bila sebuah baris tidak punya td[data-raw], baca angka dari teks selnya (dipakai neraca saja; satuan angka teks tidak pasti)
const textNum = (t) => {
  const s = String(t ?? '').trim();
  if (!s || /^[-–—]+$/.test(s)) return null;
  const neg = /^\(.*\)$/.test(s) || s.startsWith('-');
  const n = Number(s.replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && /\d/.test(s) ? (neg ? -n : n) : null;
};
function tableRows(table, includeTotal = false, textFallback = false) {
  const out = [];
  for (const tr of table.querySelectorAll('tbody tr')) {
    if (!includeTotal && (tr.classList.contains('total') || tr.classList.contains('other'))) continue;
    const span = tr.querySelector('td .acc-name') || (textFallback ? tr.querySelector('.acc-name') : null);
    let cells = [...tr.querySelectorAll('td[data-raw]')], text = false;
    if (!cells.length && textFallback) { cells = [...tr.querySelectorAll('td')].filter((td) => !td.querySelector('.acc-name') && !td.classList.contains('acc-name')); text = true; }
    if (!span || !cells.length) continue;
    const name = norm(span.getAttribute('data-lang-1-full') || span.getAttribute('data-lang-1') || span.textContent);
    const nameId = norm(span.getAttribute('data-lang-0-full') || span.getAttribute('data-lang-0') || '');
    out.push({ name, nameId, text, vals: cells.map((td) => (text ? textNum(td.textContent) : rawNum(td))) });
  }
  return out;
}
const byName = (rows, ...names) => {
  for (const n of names) {
    const hit = rows.find((r) => (n instanceof RegExp ? n.test(r.name) || n.test(r.nameId) : r.name === n || r.nameId === n));
    if (hit) return hit;
  }
  return null;
};

// Laba bersih: utamakan "Owners Of The Company" di bawah blok "Net Income Attributable To" (laba pemilik entitas induk)
function netIncomeRow(rows) {
  const head = rows.findIndex((r) => r.name === 'net income attributable to');
  if (head >= 0) {
    const owner = rows.slice(head + 1).find((r) => r.name === 'owners of the company');
    if (owner) return owner;
  }
  return byName(rows, 'net income for the period', /^net income\b/, /^laba bersih/);
}

// -> { periods: [{y,q,key,label}] terbaru dulu, revenue[], ni[] (juta Rp), eps[] (Rp), roe[] (%), unit: 'juta' } | null
export function parseReportHtml(html) {
  if (typeof html !== 'string' || !/<table/i.test(html)) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const main = doc.querySelector('#data_table_1') || doc.querySelector('table');
  if (!main) return null;
  const cols = [...main.querySelectorAll('thead th.periods-list')].map((th, i) => ({ i, p: parsePeriod(th.textContent) || parsePeriod(th.getAttribute('data-label')) }));
  if (cols.filter((c) => c.p).length < 3) return null;

  const rows = tableRows(main);
  const rev = byName(rows, 'total revenue', 'revenue', 'net revenue', 'total pendapatan', /^total (net )?(sales|revenues?)/, 'total interest income', 'net interest income');
  const ni = netIncomeRow(rows);
  if (!rev && !ni) return null;
  const ratioTbl = doc.querySelector('#data_table_keyratio_1');
  const ratios = ratioTbl ? tableRows(ratioTbl) : [];
  const eps = byName(ratios, 'eps (quarter)', /^eps\b/);
  const roe = byName(ratios, 'return on equity (quarter)', /^return on equity/);

  const at = (row, i, div = 1) => { const v = row?.vals?.[i]; return v === null || v === undefined ? null : v / div; };
  const valid = cols.filter((c) => c.p).sort((a, b) => (b.p.y - a.p.y) || (b.p.q - a.p.q));
  let list = valid.map((c) => ({
    p: c.p, i: c.i, rev: at(rev, c.i, JUTA), ni: at(ni, c.i, JUTA), eps: at(eps, c.i), roe: at(roe, c.i),
  }));
  while (list.length && list[0].rev === null && list[0].ni === null) list.shift();   // kuartal terbaru yang belum dilaporkan
  if (list.length < 3) return null;
  return {
    unit: 'juta',
    periods: list.map((x) => ({ ...x.p, key: `${x.p.y}-${x.p.q}`, label: `Q${x.p.q} ${x.p.y}` })),
    revenue: list.map((x) => x.rev), ni: list.map((x) => x.ni), eps: list.map((x) => x.eps), roe: list.map((x) => x.roe),
    ratios: ratios.map((r) => ({ name: r.name, vals: list.map((x) => at(r, x.i)) })),   // semua rasio laporan, sejajar dengan periods
  };
}

// pertumbuhan YoY (%) = periode ini vs kuartal yang sama tahun lalu; null kalau tidak ada pembanding
export function yoy(vals, periods) {
  return periods.map((p, i) => {
    const j = periods.findIndex((x) => x.y === p.y - 1 && x.q === p.q);
    const a = vals[i], b = j >= 0 ? vals[j] : null;
    return a === null || b === null || b === 0 ? null : ((a - b) / Math.abs(b)) * 100;
  });
}
export const margins = (rev, ni) => rev.map((r, i) => (r && ni[i] !== null ? (ni[i] / r) * 100 : null));

import { loadData, saveData, savedLabel } from './cache.js';
const cache = new Map();   // sym -> { at, data }
const TTL = 6 * 3600 * 1000;
export async function fetchFinancials(sym) {
  const c = cache.get(sym);
  if (c && Date.now() - c.at < TTL) return c.data;
  const saved = await loadData(`fin:${sym}`);
  if (saved && Date.now() - saved.at < TTL) { cache.set(sym, saved); return saved.data; }
  const json = await getJson('/findata-view/company/financial', { symbol: sym, data_type: 1, report_type: 1, statement_type: 1 });
  const html = json?.data?.html_report;
  const t = parseReportHtml(html);
  if (!t) {
    const err = new Error('Laporan keuangan untuk saham ini belum bisa dibaca (mungkin belum ada data kuartalan).');
    err.detail = `message: ${json?.message ?? '-'}\nkeys data: ${Object.keys(json?.data || {}).join(', ') || '-'}\nhtml_report: ${typeof html === 'string' ? html.length + ' karakter, tabel #data_table_1 ' + (/data_table_1/.test(html) ? 'ada' : 'tidak ada') : 'tidak ada'}`;
    throw err;
  }
  cache.set(sym, { at: Date.now(), data: t });
  saveData(`fin:${sym}`, cache.get(sym));
  return t;
}


// ---------- Neraca (statement_type=2): total aset, kewajiban, ekuitas -> ROE / ROA / DER ----------
// Struktur HTML sama dengan laporan laba rugi. Baris "total" dibaca di sini karena justru itu yang dicari.
// Semua <table> dicoba (id bisa berbeda); tabel rasio (keyratio) ikut dibaca sebagai sumber cadangan DER.
// -> { bal: { period, assets, liabilities, equity, equityOwners } | null, ratios: [{name, vals[] terbaru dulu}], diag }
export function parseBalanceHtml(html) {
  const res = { bal: null, ratios: [], diag: '' };
  if (typeof html !== 'string' || !/<table/i.test(html)) { res.diag = 'html_report kosong / tanpa tabel'; return res; }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const tables = [...doc.querySelectorAll('table')];
  const diag = [`tabel: ${tables.map((t) => '#' + (t.id || '?')).join(', ') || '-'}`];
  const colsOf = (t) => {
    let ths = [...t.querySelectorAll('thead th.periods-list')];
    if (!ths.length) ths = [...t.querySelectorAll('thead th, thead td')].slice(1);   // tanpa kelas periods-list: semua header setelah kolom nama
    return ths.map((th, i) => ({ i, p: parsePeriod(th.textContent) || parsePeriod(th.getAttribute('data-label')) || parsePeriod(th.getAttribute('data-period')) })).filter((c) => c.p);
  };
  const sets = [];   // tabel neraca (bukan tabel rasio): { cols, rows }
  for (const t of tables) {
    const cols = colsOf(t);
    let rows = tableRows(t, true);
    if (!rows.length) rows = tableRows(t, true, true);   // tidak ada data-raw: coba baca dari teks sel
    if (!cols.length || !rows.length) continue;
    diag.push(`#${t.id || '?'}${rows[0].text ? ' (dari teks)' : ''}: ${rows.slice(0, 80).map((r) => r.name).join(' | ')}`);
    if (/ratio/i.test(t.id)) { res.ratios.push(...rows.map((r) => ({ name: r.name, vals: cols.map((c) => r.vals[c.i] ?? null) }))); continue; }
    sets.push({ cols, rows });
  }
  // baris gabungan "Total Liabilities and Equity" bukan total ekuitas / kewajiban
  const COMBINED = /(and|dan|&)\s*(stockholders'?|shareholders'?)?\s*(equity|ekuitas)|liabilit\w*\s*(and|dan)/;
  const find = (rows, res2) => { for (const re of res2) { const hit = rows.find((r) => !COMBINED.test(r.name) && !COMBINED.test(r.nameId) && (re.test(r.name) || re.test(r.nameId))); if (hit) return hit; } return null; };
  const ASSETS = [/^total assets?$/, /^total aset/, /^jumlah aset/, /^assets?$/, /^aset$/, /^total assets?\b/];
  const LIAB = [/^total liabilit(y|ies)$/, /^jumlah liabilitas/, /^total kewajiban/, /^jumlah kewajiban/, /^total liabilit/, /^liabilit(y|ies)$/, /^liabilitas$/, /^kewajiban$/];
  const EQ_OWNERS = [/equity attributable to (the )?(owners|equity holders|shareholders|parent)/, /^total equity attributable/, /^ekuitas yang dapat diatribusikan/];
  const EQ_TOTAL = [/^total (stockholders|shareholders)['’]? ?equity$/, /^total equity$/, /^total ekuitas/, /^jumlah ekuitas/, /^total equity\b/, /^(stockholders|shareholders)['’]? ?equity$/, /^equity$/, /^ekuitas$/];
  const picked = sets.map((x) => ({ ...x, assets: find(x.rows, ASSETS), liab: find(x.rows, LIAB), eqOwners: find(x.rows, EQ_OWNERS), eqTotal: find(x.rows, EQ_TOTAL) }));
  const periods = [];
  for (const x of picked) for (const c of x.cols) if (!periods.some((p) => p.y === c.p.y && p.q === c.p.q)) periods.push(c.p);
  periods.sort((a, b) => (b.y - a.y) || (b.q - a.q));
  const val = (key, p) => {   // nilai pertama yang ada untuk periode p dari tabel mana pun
    for (const x of picked) {
      const row = x[key]; const c = x.cols.find((k) => k.p.y === p.y && k.p.q === p.q);
      const v = row && c ? row.vals[c.i] : null;
      if (v !== null && v !== undefined) return { v, text: !!row.text };
    }
    return null;
  };
  for (const p of periods) {
    const a = val('assets', p), eq = val('eqTotal', p), eo = val('eqOwners', p), li = val('liab', p);
    if (!a || (!eq && !eo)) continue;
    const equity = (eq || eo).v;
    const liabilities = li ? li.v : a.v - equity;   // kewajiban = aset - ekuitas bila barisnya tidak ada
    res.bal = { period: { ...p, label: `Q${p.q} ${p.y}` }, assets: a.v, liabilities, equity, equityOwners: (eo || eq).v, textOnly: !!(a.text || (eq || eo).text) };
    break;
  }
  if (!res.bal) {
    diag.push('baris Total Assets / Total Equity tidak ditemukan');
    if (!sets.length) diag.push(`tidak ada tabel dengan kolom periode + baris data. Awal HTML: ${html.replace(/\s+/g, ' ').slice(0, 700)}`);
  }
  res.diag = diag.join('\n');
  return res;
}

const balCache = new Map();
export async function fetchBalance(sym) {
  const c = balCache.get(sym);
  if (c && Date.now() - c.at < TTL) return c.data;
  // Parameter Stockbit: report_type = jenis laporan (1 laba rugi, 2 neraca), statement_type = periode (1 kuartal, 2 tahunan "12M", 3 TTM).
  // Neraca kuartalan dulu; cadangan neraca tahunan.
  let best = null; const diags = [];
  for (const q of [{ report_type: 2, statement_type: 1 }, { report_type: 2, statement_type: 2 }]) {
    let json = null;
    try { json = await getJson('/findata-view/company/financial', { symbol: sym, data_type: 1, ...q }); }
    catch (e) { diags.push(`report_type=${q.report_type} statement_type=${q.statement_type} gagal: ${e.message}`); continue; }
    const data = parseBalanceHtml(json?.data?.html_report);
    diags.push(`--- report_type=${q.report_type} statement_type=${q.statement_type} ---\nmessage: ${json?.message ?? '-'}\n${data.diag}`);
    if (data.bal) { best = data; break; }
    if (!best) best = data;
  }
  if (!best) best = { bal: null, ratios: [], diag: '' };
  best.diag = diags.join('\n');
  if (best.bal) balCache.set(sym, { at: Date.now(), data: best });
  return best;
}

// Rasio dari laporan: ROE/ROA = laba bersih 4 kuartal terakhir (milik induk) / ekuitas (milik induk) atau total aset; DER = kewajiban / ekuitas.
// Cadangan: tabel rasio laporan (ROE/ROA = jumlah 4 kuartal; DER = nilai terbaru).
// -> { roe, roa, der, src: {roe, roa, der} } (null bila tidak bisa dihitung)
export function deriveRatios(fin, balRes) {
  const out = { roe: null, roa: null, der: null, src: {} };
  const bal = balRes?.bal || null;
  const last4 = (arr) => { const v = (arr || []).slice(0, 4); return v.length === 4 && v.every((x) => x !== null && x !== undefined) ? v.reduce((a, b) => a + b, 0) : null; };
  const niTtm = fin ? last4(fin.ni) : null;   // juta Rp
  if (bal) {
    const lbl = `dari neraca ${bal.period.label}`;
    if (bal.equity > 0 && bal.liabilities >= 0) out.der = bal.liabilities / bal.equity, out.src.der = lbl;
    if (!bal.textOnly && niTtm !== null && bal.equityOwners > 0) out.roe = ((niTtm * JUTA) / bal.equityOwners) * 100, out.src.roe = `${lbl}, laba 4 kuartal`;
    if (!bal.textOnly && niTtm !== null && bal.assets > 0) out.roa = ((niTtm * JUTA) / bal.assets) * 100, out.src.roa = `${lbl}, laba 4 kuartal`;
  }
  const tables = [fin?.ratios, balRes?.ratios].filter(Boolean);
  const ratio = (re) => { for (const t of tables) { const r = t.find((x) => re.test(x.name)); if (r) return r; } return null; };
  const q = (re) => { const r = ratio(re); return r ? last4(r.vals) : null; };
  if (out.roe === null) { const v = q(/^return on (avg\.? |average )?equity/); if (v !== null) out.roe = v, out.src.roe = 'jumlah 4 kuartal tabel rasio'; }
  if (out.roa === null) { const v = q(/^return on (avg\.? |average )?assets?/); if (v !== null) out.roa = v, out.src.roa = 'jumlah 4 kuartal tabel rasio'; }
  if (out.der === null) {
    const r = ratio(/debt.{0,12}equity|liabilit.{0,12}equity|^der\b|^d\/e/);
    const v = r?.vals?.find((x) => x !== null && x !== undefined);
    if (v !== undefined) out.der = v, out.src.der = 'tabel rasio laporan';
  }
  return out;
}
