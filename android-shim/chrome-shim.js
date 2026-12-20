// Emulasi minimal API ekstensi Chrome (chrome.*) untuk WebView Android.
// Dimuat paling awal di app.html oleh tools/sync_web.py, sebelum app.js.
// Jembatan native: window.StrackerNative (lihat Bridge.kt). Kalau tidak ada (mis. dites di browser),
// semua fungsi native dilewati dan fitur login mengembalikan {ok:false}.
(() => {
  'use strict';
  if (window.__strackerAndroid) return;
  window.__strackerAndroid = true;
  const N = window.StrackerNative || null;
  const ORIGIN = location.origin;
  const realFetch = window.fetch.bind(window);

  /* ---------- fetch: API Stockbit lewat proxy native (bebas CORS) ---------- */
  // Request ke exodus.api.stockbit.com ditulis ulang ke /__sb/... di origin aplikasi (same-origin),
  // lalu StockbitProxy.kt meneruskannya dengan header Origin/Referer + cookie sesi (pengganti rules.json).
  const API = /^https:\/\/exodus\.api\.stockbit\.com(\/[^#]*)?$/;
  window.fetch = function (input, init) {
    try {
      const isReq = typeof Request !== 'undefined' && input instanceof Request;
      const m = API.exec(isReq ? input.url : String(input));
      if (m) {
        const u = `${ORIGIN}/__sb${m[1] || '/'}`;
        input = isReq ? new Request(u, input) : u;
      }
    } catch { /* biarkan fetch asli yang menangani */ }
    return realFetch(input, init);
  };

  /* ---------- util ---------- */
  const clone = (v) => { try { return structuredClone(v); } catch { return v === undefined ? v : JSON.parse(JSON.stringify(v)); } };
  // Gaya ganda seperti chrome.*: promise kalau tanpa callback, callback kalau ada.
  const dual = (fn) => (...args) => {
    const cb = typeof args[args.length - 1] === 'function' ? args.pop() : null;
    const p = Promise.resolve().then(() => fn(...args));
    if (cb) { p.then((r) => cb(r), () => cb()); return undefined; }
    return p;
  };
  const jwtExp = (t) => { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp || 0; } catch { return 0; } };

  /* ---------- chrome.storage (IndexedDB + cache memori) ---------- */
  let db = null;
  const cache = new Map();
  const ready = new Promise((resolve) => {
    try {
      const r = indexedDB.open('stracker-chrome-storage', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onerror = () => resolve();
      r.onsuccess = () => {
        db = r.result;
        const req = db.transaction('kv').objectStore('kv').openCursor();
        req.onsuccess = (e) => { const c = e.target.result; if (c) { cache.set(c.key, c.value); c.continue(); } else resolve(); };
        req.onerror = () => resolve();
      };
    } catch { resolve(); }
  });
  const persist = (key, val, del) => {
    if (!db) return;
    try { const s = db.transaction('kv', 'readwrite').objectStore('kv'); if (del) s.delete(key); else s.put(val, key); } catch { /* abaikan */ }
  };

  const changeListeners = new Set();
  const emit = (changes, area) => {
    if (!Object.keys(changes).length) return;
    for (const f of [...changeListeners]) { try { f(changes, area); } catch (e) { console.error(e); } }
  };

  function makeArea(areaName, map, durable) {
    const pick = (keys) => {
      const out = {};
      if (keys == null) { for (const [k, v] of map) out[k] = clone(v); return out; }
      if (typeof keys === 'string') keys = [keys];
      if (Array.isArray(keys)) { for (const k of keys) if (map.has(k)) out[k] = clone(map.get(k)); return out; }
      for (const [k, d] of Object.entries(keys)) out[k] = map.has(k) ? clone(map.get(k)) : d;
      return out;
    };
    return {
      get: dual(async (keys) => { await ready; return pick(keys); }),
      set: dual(async (items) => {
        await ready;
        const changes = {};
        for (const [k, v] of Object.entries(items || {})) {
          const nv = clone(v);
          changes[k] = { oldValue: map.has(k) ? clone(map.get(k)) : undefined, newValue: clone(nv) };
          map.set(k, nv); if (durable) persist(k, nv, false);
        }
        emit(changes, areaName);
      }),
      remove: dual(async (keys) => {
        await ready;
        const changes = {};
        for (const k of [].concat(keys)) {
          if (!map.has(k)) continue;
          changes[k] = { oldValue: clone(map.get(k)) };
          map.delete(k); if (durable) persist(k, null, true);
        }
        emit(changes, areaName);
      }),
      clear: dual(async () => {
        await ready;
        const changes = {};
        for (const k of [...map.keys()]) { changes[k] = { oldValue: clone(map.get(k)) }; if (durable) persist(k, null, true); }
        map.clear(); emit(changes, areaName);
      }),
    };
  }

  /* ---------- pesan & login ---------- */
  const msgListeners = new Set();
  const pending = new Map();
  let seq = 0;
  const tokenOk = (t) => !!t?.token && (!t.exp || t.exp > Date.now() / 1000);

  async function applyToken(t) {
    if (!t?.token) return false;
    await ready;
    const st = chrome.storage.local;
    const { stockbitRejected } = await st.get('stockbitRejected');
    if (t.token === stockbitRejected) return false;
    await st.set({ stockbitToken: { token: t.token, exp: t.exp || jwtExp(t.token), capturedAt: Date.now() } });
    return true;
  }
  function broadcast(m) { for (const f of [...msgListeners]) { try { f(m, {}, () => {}); } catch (e) { console.error(e); } } }

  // Dipanggil native (MainActivity) setelah LoginActivity selesai.
  window.__sn = {
    async onLogin(json) {
      let r = {}; try { r = JSON.parse(json); } catch { /* abaikan */ }
      if (r.token) await applyToken({ token: r.token, exp: r.exp });
      if (r.done) broadcast({ type: 'login:done' });
    },
    resolve(id, json) {
      const f = pending.get(id); if (!f) return;
      pending.delete(id); let r = null; try { r = JSON.parse(json); } catch { /* abaikan */ }
      f(r);
    },
  };

  async function handle(msg) {
    if (msg?.type === 'login:open') {
      if (!N) return { ok: false, error: 'Bukan di aplikasi Android.' };
      N.openLogin(); return { ok: true };
    }
    if (msg?.type === 'session:clear') {   // Sign out: cookie sesi dihapus native (butuh APK >= 2.28.0)
      try { N?.clearSession?.(); } catch { /* abaikan */ }
      return { ok: true };
    }
    if (msg?.type === 'login:renew') {
      if (!N) return { ok: false, error: 'Bukan di aplikasi Android.' };
      await ready;
      const before = (await chrome.storage.local.get('stockbitToken')).stockbitToken?.token || '';
      const id = `r${++seq}`;
      const res = await new Promise((resolve) => {
        const t = setTimeout(() => { pending.delete(id); resolve(null); }, 40000);
        pending.set(id, (r) => { clearTimeout(t); resolve(r); });
        N.renew(id, before);
      });
      if (res?.token) await applyToken(res);
      const now = (await chrome.storage.local.get('stockbitToken')).stockbitToken;
      const changed = !!res?.token && res.token !== before;
      return { ok: changed || tokenOk(now) || !!res?.cookie, changed };
    }
    return { ok: false };
  }

  /* ---------- objek chrome ---------- */
  const chromeObj = window.chrome || (window.chrome = {});
  chromeObj.storage = {
    local: makeArea('local', cache, true),
    session: makeArea('session', new Map(), false),
    onChanged: {
      addListener: (f) => changeListeners.add(f),
      removeListener: (f) => changeListeners.delete(f),
      hasListener: (f) => changeListeners.has(f),
    },
  };
  chromeObj.runtime = {
    id: 'id.stracker.app',
    lastError: undefined,
    getURL: (p) => `${ORIGIN}/${String(p).replace(/^\//, '')}`,
    getManifest: () => ({ name: 'Stracker', version: window.__strackerVersion || '' }),
    onMessage: {
      addListener: (f) => msgListeners.add(f),
      removeListener: (f) => msgListeners.delete(f),
      hasListener: (f) => msgListeners.has(f),
    },
    sendMessage(msg, cb) {
      const p = handle(msg);
      if (typeof cb !== 'function') return p;
      p.then((r) => cb(r), (e) => {
        chromeObj.runtime.lastError = { message: String(e?.message || e) };
        try { cb(); } finally { chromeObj.runtime.lastError = undefined; }
      });
      return undefined;
    },
  };
  chromeObj.cookies = {
    getAll: dual((details) => {
      if (!N) return [];
      try { return JSON.parse(N.getCookies(JSON.stringify(details || {}))); } catch { return []; }
    }),
    set: dual((det) => {
      if (!N) return null;
      try { return N.setCookie(JSON.stringify(det || {})) ? det : null; } catch { return null; }
    }),
  };
  chromeObj.notifications = {
    create: dual((id, opts) => {
      try { N?.postNotification(String(id || ''), String(opts?.title || ''), String(opts?.message || '')); } catch { /* abaikan */ }
      return id;
    }),
    clear: dual(() => true),
  };
  chromeObj.action = { setBadgeText: dual(() => {}), setBadgeBackgroundColor: dual(() => {}) };
  chromeObj.alarms = {
    create() {}, clear: dual(() => true), get: dual(() => undefined),
    onAlarm: { addListener() {} },
  };
  chromeObj.tabs = {
    create: dual(({ url } = {}) => { if (url) openExternal(url); return {}; }),
    query: dual(() => []),
  };
  chromeObj.windows = { create: dual(() => ({})), update: dual(() => ({})), remove: dual(() => {}) };

  function openExternal(url) {
    try { if (N) { N.openExternal(String(url)); return; } } catch { /* jatuh ke window.open */ }
    window.open(url, '_blank', 'noopener');
  }

  /* ---------- unduhan: <a download href="blob:..."> disimpan lewat native ke folder Download ---------- */
  const blobToB64 = (blob) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
  async function saveBlobUrl(url, name) {
    try {
      const blob = await (await realFetch(url)).blob();
      N.saveFile(name || 'stracker.bin', blob.type || 'application/octet-stream', await blobToB64(blob));
    } catch (e) { console.error('simpan file gagal', e); }
  }
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (N && this.hasAttribute('download') && /^blob:/.test(this.href)) { saveBlobUrl(this.href, this.download); return; }
    return origClick.call(this);
  };
})();
