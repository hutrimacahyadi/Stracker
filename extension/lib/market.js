// Jam bursa IDX (WIB). Sumber: Peraturan BEI II-A (JATS), pasar reguler:
//   Senin–Kamis: Sesi I 09:00–12:00, istirahat 12:00–13:30, Sesi II 13:30–15:49:59
//   Jumat      : Sesi I 09:00–11:30, istirahat 11:30–14:00, Sesi II 14:00–15:49:59
// Pra-pembukaan mulai 08:45 (matching 08:58), pra-penutupan 15:50–16:00, random closing s.d. ±16:01.
// Hari libur bursa tidak dicek.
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
  if (wd === 'Sat' || wd === 'Sun') return { open: false, phase: 'closed' };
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
