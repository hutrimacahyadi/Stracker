// Radar order flow di tab Pasar: tiap titik = satu saham. Sektor = kelompok fase,
// makin tinggi skor makin dekat ke pusat, makin besar nilai transaksi makin besar titiknya.
const GRUP = [ // [kunci, label, warna, sudut awal, sudut akhir] (0 derajat = jam 12, searah jarum jam)
  ['incar', 'Incar', '#3ecf8e', 0, 80],
  ['awasi', 'Awasi', '#e8b04a', 80, 170],
  ['hindari', 'Hindari', '#f08a3c', 170, 280],
  ['netral', 'Netral', '#93a4b8', 280, 360],
];
const MAKS = 30; // batas titik per sektor supaya tetap terbaca
const xy = (r, a) => [(r * Math.sin(a * Math.PI / 180)).toFixed(1), (-r * Math.cos(a * Math.PI / 180)).toFixed(1)];

export function renderRadar(ph, minVal, cari) {
  const svg = document.querySelector('#mkRadar');
  if (!svg) return;
  const kode = String(cari || '').trim().toUpperCase();
  let isi = [30, 65, 100].map((r) => `<circle r="${r}" fill="none" stroke="currentColor" opacity=".15"/>`).join('');
  let ket = '', total = 0;
  const nama = [];
  for (const [k, label, warna, a0, a1] of GRUP) {
    const semua = (ph?.items || []).filter((x) => x.value >= minVal && (k === 'netral' ? x.phase === 'calm' && x.value >= 500e6 : x.tabs.includes(k)))
      .sort((a, b) => b.score - a.score || b.value - a.value);
    total += semua.length;
    const [x0, y0] = xy(100, a0), [lx, ly] = xy(112, (a0 + a1) / 2);
    isi += `<line x2="${x0}" y2="${y0}" stroke="currentColor" opacity=".15"/><text x="${lx}" y="${ly}" fill="${warna}" font-size="8" font-weight="700" text-anchor="middle">${label} ${semua.length}</text>`;
    semua.slice(0, MAKS).forEach((x, i) => {
      // sebaran sudut tetap per urutan supaya titik tidak saling menumpuk
      const sudut = a0 + 7 + ((i * 0.618) % 1) * (a1 - a0 - 14);
      const [px, py] = xy(32 + (i + 0.5) / Math.min(semua.length, MAKS) * 62, sudut);
      const r = Math.min(7, 3 + Math.log10(Math.max(1, x.value / 500e6)) * 2.5).toFixed(1);
      const sorot = kode && x.code.startsWith(kode);
      isi += `<circle cx="${px}" cy="${py}" r="${r}" fill="${warna}" data-mk-sym="${x.code}"${sorot ? ' stroke="#fff" stroke-width="2.5"' : ''}><title>${x.code} · skor ${x.score}</title></circle>`;
      if (sorot || (i < 2 && k !== 'netral')) nama.push(`<text x="${px}" y="${(+py - 8).toFixed(1)}" fill="currentColor" font-size="7.5" font-weight="700" text-anchor="middle" pointer-events="none">${x.code}</text>`);
    });
    ket += `<span style="color:${warna}">● ${label} <b>${semua.length}</b></span>`;
  }
  isi += `${nama.join('')}<circle r="17" fill="var(--card)" stroke="currentColor" stroke-opacity=".3"/><text y="5" fill="currentColor" font-size="14" font-weight="800" text-anchor="middle">${total}</text>`;
  svg.innerHTML = isi;
  document.querySelector('#mkLegend').innerHTML = ket;
}
