// Market movers di halaman awal Pasar: satu kartu, lima tab (Gainer, Loser, Asing Beli, Asing Jual, Ramai).
// Gainer/Loser/Asing dari rekap harian market mover Stockbit (disegarkan tiap 15 dtk); Ramai dari peta fase (jumlah transaksi 15 menit terakhir).
import { fetchMarketMovers } from './stockbit.js';
import { loadData, saveData, savedLabel } from './cache.js';

const N = 10;
const TABS = [['gainer', 'Gainer'], ['loser', 'Loser'], ['nfbuy', 'Asing Beli'], ['nfsell', 'Asing Jual'], ['ramai', 'Ramai']];
const st = { tab: 'gainer', at: 0, lastDraw: 0, err: '', bound: false, ramai: [], data: { gainer: [], loser: [], nfbuy: [], nfsell: [] } };
const num = (v, d = 0) => Number(v).toLocaleString('id-ID', { maximumFractionDigits: d });
const rp = (v) => (Math.abs(v) >= 1e9 ? `${num(v / 1e9, 1)} M` : `${num(v / 1e6, 1)} Jt`);
const clean = (s) => String(s).replace(/[<>&"']/g, '');

function rows() {
  if (st.tab === 'ramai') {
    return st.ramai.slice(0, N).map((x) => ({ sym: x.code, price: x.last, val: x.n, text: `${num(x.n)} trx`, sub: `${x.chg > 0 ? '+' : x.chg < 0 ? '−' : ''}${num(Math.abs(x.chg), 2)}%`, cls: x.chg > 0 ? 'up' : x.chg < 0 ? 'dn' : '' }));
  }
  const list = (st.data[st.tab] || []).slice(0, N);
  if (st.tab === 'gainer' || st.tab === 'loser') {
    return list.map((x) => ({ sym: x.symbol, price: x.price, val: Math.abs(x.pct ?? 0), text: x.pct == null ? '-' : `${x.pct > 0 ? '+' : ''}${num(x.pct, 2)}%`, cls: st.tab === 'gainer' ? 'up' : 'dn' }));
  }
  return list.map((x) => ({ sym: x.symbol, price: x.price, val: Math.abs(x.foreign ?? 0), text: x.foreign == null ? '-' : rp(Math.abs(x.foreign)), cls: st.tab === 'nfbuy' ? 'up' : 'dn' }));
}

function draw(host) {
  st.lastDraw = Date.now();
  const rs = rows(), max = Math.max(1e-9, ...rs.map((r) => r.val));
  const html = `<section class="mm">
    <div class="mm-h"><div class="mk-sech">Market movers</div></div>
    <div class="mk-seg mm-tabs" role="tablist" aria-label="Jenis market movers">${TABS.map(([k, l]) => `<button type="button" role="tab" data-mm-tab="${k}" aria-selected="${k === st.tab}" class="${k === st.tab ? 'active' : ''}">${l}</button>`).join('')}</div>
    <div class="mm-list">${rs.length ? rs.map((r, i) => `<div class="mm-row ${r.cls}" data-mk-sym="${clean(r.sym)}"><i style="width:${(r.val / max * 100).toFixed(0)}%"></i><span class="rk">${i + 1}</span><b>${clean(r.sym)}</b><span class="px">${num(r.price)}</span><span class="val">${r.text}${r.sub ? `<small>${r.sub}</small>` : ''}</span></div>`).join('')
      : `<div class="muted small mm-empty">${st.tab === 'ramai' ? 'Menunggu transaksi…' : 'Belum ada data.'}</div>`}</div>
    ${st.savedAt && st.tab !== 'ramai' ? `<div class="small muted">${savedLabel(st.savedAt)}</div>` : ''}
    ${st.err && st.tab !== 'ramai' ? `<div class="small muted">${clean(st.err)}</div>` : ''}
  </section>`;
  if (host._h === html) return;
  host._h = html; host.innerHTML = html;
}

export function renderTop(host, ramai = []) {
  st.ramai = ramai;
  if (!st.bound) {
    st.bound = true;
    loadData('mm').then((c) => { if (c && !st.fresh) { st.data = c.data; st.savedAt = c.at; draw(host); } });
    host.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mm-tab]');
      if (!b) return;
      e.stopPropagation();
      st.tab = b.dataset.mmTab; draw(host);
    });
  }
  if (Date.now() - st.at > 15000) {
    st.at = Date.now();
    Promise.all(['gainer', 'loser', 'nfbuy', 'nfsell'].map((k) => fetchMarketMovers(k).catch((e) => { st.err = e.message; return null; })))
      .then(([gainer, loser, nfbuy, nfsell]) => {
        const got = { gainer, loser, nfbuy, nfsell };
        for (const [k, v] of Object.entries(got)) if (v?.length) st.data[k] = v;   // gagal / kosong: pertahankan data lama
        if (Object.values(got).every((v) => v?.length)) { st.err = ''; st.savedAt = 0; st.fresh = true; saveData('mm', { at: Date.now(), data: st.data }); }
        draw(host);
      });
  }
  if (Date.now() - st.lastDraw < 1000 && host.firstChild) return;
  draw(host);
}
