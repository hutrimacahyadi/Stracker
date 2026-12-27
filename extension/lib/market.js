// Jam bursa IDX (WIB). Sumber: Peraturan BEI II-A (JATS), pasar reguler:
//   Senin–Kamis: Sesi I 09:00–12:00, istirahat 12:00–13:30, Sesi II 13:30–15:49:59
//   Jumat      : Sesi I 09:00–11:30, istirahat 11:30–14:00, Sesi II 14:00–15:49:59
// Pra-pembukaan mulai 08:45 (matching 08:58), pra-penutupan 15:50–16:00, random closing s.d. ±16:01.
// Hari libur bursa: daftar HOLIDAYS di bawah (perbarui tiap tahun setelah BEI mengumumkan kalendernya).
// Sumber: Peng-00169/BEI.POP/09-2026 (2027) dan sisa libur 2026. Tahun di luar daftar dianggap tanpa libur.
const HOLIDAYS = new Set([
  '2026-12-31',
  '2027-01-01', '2027-01-05', '2027-02-16', '2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11', '2027-03-12',
  '2027-03-15', '2027-03-25', '2027-03-26', '2027-05-06', '2027-05-17', '2027-05-18', '2027-05-19', '2027-05-20',
  '2027-06-01', '2027-08-17', '2027-12-24', '2027-12-31',
]);
const wibDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' });
const SESSIONS = { weekday: [[540, 720], [810, 950]], friday: [[540, 690], [840, 950]] };   // menit sejak 00:00, tanpa toleransi
// jendela "aktif" dengan toleransi: mulai 08:55 (pra-pembukaan), jeda diberi ±2 menit, sesi II sampai 16:05 (pra-penutupan + closing)
const ACTIVE = { weekday: [[535, 722], [808, 965]], friday: [[535, 692], [838, 965]] };

function wibParts(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { wd: get('weekday'), min: Number(get('hour')) * 60 + Number(get('minute')) };
}

// -> { open, phase: 'sesi1' | 'break' | 'sesi2' | 'closed', resume?: '13:30' }
export function marketPhase(date = new Date()) {
  const { wd, min } = wibParts(date);
  if (wd === 'Sat' || wd === 'Sun' || HOLIDAYS.has(wibDay.format(date))) return { open: false, phase: 'closed' };
  const fri = wd === 'Fri', w = fri ? ACTIVE.friday : ACTIVE.weekday;
  if (min >= w[0][0] && min < w[0][1]) return { open: true, phase: 'sesi1' };
  if (min >= w[0][1] && min < w[1][0]) return { open: false, phase: 'break', resume: fri ? '14:00' : '13:30' };
  if (min >= w[1][0] && min < w[1][1]) return { open: true, phase: 'sesi2' };
  return { open: false, phase: 'closed' };
}
export const isMarketOpen = (date = new Date()) => marketPhase(date).open;

// Jumlah menit perdagangan antara dua waktu (detik; "jam dinding WIB dibaca sebagai UTC", seperti candle intraday),
// tidak menghitung jam istirahat. Dipakai supaya rata-rata volume/menit tidak terencerkan oleh jeda siang.
export function tradingMinutes(fromSec, toSec) {
  const dow = new Date(fromSec * 1000).getUTCDay();
  const base = Math.floor(fromSec / 86400) * 86400;
  const a = (fromSec - base) / 60, b = (toSec - base) / 60;
  return (dow === 5 ? SESSIONS.friday : SESSIONS.weekday).reduce((m, [s, e]) => m + Math.max(0, Math.min(b, e) - Math.max(a, s)), 0);
}
