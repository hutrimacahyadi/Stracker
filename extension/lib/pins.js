// Pantauan cepat: saham yang dipin di tab Hot di-refresh tiap 5 detik (selama panel terbuka di tab Hot).
import { getFraksi } from './calc.js';
import { isValidSymbol } from './store.js';

export const PIN_MAX = 3;

export async function getPins() {
  const { hotPins } = await chrome.storage.local.get('hotPins');
  return Array.isArray(hotPins) ? hotPins.slice(0, PIN_MAX) : [];
}
export async function addPin(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!isValidSymbol(sym)) throw new Error('Kode emiten tidak valid (4–6 karakter huruf/angka).');
  const list = await getPins();
  if (list.includes(sym)) return list;
  if (list.length >= PIN_MAX) throw new Error(`Maksimal ${PIN_MAX} saham di pantauan cepat (supaya tidak kena batas request Stockbit). Lepas satu dulu.`);
  const next = [...list, sym];
  await chrome.storage.local.set({ hotPins: next });
  return next;
}
export async function removePin(symbol) {
  const next = (await getPins()).filter((s) => s !== String(symbol).toUpperCase());
  await chrome.storage.local.set({ hotPins: next });
  return next;
}

// Murni. hist = sampel {t, price, bidAsk} (lama -> baru); vol = hasil detectVolume (boleh null).
// 'fade'    = harga turun >= cfg.fadeTk tick dari puncak 3 menit DAN (bid melemah ATAU volume jual melonjak) -> pertimbangkan keluar
// 'waspada' = salah satu dari tiga tanda (turun dari puncak, bid melemah, volume jual) muncul
// 'kuat'    = tidak ada tanda dan tekanan bid >= 1,5x ; selain itu 'netral'
export function fadeCheck(hist, vol, cfg) {
  const now = hist.at(-1);
  if (!now || hist.length < 4) return { state: 'wait', reasons: [] };
  const win = hist.filter((h) => now.t - h.t <= 3 * 60 * 1000);
  const peak = Math.max(...win.map((h) => h.price));
  const dropTk = Math.round((peak - now.price) / getFraksi(Math.max(now.price, 1)));
  const baMax = Math.max(0, ...win.map((h) => h.bidAsk ?? 0));
  const bidWeak = now.bidAsk != null && baMax >= 1.5 && now.bidAsk < baMax * 0.6;
  const sellVol = !!vol && vol.x >= 2 && vol.share < 0.45 && vol.chg < 0;
  const drop = dropTk >= (cfg.fadeTk ?? 2);
  const reasons = [];
  if (drop) reasons.push(`turun ${dropTk} tick dari puncak`);
  if (bidWeak) reasons.push(`bid melemah (${baMax.toFixed(1)}× → ${now.bidAsk.toFixed(1)}×)`);
  if (sellVol) reasons.push(`volume jual ${vol.x.toFixed(1)}×`);
  let state = 'netral';
  if (drop && (bidWeak || sellVol)) state = 'fade';
  else if (drop || bidWeak || sellVol) state = 'waspada';
  else if (now.bidAsk != null && now.bidAsk >= 1.5) state = 'kuat';
  return { state, reasons, dropTk, peak };
}
