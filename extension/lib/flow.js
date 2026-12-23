// CVD Spike & Combo akumulasi dari running trade seluruh pasar, dikumpulkan selama kategorinya dibuka.
import { fetchMarketTape, mergeMarket, newMarket } from './markettape.js';

const tape = newMarket(), saham = new Map();
let sinyal = [], mulai = null;
const MIN_COMBO = 5;
const JEDA = 300;       // detik tanpa transaksi searah -> tekanan dianggap selesai
const LAWAN = 0.3;      // nilai lawan arah > 30% dari nilai tekanan -> tekanan dianggap patah
const detik = (t) => +t.slice(0, 2) * 3600 + +t.slice(3, 5) * 60 + +t.slice(6, 8);
const simpan = (c) => { if (c && c.n >= MIN_COMBO) sinyal.push(c); };

function olah(r) {
  if (r.board !== 'RG' || !r.side) return;
  let s = saham.get(r.code);
  if (!s) saham.set(r.code, (s = { code: r.code, awal: r.price, price: r.price, cvd: 0, frek: 0, b: {}, run: {} }));
  s.price = r.price; s.frek++;
  const d = r.side === 'buy' ? r.value : -r.value;
  s.cvd += d;
  const slot = Math.floor((+r.time.slice(0, 2) * 60 + +r.time.slice(3, 5)) / 10);
  s.b[slot] = (s.b[slot] || 0) + d;
  const lawan = r.side === 'buy' ? 'sell' : 'buy', o = s.run[lawan];
  if (o && (o.lawan += r.value) > o.value * LAWAN) { simpan(o); delete s.run[lawan]; }
  let c = s.run[r.side];
  if (!c || detik(r.time) - detik(c.t1) > JEDA) {
    simpan(c);
    c = s.run[r.side] = { code: r.code, side: r.side, n: 0, lot: 0, value: 0, lawan: 0, t0: r.time, p0: r.price };
  }
  c.n++; c.lot += r.lot; c.value += r.value; c.t1 = r.time; c.p1 = r.price; c.frek = s.frek;
}

export async function ambil() {
  const { parsed, gap } = await fetchMarketTape(tape);
  const n = mergeMarket(tape, parsed, { gap });
  const baru = tape.rows.slice(0, n).reverse();
  mulai ||= baru[0]?.time;
  baru.forEach(olah);
  if (sinyal.length > 500) sinyal = sinyal.sort((a, b) => b.n - a.n).slice(0, 300);
  return mulai ? `Dipantau sejak ${mulai} · terakhir ${tape.rows[0]?.time || '-'} · ${saham.size} saham${tape.sample ? ' · ada celah data, angka = sampel' : ''}` : 'Menunggu transaksi…';
}

const num = (v, d = 0) => v.toLocaleString('id-ID', { maximumFractionDigits: d });
const rp = (v) => { const a = Math.abs(v); const [x, u] = a >= 1e9 ? [a / 1e9, ' M'] : a >= 1e6 ? [a / 1e6, ' Jt'] : [a / 1e3, ' Rb']; return `${v < 0 ? '−' : ''}${num(x, 1)}${u}`; };
const warna = (v) => (v > 0 ? 'color:#3ecf8e' : v < 0 ? 'color:#f0616d' : '');
const pct = (a, b) => `<span style="${warna(b - a)}">${b >= a ? '+' : ''}${num(((b - a) / a) * 100, 2)}%</span>`;
const table = (head, rows) => (rows.length ? `<div class="qgtbl"><table><thead><tr>${head.map((h) => `<th class="l">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '<p class="muted small">Belum ada sinyal. Biarkan halaman ini terbuka saat bursa buka.</p>');
const td = (...x) => `<tr>${x.map((v) => `<td class="l">${v}</td>`).join('')}</tr>`;

function garis(b) {
  let c = 0;
  const y = [0, ...Object.keys(b).sort((a, z) => a - z).map((k) => (c += b[k]))];
  const lo = Math.min(...y), span = Math.max(...y) - lo || 1;
  return `<svg width="120" height="26" viewBox="0 0 120 26"><polyline fill="none" stroke="currentColor" stroke-width="1.5" points="${y.map((v, i) => `${(i / Math.max(1, y.length - 1)) * 118 + 1},${24 - ((v - lo) / span) * 22}`).join(' ')}"/></svg>`;
}

export function cvdSpike(arah) {
  const s = arah === 'jual' ? -1 : 1;
  const list = [...saham.values()].filter((x) => x.cvd * s > 0).map((x) => {
    const [slot, spike] = Object.entries(x.b).sort((a, z) => (z[1] - a[1]) * s)[0];
    const lain = Object.entries(x.b).filter(([k]) => k !== slot).map(([, v]) => Math.abs(v));
    const biasa = lain.length >= 2 ? lain.reduce((a, v) => a + v, 0) / lain.length : 0;
    return { ...x, slot: +slot, spike, kali: biasa ? Math.abs(spike) / biasa : null };
  }).filter((x) => x.spike * s > 0).sort((a, z) => (z.spike - a.spike) * s).slice(0, 12);
  const jam = (slot) => `${String(Math.floor(slot / 6)).padStart(2, '0')}:${slot % 6}0`;
  return table(['#', 'Saham', 'Jam', 'Spike', 'Kali', 'Harga', 'CVD', 'Garis CVD'], list.map((x, i) => td(i + 1, `<b>${x.code}</b>`, jam(x.slot),
    `<b style="${warna(x.spike)}">${rp(x.spike)}</b>`, x.kali === null ? '–' : x.kali > 100 ? '&gt;100×' : `${num(x.kali, 1)}×`, `${num(x.price)} ${pct(x.awal, x.price)}`, `<span style="${warna(x.cvd)}">${rp(x.cvd)}</span>`, garis(x.b))));
}

export function combo(arah) {
  const aktif = [...saham.values()].flatMap((x) => Object.values(x.run)).filter((c) => c.n >= MIN_COMBO);
  const terbaik = new Map();   // satu baris per saham per arah: combo terbesarnya
  for (const c of [...sinyal, ...aktif]) {
    const k = c.code + c.side;
    if ((!arah || c.side === arah) && !(terbaik.get(k)?.n >= c.n)) terbaik.set(k, c);
  }
  const list = [...terbaik.values()].sort((a, b) => b.n - a.n || b.value - a.value).slice(0, 80);
  return table(['Kode', 'Combo', 'Avg lot', 'Frekuensi', 'Waktu', 'Harga', 'Ubah', 'Nilai'], list.map((c) => {
    const w = warna(c.side === 'buy' ? 1 : -1);
    return td(`<b>${c.code}</b>`, `<b style="${w}">${c.n}x</b>`, num(c.lot / c.n), num(c.frek), `${c.t0}–${c.t1}`, `${num(c.p0)} → ${num(c.p1)}`, pct(c.p0, c.p1), `<b style="${w}">${rp(c.value)}</b><div class="small muted">${num(c.lot)} lot</div>`);
  }));
}
