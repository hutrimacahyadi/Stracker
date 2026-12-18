// Empat daftar di tab Pasar: Top Gainer, Top Loser dan Net Foreign Buy/Sell (rekap harian market mover Stockbit).
import { fetchMarketMovers } from './stockbit.js';

const N = 5;
let day = null, seen = 0, at = 0, lastDraw = 0, gainer = [], loser = [], beli = [], jual = [], err = '';
const num = (v, d = 0) => v.toLocaleString('id-ID', { maximumFractionDigits: d });
const rp = (v) => (Math.abs(v) >= 1e9 ? `${num(v / 1e9, 1)} M` : `${num(v / 1e6, 1)} Jt`);
export function renderTop(anchor) {
  if (Date.now() - at > 15000) {         // keempat daftar cukup tiap 15 detik
    at = Date.now();
    Promise.all(['gainer', 'loser', 'nfbuy', 'nfsell'].map((k) => fetchMarketMovers(k).catch((e) => { err = e.message; return []; })))
      .then(([g, l, b, j]) => { gainer = g; loser = l; beli = b; jual = j; if (g.length && l.length && b.length && j.length) err = ''; });
  }
  if (Date.now() - lastDraw < 1000) return;
  lastDraw = Date.now();
  let box = document.querySelector('#mkTop4');
  if (!box) {
    anchor.insertAdjacentHTML('afterend', '<div id="mkTop4"></div>');
    box = document.querySelector('#mkTop4');
  }
  // Panjang bar dibandingkan dengan nilai terbesar di pasangan yang sama
  const pair = (judul, a, b, ambil, teks) => {
    const max = Math.max(1e-9, ...[...a[1], ...b[1]].slice(0).map((x) => Math.abs(ambil(x) ?? 0)));
    const kolom = ([nama, list], kls) => `<div><div class="mv-h ${kls}">${nama}</div>${list.slice(0, N).map((x) => `<div class="mv-row ${kls}" data-mk-sym="${x.symbol}"><i style="width:${(Math.abs(ambil(x) ?? 0) / max * 100).toFixed(0)}%"></i><b>${x.symbol}</b><span class="muted">${num(x.price)}</span><span>${ambil(x) === null ? '-' : teks(ambil(x))}</span></div>`).join('') || '<div class="small muted">Belum ada data.</div>'}</div>`;
    return `<section class="mv"><h3>${judul}</h3><div class="mv-pair">${kolom(a, 'up')}${kolom(b, 'dn')}</div></section>`;
  };
  box.innerHTML = pair('Pergerakan harga', ['Top Gainer', gainer.slice(0, N)], ['Top Loser', loser.slice(0, N)], (x) => x.pct, (v) => `${v > 0 ? '+' : ''}${num(v, 2)}%`)
    + pair('Dana asing', ['Net Foreign Buy', beli.slice(0, N)], ['Net Foreign Sell', jual.slice(0, N)], (x) => x.foreign, (v) => rp(Math.abs(v)))
    + (err ? `<div class="small muted">${err.replace(/[<>&]/g, '')}</div>` : '');
}
