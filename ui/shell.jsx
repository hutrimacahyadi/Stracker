// Header, navigasi, dan panel watchlist (React). Struktur sama dengan HTML lama; perilakunya tetap di
// app.js dan lib/navbar.js lewat id/kelas. Sengaja tanpa state agar perubahan dari kode itu tidak tertimpa.
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

const Header = () => (<>
    <div className="topbar-in">
      <div className="hd-left">
      <button type="button" id="anBack" className="an-back" aria-label="Kembali ke Pasar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg><span>Informasi saham</span></button>
      <div className="brand"><svg className="logo-svg" role="img" aria-label="Stracker" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect x="4" y="4" width="120" height="120" rx="32" fill="#2A3140"/><path d="M95 34H52L33 61h43z M95 67H52L33 94h43z" fill="#35D39C"/></svg><span className="brand-txt"><b className="brand-name" id="hello">Halo, User</b><small id="helloSub"></small></span></div>
      <div className="hd-search" id="hdSearch">
        <form id="form" className="hd-form" autoComplete="off" role="search">
          <input id="emiten" type="text" placeholder="Cari kode saham" maxLength="6" spellCheck={false} enterKeyHint="search" aria-label="Kode saham" />
          <button id="go" type="submit" className="hd-go" title="Analisa" aria-label="Analisa"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg></button>
        </form>
        <div id="searchHist" className="search-hist hd-hist"></div>
      </div>
    </div>
      <nav className="tabs" id="mainTabs" aria-label="Menu utama">
        <span className="nv-ind" id="navInd" aria-hidden="true"><i className="nv-bar"></i></span>
        <button type="button" className="tab active" data-tab="pasar" aria-label="Pasar"><span className="nv-ic"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path pathLength="1" d="M3 12h4l2.5-6 4 12 2.5-6H21"/></svg></span><span className="nv-lb">Pasar</span></button>
        <button type="button" className="tab" data-tab="hot" aria-label="Hot"><span className="nv-ic"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path pathLength="1" d="M12 3c.6 3.2 4.8 5.2 4.8 9.6A4.8 4.8 0 0 1 12 17.4a4.8 4.8 0 0 1-4.8-4.8c0-1.9.9-3.1 1.9-4 .1 1.9 1 2.9 2.2 2.9C11 8.4 10.6 5.8 12 3Z"/><path pathLength="1" d="M9 21h6"/></svg><span id="hotCount" className="count" hidden></span></span><span className="nv-lb">Hot</span></button>
        <button type="button" className="tab" data-tab="analisis" aria-label="Analisis"><span className="nv-ic"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path pathLength="1" d="M4 4v16h16"/><path pathLength="1" d="m8 15 3.2-4.2 3 2.2L19 7"/></svg></span><span className="nv-lb">Analisis</span></button>
        <button type="button" className="tab" data-tab="screener" aria-label="Screener"><span className="nv-ic"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path pathLength="1" d="M4 5h16l-6 7.2V19l-4 2v-8.8L4 5Z"/></svg></span><span className="nv-lb">Screener</span></button>
        <button type="button" className="tab" data-tab="settings" aria-label="Pengaturan"><span className="nv-ic"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle pathLength="1" cx="12" cy="12" r="3"/><path pathLength="1" d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg></span><span className="nv-lb">Pengaturan</span></button>
      </nav>
      <div className="hd-right">
        <button type="button" id="wlBtn" className="hd-ic" aria-label="Watchlist" aria-haspopup="dialog" aria-expanded="false" aria-controls="wlPanel" title="Watchlist"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m12 3.6 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.8l5.9-.9L12 3.6Z"/></svg></button>
      </div>
    </div>
  </>);

const Watchlist = () => (<>
    <div className="wl-head"><b>Watchlist</b><button type="button" id="wlClose" className="ghost" aria-label="Tutup">✕</button></div>
      <div className="toolbar card">
        <div className="row grow">
          <select id="wlGroup"></select>
          <button id="wlReload" className="ghost" title="Muat ulang">↻</button>
        </div>
        <form id="wlAddForm" className="row" autoComplete="off">
          <input id="wlAddSymbol" type="text" placeholder="Tambah saham, mis. BBCA" maxLength="6" spellCheck={false} />
          <button type="submit" className="primary add">+ Tambah</button>
        </form>
      </div>
      <div id="wlMsg"></div>
      <div id="wlList" className="list cols"></div>
      <button type="button" id="wlMore" className="ghost wide-btn" hidden>Tampilkan 5 lagi</button>
  </>);

flushSync(() => {
  createRoot(document.querySelector('header.topbar')).render(<Header />);
  createRoot(document.getElementById('wlPanel')).render(<Watchlist />);
});
