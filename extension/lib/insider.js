// Screener Insider: siapa insider / pemegang >5% yang terafiliasi ke saham mana, berapa porsinya,
// peringkat insider teratas, dan konglo yang sedang aktif akumulasi ("hype").
// Sumber data (Stockbit, sama seperti widget Insider di web):
//   GET /insider/company/majorholder      feed transaksi insider & pemegang >5% (per rentang tanggal, per halaman)
//   GET /insider/majorholder/ownership    portofolio satu insider lintas emiten (param insider = movement[].id)
// Bagian murni (norm, aggregate, hype) tidak menyentuh DOM atau chrome.* supaya mudah diuji.
import { getJson, ApiError } from './stockbit.js';
import { toNum } from './dividend.js';
import { logoUrl } from './emiten.js';

const FEED = '/insider/company/majorholder';
const HOLD = '/insider/majorholder/ownership';
const KEY = (d) => `sx_ins_${d}`, HKEY = 'sx_insHold';
const TTL = 30 * 60e3, HTTL = 12 * 3600e3, MAX_PAGES = 80, MAX_ROWS = 6000, HOLD_KEEP = 80;
const R_PENGENDALI = 1, R_DIREKTUR = 2, R_KOMISARIS = 4;
// Heuristik "perorangan": nama berbadan hukum / dana disaring supaya daftar konglo berisi orangnya.
const CORP = /^(PT|CV|UD|PD|YAYASAN|KOPERASI|DANA PENSIUN|BANK|PERUM|PERSERO|BPJS|PEMERINTAH|NEGARA|REPUBLIK|THE)\b|\b(LTD|LIMITED|PTE|CORP|CORPORATION|INC|LLC|HOLDINGS?|INVESTMENTS?|INVESTAMA|CAPITAL|FUND|FUNDS|TRUST|PTY|B\.?V\.?|S\.?A\.?|AG|GMBH|CO|TBK|ASSET|MANAGEMENT|SEKURITAS|SECURITIES|REKSA|ASURANSI|INSURANCE|ASSURANCE|PARTNERS|GROUP|VENTURES?|ENTERPRISES?|NOMINEES?|FOUNDATION|GLOBAL|INTERNATIONAL|RESOURCES|KAPITAL)\b\.?/i;
export const isCorp = (name) => CORP.test(String(name || ''));

/* ---------- format ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const id1 = (v, d = 1) => v.toLocaleString('id-ID', { maximumFractionDigits: d });
export function rp(v) {
  if (!Number.isFinite(v)) return '–';
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  if (a >= 1e12) return `${s}Rp${id1(a / 1e12, 2)} T`;
  if (a >= 1e9) return `${s}Rp${id1(a / 1e9, 2)} M`;
  if (a >= 1e6) return `${s}Rp${id1(a / 1e6, 1)} jt`;
  return `${s}Rp${id1(a, 0)}`;
}
const pct = (v, d = 2) => (Number.isFinite(v) ? `${id1(v, d)}%` : '–');
const lot = (v) => (Number.isFinite(v) && v > 0 ? id1(v / 100, 0) : '–');   // 1 lot = 100 lembar
const dt = (t) => (t ? new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '–');

const MON = { jan: 0, feb: 1, mar: 2, apr: 3, mei: 4, may: 4, jun: 5, jul: 6, agu: 7, agt: 7, aug: 7, sep: 8, okt: 9, oct: 9, nov: 10, des: 11, dec: 11 };
export function toTs(d) {
  if (!d) return 0;
  const t = Date.parse(d);
  if (Number.isFinite(t)) return t;
  const m = String(d).match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{2,4})/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; const mo = MON[m[2].toLowerCase()]; if (mo != null) return Date.UTC(y, mo, +m[1]); }
  return 0;
}

/* ---------- normalisasi satu baris movement ---------- */
// side: +1 beli, -1 jual, 0 = bukan beli/jual (mis. hibah/waris) sehingga tidak masuk hitungan net.
export function norm(m, i = 0) {
  const act = String(m.action_type || '');
  const prev = toNum(m.previous?.value), cur = toNum(m.current?.value);
  let d = toNum(m.changes?.value);
  if (d == null && prev != null && cur != null) d = cur - prev;
  let side = /BUY|BELI/i.test(act) ? 1 : /SELL|JUAL/i.test(act) ? -1 : 0;
  const other = !!act && !side && !/UNSPEC/i.test(act);
  if (!side && !other && d) side = d > 0 ? 1 : -1;
  const bd = (m.badges || []).map(String);
  const has = (re) => bd.some((x) => re.test(x));
  return {
    id: String(m.id ?? m.name ?? ''), name: String(m.name || '?').trim(), sym: String(m.symbol || '').toUpperCase(),
    t: toTs(m.date), i, side, other: other ? act.replace(/^ACTION_TYPE_/, '') : '',
    sh: Math.abs(d || 0), px: toNum(m.price) ?? toNum(m.price_formatted) ?? 0,
    cp: toNum(m.current?.percentage), pp: toNum(m.previous?.percentage), cs: cur,
    f: /FOREIGN/i.test(m.nationality || ''),
    b: (has(/PENGENDALI/i) ? R_PENGENDALI : 0) | (has(/DIREKTUR/i) ? R_DIREKTUR : 0) | (has(/KOMISARIS/i) ? R_KOMISARIS : 0),
    why: m.purpose ? String(m.purpose) : '',
  };
}

/* ---------- agregasi per insider ---------- */
export function aggregate(rows) {
  const M = new Map();
  const ref = rows.reduce((x, r) => Math.max(x, r.t || 0), 0);
  for (const r of rows) {
    if (!r.sym) continue;
    let a = M.get(r.id);
    if (!a) { a = { id: r.id, name: r.name, f: r.f, b: 0, n: 0, buys: 0, sells: 0, buyV: 0, sellV: 0, last: 0, rec: 0, syms: new Map() }; M.set(r.id, a); }
    a.b |= r.b; a.f = a.f || r.f; a.n++; a.last = Math.max(a.last, r.t || 0);
    if (ref && r.t && ref - r.t <= 7 * 864e5) a.rec++;
    const v = r.sh * r.px;
    if (r.side > 0) { a.buys++; a.buyV += v; } else if (r.side < 0) { a.sells++; a.sellV += v; }
    let s = a.syms.get(r.sym);
    if (!s) { s = { sym: r.sym, buyV: 0, sellV: 0, n: 0, t: -1, i: 1e9, cp: null, cs: null, side: 0, sh: 0 }; a.syms.set(r.sym, s); }
    s.n++; if (r.side > 0) s.buyV += v; else if (r.side < 0) s.sellV += v;
    if (r.t > s.t || (r.t === s.t && r.i < s.i)) {   // baris terbaru (feed mengurut terbaru dulu) menentukan porsi sekarang
      s.t = r.t; s.i = r.i; s.side = r.side; s.sh = r.sh;
      if (r.cp != null) s.cp = r.cp;
      if (r.cs != null) s.cs = r.cs;
    }
  }
  return [...M.values()].map((a) => {
    a.net = a.buyV - a.sellV; a.vol = a.buyV + a.sellV;
    a.list = [...a.syms.values()].sort((x, y) => (y.cp ?? -1) - (x.cp ?? -1) || (y.buyV + y.sellV) - (x.buyV + x.sellV));
    a.maxPct = a.list.reduce((m, s) => (s.cp != null && s.cp > m ? s.cp : m), 0) || null;
    return a;
  });
}

// Per emiten: berapa insider yang beli / jual dan nilainya.
export function bySymbol(rows) {
  const M = new Map();
  for (const r of rows) {
    if (!r.sym || !r.side) continue;
    let s = M.get(r.sym); if (!s) { s = { sym: r.sym, buyV: 0, sellV: 0, who: new Set(), buyers: new Set() }; M.set(r.sym, s); }
    const v = r.sh * r.px;
    if (r.side > 0) { s.buyV += v; s.buyers.add(r.id); } else s.sellV += v;
    s.who.add(r.id);
  }
  return [...M.values()].map((s) => ({ ...s, net: s.buyV - s.sellV }));
}

/* ---------- skor "hype" konglo ---------- */
// 40% net beli (peringkat persentil di antara kandidat) + 20% jumlah emiten yang dibeli (maks 5)
// + 20% porsi transaksi 7 hari terakhir + 10% rasio beli + 10% berstatus pengendali.
export function hype(list, { indiv = true } = {}) {
  const cand = list.filter((a) => a.buyV > 0 && (a.b & R_PENGENDALI || a.syms.size >= 3 || a.buyV >= 1e9) && (!indiv || !CORP.test(a.name)));
  const nb = cand.map((a) => Math.max(0, a.net)).sort((x, y) => x - y);
  const prank = (v) => (nb.length < 2 ? 1 : nb.findIndex((x) => x >= v) / (nb.length - 1));
  return cand.map((a) => {
    const buySyms = a.list.filter((s) => s.buyV > 0).length;
    const c = { net: prank(Math.max(0, a.net)), luas: Math.min(buySyms, 5) / 5, baru: a.n ? a.rec / a.n : 0, beli: a.buys + a.sells ? a.buys / (a.buys + a.sells) : 0, kendali: a.b & R_PENGENDALI ? 1 : 0 };
    const score = Math.round(100 * (0.4 * c.net + 0.2 * c.luas + 0.2 * c.baru + 0.1 * c.beli + 0.1 * c.kendali));
    return { a, score, c, buySyms };
  }).sort((x, y) => y.score - x.score || y.a.net - x.a.net);
}

/* ---------- jaringan insider ↔ emiten ---------- */
// Graf bipartit: insider memegang emiten, emiten dipegang insider. Dari satu titik pusat dibentuk 3 kolom:
//   pusat insider A  → emiten A → insider lain di emiten itu   (A terhubung ke B lewat emiten mana)
//   pusat emiten E   → insider E → emiten lain milik insider itu
const NET_MID = 14, NET_RIGHT = 22, NET_MID_ALL = 40, NET_RIGHT_ALL = 80;

export function symIndex(agg) {
  const M = new Map();
  for (const a of agg) for (const s of a.list) {
    if (!M.has(s.sym)) M.set(s.sym, []);
    M.get(s.sym).push({ id: a.id, name: a.name, b: a.b, f: a.f, cp: s.cp, net: s.buyV - s.sellV });
  }
  return M;
}

// Emiten milik satu insider: feed rentang terpilih + portofolio lengkap (kalau sudah dimuat). cp 0 = sudah keluar.
export function insEdges(id, ctx) {
  const out = new Map();
  for (const s of ctx.aggById.get(id)?.list || []) out.set(s.sym, { sym: s.sym, cp: s.cp, net: s.buyV - s.sellV });
  const h = ctx.hold[id];
  if (h?.st === 'ok') for (const r of h.rows) { const o = out.get(r.sym); out.set(r.sym, { sym: r.sym, cp: r.cp ?? o?.cp ?? null, net: o?.net || 0 }); }
  return [...out.values()].filter((e) => e.cp !== 0);
}

// Insider di satu emiten: feed rentang + transaksi 12 bulan emiten itu (kalau sudah dimuat).
export function symEdges(code, ctx) {
  const M = new Map();
  for (const x of ctx.symIdx.get(code) || []) M.set(x.id, { ...x });
  const s = ctx.symIns[code];
  if (s?.st === 'ok') for (const x of s.list) {
    const o = M.get(x.id);
    M.set(x.id, { id: x.id, name: x.name, b: x.b, f: x.f, cp: x.cp ?? o?.cp ?? null, net: o ? o.net : x.buyV - x.sellV });
  }
  return [...M.values()].filter((e) => e.cp !== 0);
}

export function buildNet(center, ctx, all = false) {
  const capM = all ? NET_MID_ALL : NET_MID, capR = all ? NET_RIGHT_ALL : NET_RIGHT;
  const byCp = (x, y) => (y.cp ?? -1) - (x.cp ?? -1) || Math.abs(y.net || 0) - Math.abs(x.net || 0);
  const isIns = center.kind === 'ins';
  const midAll = (isIns
    ? insEdges(center.id, ctx).map((e) => ({ id: e.sym, cp: e.cp, net: e.net }))
    : symEdges(center.id, ctx).map((e) => ({ id: e.id, name: e.name, b: e.b, f: e.f, cp: e.cp, net: e.net }))).sort(byCp);
  const mid = midAll.slice(0, capM);
  const R = new Map();
  mid.forEach((m, mi) => {
    const others = isIns ? symEdges(m.id, ctx).filter((x) => x.id !== center.id) : insEdges(m.id, ctx).filter((x) => x.sym !== center.id);
    for (const o of others) {
      const rid = isIns ? o.id : o.sym;
      let r = R.get(rid);
      if (!r) { r = isIns ? { id: o.id, name: o.name, b: o.b, f: o.f, via: [] } : { id: o.sym, via: [] }; R.set(rid, r); }
      r.via.push({ mi, mid: m.id, cp: o.cp, net: o.net });
    }
  });
  const top = (r) => r.via.reduce((x, v) => Math.max(x, v.cp ?? 0), 0);
  const rightAll = [...R.values()].sort((x, y) => y.via.length - x.via.length || top(y) - top(x));
  const right = rightAll.slice(0, capR);
  for (const r of right) r.bary = r.via.reduce((x, v) => x + v.mi, 0) / r.via.length;   // urut sesuai posisi emiten supaya garis tidak menyilang
  right.sort((x, y) => x.bary - y.bary || y.via.length - x.via.length);
  return { center, midKind: isIns ? 'sym' : 'ins', mid, right, hidden: { mid: midAll.length - mid.length, right: rightAll.length - right.length }, total: { mid: midAll.length, right: rightAll.length } };
}

const clip = (t, n) => { t = String(t || ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const wrap = (t, n, max) => {
  const out = []; let line = '';
  for (const w of String(t).split(/\s+/)) {
    if (line && `${line} ${w}`.length > n) { out.push(line); line = w; } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  if (out.length > max) { out.length = max; out[max - 1] = clip(`${out[max - 1]}…`, n); }
  return out;
};

export function netSvg(net, centerTitle = '') {
  const { center, mid, right, midKind } = net;
  const isIns = center.kind === 'ins';
  const rows = Math.max(mid.length, right.length, 3), P = 34, T = 22, H = rows * P + 12;
  const W = 780, cw = 156, mx = 290, mw = 180, rx = 596, rw = 184, cy = T + H / 2;
  const yAt = (i, n) => T + 6 + ((i + 0.5) * (H - 12)) / n;
  const sw = (cp) => (1.2 + (Math.min(cp ?? 3, 60) / 60) * 5.5).toFixed(1);
  const sign = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : 'neu');
  let edges = '', nodes = '';
  mid.forEach((m, i) => {
    const y = yAt(i, mid.length);
    edges += `<path class="net-e ${sign(m.net)}" data-a="c" data-b="m:${esc(m.id)}" style="stroke-width:${sw(m.cp)}" d="M${cw} ${cy}C${cw + 72} ${cy} ${mx - 72} ${y} ${mx} ${y}"/>`;
  });
  right.forEach((r, j) => {
    const y = yAt(j, right.length);
    for (const v of r.via) {
      const my = yAt(v.mi, mid.length);
      edges += `<path class="net-e ${sign(v.net)}" data-a="m:${esc(v.mid)}" data-b="r:${esc(r.id)}" style="stroke-width:${sw(v.cp)}" d="M${mx + mw} ${my}C${mx + mw + 70} ${my} ${rx - 70} ${y} ${rx} ${y}"/>`;
    }
  });
  const node = (kind, key, x, w, yc, label, right_, title, extra = '', cls = '') => {
    const attr = kind === 'sym' ? `data-net-sym="${esc(key.slice(2))}"` : `data-net-ins="${esc(key.slice(2))}" data-name="${esc(label.full || '')}"`;
    return `<g class="net-node ${cls}" data-nk="${esc(key)}" ${attr} tabindex="0"><title>${esc(title)}</title><rect x="${x}" y="${yc - 13}" width="${w}" height="26" rx="7"/><text x="${x + 9}" y="${yc + 4}" class="${kind === 'sym' ? 'sym' : ''}">${esc(label.short)}</text>${right_ ? `<text x="${x + w - 9}" y="${yc + 4}" text-anchor="end" class="p">${esc(right_)}</text>` : ''}${extra}</g>`;
  };
  mid.forEach((m, i) => {
    const yc = yAt(i, mid.length);
    nodes += midKind === 'sym'
      ? node('sym', `m:${m.id}`, mx, mw, yc, { short: m.id, full: '' }, m.cp != null ? pct(m.cp, 1) : '', `${m.id}${m.cp != null ? ` · porsi ${pct(m.cp, 2)}` : ''}`)
      : node('ins', `m:${m.id}`, mx, mw, yc, { short: clip(m.name, 15), full: m.name }, m.cp != null ? pct(m.cp, 1) : '', `${m.name}${m.cp != null ? ` · porsi ${pct(m.cp, 2)}` : ''}`, '', m.b & R_PENGENDALI ? 'pk' : '');
  });
  right.forEach((r, j) => {
    const yc = yAt(j, right.length), n = `×${r.via.length}`;
    nodes += isIns
      ? node('ins', `r:${r.id}`, rx, rw, yc, { short: clip(r.name, 22), full: r.name }, n, `${r.name} · via ${r.via.map((v) => `${v.mid} ${v.cp != null ? pct(v.cp, 1) : ''}`.trim()).join(', ')}`, '', r.b & R_PENGENDALI ? 'pk' : '')
      : node('sym', `r:${r.id}`, rx, rw, yc, { short: r.id, full: '' }, n, `${r.id} · via ${r.via.map((v) => v.mid).join(', ')}`);
  });
  const nm = isIns ? wrap(centerTitle || center.name || '?', 19, 2) : [center.id];
  const sub = isIns ? `${net.total.mid} emiten` : `${net.total.mid} insider`;
  const lines = nm.length + 1, ch = 14 + lines * 14;
  const ctext = nm.map((l, i) => `<text x="${cw / 2}" y="${cy - ch / 2 + 20 + i * 14}" text-anchor="middle" class="${isIns ? 'cn' : 'cn big'}">${esc(l)}</text>`).join('') + `<text x="${cw / 2}" y="${cy - ch / 2 + 20 + nm.length * 14}" text-anchor="middle" class="cs">${esc(sub)}</text>`;
  const cap = (x, t, a = 'start') => `<text x="${x}" y="12" text-anchor="${a}" class="cap">${t}</text>`;
  return `<svg class="net-svg" viewBox="0 0 ${W} ${T + H + 4}" role="img" aria-label="Jaringan koneksi ${esc(center.name || center.id)}">`
    + cap(0, isIns ? 'INSIDER' : 'EMITEN') + cap(mx, isIns ? 'EMITEN DIPEGANG' : 'INSIDER DI EMITEN') + cap(rx + rw, isIns ? 'INSIDER LAIN DI EMITEN ITU' : 'EMITEN LAIN MEREKA', 'end')
    + edges
    + `<g class="net-node center" data-nk="c"><rect x="0" y="${cy - ch / 2}" width="${cw}" height="${ch}" rx="10"/>${ctext}</g>`
    + nodes + '</svg>';
}

/* ---------- pengambilan data ---------- */
const iso = (d) => d.toISOString().slice(0, 10);

async function fetchFeed(days, onProg, sig, extra = {}) {
  const to = new Date(), from = new Date(Date.now() - days * 864e5);
  const out = []; let limit = 100, page = 1, capped = false;
  for (;;) {
    if (sig?.aborted) return { rows: out, aborted: true };
    let j;
    try {
      j = await getJson(FEED, { page, limit, date_start: iso(from), date_end: iso(to), action_type: 'ACTION_TYPE_UNSPECIFIED', source_type: 'SOURCE_TYPE_UNSPECIFIED', ...extra });
    } catch (e) {
      if (e instanceof ApiError && e.status === 400 && limit > 20) { limit = 20; page = 1; out.length = 0; continue; }   // batas ukuran halaman lebih kecil dari dugaan
      const gw = e instanceof ApiError && [502, 503, 504].includes(e.status);
      // 504 setelah dicoba ulang: halaman 100 baris terlalu berat untuk rentang ini, kecilkan ukuran halaman dan mulai lagi
      if (gw && limit > 20) { limit = limit > 50 ? 50 : 20; page = 1; out.length = 0; continue; }
      // sudah ada sebagian data: tampilkan yang berhasil diambil daripada membuang semuanya
      if (gw && out.length) return { rows: out, capped: true, partial: true };
      throw e;
    }
    const list = j?.data?.movement || [];
    out.push(...list);
    onProg?.(out.length, page);
    if (!j?.data?.is_more || !list.length) break;
    if (++page > MAX_PAGES) { capped = true; break; }
  }
  return { rows: out, capped };
}

// Portofolio satu insider lintas emiten. Mengembalikan [{sym, name, cp, cs, t, side, sh}] terbaru per emiten.
async function fetchHold(id) {
  const seen = new Map();
  for (let page = 1; page <= 5; page++) {
    const j = await getJson(HOLD, { insider: id, page, source_type: 'SOURCE_TYPE_UNSPECIFIED' });
    const own = j?.data?.ownership || [];
    let fresh = 0;
    for (const o of own) {
      const sym = String(o.symbol || '').toUpperCase();
      if (!sym || seen.has(sym)) continue;
      fresh++;
      const rows = (o.recent || []).map((m, i) => norm({ ...m, symbol: sym }, i)).sort((x, y) => y.t - x.t || x.i - y.i);
      const l = rows[0] || {};
      seen.set(sym, { sym, name: o.company_name || '', cp: l.cp ?? null, cs: l.cs ?? null, t: l.t || 0, side: l.side || 0, sh: l.sh || 0, why: l.why || '' });
    }
    if (!fresh) break;
  }
  return [...seen.values()].sort((a, b) => (b.cp ?? -1) - (a.cp ?? -1));
}

const sget = async (k) => (await chrome.storage.local.get(k))[k];
async function holdGet(id) { const m = (await sget(HKEY)) || {}; const h = m[id]; return h && Date.now() - h.at < HTTL ? h.rows : null; }
async function holdSet(id, rows) {
  const m = (await sget(HKEY)) || {};
  m[id] = { at: Date.now(), rows };
  const keys = Object.keys(m).sort((a, b) => m[b].at - m[a].at);
  for (const k of keys.slice(HOLD_KEEP)) delete m[k];
  await chrome.storage.local.set({ [HKEY]: m });
}

const SKEY = 'sx_insSym', STTL = 12 * 3600e3, SYM_KEEP = 120;
async function symGet(code) { const m = (await sget(SKEY)) || {}; const h = m[code]; return h && Date.now() - h.at < STTL ? h.list : null; }
async function symSet(code, list) {
  const m = (await sget(SKEY)) || {};
  m[code] = { at: Date.now(), list };
  const keys = Object.keys(m).sort((a, b) => m[b].at - m[a].at);
  for (const k of keys.slice(SYM_KEEP)) delete m[k];
  await chrome.storage.local.set({ [SKEY]: m });
}

const errMsg = (e) => (e instanceof ApiError && [401, 402, 403].includes(e.status)
  ? `Stockbit menolak permintaan insider (HTTP ${e.status}). Fitur Insider di Stockbit mungkin hanya untuk akun tertentu; cek apakah widget Insider di stockbit.com terbuka untuk akunmu.`
  : e instanceof ApiError && [502, 503, 504].includes(e.status)
    ? `Server Stockbit sedang lambat atau sibuk (HTTP ${e.status}), sudah dicoba ulang beberapa kali. Ini masalah di sisi Stockbit, bukan di akunmu. Coba lagi sebentar lagi, atau pilih rentang hari yang lebih pendek.`
    : e.message);

/* ---------- UI ---------- */
const S = { view: 'scr', days: 30, q: '', arah: '', role: 0, minp: 0, sort: { k: 'vol', dir: -1 }, shown: 50, open: null, indiv: true, data: null, sym: null, err: '', tab: 'buy', seg: 'ind', tshown: 12, tq: '', net: null, trail: [], netAll: false };
const hold = {};            // id -> { st: 'load' | 'ok' | 'err', rows, msg }
const symIns = {};          // kode emiten -> { st, list, msg }: insider di emiten itu (12 bulan)
let seq = 0, loading = false, ctl = null;

const VIEWS = [['scr', '🔎 Screener'], ['top', '🏆 Top Insider'], ['hype', '🔥 Konglo Hype']];
const DAYS = [[7, '7 hari'], [30, '30 hari'], [90, '90 hari']];
const chip = (attr, val, label, on, title = '') => `<button type="button" class="chip${on ? ' active' : ''}" data-${attr}="${esc(val)}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
const tags = (a) => `${a.b & R_PENGENDALI ? '<span class="tag warnc">Pengendali</span>' : ''}${a.b & R_DIREKTUR ? '<span class="tag">Direktur</span>' : ''}${a.b & R_KOMISARIS ? '<span class="tag">Komisaris</span>' : ''}${a.f ? '<span class="tag">Asing</span>' : ''}`;
const symChips = (list, n = 4) => `<div class="syms">${list.slice(0, n).map((s) => `<button type="button" class="chip sym" data-sym="${esc(s.sym)}" title="${esc(s.sym)}: buka analisis">${esc(s.sym)} <b>${s.cp != null ? pct(s.cp, 1) : ''}</b></button>`).join('')}${list.length > n ? `<span class="muted small">+${list.length - n}</span>` : ''}</div>`;
const sortTh = (k, label, left) => `<th class="${left ? 'l ' : ''}${S.sort.k === k ? 'on' : ''}" data-s="${k}">${label} <span class="ar">${S.sort.k === k ? (S.sort.dir < 0 ? '▼' : '▲') : ''}</span></th>`;

const SK = `<div class="ins">
  <div class="row between qgtools"><div class="chips" id="insView"></div><div class="chips" id="insDays"></div></div>
  <div class="muted small" id="insStat"></div><div class="qgbar" id="insBar" hidden><span></span></div>
  <div id="insBody"></div>
  <details class="hdet help"><summary>ⓘ Cara membaca</summary><div class="small muted" id="insHelp"></div></details>
</div>`;

const HELP = `Data dari laporan kepemilikan insider dan pemegang saham di atas 5% yang dipublikasikan Stockbit (sumber: keterbukaan informasi). <b>Porsi</b> adalah persentase kepemilikan <i>setelah</i> transaksi terakhir insider itu di emiten tersebut. <b>Nilai</b> = lembar × harga transaksi, jadi perkiraan, dan transaksi non beli/jual (hibah, waris, dsb.) tidak dihitung ke net. Klik baris untuk melihat <b>semua emiten</b> yang dipegang insider itu, klik kode saham untuk membuka analisisnya.<br />
<b>Top Insider</b> dibagi dua segmen: <b>Perorangan</b> dan <b>Institusi</b> (badan hukum, dana, bank, sekuritas, dsb.). Pembagian ini heuristik dari nama, jadi sebagian entitas bisa salah golongan. Papan peringkat (net beli, net jual, paling aktif, emiten paling diburu) pada rentang yang dipilih. <b>Klik satu insider</b> untuk melihat jaringannya: emiten yang ia pegang, lalu insider lain yang ada di emiten yang sama, jadi kelihatan insider A nyambung ke insider B lewat emiten apa. Tebal garis = porsi kepemilikan, hijau = net beli, merah = net jual, abu = tidak ada transaksi pada rentang. Klik node mana saja untuk memindahkan pusat jaringan, jadi kamu bisa menelusuri rantai koneksi selangkah demi selangkah. Hubungan emiten ↔ insider lain dibaca dari portofolio lengkap insider terpilih dan transaksi 12 bulan terakhir tiap emiten, tapi hubungan di luar itu (mis. emiten lain milik insider B) hanya muncul kalau B bertransaksi pada rentang yang dipilih atau B dijadikan pusat.<br />
<b>Konglo Hype</b> adalah skor 0-100 buatan Stracker: 40% net beli (peringkat di antara kandidat), 20% banyaknya emiten yang dibeli (maks. 5), 20% porsi transaksi 7 hari terakhir, 10% rasio beli, 10% berstatus pengendali. Kandidat: pengendali, atau memegang 3+ emiten, atau beli ≥ Rp1 M. Filter "Perorangan" hanya heuristik nama (membuang PT, Ltd, Fund, dll.), jadi sebagian entitas bisa lolos atau tersaring salah. <b>Ini penyaring aktivitas, bukan sinyal beli</b>: insider bisa membeli karena alasan korporasi, dan pelaporan tertunda beberapa hari.`;

function filtered() {
  const base = S.sym ? S.sym.agg : S.data?.agg || [];
  const q = S.q.trim().toUpperCase();
  const f = base.filter((a) => {
    if (q && !S.sym && !(a.name.toUpperCase().includes(q) || a.syms.has(q))) return false;
    if (S.arah === 'buy' && !(a.net > 0)) return false;
    if (S.arah === 'sell' && !(a.net < 0)) return false;
    if (S.role && !(a.b & S.role)) return false;
    if (S.minp && !(a.maxPct >= S.minp)) return false;
    return true;
  });
  const g = { name: (a) => a.name, porsi: (a) => a.maxPct ?? -1, buy: (a) => a.buyV, sell: (a) => a.sellV, net: (a) => a.net, n: (a) => a.n, last: (a) => a.last, vol: (a) => a.vol, emi: (a) => a.syms.size }[S.sort.k] || ((a) => a.vol);
  return f.sort((x, y) => (S.sort.k === 'name' ? S.sort.dir * -x.name.localeCompare(y.name) : S.sort.dir * (g(x) - g(y))) || y.vol - x.vol);
}

function detail(a) {
  const h = hold[a.id];
  const feed = a.list.map((s) => ({ sym: s.sym, name: '', cp: s.cp, cs: s.cs, t: s.t, side: s.side, sh: s.sh, buyV: s.buyV, sellV: s.sellV }));
  let rows = feed, note = '';
  if (h?.st === 'ok' && h.rows.length) {
    const fm = new Map(feed.map((x) => [x.sym, x]));
    rows = h.rows.map((x) => ({ ...fm.get(x.sym), ...x, cp: x.cp ?? fm.get(x.sym)?.cp ?? null, cs: x.cs ?? fm.get(x.sym)?.cs ?? null }));
    for (const x of feed) if (!rows.some((r) => r.sym === x.sym)) rows.push(x);
    rows.sort((x, y) => (y.cp ?? -1) - (x.cp ?? -1));
  } else if (h?.st === 'load') note = 'Memuat daftar lengkap emiten insider ini…';
  else if (h?.st === 'err') note = `Daftar lengkap gagal dimuat (${esc(h.msg)}). Yang tampil hanya emiten yang bertransaksi pada rentang ini.`;
  else note = 'Yang tampil hanya emiten yang bertransaksi pada rentang ini.';
  const act = (r) => (r.side > 0 ? '<span class="pos">Beli</span>' : r.side < 0 ? '<span class="neg">Jual</span>' : '–');
  return `<tr class="ins-det"><td colspan="9"><div class="row between"><div class="sectitle">Afiliasi ${esc(a.name)} · ${rows.length} emiten</div><button type="button" class="chip" data-net-ins="${esc(a.id)}" data-name="${esc(a.name)}">🕸 Lihat jaringan</button></div>${note ? `<div class="muted small" style="margin-bottom:6px">${note}</div>` : ''}
    <div class="qgtbl"><table><thead><tr><th class="l">Emiten</th><th class="l">Nama</th><th>Porsi</th><th>Lembar (lot)</th><th>Transaksi terakhir</th><th>Beli</th><th>Jual</th></tr></thead><tbody>${rows.map((r) =>
      `<tr><td class="l"><button type="button" class="chip sym" data-sym="${esc(r.sym)}">${esc(r.sym)}</button></td><td class="l wrap">${esc(r.name || '')}</td><td><b>${pct(r.cp)}</b></td><td>${lot(r.cs)}</td><td>${r.t ? `${dt(r.t)} · ${act(r)} ${lot(r.sh)} lot` : '–'}</td><td class="pos">${r.buyV ? rp(r.buyV) : '–'}</td><td class="neg">${r.sellV ? rp(r.sellV) : '–'}</td></tr>`).join('')}</tbody></table></div></td></tr>`;
}

function viewScr() {
  const list = filtered(), shown = list.slice(0, S.shown);
  const bar = `<div class="row between qgtools">
    <label class="qgsearch"><span aria-hidden="true">🔍</span><input id="insQ" type="search" placeholder="Nama insider atau kode saham (Enter untuk cari 1 tahun)" value="${esc(S.q)}" autocomplete="off" /></label>
    <div class="chips">${chip('arah', '', 'Semua', !S.arah)}${chip('arah', 'buy', 'Net beli', S.arah === 'buy')}${chip('arah', 'sell', 'Net jual', S.arah === 'sell')}</div>
    <div class="chips">${chip('role', 0, 'Semua peran', !S.role)}${chip('role', R_PENGENDALI, 'Pengendali', S.role === R_PENGENDALI)}${chip('role', R_DIREKTUR, 'Direktur', S.role === R_DIREKTUR)}${chip('role', R_KOMISARIS, 'Komisaris', S.role === R_KOMISARIS)}</div>
    <div class="chips" title="Porsi tertinggi insider di salah satu emiten">${[[0, 'Porsi semua'], [5, '≥ 5%'], [10, '≥ 10%'], [25, '≥ 25%'], [50, '≥ 50%']].map(([v, t]) => chip('minp', v, t, S.minp === v)).join('')}</div></div>`;
  const ban = S.sym ? `<div class="small"><b>${esc(S.sym.code)}</b>: semua insider yang bertransaksi 12 bulan terakhir (${S.sym.agg.length}). <a href="#" data-symoff>Kembali ke semua emiten</a></div>` : '';
  const empty = !list.length ? `<p class="muted small">${S.data || S.sym ? 'Tidak ada insider yang cocok dengan filter.' : ''}</p>` : '';
  const tbl = list.length ? `<div class="qgtbl"><table><thead><tr>${sortTh('name', 'Insider', 1)}<th class="l">Emiten &amp; porsi</th>${sortTh('porsi', 'Porsi maks')}${sortTh('buy', 'Beli')}${sortTh('sell', 'Jual')}${sortTh('net', 'Net')}${sortTh('n', 'Trx')}${sortTh('last', 'Terakhir')}<th></th></tr></thead><tbody>${shown.map((a) =>
    `<tr data-ins="${esc(a.id)}"><td class="l wrap"><b>${esc(a.name)}</b><div>${tags(a)}</div></td><td class="l wrap">${symChips(a.list)}</td><td><b>${pct(a.maxPct, 1)}</b></td><td class="pos">${a.buyV ? rp(a.buyV) : '–'}</td><td class="neg">${a.sellV ? rp(a.sellV) : '–'}</td><td class="${a.net >= 0 ? 'pos' : 'neg'}">${rp(a.net)}</td><td>${a.n}</td><td>${dt(a.last)}</td><td>${S.open === a.id ? '▾' : '▸'}</td></tr>${S.open === a.id ? detail(a) : ''}`).join('')}</tbody></table></div>` : '';
  return bar + ban + empty + tbl + (list.length > S.shown ? `<button type="button" class="ghost wide-btn" data-more>Tampilkan 50 lagi (${list.length - S.shown} tersisa)</button>` : '');
}

function netCtx() {
  const d = S.data; if (!d) return null;
  if (d._ix?.agg !== d.agg) d._ix = { agg: d.agg, aggById: new Map(d.agg.map((a) => [a.id, a])), symIdx: symIndex(d.agg) };
  return { aggById: d._ix.aggById, symIdx: d._ix.symIdx, hold, symIns };
}

const TABS = [['buy', 'Net beli'], ['sell', 'Net jual'], ['act', 'Paling aktif'], ['sym', 'Emiten diburu']];
const initials = (n) => {
  const w = String(n).replace(/\b(PT|TBK|BAPAK|IBU|DR|IR|H|HJ)\b\.?/gi, '').trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || '?') + (w[1]?.[0] || '')).toUpperCase();
};
const hue = (t) => { let h = 0; for (const c of String(t)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const avatar = (id, txt, sq) => `<span class="ti-av${sq ? ' sq' : ''}" style="--h:${hue(id)}">${esc(txt)}</span>`;
const selIns = (id) => S.net?.kind === 'ins' && S.net.id === id;
const selSym = (id) => S.net?.kind === 'sym' && S.net.id === id;

function insRow(a, i, val, cls, frac, sub, chips) {
  return `<div class="ti-row${selIns(a.id) ? ' sel' : ''}" data-pick-ins="${esc(a.id)}" data-name="${esc(a.name)}" tabindex="0">
    <span class="ti-rk">${i + 1}</span>${avatar(a.id, initials(a.name))}
    <div class="ti-who"><b title="${esc(a.name)}">${esc(a.name)}</b><div class="ti-tags">${tags(a)}</div></div>
    <div class="ti-val"><b class="${cls}">${val}</b><span class="ti-bar ${cls}"><i style="width:${Math.max(4, Math.min(1, frac) * 100).toFixed(0)}%"></i></span><small>${sub}</small></div>
    <div class="ti-sy">${chips.length ? symChips(chips, 4) : ''}</div></div>`;
}
function symRow(s, i, frac) {
  const cls = s.net >= 0 ? 'pos' : 'neg';
  return `<div class="ti-row${selSym(s.sym) ? ' sel' : ''}" data-pick-sym="${esc(s.sym)}" tabindex="0">
    <span class="ti-rk">${i + 1}</span><span class="ti-av sq ti-logo" style="--h:${hue(s.sym)}"><span>${esc(s.sym)}</span><img src="${esc(logoUrl(s.sym))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" /></span>
    <div class="ti-who"><b>${esc(s.sym)}</b><div class="ti-tags muted small">${s.buyers.size} pembeli · ${s.who.size} insider aktif</div></div>
    <div class="ti-val"><b class="${cls}">${rp(s.net)}</b><span class="ti-bar ${cls}"><i style="width:${Math.max(4, Math.min(1, frac) * 100).toFixed(0)}%"></i></span><small>beli ${rp(s.buyV)} · jual ${rp(s.sellV)}</small></div>
    <div class="ti-sy"><button type="button" class="chip sym" data-sym="${esc(s.sym)}" title="Buka analisis ${esc(s.sym)}">↗ Analisis</button></div></div>`;
}
const chipsBy = (a, k) => a.list.filter((s) => s[k] > 0).sort((x, y) => y[k] - x[k]);

const segAgg = () => S.data.agg.filter((a) => isCorp(a.name) === (S.seg === 'org'));

function boardRows() {
  const all = S.data.agg, agg = segAgg(), n = S.tshown;
  const bs = bySymbol(S.data.rows.filter((r) => isCorp(r.name) === (S.seg === 'org')));
  const q = S.tq.trim().toUpperCase();
  let rows, total;
  if (q) {
    const hit = all.filter((a) => a.name.toUpperCase().includes(q) || a.syms.has(q)).sort((x, y) => y.vol - x.vol);
    const sh = bySymbol(S.data.rows).find((s) => s.sym === q), mx = Math.max(1, ...hit.map((a) => Math.abs(a.net)));
    total = hit.length + (sh ? 1 : 0);
    rows = [...(sh ? [symRow(sh, 0, 1)] : []), ...hit.slice(0, n).map((a, i) => insRow(a, i, rp(a.net), a.net >= 0 ? 'pos' : 'neg', Math.abs(a.net) / mx, `${a.buys} beli · ${a.sells} jual`, a.list))];
    return { rows, total, empty: `Tidak ada insider atau emiten "${esc(q)}" pada rentang ini.` };
  }
  if (S.tab === 'buy') {
    const l = agg.filter((a) => a.net > 0).sort((x, y) => y.net - x.net); total = l.length;
    rows = l.slice(0, n).map((a, i) => insRow(a, i, rp(a.net), 'pos', a.net / l[0].net, `beli ${rp(a.buyV)} · jual ${rp(a.sellV)}`, chipsBy(a, 'buyV')));
  } else if (S.tab === 'sell') {
    const l = agg.filter((a) => a.net < 0).sort((x, y) => x.net - y.net); total = l.length;
    rows = l.slice(0, n).map((a, i) => insRow(a, i, rp(a.net), 'neg', a.net / l[0].net, `jual ${rp(a.sellV)} · beli ${rp(a.buyV)}`, chipsBy(a, 'sellV')));
  } else if (S.tab === 'act') {
    const l = [...agg].sort((x, y) => y.n - x.n || y.vol - x.vol); total = l.length;
    rows = l.slice(0, n).map((a, i) => insRow(a, i, `${a.n} trx`, a.net >= 0 ? 'pos' : 'neg', a.n / l[0].n, `${a.syms.size} emiten · net ${rp(a.net)}`, a.list));
  } else {
    const l = bs.filter((s) => s.net > 0).sort((x, y) => y.net - x.net); total = l.length;
    rows = l.slice(0, n).map((s, i) => symRow(s, i, s.net / l[0].net));
  }
  return { rows, total, empty: 'Belum ada data pada rentang ini.' };
}

function netTree(net) {
  const isIns = net.center.kind === 'ins';
  const kids = net.mid.map(() => []);
  for (const r of net.right) for (const v of r.via) kids[v.mi].push({ r, v });
  const sign = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : 'neu');
  return `<div class="net-tree">${net.mid.map((m, i) => {
    const head = isIns
      ? `<button type="button" class="nt-head ${sign(m.net)}" data-net-sym="${esc(m.id)}"><b>${esc(m.id)}</b><span class="nt-p">${m.cp != null ? pct(m.cp, 1) : ''}</span><span class="nt-n">${m.net ? rp(m.net) : 'tanpa transaksi'}</span></button>`
      : `<button type="button" class="nt-head ${sign(m.net)}" data-net-ins="${esc(m.id)}" data-name="${esc(m.name)}"><b>${esc(m.name)}</b><span class="nt-p">${m.cp != null ? pct(m.cp, 1) : ''}</span><span class="nt-n">${m.net ? rp(m.net) : 'tanpa transaksi'}</span></button>`;
    const k = kids[i].map(({ r, v }) => (isIns
      ? `<button type="button" class="chip nt-kid ${sign(v.net)}" data-net-ins="${esc(r.id)}" data-name="${esc(r.name)}">${esc(clip(r.name, 26))} <b>${v.cp != null ? pct(v.cp, 1) : ''}</b></button>`
      : `<button type="button" class="chip nt-kid ${sign(v.net)}" data-net-sym="${esc(r.id)}">${esc(r.id)} <b>${v.cp != null ? pct(v.cp, 1) : ''}</b></button>`)).join('');
    return `<div class="nt-grp">${head}<div class="nt-kids">${k || `<span class="muted small">${isIns ? 'Belum terbaca insider lain di emiten ini.' : 'Belum terbaca emiten lain milik insider ini.'}</span>`}</div></div>`;
  }).join('')}</div>`;
}

function netPanel() {
  const n = S.net;
  if (!n) return `<div class="ti-hint"><div class="ti-hint-ic">🕸</div><b>Jaringan insider</b><p class="muted small">Klik satu insider (atau emiten) di daftar untuk melihat ia terhubung ke mana saja: emiten yang dipegang, lalu insider lain di emiten yang sama.</p></div>`;
  const ctx = netCtx(); if (!ctx) return '';
  const net = buildNet(n, ctx, S.netAll);
  const a = ctx.aggById.get(n.id), name = n.name || a?.name || n.id, isIns = n.kind === 'ins';
  const crumbs = S.trail.length < 2 ? '<span class="muted">Jaringan koneksi</span>' : S.trail.map((t, i) => {
    const nm = t.kind === 'sym' ? t.id : clip(t.name || ctx.aggById.get(t.id)?.name || t.id, 22);
    const last = i === S.trail.length - 1;
    return `${i ? '<span class="muted">›</span>' : ''}${last ? `<b>${esc(nm)}</b>` : `<a href="#" data-crumb="${i}">${esc(nm)}</a>`}`;
  }).join(' ');
  const h = hold[n.id];
  const pending = net.mid.filter((m) => isIns && (!symIns[m.id] || symIns[m.id].st === 'load')).length;
  const symLoad = !isIns && symIns[n.id]?.st === 'load';
  const errs = [isIns && h?.st === 'err' ? `Portofolio lengkap gagal dimuat (${esc(h.msg)}). Yang tampil hanya emiten yang bertransaksi pada rentang ini.` : '', !isIns && symIns[n.id]?.st === 'err' ? `Insider emiten ini gagal dimuat (${esc(symIns[n.id].msg)}).` : ''].filter(Boolean);
  const load = (isIns && h?.st === 'load') ? 'Memuat portofolio lengkap insider…' : pending ? `Memuat pemegang lain di emiten… (${net.mid.length - pending}/${net.mid.length})` : symLoad ? 'Memuat insider emiten ini…' : '';
  const stat = isIns ? `${net.total.mid} emiten · ${net.total.right} insider terhubung` : `${net.total.mid} insider · ${net.total.right} emiten lain terhubung`;
  const empty = !net.mid.length ? `<p class="muted small">${load ? '' : 'Belum ada hubungan yang terbaca untuk ini pada rentang yang dipilih. Coba rentang 90 hari.'}</p>` : '';
  const more = net.hidden.mid || net.hidden.right
    ? `<div class="small muted ti-more">${net.hidden.mid ? `+${net.hidden.mid} ${isIns ? 'emiten' : 'insider'}` : ''}${net.hidden.mid && net.hidden.right ? ' · ' : ''}${net.hidden.right ? `+${net.hidden.right} ${isIns ? 'insider' : 'emiten'}` : ''} disembunyikan (yang paling kuat ditampilkan). <button type="button" class="chip" data-netall>Tampilkan semua</button></div>`
    : (S.netAll ? '<div class="small muted ti-more"><button type="button" class="chip" data-netall="0">Ringkas</button></div>' : '');
  const links = net.right.length ? `<div class="ti-linkbox"><div class="sectitle">${isIns ? 'Insider yang terhubung lewat emiten' : 'Emiten lain milik insider di sini'}</div><div class="ti-links">${net.right.map((r) => isIns
    ? `<div class="ti-link"><div class="ti-lk-who"><a href="#" data-net-ins="${esc(r.id)}" data-name="${esc(r.name)}"><b>${esc(r.name)}</b></a>${tags(r)}</div><div class="ti-lk-via">${r.via.map((v) => `<button type="button" class="chip sym" data-net-sym="${esc(v.mid)}" title="Pusatkan jaringan ke ${esc(v.mid)}">${esc(v.mid)} <b>${v.cp != null ? pct(v.cp, 1) : ''}</b></button>`).join('')}</div></div>`
    : `<div class="ti-link"><div class="ti-lk-who"><a href="#" data-net-sym="${esc(r.id)}"><b>${esc(r.id)}</b></a></div><div class="ti-lk-via">${r.via.map((v) => `<button type="button" class="chip" data-net-ins="${esc(v.mid)}" data-name="${esc(net.mid.find((m) => m.id === v.mid)?.name || '')}">${esc(clip(net.mid.find((m) => m.id === v.mid)?.name || v.mid, 24))} <b>${v.cp != null ? pct(v.cp, 1) : ''}</b></button>`).join('')}</div></div>`).join('')}</div></div>` : '';
  return `<div class="ti-nethead"><div class="ti-trail">${crumbs}</div><button type="button" class="ghost" data-netclose title="Tutup jaringan">✕</button></div>
    <div class="ti-nettl"><div><b>${esc(name)}</b>${isIns && a ? tags(a) : ''}</div><div class="small muted">${stat}</div>${isIns ? '' : `<button type="button" class="chip sym" data-sym="${esc(n.id)}">↗ Analisis ${esc(n.id)}</button>`}</div>
    ${load ? `<div class="small muted ti-load">${load}</div>` : ''}${errs.map((e) => `<div class="small neg">${e}</div>`).join('')}${empty}
    ${net.mid.length ? `<div class="net-wrap">${netSvg(net, name)}</div>${netTree(net)}
    <div class="net-leg small muted"><span><i class="lg pos"></i>net beli</span><span><i class="lg neg"></i>net jual</span><span><i class="lg neu"></i>tidak ada transaksi di ${S.days} hari</span><span>tebal garis = porsi kepemilikan</span><span class="pkdot">pengendali</span></div>` : ''}${more}${links}`;
}

function viewTop() {
  const agg = segAgg();
  const nOrg = S.data.agg.filter((a) => isCorp(a.name)).length, nInd = S.data.agg.length - nOrg;
  const segs = `<div class="ti-seg" role="tablist">${[['ind', 'Perorangan', nInd], ['org', 'Institusi', nOrg]].map(([k, l, c]) => `<button type="button" class="chip${S.seg === k ? ' active' : ''}" data-seg="${k}" role="tab">${l} <b>${c}</b></button>`).join('')}</div>`;
  const t = agg.reduce((x, a) => { x.b += a.buyV; x.s += a.sellV; return x; }, { b: 0, s: 0 });
  const nsym = new Set(S.data.rows.filter((r) => isCorp(r.name) === (S.seg === 'org')).map((r) => r.sym)).size;
  const kpi = `<div class="ti-kpi"><div><small>Nilai beli</small><b class="pos">${rp(t.b)}</b></div><div><small>Nilai jual</small><b class="neg">${rp(t.s)}</b></div><div><small>Net</small><b class="${t.b - t.s >= 0 ? 'pos' : 'neg'}">${rp(t.b - t.s)}</b></div><div><small>Insider · Emiten</small><b>${agg.length} · ${nsym}</b></div></div>`;
  const b = boardRows();
  const tabs = TABS.map(([k, l]) => chip('tab', k, l, !S.tq && S.tab === k)).join('');
  return `<div class="ti">${segs}${kpi}<div class="ti-main">
    <section class="ti-board"><div class="ti-boardhead"><div class="chips">${tabs}</div>
      <label class="qgsearch"><span aria-hidden="true">🔍</span><input id="insTQ" type="search" placeholder="Cari insider / emiten" title="Mencari di semua segmen" value="${esc(S.tq)}" autocomplete="off" /></label></div>
      ${b.rows.length ? `<div class="ti-list">${b.rows.join('')}</div>` : `<p class="muted small">${b.empty}</p>`}
      ${b.total > S.tshown ? `<button type="button" class="ghost wide-btn" data-tmore>Tampilkan ${Math.min(12, b.total - S.tshown)} lagi (${b.total - S.tshown} tersisa)</button>` : ''}
    </section>
    <aside class="ti-net" id="tiNet">${netPanel()}</aside></div></div>`;
}
function viewHype() {
  const list = hype(S.data.agg, { indiv: S.indiv }).slice(0, 15);
  const bar = `<div class="row between qgtools"><div class="chips">${chip('indiv', 1, 'Perorangan saja', S.indiv, 'Buang nama berbadan hukum / dana (heuristik nama)')}${chip('indiv', 0, 'Semua pemegang', !S.indiv)}</div><div class="small muted">Skor 0-100 · ≥ 70 = panas</div></div>`;
  const rows = list.map((h, i) => {
    const a = h.a, hot = h.score >= 70;
    return `<tr data-ins="${esc(a.id)}"><td class="l">${i + 1}</td><td class="l wrap"><b>${esc(a.name)}</b><div>${tags(a)}</div></td>
      <td><span class="pill ${hot ? 'neg' : h.score >= 45 ? 'warnc' : 'muted'}" style="margin:0">${hot ? '🔥 ' : ''}${h.score}</span></td>
      <td class="pos">${rp(a.net)}</td><td>${h.buySyms}</td><td>${a.rec}/${a.n}</td>
      <td class="l wrap">${symChips(a.list.filter((s) => s.buyV > 0).sort((x, y) => y.buyV - x.buyV), 5)}</td><td>${S.open === a.id ? '▾' : '▸'}</td></tr>${S.open === a.id ? detail(a).replace('colspan="9"', 'colspan="8"') : ''}`;
  });
  return bar + (rows.length ? `<div class="qgtbl"><table><thead><tr><th class="l">#</th><th class="l">Konglo / pemegang</th><th>Skor</th><th>Net beli</th><th>Emiten dibeli</th><th>7 hari / total trx</th><th class="l">Sedang dibeli</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '<p class="muted small">Belum ada kandidat pada rentang ini. Coba 90 hari atau "Semua pemegang".</p>');
}

export function mountInsider(root, onOpen) {
  root.innerHTML = SK;
  const w = root.firstElementChild;
  const $ = (s) => w.querySelector(s);
  $('#insHelp').innerHTML = HELP;
  const stat = (t) => { if (w.isConnected) $('#insStat').textContent = t; };
  const bar = (on, n) => { const b = $('#insBar'); b.hidden = !on; if (on) b.firstElementChild.style.width = `${n}%`; };

  const paint = () => {
    if (!w.isConnected) return;
    $('#insView').innerHTML = VIEWS.map(([k, t]) => chip('view', k, t, S.view === k)).join('');
    $('#insDays').innerHTML = DAYS.map(([d, t]) => chip('days', d, t, S.days === d)).join('');
    if (S.err) { $('#insBody').innerHTML = `<p class="neg small">${esc(S.err)}</p>`; return; }
    if (!S.data) { $('#insBody').innerHTML = loading ? '' : '<p class="muted small">Belum ada data.</p>'; return; }
    if (!loading) {
      const d = S.data;
      stat(`Diperbarui ${new Date(d.at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })} · ${d.rows.length} transaksi · ${d.agg.length} insider · ${new Set(d.rows.map((r) => r.sym)).size} emiten · ${S.days} hari terakhir.${d.partial ? ' Server Stockbit sempat lambat, jadi hanya sebagian data yang terambil. Tekan muat ulang untuk melengkapi.' : d.capped ? ' Dipotong di batas halaman, hasil lebih lama mungkin tidak lengkap.' : ''}`);
    }
    $('#insBody').innerHTML = S.view === 'scr' ? viewScr() : S.view === 'top' ? viewTop() : viewHype();
    const f = w.dataset.focus, q = f === '1' ? $('#insQ') : f === 'tq' ? $('#insTQ') : null;
    if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  };

  const ensure = async (force) => {
    const my = ++seq; ctl?.abort(); ctl = new AbortController();
    S.err = '';
    const c = !force && (await sget(KEY(S.days)));
    if (my !== seq) return;
    if (c && Date.now() - c.at < TTL) { c.agg = aggregate(c.rows); S.data = c; loading = false; return paint(); }
    S.data = null; loading = true; paint(); stat('Memuat transaksi insider…'); bar(true, 5);
    try {
      const r = await fetchFeed(S.days, (n, p) => { if (my === seq) { stat(`Memuat halaman ${p} · ${n} transaksi`); bar(true, Math.min(95, 5 + p * 4)); } }, ctl.signal);
      if (my !== seq || r.aborted) return;
      const rows = r.rows.map(norm).filter((x) => x.sym).slice(0, MAX_ROWS);
      const d = { at: r.partial ? Date.now() - TTL + 2 * 60e3 : Date.now(), days: S.days, rows, capped: !!r.capped || r.rows.length > MAX_ROWS, partial: !!r.partial };   // data sebagian dianggap basi dalam 2 menit supaya cepat dicoba lagi
      await chrome.storage.local.set({ [KEY(S.days)]: d }).catch(() => {});
      d.agg = aggregate(rows); S.data = d;
    } catch (e) { if (my === seq) S.err = errMsg(e); }
    finally { if (my === seq) { loading = false; bar(false); paint(); } }
  };

  const refreshNet = () => { if (!w.isConnected || S.view !== 'top') return; const el = $('#tiNet'); if (el) el.innerHTML = netPanel(); };
  const refresh = () => (S.view === 'top' ? refreshNet() : paint());

  const loadHold = (id) => {
    if (hold[id] && hold[id].st !== 'err') return hold[id].p || Promise.resolve();
    const h = hold[id] = { st: 'load' };
    h.p = (async () => {
      try {
        let rows = await holdGet(id);
        if (!rows) { rows = await fetchHold(id); await holdSet(id, rows).catch(() => {}); }
        h.st = 'ok'; h.rows = rows;
      } catch (e) { h.st = 'err'; h.msg = errMsg(e); }
      refresh();
    })();
    refresh();
    return h.p;
  };

  // Insider di satu emiten (12 bulan). Maks. 3 permintaan paralel supaya tidak membanjiri Stockbit.
  let active = 0; const waiters = [];
  const slot = async () => { if (active >= 3) await new Promise((r) => waiters.push(r)); active++; };
  const free = () => { active--; waiters.shift()?.(); };
  const loadSymIns = (code) => {
    const c = symIns[code]; if (c && c.st !== 'err') return c.p || Promise.resolve();
    const st = symIns[code] = { st: 'load' };
    st.p = (async () => {
      await slot();
      try {
        let list = await symGet(code);
        if (!list) {
          const r = await fetchFeed(365, null, null, { symbols: [code] });
          list = aggregate(r.rows.map(norm).filter((x) => x.sym === code)).map((a) => {
            const q = a.syms.get(code);
            return { id: a.id, name: a.name, b: a.b, f: a.f, cp: q?.cp ?? null, buyV: q?.buyV || 0, sellV: q?.sellV || 0 };
          });
          await symSet(code, list).catch(() => {});
        }
        st.st = 'ok'; st.list = list;
      } catch (e) { st.st = 'err'; st.msg = errMsg(e); } finally { free(); }
      refreshNet();
    })();
    return st.p;
  };

  // Muat data yang dibutuhkan jaringan: portofolio insider terpilih, lalu pemegang lain tiap emiten yang tampil.
  const prepare = async () => {
    const n = S.net; if (!n) return;
    if (n.kind === 'sym') { await loadSymIns(n.id); return; }
    await loadHold(n.id);
    if (S.net !== n) return;
    const ctx = netCtx(); if (!ctx) return;
    await Promise.all(buildNet(n, ctx, S.netAll).mid.map((m) => loadSymIns(m.id)));
  };

  const pick = (kind, id, name, fromGraph) => {
    const node = { kind, id, name: name || (kind === 'ins' ? netCtx()?.aggById.get(id)?.name : '') || '' };
    const last = S.trail[S.trail.length - 1];
    if (fromGraph && last) { if (!(last.kind === kind && last.id === id)) S.trail = [...S.trail, node].slice(-8); } else S.trail = [node];
    S.net = node; S.netAll = false;
    if (S.view !== 'top') { S.view = 'top'; S.open = null; }
    paint();
    if (matchMedia('(max-width:1100px)').matches) $('#tiNet')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    prepare();
  };

  const hover = (k) => {
    const svg = $('.net-svg'); if (!svg || (!k && !svg.classList.contains('hl'))) return;
    const es = [...svg.querySelectorAll('path[data-a]')], gs = [...svg.querySelectorAll('.net-node')];
    svg.querySelectorAll('.on').forEach((x) => x.classList.remove('on'));
    svg.classList.toggle('hl', !!k);
    if (!k) return;
    const on = new Set([k]);
    es.forEach((p) => { if (p.dataset.a === k || p.dataset.b === k) { on.add(p.dataset.a); on.add(p.dataset.b); } });
    es.forEach((p) => { if (p.dataset.a === 'c' && on.has(p.dataset.b)) on.add('c'); });
    es.forEach((p) => p.classList.toggle('on', on.has(p.dataset.a) && on.has(p.dataset.b)));
    gs.forEach((g) => g.classList.toggle('on', on.has(g.dataset.nk)));
  };

  const openIns = (id, alsoSwitch) => {
    if (alsoSwitch) { S.view = 'scr'; S.q = ''; S.sym = null; S.arah = ''; S.role = 0; S.minp = 0; S.sort = { k: 'vol', dir: -1 }; const i = filtered().findIndex((a) => a.id === id); S.shown = Math.max(50, i + 1); }
    S.open = S.open === id && !alsoSwitch ? null : id;
    if (S.open) loadHold(id);
    paint();
  };

  const lookupSym = async (code) => {
    const my = ++seq; ctl?.abort(); ctl = new AbortController(); loading = true;
    stat(`Mencari insider ${code} (12 bulan)…`); bar(true, 10);
    try {
      const r = await fetchFeed(365, (n, p) => { if (my === seq) { stat(`${code}: halaman ${p} · ${n} transaksi`); bar(true, Math.min(95, 10 + p * 15)); } }, ctl.signal, { symbols: [code] });
      if (my !== seq || r.aborted) return;
      const rows = r.rows.map(norm).filter((x) => x.sym === code);
      S.sym = { code, rows, agg: aggregate(rows) }; S.open = null; S.shown = 50;
      if (!rows.length) S.err = `Tidak ada transaksi insider ${code} dalam 12 bulan terakhir.`;
    } catch (e) { if (my === seq) S.err = errMsg(e); }
    finally { if (my === seq) { loading = false; bar(false); if (S.sym && S.data) stat(`${code}: ${S.sym.rows.length} transaksi, ${S.sym.agg.length} insider (12 bulan).`); paint(); } }
  };

  w.addEventListener('click', (e) => {
    const t = e.target;
    const sy = t.closest('[data-sym]'); if (sy) { e.stopPropagation(); return onOpen?.(sy.dataset.sym); }
    const ni = t.closest('[data-net-ins]'); if (ni) { e.preventDefault(); e.stopPropagation(); return pick('ins', ni.dataset.netIns, ni.dataset.name, !!ni.closest('#tiNet')); }
    const ns = t.closest('[data-net-sym]'); if (ns) { e.preventDefault(); return pick('sym', ns.dataset.netSym, '', !!ns.closest('#tiNet')); }
    const pi = t.closest('[data-pick-ins]'); if (pi) return pick('ins', pi.dataset.pickIns, pi.dataset.name, false);
    const ps = t.closest('[data-pick-sym]'); if (ps) return pick('sym', ps.dataset.pickSym, '', false);
    const cr = t.closest('[data-crumb]'); if (cr) { e.preventDefault(); const i = +cr.dataset.crumb; S.trail = S.trail.slice(0, i + 1); S.net = S.trail[i]; S.netAll = false; refreshNet(); return prepare(); }
    if (t.closest('[data-netclose]')) { S.net = null; S.trail = []; return paint(); }
    const na = t.closest('[data-netall]'); if (na) { S.netAll = na.dataset.netall !== '0'; refreshNet(); return prepare(); }
    if (t.closest('[data-tmore]')) { S.tshown += 12; return paint(); }
    if (t.closest('[data-symoff]')) { e.preventDefault(); S.sym = null; S.err = ''; S.q = ''; return paint(); }
    const b = t.closest('button.chip');
    if (b) {
      const d = b.dataset;
      if (d.seg) { S.seg = d.seg; S.tq = ''; S.tshown = 12; return paint(); }
      else if (d.tab) { S.tab = d.tab; S.tq = ''; S.tshown = 12; return paint(); }
      else if (d.view) { S.view = d.view; S.open = null; }
      else if (d.days) { if (+d.days === S.days) return; S.days = +d.days; S.open = null; S.sym = null; return ensure(false); }
      else if ('arah' in d) S.arah = d.arah;
      else if ('role' in d) S.role = +d.role;
      else if ('minp' in d) S.minp = +d.minp;
      else if ('indiv' in d) S.indiv = d.indiv === '1';
      S.shown = 50; return paint();
    }
    if (t.closest('[data-more]')) { S.shown += 50; return paint(); }
    const th = t.closest('th[data-s]');
    if (th) { const k = th.dataset.s; S.sort = S.sort.k === k ? { k, dir: -S.sort.dir } : { k, dir: k === 'name' ? -1 : -1 }; S.shown = 50; return paint(); }
    const tr = t.closest('tr[data-ins]'); if (tr) openIns(tr.dataset.ins, false);
  });
  w.addEventListener('input', (e) => {
    if (e.target.id === 'insQ') { S.q = e.target.value; S.shown = 50; w.dataset.focus = '1'; paint(); }
    else if (e.target.id === 'insTQ') { S.tq = e.target.value; S.tshown = 12; w.dataset.focus = 'tq'; paint(); }
  });
  w.addEventListener('error', (e) => { if (e.target.tagName === 'IMG' && e.target.closest('.ti-av')) e.target.remove(); }, true);
  w.addEventListener('mouseover', (e) => hover(e.target.closest?.('.net-node')?.dataset.nk || null));
  w.addEventListener('mouseout', (e) => { if (!e.relatedTarget?.closest?.('.net-node')) hover(null); });
  w.addEventListener('focusin', (e) => { const g = e.target.closest?.('.net-node'); if (g) hover(g.dataset.nk); });
  w.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-pick-ins],[data-pick-sym],.net-node[data-nk]')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); return; }
    if (e.target.id === 'insQ' && e.key === 'Enter') {
      const c = e.target.value.trim().toUpperCase();
      if (/^[A-Z0-9]{4}$/.test(c)) { w.dataset.focus = '0'; lookupSym(c); }
    }
  });
  w.addEventListener('focusout', (e) => {
    if (e.target.id === 'insQ' || e.target.id === 'insTQ') w.dataset.focus = '0';
    if (e.target.closest?.('.net-node')) hover(null);
  });

  paint();
  if (S.data && Date.now() - S.data.at < TTL && S.data.days === S.days) paint(); else ensure(false);
  return { reload: () => ensure(true) };
}
