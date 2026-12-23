// Filter likuiditas & kualitas untuk alert (murni, tanpa I/O).
import { tradingMinutes } from './market.js';

// rows = candle intraday per menit hari ini (normalizeIntraday, sudah ada .value Rp). Hasil: { value, active, mins }
//   value  = nilai transaksi hari ini (Rp)
//   active = porsi menit perdagangan yang ada transaksinya (0-1). Saham "tidur" lalu tiba-tiba ditabrak = rendah.
export function liquidity(rows, now = Date.now()) {
  if (!rows?.length) return null;
  const today = new Date(now + 7 * 3600e3).toISOString().slice(0, 10);   // tanggal WIB
  const day = rows.filter((r) => r.day === today);
  if (!day.length) return null;
  const value = day.reduce((a, r) => a + (r.value > 0 ? r.value : r.volume * r.close), 0);
  const span = Math.max(1, tradingMinutes(day[0].time, day[day.length - 1].time + 60));
  const act = day.filter((r) => r.volume > 0).length;
  return { value, active: Math.min(1, act / span), mins: Math.round(span) };
}

// Alasan alert/kandidat DITOLAK, atau null kalau lolos. Data yang belum diketahui (q.liq kosong, spread null) tidak menolak.
// kind: tipe alert ('jump','hot','vol','dump','surge','whaleIn','whaleDist','swap').
export function qualityCheck(q, kind, cfg) {
  if (!cfg.useLiq || !q) return null;
  if (!(q.price >= cfg.minPrice)) return 'harga terlalu murah';
  if (q.araLocked || q.arbLocked) return 'terkunci ARA/ARB';
  if (q.spreadTk != null && q.spreadTk > cfg.maxSpreadTk) return 'spread lebar';
  const l = q.liq;
  if (l) {
    if (l.value < cfg.liqMinValue * 1e6) return 'nilai harian rendah';
    if (l.active != null && l.mins >= 15 && l.active < cfg.liqMinActive / 100) return 'transaksi bolong';
  }
  // lonjakan harga tanpa transaksi berarti di 3 menit terakhir = noise (satu-dua lot menggeser harga)
  if ((kind === 'jump' || kind === 'hot') && q.vol && q.vol.value < cfg.volMinValue * 0.5e6) return 'gerak tanpa transaksi';
  return null;
}
