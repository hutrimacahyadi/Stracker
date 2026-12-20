// Daftar awal (hanya kode saham; semua angkanya diambil langsung dari Stockbit). Bisa dimatikan di tab Dividen.
export const DIV_UNIVERSE = [
  'BMRI', 'UNVR', 'BBRI', 'TLKM', 'BBNI', 'ADRO', 'PGAS', 'ASII', 'HMSP', 'ACES', 'TAPG',
  'ANTM', 'SCMA', 'AKRA', 'ITMG', 'BBCA', 'UNTR', 'ERAA', 'INDF', 'PTBA', 'AADI', 'MYOR',
];

// Gabungkan sumber daftar: daftar awal, watchlist lokal, dan watchlist Stockbit. Unik, huruf besar, kode valid saja.
export function mergeSymbols({ base = [], local = [], group = [] } = {}) {
  const out = [], seen = new Set();
  for (const s of [...base, ...local, ...group]) {
    const c = String(s || '').trim().toUpperCase();
    if (/^[A-Z0-9]{4,6}$/.test(c) && !seen.has(c)) { seen.add(c); out.push(c); }
  }
  return out;
}

// Ubah teks angka dari API ("5.23", "5,23 %", "1,234.5") jadi number; "-" / kosong -> null.
export function toNum(v) {
  if (v === null || v === undefined) return null;
  let s = String(v).trim().replace(/[%\sRp]/g, '');
  if (!s || s === '-' || s === '--') return null;
  if (/^-?\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');   // koma desimal gaya Indonesia
  else s = s.replace(/,/g, '');                             // koma pemisah ribuan
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// Cari yield, payout ratio, dan DPS di seluruh kelompok Key Stats (nama field tidak diasumsikan satu tempat).
export function extractDividend(json) {
  const cats = json?.data?.closure_fin_items_results || [];
  const items = cats.flatMap((c) => (c.fin_name_results || []).map((r) => r.fitem).filter(Boolean));
  const name = (i) => String(i.name || '');
  const yItem = items.find((i) => /dividend\s*yield|yield\s*dividen|dividen\s*yield/i.test(name(i)));
  const pItem = items.find((i) => /payout/i.test(name(i)));
  const dItem = items.find((i) => !/yield|payout/i.test(name(i)) && /(dividend|dividen).*(per\s*share|saham)|\bdps\b/i.test(name(i)));
  return {
    yield: yItem ? toNum(yItem.value) : null,
    payout: pItem ? toNum(pItem.value) : null,
    dps: dItem ? toNum(dItem.value) : null,
    names: items.map(name).filter((n) => /divid|payout/i.test(n)),
  };
}

// Yield untuk urut/filter (hanya data Stockbit; null kalau tidak ada).
export const effYield = (row) => (row.live?.yield ?? null);
