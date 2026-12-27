// Cache candle harian di IndexedDB. Kegagalan cache tidak boleh menggagalkan analisa.
const MAX = 200;
let dbp;
const db = () => dbp ||= new Promise((res, rej) => {
  const r = indexedDB.open('stracker-cache', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('candles');
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const done = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const store = async (mode) => (await db()).transaction('candles', mode).objectStore('candles');

export async function loadCandles(sym) {
  try { return (await done((await store('readonly')).get(sym))) || null; } catch { return null; }
}
export async function saveCandles(sym, hit) {
  try {
    await done((await store('readwrite')).put(hit, sym));
    const keys = await done((await store('readonly')).getAllKeys());
    if (keys.length <= MAX) return;
    const all = await done((await store('readonly')).getAll());
    const old = keys.map((k, i) => [k, all[i].at]).sort((a, b) => a[1] - b[1]).slice(0, keys.length - MAX);
    const s = await store('readwrite'); old.forEach(([k]) => s.delete(k));
  } catch { /* penyimpanan penuh atau tidak tersedia */ }
}
// Gabungkan data baru ke data lama. null = data lama tidak cocok (mis. stock split), ambil ulang penuh.
export function mergeCandles(old, fresh) {
  const prev = new Map(old.map((c) => [c.time, c]));
  const lastOld = old.at(-1).time;
  const overlap = fresh.filter((c) => c.time < lastOld && prev.has(c.time));
  if (!overlap.length || overlap.some((c) => c.close !== prev.get(c.time).close)) return null;
  fresh.forEach((c) => prev.set(c.time, c));
  return [...prev.values()].sort((a, b) => (a.time < b.time ? -1 : 1));
}
export { loadCandles as loadData, saveCandles as saveData };
export const savedLabel = (at) => `Data tersimpan ${new Date(at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
