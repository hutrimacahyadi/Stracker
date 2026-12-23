// Identitas emiten (nama perusahaan + logo) untuk tampilan. Nama dibaca dari /emitten/{KODE}/info dan disimpan
// permanen di chrome.storage.local (emitenMeta): nama perusahaan hampir tidak pernah berubah.
import { fetchEmitenInfo, TokenError } from './stockbit.js';

// Pola URL logo di CDN Stockbit (terkonfirmasi dari alamat contoh TEBE.png).
export const logoUrl = (sym) => `https://assets.stockbit.com/logos/companies/${sym}.png`;

const STR = (x) => (typeof x === 'string' ? x.trim() : '');
const NAME_KEYS = ['name', 'company_name', 'companyName', 'fullname', 'full_name', 'long_name', 'emitten_name'];
// Nama perusahaan dari objek info: field bernama umum dulu (juga satu tingkat ke dalam), lalu string yang berpola "PT ... Tbk".
export function pickName(d) {
  if (!d || typeof d !== 'object') return '';
  const bags = [d, ...Object.values(d).filter((v) => v && typeof v === 'object' && !Array.isArray(v))];
  for (const bag of bags) for (const k of NAME_KEYS) { const v = STR(bag[k]); if (v && v.length <= 90) return v; }
  for (const bag of bags) for (const [k, v] of Object.entries(bag)) { const t = STR(v); if (/name|nama/i.test(k) && /\b(tbk|pt)\b/i.test(t) && t.length <= 90) return t; }
  return '';
}
// URL logo dari respons info bila ada (https saja).
export function pickLogo(d) {
  if (!d || typeof d !== 'object') return '';
  return [d.icon_url, d.logo_url, d.logo, d.icon, d.image_url].map(STR).find((x) => /^https:\/\//.test(x)) || '';
}

const mem = new Map();
export async function getEmitenMeta(sym) {
  if (mem.has(sym)) return mem.get(sym);
  const { emitenMeta = {} } = await chrome.storage.local.get('emitenMeta');
  if (emitenMeta[sym]?.name) { mem.set(sym, emitenMeta[sym]); return emitenMeta[sym]; }
  let meta = { name: '', logo: '' };
  try {
    const d = (await fetchEmitenInfo(sym))?.data || {};
    meta = { name: pickName(d), logo: pickLogo(d) };
  } catch (e) { if (e instanceof TokenError) throw e; return meta; }   // gagal sementara: jangan simpan, coba lagi nanti
  if (meta.name) {
    mem.set(sym, meta);
    const { emitenMeta: cur = {} } = await chrome.storage.local.get('emitenMeta');
    await chrome.storage.local.set({ emitenMeta: { ...cur, [sym]: meta } });
  }
  return meta;
}
