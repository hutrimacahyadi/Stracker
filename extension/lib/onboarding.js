// Onboarding + gerbang login.
//   - Satu-satunya pintu login. Selama belum ada sesi Stockbit yang valid, layar onboarding menutupi seluruh
//     aplikasi (isinya di-inert, jadi tidak bisa diakses dengan keyboard/pembaca layar juga).
//   - Pengguna baru melihat 3 langkah (sambutan, fitur, login). Pengguna lama, atau yang sesinya berakhir /
//     ditolak / baru keluar, langsung masuk ke langkah login.
//   - Validitas sesi dipantau terus: token habis -> coba perbarui diam-diam dulu, gagal -> gerbang muncul lagi.
//     Token yang ditolak server (401) juga memicunya (stockbit.js menghapus token dan menandainya rejected).
//   - Pengaturan hanya punya tombol Sign out (bindSignOut). Tidak ada lagi jalur login dari sana.
import { getTokenInfo } from './stockbit.js';

const SEEN_KEY = 'onboardSeen';
const $ = (s, r = document) => r.querySelector(s);
const send = (msg) => new Promise((res) => {
  try { chrome.runtime.sendMessage(msg, (r) => res(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : r || { ok: false })); }
  catch (e) { res({ ok: false, error: String(e) }); }
});

const NOTICE = {
  signout: 'Kamu sudah keluar. Masuk lagi untuk melanjutkan.',
  expired: 'Sesi login berakhir. Masuk lagi untuk melanjutkan.',
  rejected: 'Sesi ditolak Stockbit. Masuk lagi untuk melanjutkan.',
};

/* ikon garis, gaya sama dengan navbar */
const IC = {
  pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
  flame: '<path d="M12 3c.6 3.2 4.8 5.2 4.8 9.6A4.8 4.8 0 0 1 12 17.4a4.8 4.8 0 0 1-4.8-4.8c0-1.9.9-3.1 1.9-4 .1 1.9 1 2.9 2.2 2.9C11 8.4 10.6 5.8 12 3Z"/><path d="M9 21h6"/>',
  chart: '<path d="M4 4v16h16"/><path d="m8 15 3.2-4.2 3 2.2L19 7"/>',
  shield: '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3Z"/><path d="m9 12 2 2 4-4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${IC[k]}</svg>`;

const STEPS = [
  {
    icon: 'pulse', title: 'Selamat datang di Stracker',
    text: 'Analisa saham IHSG dalam satu layar: screener, target harga, dan pantauan pasar. Datanya langsung dari Stockbit.',
  },
  {
    icon: 'chart', title: 'Satu layar, banyak alat',
    feats: [
      ['pulse', 'Arus transaksi live', 'HAKA/HAKI, TradeBook, dan transaksi besar di seluruh saham.'],
      ['flame', 'Peluang & alert', 'Saham sedang ramai dan dekat support, lengkap dengan notifikasi.'],
      ['chart', 'Analisa mendalam', 'Chart, target broker, fundamental, dan laporan keuangan.'],
    ],
  },
  {
    icon: 'shield', title: 'Masuk untuk memulai', login: true,
    text: 'Stracker memakai sesi Stockbit-mu untuk semua data pasar, jadi login wajib sebagai validasi pengguna.',
    checks: [
      'Login berlangsung di halaman resmi Stockbit. Google dan OTP didukung.',
      'Stracker tidak melihat atau menyimpan kata sandimu.',
    ],
  },
];

let root = null, step = 0, mode = 'splash', returning = false;
let shown = false, booting = true, signingOut = false, finishing = false, waiting = false;
let msgText = '', msgCls = '', pollT = 0, debounceT = 0, lastRenew = 0;

/* ---------- tampilan ---------- */
function lock(on) {
  document.documentElement.classList.toggle('ob-lock', on);
  for (const n of document.body.children) if (n !== root && n.tagName !== 'SCRIPT') n.toggleAttribute('inert', on);
}
function setMsg(text, cls = '') {
  msgText = text; msgCls = cls;
  const m = $('#obMsg', root); if (m) { m.className = `ob-msg small ${cls}`; m.textContent = text; }
}
function render() {
  if (mode === 'splash') {
    root.innerHTML = `<div class="ob-splash"><img class="ob-logo" src="icons/logo.svg" alt="Stracker" /><div class="muted small"><span class="spin"></span>${msgText || 'Memeriksa sesi…'}</div></div>`;
    return;
  }
  if (mode === 'success') {
    root.innerHTML = `<div class="ob-splash"><div class="ob-ico ob-ok">${svg('check')}</div><b class="ob-title">Berhasil masuk</b><div class="muted small">Menyiapkan Stracker…</div></div>`;
    return;
  }
  const s = STEPS[step], last = step === STEPS.length - 1;
  const body = `<div class="ob-ico">${svg(s.icon)}</div><h1 class="ob-title" id="obTitle">${s.title}</h1>`
    + (s.text ? `<p class="ob-text">${s.text}</p>` : '')
    + (s.feats ? `<ul class="ob-feats">${s.feats.map(([i, t, d]) => `<li><span class="ob-fi">${svg(i)}</span><span><b>${t}</b><small>${d}</small></span></li>`).join('')}</ul>` : '')
    + (s.checks ? `<ul class="ob-ck">${s.checks.map((c) => `<li>${c}</li>`).join('')}</ul>` : '');
  const dots = returning ? '' : `<div class="ob-dots" aria-hidden="true">${STEPS.map((_, i) => `<i class="${i === step ? 'on' : ''}"></i>`).join('')}</div>`;
  const primary = s.login
    ? `<button type="button" class="primary ob-go" data-ob="login">${waiting ? 'Buka lagi jendela login' : 'Masuk dengan Stockbit'}</button>`
    : '<button type="button" class="primary ob-go" data-ob="next">Lanjut</button>';
  root.innerHTML = `<div class="ob-card">
    <div class="ob-head"><img class="ob-brand" src="icons/logo.svg" alt="Stracker" />${!last && !returning ? '<button type="button" class="ob-skip" data-ob="skip">Lewati</button>' : ''}</div>
    <div class="ob-body" data-step="${step}">${body}</div>
    ${dots}
    <div class="ob-msg small ${msgCls}" id="obMsg" role="status" aria-live="polite">${msgText}</div>
    <div class="ob-act">${primary}</div>
  </div>`;
  root.setAttribute('aria-labelledby', 'obTitle');
  $('.ob-go', root)?.focus({ preventScroll: true });
}

/* ---------- alur ---------- */
async function show(reason) {
  if (shown && mode === 'steps') { if (reason && NOTICE[reason]) setMsg(NOTICE[reason]); return; }
  shown = true; finishing = false; waiting = false;
  stopPoll();
  const seen = !!(await chrome.storage.local.get(SEEN_KEY))[SEEN_KEY];
  returning = seen || !!reason;
  step = returning ? STEPS.length - 1 : 0;
  msgText = NOTICE[reason] || ''; msgCls = '';
  mode = 'steps';
  lock(true); root.hidden = false; render();
}
function release() {
  shown = false; stopPoll();
  root.hidden = true; root.innerHTML = '';
  lock(false);
}
async function finish() {
  if (finishing) return;
  finishing = true; stopPoll();
  mode = 'success'; render();
  try { await chrome.storage.local.set({ [SEEN_KEY]: true }); } catch { /* abaikan */ }
  // muat ulang supaya seluruh modul start dengan sesi yang baru
  setTimeout(() => location.reload(), 700);
}
async function verify() {
  const info = await getTokenInfo();
  if (info.status === 'ok' && shown) await finish();
}
function startPoll() { stopPoll(); pollT = setInterval(verify, 1500); }
function stopPoll() { clearInterval(pollT); pollT = 0; }

async function doLogin(btn) {
  btn.disabled = true;
  const r = await send({ type: 'login:open', mode: 'popup' });
  btn.disabled = false;
  if (!r.ok) { setMsg(`Gagal membuka jendela login: ${r.error || 'tidak diketahui'}`, 'neg'); return; }
  waiting = true; btn.textContent = 'Buka lagi jendela login';
  setMsg('Menunggu login selesai di jendela Stockbit. Halaman ini lanjut sendiri setelah berhasil.');
  startPoll();
}
function onClick(e) {
  const b = e.target.closest('[data-ob]'); if (!b || mode !== 'steps') return;
  const a = b.dataset.ob;
  if (a === 'next') { step = Math.min(step + 1, STEPS.length - 1); render(); }
  else if (a === 'skip') { step = STEPS.length - 1; render(); }
  else if (a === 'login') doLogin(b);
}

/* ---------- pemantauan sesi ---------- */
async function check() {
  if (booting || signingOut || finishing) return;
  const info = await getTokenInfo();
  if (info.status === 'ok') { if (shown) await finish(); return; }
  if (!shown) await show(info.status === 'expired' ? 'expired' : 'rejected');
}
const schedule = () => { clearTimeout(debounceT); debounceT = setTimeout(check, 300); };

// Tiap menit: token hampir habis / sudah habis -> perbarui diam-diam (maks. sekali per 3 menit); gagal -> gerbang.
async function monitor() {
  if (booting || signingOut || shown) return;
  const info = await getTokenInfo();
  if (info.status === 'ok' && (!info.exp || info.exp * 1000 - Date.now() > 5 * 60e3)) return;
  if (info.status !== 'missing' && Date.now() - lastRenew > 3 * 60e3) {
    lastRenew = Date.now();
    await send({ type: 'login:renew' });
    if ((await getTokenInfo()).status === 'ok') return;
  }
  await check();
}

/* ---------- sign out (satu-satunya kontrol akun di Pengaturan) ---------- */
export async function signOut() {
  signingOut = true;
  try {
    const info = await getTokenInfo();
    const { stockbitToken } = await chrome.storage.local.get('stockbitToken');
    const tok = info.token || stockbitToken?.token;
    if (tok) await chrome.storage.local.set({ stockbitRejected: tok });   // token lama tidak boleh dipakai lagi
    await chrome.storage.local.remove('stockbitToken');
    await send({ type: 'session:clear' });                                   // hapus cookie sesi Stockbit
  } finally {
    signingOut = false;
  }
  await show('signout');
}

function bindSignOut() {
  const b = $('#signOutBtn'); if (!b) return;
  let armed = false, t = 0;
  const reset = () => { armed = false; clearTimeout(t); b.textContent = 'Sign out'; b.classList.remove('armed'); };
  b.addEventListener('click', async () => {
    if (!armed) {   // konfirmasi dua ketukan (confirm() tidak tersedia di WebView)
      armed = true; b.textContent = 'Ketuk lagi untuk keluar'; b.classList.add('armed');
      t = setTimeout(reset, 4000); return;
    }
    clearTimeout(t); b.disabled = true; b.textContent = 'Keluar…';
    try { await signOut(); } finally { b.disabled = false; reset(); }
  });
}

/* ---------- mulai ---------- */
export async function initOnboarding() {
  root = $('#onboard'); if (!root) return;
  lock(true);
  root.addEventListener('click', onClick);
  chrome.runtime.onMessage.addListener((m) => { if (m?.type === 'login:done') verify(); });
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && (c.stockbitToken || c.stockbitRejected)) schedule(); });
  bindSignOut();
  setInterval(monitor, 60000);

  try {
    let info = await getTokenInfo();
    if (info.status === 'expired') {   // sesi lama: coba perbarui diam-diam sebelum minta login ulang
      msgText = 'Memperbarui sesi…'; render();
      lastRenew = Date.now();
      await send({ type: 'login:renew' });
      info = await getTokenInfo();
      if (info.status !== 'ok') { booting = false; await show('expired'); return; }
    }
    booting = false;
    if (info.status === 'ok') release(); else await show();
  } catch {
    booting = false; await show();   // gagal membaca sesi = anggap belum login
  }
}
