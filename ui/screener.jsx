// Layar Screener (React), bagian Quarter Growth. Hanya kerangka: app.js mengisi elemen lewat id,
// lib/screeners.js menambah bilah kategori dan panel lain di section yang sama. Jangan jadikan state.
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

const FILTERS = [['all', 'Semua'], ['rep', 'Sudah lapor', 'Hanya yang sudah melaporkan kuartal terbaru'], ['rev', 'Omzet ikut naik', 'Laba naik dan omzet juga naik']];

const VIEWS = [['qg', 'Quarter Growth'], ['div', 'Dividen'], ['cvd', 'CVD Spike'], ['combo', 'Combo Akumulasi'], ['ins', 'Insider']];

// Panel bersama Dividen, CVD Spike, Combo, dan Insider. lib/screeners.js mengisi elemennya lewat id.
const Other = () => (
  <div className="block qg" id="sx" style={{ display: 'none' }}>
    <div className="qg-head">
      <h2><span id="sxTitle" /> <span className="muted small" id="sxCount" /></h2>
      <p id="sxDesc" />
    </div>
    <div className="qg-actions">
      <button type="button" className="primary" id="sxScan">Pindai sekarang</button>
      <button type="button" className="ghost" id="sxStop">Berhenti</button>
    </div>
    <div className="chips" id="sxSub" />
    <div className="muted small" id="sxStat" role="status" />
    <div className="qgbar" id="sxBar"><span id="sxFill" /></div>
    <div id="sxOut" />
  </div>
);

const Screener = () => (<>
  <div className="mk-seg" id="sxNav" role="tablist" aria-label="Jenis screener">
    {VIEWS.map(([k, name]) => <button key={k} type="button" data-sx={k} className={k === 'qg' ? 'active' : ''}>{name}</button>)}
  </div>
  <Other />
  <div className="block qg">
    <div className="qg-head">
      <h2>Quarter Growth</h2>
      <p>Saham dengan laba kuartal terbaru yang positif dan naik dibanding tahun lalu.</p>
      <span className="muted small" id="qgInfo" />
    </div>
    <div className="qg-actions">
      <button type="button" id="qgScan" className="primary">Pindai sekarang</button>
      <button type="button" id="qgStop" className="ghost" hidden>Berhenti</button>
    </div>
    <div id="qgStatus" className="muted small" role="status" />
    <div className="qgbar" id="qgBar" hidden><span id="qgBarFill" /></div>
    <label className="qgsearch"><span aria-hidden="true">🔍</span><input id="qgSearch" type="search" placeholder="Cari kode atau nama" autoComplete="off" /></label>
    <div className="chips" id="qgFilter">
      {FILTERS.map(([k, name, title]) => <button key={k} type="button" className={k === 'all' ? 'chip active' : 'chip'} data-qgf={k} title={title}>{name}</button>)}
    </div>
    <div className="qg-sort small muted"><span id="qgSortInfo" /><a href="#" id="qgSortReset">Urutan awal</a></div>
    <div className="qgtbl" id="qgTbl" />
    <button type="button" id="qgMore" className="ghost wide-btn" hidden>Tampilkan 50 lagi</button>
    <details className="hdet help"><summary>ⓘ Cara membaca</summary>
<div className="small muted">
            Lolos bila <b>laba bersih kuartal terbaru</b> (milik pemilik entitas induk) positif dan lebih besar dari <b>kuartal yang sama tahun lalu</b>. Laba tahun lalu yang rugi atau nol tidak ikut (itu kasus berbalik positif). <b>Omzet YoY</b> dibandingkan dengan cara yang sama. Kolom <b>Kuartal</b> menunjukkan laporan yang dipakai: emiten yang belum melapor kuartal terbaru tampil dengan kuartal sebelumnya.<br />
            Daftar saham yang dipindai: sekitar 700 kode BEI bawaan, ditambah watchlist, hasil scan Hot, dan kode tambahan di bawah. Pemindaian pertama memakan beberapa menit karena Stockbit dibatasi 1 request per 0,3 detik; hasilnya disimpan dan pemindaian berikutnya hanya memuat yang sudah lewat 12 jam. Harga memakai data orderbook terakhir.<br />
            Laporan bagus bukan jaminan harga naik: cek apakah kenaikannya sudah terlanjur di harga (kolom Chg dan chart) sebelum masuk.
          </div>
          <label className="field qgextra"><span>Kode tambahan (pisahkan dengan spasi atau koma)</span><textarea id="qgExtra" rows={2} placeholder="mis. ABCD EFGH" /></label>
          <button type="button" id="qgExtraSave" className="ghost">Simpan kode tambahan</button>
    </details>
  </div>
</>);

const host = document.getElementById('tab-screener');
flushSync(() => createRoot(host).render(<Screener />));
