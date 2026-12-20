// Service worker: (1) buka Stracker fullscreen (tab) saat ikon diklik, (2) tangkap Bearer token Stockbit,
// (3) jalankan pemantau lonjakan harga lewat alarm (jalan walau halaman Stracker ditutup).
import { scanOnce, updateBadge } from './lib/hot.js';
import { getHotCfg } from './lib/store.js';

const ALARM = 'hot-scan';

const APP_URL = chrome.runtime.getURL('app.html');

// Klik ikon: fokuskan tab Stracker yang sudah ada, kalau belum ada buka tab baru.
chrome.action.onClicked.addListener(async () => {
  const [tab] = await chrome.tabs.query({ url: APP_URL });
  if (tab) {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: APP_URL });
  }
});

chrome.runtime.onInstalled.addListener(() => { syncAlarm(); });
chrome.runtime.onStartup.addListener(() => {
  syncAlarm();
  updateBadge().catch(() => {});
});

// Alarm hidup hanya kalau pemantauan diaktifkan.
async function syncAlarm() {
  const cfg = await getHotCfg();
  if (cfg.enabled) {
    if (!(await chrome.alarms.get(ALARM))) chrome.alarms.create(ALARM, { delayInMinutes: 0.1, periodInMinutes: 0.5 });
  } else {
    chrome.alarms.clear(ALARM);
  }
}
syncAlarm();

chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) scanOnce().catch(console.error); });

function parseJwt(token) {
  try {
    const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b64));
  } catch { return null; }
}

// Cache token terakhir yang sudah disimpan, supaya tidak menulis storage di setiap request.
let lastToken = null;
// Token yang pernah ditolak API (401). Jangan disimpan ulang, tapi token baru tetap diterima.
let rejectedToken = null;

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.hotCfg) syncAlarm();
  if (changes.stockbitToken && !changes.stockbitToken.newValue) {
    rejectedToken = lastToken; // token ini baru saja dihapus karena 401
    lastToken = null;
  }
  if (changes.stockbitToken?.newValue && tokenOk(changes.stockbitToken.newValue)) checkLoginByStorage();
});

chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    // Abaikan request dari extension sendiri (fetch dari service worker/halaman Stracker
    // punya initiator chrome-extension://). Request dari halaman Stockbit tetap diterima,
    // termasuk yang tabId-nya -1 (mis. dikirim lewat service worker milik Stockbit).
    if (details.initiator?.startsWith('chrome-extension://')) return;

    const h = details.requestHeaders?.find((x) => x.name.toLowerCase() === 'authorization');
    const m = h?.value?.match(/^Bearer\s+(\S+)$/i);
    if (!m) return;
    const token = m[1];
    const decoded = parseJwt(token);
    if (!decoded) return; // bukan JWT
    // Popup login: token yang sama dengan yang sudah tersimpan tidak memicu penulisan storage,
    // jadi tab login dikenali langsung dari request-nya.
    if (token !== rejectedToken) maybeFinishLogin(details.tabId, decoded.exp);
    if (token === lastToken || token === rejectedToken) return;
    lastToken = token;
    chrome.storage.local.set({
      stockbitToken: { token, exp: decoded.exp || 0, capturedAt: Date.now() },
    });
  },
  { urls: ['https://*.stockbit.com/*'] },
  ['requestHeaders', 'extraHeaders']
);

/* ---------- Login ala Omnidex: popup sign-in + perbarui sesi di latar belakang ---------- */
const LOGIN_URL = 'https://stockbit.com/login';
const tokenOk = (t) => !!t?.token && (!t.exp || t.exp > Date.now() / 1000);
// Service worker MV3 bisa tidur selama user login, jadi penanda popup disimpan di storage.session.
const getWatch = async () => (await chrome.storage.session.get('loginWatch')).loginWatch || null;

async function finishLogin() {
  const w = await getWatch(); if (!w) return;
  await chrome.storage.session.remove('loginWatch');
  try { await chrome.windows.remove(w.winId); } catch { /* sudah ditutup user */ }
  chrome.runtime.sendMessage({ type: 'login:done' }).catch(() => {});
}
// Popup dianggap selesai hanya kalau tab popup itu sendiri sudah berada di stockbit.com di luar halaman login
// (bukan di accounts.google.com atau langkah OTP), supaya login yang masih berjalan tidak ikut tertutup
// hanya karena token masuk dari tab Stockbit lain.
const LOGIN_PATH = /^https:\/\/(?:[^/]+\.)?stockbit\.com\/(?:login|signin|sign-in|register|signup|sign-up|forgot|otp|verify)/i;
async function loginTabDone(tabId) {
  try {
    const t = await chrome.tabs.get(tabId), u = t.url || '';
    return /^https:\/\/(?:[^/]+\.)?stockbit\.com(?:[/?#]|$)/i.test(u) && !LOGIN_PATH.test(u);
  } catch { return false; }
}
async function maybeFinishLogin(tabId, exp) {
  const w = await getWatch();
  if (w && w.tabId === tabId && (!exp || exp > Date.now() / 1000) && await loginTabDone(tabId)) finishLogin();
}
async function checkLoginByStorage() {
  const w = await getWatch();
  if (w && await loginTabDone(w.tabId)) finishLogin();
}
chrome.windows.onRemoved.addListener(async (id) => { const w = await getWatch(); if (w?.winId === id) await chrome.storage.session.remove('loginWatch'); });

async function openLogin(mode) {
  if (mode === 'tab') { await chrome.tabs.create({ url: LOGIN_URL }); return { ok: true }; }
  const w0 = await getWatch();
  if (w0) { try { await chrome.windows.update(w0.winId, { focused: true }); return { ok: true }; } catch { /* jendela sudah hilang, buka baru */ } }
  const win = await chrome.windows.create({ url: LOGIN_URL, type: 'popup', width: 480, height: 760, focused: true });
  await chrome.storage.session.set({ loginWatch: { winId: win.id, tabId: win.tabs?.[0]?.id } });
  return { ok: true };
}

// Buka stockbit.com di tab latar belakang supaya halaman Stockbit memperbarui token, lalu tutup lagi.
async function renewSession(timeoutMs = 25000) {
  const get = async () => (await chrome.storage.local.get('stockbitToken')).stockbitToken;
  const before = (await get())?.token;
  const tab = await chrome.tabs.create({ url: 'https://stockbit.com/', active: false });
  const changed = await new Promise((resolve) => {
    const fn = (c, area) => {
      const n = c.stockbitToken?.newValue;
      if (area === 'local' && n?.token && n.token !== before && tokenOk(n)) { done(true); }
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    function done(v) { clearTimeout(timer); chrome.storage.onChanged.removeListener(fn); resolve(v); }
    chrome.storage.onChanged.addListener(fn);
  });
  try { await chrome.tabs.remove(tab.id); } catch { /* sudah ditutup */ }
  return { ok: changed || tokenOk(await get()), changed };
}

// Sign out: hapus semua cookie sesi Stockbit (termasuk sb_social_access_token yang HttpOnly).
async function clearSession() {
  const all = await chrome.cookies.getAll({ domain: 'stockbit.com' });
  let removed = 0;
  for (const c of all) {
    const host = String(c.domain).replace(/^\./, '');
    if (!/(^|\.)stockbit\.com$/.test(host)) continue;
    try { await chrome.cookies.remove({ url: `https://${host}${c.path || '/'}`, name: c.name, storeId: c.storeId }); removed++; } catch { /* lewati */ }
  }
  return { ok: true, removed };
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === 'login:open') openLogin(msg.mode).then(reply, (e) => reply({ ok: false, error: String(e?.message || e) }));
  else if (msg?.type === 'session:clear') clearSession().then(reply, (e) => reply({ ok: false, error: String(e?.message || e) }));
  else if (msg?.type === 'login:renew') renewSession().then(reply, (e) => reply({ ok: false, error: String(e?.message || e) }));
  else return false;
  return true;   // balasan async
});
