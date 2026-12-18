// Content script di stockbit.com: baca access token dari localStorage halaman
// (Stockbit menyimpannya di key "at") lalu simpan ke chrome.storage.local.
const JWT_RE = /eyJ[\w-]+\.[\w-]+\.[\w-]+/;

function parseJwt(token) {
  try {
    const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b64));
  } catch { return null; }
}

// Stockbit menyimpan token sebagai base64 dari JWT (mis. "ZXlK..." = "eyJ..."),
// jadi coba nilai mentah dulu, lalu hasil decode base64-nya.
function b64decode(v) {
  try { return atob(v.trim().replace(/-/g, '+').replace(/_/g, '/')); } catch { return null; }
}

function findJwt(key) {
  try {
    const v = localStorage.getItem(key);
    if (!v) return null;
    let m = v.match(JWT_RE);
    if (m) return m[0];
    const dec = b64decode(v);
    m = dec && dec.match(JWT_RE);
    return m ? m[0] : null;
  } catch { return null; }
}

function candidate() {
  const now = Math.floor(Date.now() / 1000);
  // Utama: key "at". Cadangan: key lain yang berisi JWT (kecuali refresh/eipo).
  const keys = ['at', ...Object.keys(localStorage).filter((k) =>
    k !== 'at' && !/refresh|eipo|^ar$|^are$/i.test(k))];
  for (const k of keys) {
    const t = findJwt(k);
    if (!t) continue;
    const d = parseJwt(t);
    if (!d) continue;
    if (d.exp && d.exp <= now) continue; // sudah kedaluwarsa
    return { token: t, exp: d.exp || 0 };
  }
  return null;
}

async function sync() {
  if (!chrome.runtime?.id) { clearInterval(syncTimer); return; }   // ekstensi baru di-reload: hentikan skrip lama
  try {
    const c = candidate();
    if (!c) return;
    const { stockbitToken, stockbitRejected } = await chrome.storage.local.get(['stockbitToken', 'stockbitRejected']);
    if (c.token === stockbitRejected) return;          // token ini baru ditolak API (401)
    if (stockbitToken?.token === c.token) return;      // sudah tersimpan
    await chrome.storage.local.set({
      stockbitToken: { token: c.token, exp: c.exp, capturedAt: Date.now() },
    });
  } catch { /* extension di-reload; abaikan */ }
}

const syncTimer = setInterval(sync, 20000);
sync();
window.addEventListener('storage', sync);
window.addEventListener('focus', sync);
