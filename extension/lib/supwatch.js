// Pantauan support: saham yang sudah masuk area support otomatis ditambahkan, dipantau tiap scan, dan dikeluarkan kalau support jebol.
// Bagian murni (addCandidates, stepWatch) dipisah dari penyimpanan (chrome.storage.local.supWatch) supaya gampang dites.

export const WATCH_MAX = 30;
const EXPIRE_MS = 14 * 86400e3;       // keluar sendiri kalau sudah 14 hari di daftar (supaya daftar tidak menumpuk)
const BREAK_CONFIRM = 2;              // jebol dianggap sah kalau harga di bawah batas pada 2 scan berturut-turut (buang sumbu sesaat)

export async function loadWatch() { return (await chrome.storage.local.get('supWatch')).supWatch || []; }
export async function saveWatch(list) { await chrome.storage.local.set({ supWatch: list }); }
export async function removeWatch(symbol) { await saveWatch((await loadWatch()).filter((w) => w.symbol !== symbol)); }

// rows = hasil classifySupport (status 'near' atau 'bounce'). Mengubah list; mengembalikan simbol yang baru ditambahkan.
export function addCandidates(list, rows, now = Date.now()) {
  const added = [];
  for (const r of rows) {
    if (list.length >= WATCH_MAX) break;
    if (list.some((w) => w.symbol === r.symbol)) continue;
    list.push({ symbol: r.symbol, support: r.support, touches: r.touches, addedAt: now, addPrice: r.price, addStatus: r.status,
      bias: r.bias ?? null, last: r.price, lastAt: now, below: 0 });
    added.push(r.symbol);
  }
  return added;
}

// prices: Map simbol -> harga terkini. Mengubah list (hapus yang jebol / kedaluwarsa); mengembalikan { broken, expired } berisi entri yang dikeluarkan.
export function stepWatch(list, prices, cfg, now = Date.now()) {
  const broken = [], expired = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const w = list[i], p = prices.get(w.symbol);
    if (p > 0) {
      w.last = p; w.lastAt = now;
      w.below = p <= w.support * (1 - cfg.supBreakPct / 100) ? (w.below || 0) + 1 : 0;
      if (w.below >= BREAK_CONFIRM) { broken.push({ ...w, last: p }); list.splice(i, 1); continue; }
    }
    if (now - w.addedAt > EXPIRE_MS) { expired.push(w); list.splice(i, 1); }
  }
  return { broken, expired };
}
