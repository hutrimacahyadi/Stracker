// Onboarding + gerbang login.
//   - Satu-satunya pintu login. Selama belum ada sesi Stockbit yang valid, layar onboarding menutupi seluruh
//     aplikasi (isinya di-inert, jadi tidak bisa diakses dengan keyboard/pembaca layar juga).
//   - Pengguna baru melihat 3 langkah (sambutan, fitur, login). Pengguna lama, atau yang sesinya berakhir /
//     ditolak / baru keluar, langsung masuk ke langkah login.
//   - Validitas sesi dipantau terus: token habis -> coba perbarui diam-diam dulu, gagal -> gerbang muncul lagi.
//     Token yang ditolak server (401) juga memicunya (stockbit.js menghapus token dan menandainya rejected).
//   - Pengaturan hanya punya tombol Sign out (bindSignOut). Tidak ada lagi jalur login dari sana.
//   - Tampilan mobile-first: satu kolom penuh layar (di layar lebar jadi kolom ponsel di tengah), ilustrasi besar,
//     judul + teks pendek, titik langkah dan tombol panah di bawah. Bisa digeser kiri/kanan.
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
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Z"/><path d="M10 21h4"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',
  up: '<path d="M12 19V6M6 12l6-6 6 6"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${IC[k]}</svg>`;
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

/* ---------- ilustrasi (SVG inline, warna ikut tema) ---------- */
const icon = (k, x, y, s, cls = 'h-ico') => `<svg x="${x}" y="${y}" width="${s}" height="${s}" viewBox="0 0 24 24" class="${cls}">${IC[k]}</svg>`;
const spark = (x, y, r, fill = '#fff', o = 1) => `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z" fill="${fill}" opacity="${o}"/>`;
const DEFS = '<defs><linearGradient id="obg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22D3A6"/><stop offset=".55" stop-color="#38BDF8"/><stop offset="1" stop-color="#8B9CFF"/></linearGradient>'
  + '<filter id="obs" filterUnits="userSpaceOnUse" x="-60" y="-60" width="440" height="440"><feDropShadow dx="0" dy="10" stdDeviation="9" flood-color="#0b2a4a" flood-opacity=".22"/></filter></defs>';
const hero = (inner) => `<svg class="ob-hero" viewBox="0 0 320 320" aria-hidden="true" focusable="false">${DEFS}${inner}</svg>`;

// [sumbu atas, sumbu bawah, badan atas, badan bawah, naik?]
const CANDLES = [[196, 232, 204, 224, 0], [190, 228, 200, 220, 1], [186, 222, 194, 214, 1], [180, 214, 198, 210, 0], [170, 208, 178, 200, 1], [160, 196, 168, 190, 1], [148, 184, 154, 176, 1]];

const HERO = {
  welcome: () => hero(
    '<path d="M64 120C52 70 110 30 170 40c60 10 110 50 104 110-6 62-32 118-108 130C100 290 56 240 64 120Z" fill="url(#obg)" opacity=".92"/>'
    + '<g class="h-float"><rect x="78" y="74" width="170" height="190" rx="24" class="h-card" filter="url(#obs)"/>'
    + '<text x="98" y="106" class="h-txt" font-size="15" font-weight="800">IHSG</text>'
    + '<text x="98" y="123" class="h-mut" font-size="11">Hari ini</text>'
    + '<rect x="184" y="92" width="48" height="22" rx="11" class="h-pill"/><text x="208" y="107" class="h-up" font-size="11" font-weight="800" text-anchor="middle">+1,2%</text>'
    + CANDLES.map(([wt, wb, bt, bb, up], i) => { const x = 104 + i * 20, c = up ? 'h-up' : 'h-dn'; return `<line x1="${x}" x2="${x}" y1="${wt}" y2="${wb}" class="${c}s"/><rect x="${x - 5}" y="${bt}" width="10" height="${bb - bt}" rx="2.5" class="${c}"/>`; }).join('')
    + '<polyline points="104,214 124,208 144,200 164,204 184,188 204,176 224,160" class="h-trend"/><circle cx="224" cy="160" r="5.5" fill="#fff" class="h-dot"/></g>'
    + '<g class="h-float" style="animation-delay:-1.6s"><circle cx="262" cy="92" r="22" fill="url(#obg)" filter="url(#obs)"/>' + icon('up', 250, 80, 24, 'h-ico w') + '</g>'
    + spark(54, 92, 11) + spark(278, 238, 8) + spark(46, 250, 6, '#38BDF8')
  ),
  tools: () => {
    const nodes = [[-90, 'pulse'], [-18, 'flame'], [54, 'chart'], [126, 'bell'], [198, 'target']];
    return hero(
      '<circle cx="160" cy="160" r="140" class="h-ring"/><circle cx="160" cy="160" r="100" class="h-ring"/><circle cx="160" cy="160" r="56" class="h-ring" fill="rgba(56,189,248,.08)"/>'
      + '<circle cx="160" cy="160" r="40" class="h-core"/><image href="icons/logo.svg" x="128" y="128" width="64" height="64"/>'
      + nodes.map(([deg, k], i) => {
        const cx = 160 + 100 * Math.cos(deg * Math.PI / 180), cy = 160 + 100 * Math.sin(deg * Math.PI / 180), hot = i === 1;
        return `<g class="h-float" style="animation-delay:${-i * 0.9}s"><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="26" ${hot ? 'fill="url(#obg)"' : 'class="h-node"'} filter="url(#obs)"/>${icon(k, +(cx - 11).toFixed(1), +(cy - 11).toFixed(1), 22, hot ? 'h-ico w' : 'h-ico')}</g>`;
      }).join('')
      + '<circle cx="267" cy="70" r="5" fill="#22D3A6"/><circle cx="28" cy="208" r="4" fill="#8B9CFF"/><circle cx="284" cy="236" r="3" fill="#38BDF8"/>'
      + spark(40, 66, 9, '#38BDF8') + spark(286, 156, 7, '#8B9CFF')
    );
  },
  login: () => hero(
    '<path d="M70 96C60 56 120 28 176 40c58 12 102 56 94 116-8 60-44 114-112 122C98 286 82 190 70 96Z" fill="url(#obg)" opacity=".92"/>'
    + '<g class="h-float"><g transform="translate(70 58) scale(7.2)" filter="url(#obs)"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3Z" class="h-card" stroke-width=".15"/></g>'
    + '<path d="m127 160 24 24 42-44" fill="none" stroke="#22D3A6" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/></g>'
    + '<g class="h-float" style="animation-delay:-1.2s"><rect x="200" y="64" width="88" height="36" rx="18" class="h-card" filter="url(#obs)"/><circle cx="219" cy="82" r="6" fill="#38BDF8"/><text x="232" y="87" class="h-txt" font-size="14" font-weight="700">Google</text></g>'
    + '<g class="h-float" style="animation-delay:-2.4s"><rect x="34" y="232" width="78" height="36" rx="18" class="h-card" filter="url(#obs)"/><circle cx="53" cy="250" r="6" fill="#22D3A6"/><text x="66" y="255" class="h-txt" font-size="14" font-weight="700">OTP</text></g>'
    + spark(48, 120, 10) + spark(282, 220, 8, '#38BDF8')
  ),
};

const STEPS = [
  {
    hero: 'welcome', title: 'Analisa Saham, Satu Layar',
    text: 'Screener, target harga, dan pantauan pasar IHSG, langsung dari data Stockbit.',
  },
  {
    hero: 'tools', title: 'Semua Alat Trader',
    text: 'Arus transaksi live, saham ramai, alert dekat support, sampai chart dan laporan keuangan.',
  },
  {
    hero: 'login', title: 'Masuk untuk Memulai', login: true,
    text: 'Stracker memakai sesi <span class="nb">Stockbit-mu</span> untuk semua data pasar. Google dan OTP didukung.',
    checks: [
      'Login berlangsung di halaman resmi Stockbit.',
      'Kata sandimu tidak kami lihat atau simpan.',
    ],
  },
];

let root = null, step = 0, dir = 0, mode = 'splash', returning = false;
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
  const dots = returning ? '' : `<div class="ob-dots" aria-hidden="true">${STEPS.map((_, i) => `<i class="${i === step ? 'on' : ''}"></i>`).join('')}</div>`;
  const cta = last
    ? `<button type="button" class="ob-go" data-ob="login"><span>${waiting ? 'Buka lagi jendela login' : 'Masuk dengan Stockbit'}</span>${ARROW}</button>`
    : `<button type="button" class="ob-next" data-ob="next" aria-label="Lanjut">${ARROW}</button>`;
  root.innerHTML = `<div class="ob-card" data-dir="${dir}">
    <div class="ob-head"><span class="ob-id"><img class="ob-brand" src="icons/logo.svg" alt="" /><b>Stracker</b></span>${!last && !returning ? '<button type="button" class="ob-skip" data-ob="skip">Lewati</button>' : ''}</div>
    <div class="ob-stage" data-step="${step}">${HERO[s.hero]()}</div>
    <div class="ob-copy" data-step="${step}">
      <h1 class="ob-title" id="obTitle">${s.title}</h1>
      <p class="ob-text">${s.text}</p>
      ${s.checks ? `<ul class="ob-ck">${s.checks.map((c) => `<li>${c}</li>`).join('')}</ul>` : ''}
    </div>
    <div class="ob-msg small ${msgCls}" id="obMsg" role="status" aria-live="polite">${msgText}</div>
    <div class="ob-foot${returning ? ' solo' : ''}">${dots}${cta}</div>
  </div>`;
  root.setAttribute('aria-labelledby', 'obTitle');
  const card = $('.ob-card', root); card?.setAttribute('tabindex', '-1'); card?.focus({ preventScroll: true });   // fokus ke dialog, bukan ke tombol (tanpa cincin fokus yang mengganggu)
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
  mode = 'steps'; dir = 0;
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
function go(n, d) {
  const t = Math.max(0, Math.min(n, STEPS.length - 1));
  if (t === step) return;
  step = t; dir = d; render();
}
function onClick(e) {
  const b = e.target.closest('[data-ob]'); if (!b || mode !== 'steps') return;
  const a = b.dataset.ob;
  if (a === 'next') go(step + 1, 1);
  else if (a === 'skip') go(STEPS.length - 1, 1);
  else if (a === 'login') doLogin(b);
}

/* geser kiri/kanan (layar sentuh) dan panah keyboard untuk pindah langkah */
let sx = 0, sy = 0, swiping = false;
function onDown(e) { if (e.pointerType === 'mouse' || mode !== 'steps' || returning) return; swiping = true; sx = e.clientX; sy = e.clientY; }
function onUp(e) {
  if (!swiping) return; swiping = false;
  const dx = e.clientX - sx, dy = e.clientY - sy;
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  go(step + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
}
function onKey(e) {
  if (!shown || mode !== 'steps' || returning) return;
  if (e.key === 'ArrowRight') go(step + 1, 1);
  else if (e.key === 'ArrowLeft') go(step - 1, -1);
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

// Dipanggil saat request gagal karena token: cek sesi sekarang juga (tidak menunggu pemantauan per menit).
// Panggilan yang bersamaan digabung supaya layar login tidak muncul selagi perpanjangan sesi masih berjalan.
let rechecking = null;
export function recheckSession() {
  rechecking ||= monitor().catch(() => {}).finally(() => { rechecking = null; });
  return rechecking;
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
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', () => { swiping = false; });
  document.addEventListener('keydown', onKey);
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
