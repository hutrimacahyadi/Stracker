// Riwayat pencarian Analisis (kode saham terakhir yang dianalisa), disimpan lokal.
const KEY = 'searchHist', MAX = 12;

export async function getSearchHist() {
  const { [KEY]: h } = await chrome.storage.local.get(KEY);
  return Array.isArray(h) ? h : [];
}
export async function pushSearchHist(sym) {
  const h = (await getSearchHist()).filter((x) => x.sym !== sym);
  h.unshift({ sym, at: Date.now() });
  await chrome.storage.local.set({ [KEY]: h.slice(0, MAX) });
}
export async function removeSearchHist(sym) {
  await chrome.storage.local.set({ [KEY]: (await getSearchHist()).filter((x) => x.sym !== sym) });
}
export const clearSearchHist = () => chrome.storage.local.set({ [KEY]: [] });
