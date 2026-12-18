// Bagian tampilan murni untuk Running Trade (tanpa DOM, tanpa I/O) supaya bisa dites di Node.
// Dipakai app.js: format Rupiah, geometri & SVG grafik CVD.
import { tradingAxis, cvdSeries } from './tape.js';

const escA = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n) => Number(n).toLocaleString('id-ID');

export const idDec = (n, d) => n.toFixed(d).replace('.', ',');
// Rp: Rb (ribu) < Jt (juta) < M (miliar) < T (triliun)
export const rpId = (v) => {
  const a = Math.abs(v);
  if (a >= 1e12) return `Rp ${idDec(a / 1e12, 2)} T`;
  if (a >= 1e9) return `Rp ${idDec(a / 1e9, 2)} M`;
  if (a >= 1e6) return `Rp ${a >= 1e8 ? Math.round(a / 1e6) : idDec(a / 1e6, 1)} Jt`;
  return `Rp ${nf(Math.round(a / 1e3))} Rb`;
};
export const rpSigned = (v) => `${v < 0 ? '−' : '+'}${rpId(v)}`;
export const rtHm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}.${String(m % 60).padStart(2, '0')}`;

// Geometri grafik mengikuti lebar kartu (1 unit SVG = 1 px), jadi teks tetap terbaca di layar lebar maupun sempit.
export function cvdGeom(width) {
  const W = Math.max(280, Math.floor(width || 372));
  const lineH = Math.round(Math.min(230, Math.max(150, W * 0.26)));
  const g = { W, x0: 4, x1: W - 70, y0: 14, y1: 14 + lineH, bh: 52 };
  g.by0 = g.y1 + 14; g.by1 = g.by0 + g.bh; g.ly = g.by1 + 15; g.H = g.ly + 6;
  return g;
}

// list = windowMins(); range = 0 (hari ini) | n menit bursa. Mengembalikan { svg, pts, geom }.
export function cvdChart(list, { day, range, width }) {
  const g = cvdGeom(width);
  const ax = tradingAxis(day);
  const last = list[list.length - 1].m;
  const a = range ? ax.at(ax.idx(last) - (range - 1)) : ax.segs[0].s;
  const b = range ? last + 1 : ax.segs[ax.segs.length - 1].e + 1;
  const ia = ax.idx(a), tot = Math.max(1, ax.idx(b) - ia);
  const fx = (m) => Math.max(0, Math.min(1, (ax.idx(m) - ia) / tot));
  const pw = g.x1 - g.x0, xs = (m) => g.x0 + fx(m) * pw;

  const netAt = new Map(list.map((x) => [x.m, x.net]));
  const series = cvdSeries(list);
  const cums = series.map((p) => p.cum);
  let lo = Math.min(0, ...cums), hi = Math.max(0, ...cums);
  if (hi === lo) { hi = 1; lo = -1; }
  const padv = (hi - lo) * 0.1; lo -= padv; hi += padv;
  const ys = (v) => g.y1 - ((v - lo) / (hi - lo)) * (g.y1 - g.y0);
  const P = series.map((p) => ({ ...p, x: xs(p.m), y: ys(p.cum), net: netAt.get(p.m) ?? 0 }));
  const y0 = ys(0), end = P[P.length - 1], sign = end.cum >= 0 ? 'pos' : 'neg';
  const line = P.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = `${line} L${end.x.toFixed(1)},${y0.toFixed(1)} L${P[0].x.toFixed(1)},${y0.toFixed(1)} Z`;

  // bagian sumbu yang belum terbaca (data mulai siang): diarsir supaya garis yang "melompat" tidak terlihat seperti bug
  let nodata = '';
  const firstX = xs(list[0].m - 1);
  if (!range && firstX - g.x0 > pw * 0.08) {
    const w = firstX - g.x0;
    nodata = `<rect class="nodata" x="${g.x0}" y="${g.y0}" width="${w.toFixed(1)}" height="${g.by1 - g.y0}"/>`
      + (w > 150 ? `<text class="nd" x="${(g.x0 + w / 2).toFixed(1)}" y="${((g.y0 + g.y1) / 2).toFixed(1)}">belum terbaca · mulai ${rtHm(list[0].m)}</text>` : '');
  }

  // garis jeda siang (hanya kalau jendela memuatnya)
  let brk = '';
  const [s1, s2] = ax.segs;
  if (s2 && a < s1.e && b > s2.s) {
    const bx = xs(s1.e);
    brk = `<line class="brk" x1="${bx.toFixed(1)}" x2="${bx.toFixed(1)}" y1="${g.y0}" y2="${g.by1}"/><text class="xl" x="${bx.toFixed(1)}" y="${g.y0 - 4}">jeda</text>`;
  }

  // label jam: hari ini = awal sesi + jam bulat; jendela = tiap 10/15 menit bursa
  const ticks = [];
  if (!range) {
    ax.segs.forEach((q, qi) => {
      ticks.push(q.s);
      for (let t = Math.ceil((q.s + 1) / 60) * 60; t <= q.e; t += 60) if (qi === ax.segs.length - 1 || t < q.e) ticks.push(t);
    });
  } else {
    const step = range >= 60 ? 15 : 10;
    for (let t = Math.ceil(a / step) * step; t <= b; t += step) if (ax.segs.some((q) => t >= q.s && t <= q.e)) ticks.push(t);
  }
  let prevX = -1e9;
  const xl = ticks.filter((t) => {
    const x = xs(t);
    if (Math.abs(x - end.x) < 36 || x - prevX < 38) return false;
    prevX = x; return true;
  }).map((t) => `<text class="xl" x="${Math.max(g.x0 + 14, xs(t)).toFixed(1)}" y="${g.ly}">${rtHm(t)}</text>`).join('');

  // net per menit (batang)
  const maxAbs = Math.max(1, ...list.map((x) => Math.abs(x.net)));
  const yc = g.by0 + g.bh / 2, half = g.bh / 2 - 2;
  const bw = Math.max(1.2, (pw / tot) * 0.78);
  const bars = list.map((x) => {
    const h = Math.max(1, (Math.abs(x.net) / maxAbs) * half);
    return `<rect class="${x.net >= 0 ? 'bp' : 'bn'}" x="${(xs(x.m) - bw / 2).toFixed(1)}" y="${(x.net >= 0 ? yc - h : yc).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}"/>`;
  }).join('');

  const bdw = 62, bdx = g.W - bdw - 2, bdy = Math.min(g.y1 - 8, Math.max(g.y0 - 2, end.y - 8));
  const badge = `<rect class="bd ${sign}" x="${bdx}" y="${bdy.toFixed(1)}" width="${bdw}" height="16" rx="8"/><text class="bt" x="${bdx + bdw / 2}" y="${(bdy + 11.5).toFixed(1)}">${escA(rpSigned(end.cum).replace('Rp ', ''))}</text>`;
  const zero = Math.abs(end.y - y0) > 14 ? `<text x="${g.W - 8}" y="${(y0 + 3).toFixed(1)}" text-anchor="end">0</text>` : '';
  const lastLbl = `<text class="xl last" x="${Math.min(g.x1 - 6, Math.max(g.x0 + 10, end.x)).toFixed(1)}" y="${g.ly}">${rtHm(last)}</text>`;

  const svg = `<svg class="cvd" viewBox="0 0 ${g.W} ${g.H}" width="${g.W}" height="${g.H}" role="img" aria-label="Grafik CVD dan net per menit">
    ${nodata}
    <line class="gl" x1="${g.x0}" x2="${g.x1}" y1="${g.y0}" y2="${g.y0}"/><line class="gl" x1="${g.x0}" x2="${g.x1}" y1="${g.y1}" y2="${g.y1}"/>
    <path class="ar ${sign}" d="${area}"/><line class="zero" x1="${g.x0}" x2="${g.x1}" y1="${y0.toFixed(1)}" y2="${y0.toFixed(1)}"/>
    <path class="ln" d="${line}"/>
    <text class="sub" x="${g.x0 + 2}" y="${g.by0 + 8}">Net per menit</text>
    <line class="gl" x1="${g.x0}" x2="${g.x1}" y1="${yc}" y2="${yc}"/>${bars}${brk}
    <line id="cvdX" class="cross" y1="${g.y0}" y2="${g.by1}" hidden/><circle id="cvdDot" class="dot" r="3" hidden/>
    ${badge}${zero}${xl}${lastLbl}
  </svg>`;
  return { svg, pts: P, geom: g, a, b };
}
