// Login Stockbit ala Omnidex, disesuaikan untuk ekstensi Chrome:
//   - Popup sign-in : jendela login Stockbit yang menutup sendiri begitu token tertangkap (background.js).
//   - Login lewat tab: cadangan kalau popup tidak cocok (mis. diblokir). Login Google jalan normal di Chrome,
//     jadi tidak perlu trik user-agent seperti di WebView Android.
//   - Sesi bertahan : "Perbarui sesi" membuka stockbit.com di tab latar belakang supaya token baru tertangkap;
//     opsional otomatis saat token kedaluwarsa.
//   - Cadangan sesi : simpan token + cookie Stockbit ke file terenkripsi (AES-256-GCM, kunci dari passphrase
//     lewat PBKDF2-SHA256), lalu pulihkan di browser/komputer lain.
// Bagian kripto (encryptSession, decryptSession) murni dan tidak menyentuh DOM atau chrome.*.
import { getTokenInfo, parseJwt } from './stockbit.js';

const ITER = 310000, MAGIC = 'stracker-session', AAD = new TextEncoder().encode('stracker-session-v1');
const enc = new TextEncoder(), dec = new TextDecoder();

/* ---------- kripto ---------- */
const b64 = (buf) => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function deriveKey(pass, salt, iter) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encryptSession(obj, pass) {
  if (!pass || pass.length < 8) throw new Error('Passphrase minimal 8 karakter.');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, ITER);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, key, enc.encode(JSON.stringify(obj)));
  return { app: MAGIC, v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(data) };
}
export async function decryptSession(file, pass) {
  if (!file || file.app !== MAGIC || file.v !== 1 || !file.salt || !file.iv || !file.data) throw new Error('Bukan file sesi Stracker.');
  const iter = Number(file.iter);
  if (!Number.isInteger(iter) || iter < 100000 || iter > 2000000) throw new Error('File sesi tidak valid.');
  try {
    const key = await deriveKey(pass, unb64(file.salt), iter);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv), additionalData: AAD }, key, unb64(file.data));
    return JSON.parse(dec.decode(plain));
  } catch { throw new Error('Passphrase salah atau file rusak.'); }
}

/* ---------- ambil / pasang sesi ---------- */
const isSb = (d) => /(^|\.)stockbit\.com$/.test(String(d || '').replace(/^\./, ''));

export async function collectSession() {
  const { stockbitToken } = await chrome.storage.local.get('stockbitToken');
  const all = await chrome.cookies.getAll({ domain: 'stockbit.com' });
  const cookies = all.filter((c) => isSb(c.domain)).map((c) => ({
    name: c.name, value: c.value, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly,
    sameSite: c.sameSite, hostOnly: c.hostOnly, expirationDate: c.expirationDate,
  }));
  if (!stockbitToken?.token && !cookies.length) throw new Error('Belum ada sesi untuk disimpan. Login dulu.');
  return { at: Date.now(), token: stockbitToken?.token ? { token: stockbitToken.token } : null, cookies };
}

export async function applySession(s) {
  let tokenSet = false;
  if (s?.token?.token) {
    const d = parseJwt(s.token.token);
    if (!d) throw new Error('Token di file tidak valid.');
    await chrome.storage.local.set({ stockbitToken: { token: s.token.token, exp: d.exp || 0, capturedAt: Date.now() } });
    tokenSet = true;
  }
  await chrome.storage.local.remove('stockbitRejected');
  let ok = 0, skipped = 0;
  const now = Date.now() / 1000;
  for (const c of Array.isArray(s?.cookies) ? s.cookies : []) {
    if (!isSb(c.domain) || !c.name || (c.expirationDate && c.expirationDate < now)) { skipped++; continue; }
    try {
      const host = String(c.domain).replace(/^\./, ''), path = c.path || '/';
      const det = { url: `https://${host}${path}`, name: c.name, value: c.value, path, secure: !!c.secure, httpOnly: !!c.httpOnly };
      if (!c.hostOnly) det.domain = c.domain;
      if (c.sameSite && c.sameSite !== 'unspecified') det.sameSite = c.sameSite;
      if (c.expirationDate) det.expirationDate = c.expirationDate;
      (await chrome.cookies.set(det)) ? ok++ : skipped++;
    } catch { skipped++; }
  }
  return { tokenSet, cookies: ok, skipped };
}

/* ---------- UI ---------- */
const fmtLeft = (exp) => { const m = Math.max(0, Math.round((exp * 1000 - Date.now()) / 60000)); return m > 120 ? `${Math.round(m / 60)} jam` : `${m} menit`; };
const send = (msg) => new Promise((res) => { try { chrome.runtime.sendMessage(msg, (r) => res(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : r || { ok: false })); } catch (e) { res({ ok: false, error: String(e) }); } });

const DLG = `<form method="dialog" class="ld-head"><b>Akun Stockbit</b><button class="ghost" value="x" aria-label="Tutup">✕</button></form>
<div class="ld-body">
  <div class="ld-stat" id="ldStat"><span class="dot"></span><div><b id="ldTitle">…</b><div class="small muted" id="ldSub"></div></div></div>
  <div class="ld-btns">
    <button type="button" class="primary" id="ldPopup">Login Stockbit</button>
    <button type="button" class="ghost" id="ldTab" title="Buka halaman login di tab Chrome biasa (cadangan kalau popup bermasalah)">Login lewat tab Chrome</button>
    <button type="button" class="ghost" id="ldRenew" title="Buka stockbit.com di tab latar belakang supaya token baru tertangkap">Perbarui sesi</button>
  </div>
  <label class="ld-chk"><input type="checkbox" id="ldAuto" /> <span>Perbarui sesi otomatis saat token hampir habis (membuka stockbit.com sebentar di latar belakang)</span></label>
  <div class="ld-sec">
    <div class="sectitle">Cadangan sesi</div>
    <p class="small muted">Simpan token dan cookie Stockbit ke file terenkripsi, lalu pulihkan setelah pasang ulang atau di komputer lain. File ini setara kunci akun kamu, jadi simpan baik-baik dan jangan bagikan.</p>
    <input type="password" id="ldPass" placeholder="Passphrase (min. 8 karakter)" autocomplete="new-password" />
    <div class="ld-btns">
      <button type="button" class="ghost" id="ldSave">Simpan sesi ke file</button>
      <button type="button" class="ghost" id="ldLoad">Pulihkan dari file</button>
      <input type="file" id="ldFile" accept=".json,.strsession,application/json" hidden />
    </div>
  </div>
  <div class="ld-msg small" id="ldMsg" role="status"></div>
  <div class="ld-foot small muted"><button type="button" class="linkbtn" id="ldClear">Hapus token tersimpan</button><span>Login Google berjalan normal di popup Chrome.</span></div>
</div>`;

export function mountLogin(pill) {
  if (!pill || pill.dataset.login) return;
  pill.dataset.login = '1';
  pill.setAttribute('role', 'button'); pill.tabIndex = 0;
  pill.title = 'Klik untuk login atau kelola akun Stockbit';

  const dlg = document.createElement('dialog');
  dlg.className = 'logindlg'; dlg.innerHTML = DLG; document.body.appendChild(dlg);
  const $ = (s) => dlg.querySelector(s);
  const msg = (t, cls = '') => { const m = $('#ldMsg'); m.className = `ld-msg small ${cls}`; m.textContent = t; };
  const busy = (el, on, label) => { if (!el) return; if (on) { el.dataset.l = el.textContent; el.textContent = label; } else if (el.dataset.l) el.textContent = el.dataset.l; el.disabled = on; };

  const paint = async () => {
    const info = await getTokenInfo(), st = $('#ldStat');
    st.className = `ld-stat ${info.status === 'ok' ? 'ok' : 'bad'}`;
    if (info.status === 'ok') { $('#ldTitle').textContent = 'Terhubung'; $('#ldSub').textContent = `Token berlaku ±${fmtLeft(info.exp)} lagi (${info.source === 'cookie' ? 'dari cookie sesi' : 'ditangkap dari stockbit.com'}).`; $('#ldPopup').textContent = 'Login ulang'; }
    else { $('#ldTitle').textContent = info.status === 'expired' ? 'Token kedaluwarsa' : 'Belum login'; $('#ldSub').textContent = info.status === 'expired' ? 'Klik Perbarui sesi, atau login lagi.' : 'Klik Login Stockbit. Token akan tertangkap otomatis.'; $('#ldPopup').textContent = 'Login Stockbit'; }
  };
  const open = async () => { $('#ldAuto').checked = !!(await chrome.storage.local.get('loginAuto')).loginAuto; await paint(); msg(''); if (!dlg.open) dlg.showModal(); };
  pill.addEventListener('click', open);
  pill.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });   // klik latar gelap menutup

  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.stockbitToken && dlg.open) paint(); });
  chrome.runtime.onMessage.addListener((m) => { if (m?.type === 'login:done') { paint(); if (dlg.open) msg('✓ Login berhasil, token tertangkap.', 'pos'); } });

  $('#ldPopup').addEventListener('click', async () => {
    const r = await send({ type: 'login:open', mode: 'popup' });
    msg(r.ok ? 'Jendela login dibuka. Selesaikan login di sana; jendela menutup sendiri begitu token tertangkap.' : `Gagal membuka jendela login: ${r.error || 'tidak diketahui'}`, r.ok ? '' : 'neg');
  });
  $('#ldTab').addEventListener('click', async () => {
    const r = await send({ type: 'login:open', mode: 'tab' });
    msg(r.ok ? 'Halaman login dibuka di tab baru. Setelah login, kembali ke sini; status akan ikut berubah.' : `Gagal membuka tab: ${r.error || 'tidak diketahui'}`, r.ok ? '' : 'neg');
  });
  const renew = async (btn) => {
    busy(btn, true, 'Memperbarui…'); msg('Membuka stockbit.com di latar belakang…');
    const r = await send({ type: 'login:renew' });
    busy(btn, false);
    if (r.ok) msg(r.changed ? '✓ Sesi diperbarui, token baru tertangkap.' : '✓ Token masih berlaku.', 'pos');
    else msg('Belum berhasil: kemungkinan kamu belum login di Stockbit. Pakai Login Stockbit.', 'neg');
    paint();
  };
  $('#ldRenew').addEventListener('click', (e) => renew(e.currentTarget));
  $('#ldAuto').addEventListener('change', (e) => chrome.storage.local.set({ loginAuto: e.target.checked }));

  $('#ldSave').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      busy(btn, true, 'Mengenkripsi…');
      const file = await encryptSession(await collectSession(), $('#ldPass').value);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
      a.download = `stracker-sesi-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      msg('✓ Sesi disimpan. Ingat passphrase-nya, tanpa itu file tidak bisa dibuka.', 'pos');
    } catch (err) { msg(err.message, 'neg'); } finally { busy(btn, false); }
  });
  $('#ldLoad').addEventListener('click', () => { if (($('#ldPass').value || '').length < 8) return msg('Isi passphrase dulu (min. 8 karakter), lalu pilih file.', 'neg'); $('#ldFile').click(); });
  $('#ldFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const btn = $('#ldLoad');
    try {
      busy(btn, true, 'Memulihkan…');
      let json; try { json = JSON.parse(await f.text()); } catch { throw new Error('File bukan JSON yang valid.'); }
      const r = await applySession(await decryptSession(json, $('#ldPass').value));
      msg(`✓ Sesi dipulihkan${r.tokenSet ? ' (token terpasang)' : ''}, ${r.cookies} cookie${r.skipped ? `, ${r.skipped} dilewati` : ''}. Kalau data belum muncul, klik Perbarui sesi.`, 'pos');
      paint();
    } catch (err) { msg(err.message, 'neg'); } finally { busy(btn, false); }
  });
  $('#ldClear').addEventListener('click', async () => {
    const { stockbitToken } = await chrome.storage.local.get('stockbitToken');
    if (stockbitToken?.token) await chrome.storage.local.set({ stockbitRejected: stockbitToken.token });
    await chrome.storage.local.remove('stockbitToken');
    msg('Token tersimpan dihapus. Login Stockbit lagi untuk menyambung kembali.'); paint();
  });

  // Perbarui otomatis: hanya kalau diaktifkan, maksimal sekali per 10 menit.
  const tick = async () => {
    try {
      const { loginAuto, loginLast } = await chrome.storage.local.get(['loginAuto', 'loginLast']);
      if (!loginAuto || Date.now() - (loginLast || 0) < 10 * 60e3) return;
      const info = await getTokenInfo();
      if (info.status === 'expired' || (info.status === 'ok' && info.exp * 1000 - Date.now() < 5 * 60e3)) {
        await chrome.storage.local.set({ loginLast: Date.now() });
        await send({ type: 'login:renew' });
      }
    } catch { /* abaikan */ }
  };
  setInterval(tick, 60000); tick();
}
