// Kerangka layar Pasar, Hot, dan Analisis (React). Isinya diisi app.js dan lib/*.js lewat id/kelas,
// jadi komponen ini sengaja tanpa state.
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

const Pasar = () => (<>
      <div id="mkMsg"></div>
      
      <section className="mi" id="mkIdx" aria-label="IHSG">
        <div className="mi-top">
          <div className="mi-id"><span className="mi-flag" aria-hidden="true"></span><b>IHSG</b><span className="mi-st" id="miStatus"></span></div>
        </div>
        <div id="miBody"><div className="muted small"><span className="spin"></span>Memuat IHSG…</div></div>
      </section>
      <div id="mkTop" className="mk-topstrip"></div>
      <section className="mk-flow" data-view="big">
        <div className="mk-fhead">
          <div className="mk-sech">Order flow <span className="tip" tabIndex="0" data-tip="Satu layar untuk memantau arus transaksi seluruh saham: TradeBook Scanner (momentum pembeli per slot waktu), Peta fase (kelompok saham menurut arus HAKA/HAKI dan harga), HAKA/HAKI besar (uang masuk mendadak di atas nominal yang Anda tentukan). Klik kode saham mana pun untuk cek kondisi akumulasinya.">ⓘ</span></div>
          <span id="mkPhCalm" className="muted small"></span>
        </div>
        <div id="mkPress" className="mk-press"><div className="muted small mk-pr-empty">Menunggu transaksi…</div></div>
        <div className="mk-seg" id="mkViews" role="tablist" aria-label="Tampilan order flow">
          <button type="button" className="active" role="tab" aria-selected="true" data-mk-view="big" title="Transaksi HAKA/HAKI besar">Besar</button>{' '}<button type="button" role="tab" aria-selected="false" data-mk-view="phase" title="Peta fase saham">Fase</button>{' '}<button type="button" role="tab" aria-selected="false" data-mk-view="tb">Momentum</button>{' '}<button type="button" role="tab" aria-selected="false" data-mk-view="day" title="Akumulasi dan distribusi seharian">Seharian</button>
        </div>
        <div className="mk-fbody">
          <div className="mk-views">
            <div className="rtcard mk-view" data-mkv="big">
              <div className="mk-bighead">
                <div className="mk-seg mk-bigseg" id="mkBigSide" role="group" aria-label="Sisi transaksi"><button type="button" className="active" data-mk-big="buy">HAKA</button><button type="button" data-mk-big="sell">HAKI</button></div>
                <label className="mk-min" data-tip="Nominal minimum per transaksi (juta rupiah). Ketik angka sendiri atau pilih dari daftar."><span>≥ Rp</span><input id="mkBigMin" type="number" min="1" step="5" defaultValue="20" list="mkBigPre" /><span>jt</span></label>
                <datalist id="mkBigPre"><option value="10"></option><option value="20"></option><option value="50"></option><option value="100"></option><option value="500"></option></datalist>
              </div>
              <div id="mkBig" className="rt-b"></div>
            </div>
            <div className="rtcard mk-view" data-mkv="phase"><div className="mk-phgrid"><div className="mk-phmain">
              <div className="rt-h"><div className="rt-t"><span>Peta fase sekarang<span className="tip" tabIndex="0" data-tip="Setiap saham di feed dikelompokkan ke satu fase dari arus HAKA/HAKI dan pergerakan harga 15 menit terakhir (papan reguler). Skor 0–100 = kekuatan arus + besar nilai + (harga tenang untuk Akumulasi/Diserap, besar gerakan untuk Habis/Distribusi). Aturan buatan Stracker (heuristik), bukan sinyal beli/jual; angkanya bisa diubah di lib/phasemap.js. Cakupan mengikuti data yang terbaca.">ⓘ</span></span></div></div>
              <div className="rt-b">
                <div id="mkPhBar" className="mk-phbar"></div>
                <div className="chips mk-phtabs" id="mkPhTabs"></div>
                <div id="mkPhHint" className="muted small mk-hint"></div>
                <div id="mkPh"></div>
              </div>
            </div><div className="mk-phradar"><div className="mk-radarbox"><div className="mk-radar"><i className="mk-sweep"></i><svg id="mkRadar" viewBox="-130 -130 260 260" role="img" aria-label="Radar fase saham"></svg></div><div id="mkLegend" className="mk-legend"></div></div></div></div></div>
            <div className="rtcard mk-view" data-mkv="tb">
              <div className="rt-h"><div className="rt-t"><span>TradeBook Scanner<span className="tip" tabIndex="0" data-tip="Mencari momentum pembeli: tiap kotak = satu slot waktu (lebar slot diatur di Hot → Pengaturan, bawaan 10 menit). Hijau = porsi beli ≥ ambang. Beruntun = jumlah slot hijau berturut-turut sampai sekarang. 3–5× beruntun = zona entry bertahap; 6× atau lebih berarti sudah lama berjalan (rawan telat). Datanya dari saham yang discan Hot (±40), jadi scan Hot harus aktif. Penyaring, bukan prediksi.">ⓘ</span></span></div><span id="mkTbRule" className="muted small"></span></div>
              <div className="chips mk-tbf" id="mkTbF"><button type="button" className="chip active" data-mk-tb="all">Semua ≥ min</button><button type="button" className="chip" data-mk-tb="zone">3–5× (entry bertahap)</button></div>
              <div id="mkTb"></div>
            </div>
            <div className="rtcard mk-view" data-mkv="day">
              <div className="rt-h"><div className="rt-t"><span>Akumulasi &amp; Distribusi Seharian<span className="tip" tabIndex="0" data-tip="Total sejak pembukaan: porsi beli ≥ 60%, nilai ≥ Rp1 miliar, minimal 30 menit ada transaksi, harga −2% s.d. +5% dari harga buka. Distribusi: porsi beli ≤ 40% dan harga maksimal +1%. Saham yang tidak lagi memenuhi dihapus dari daftar. Butuh scan Hot aktif. Sebagian besar angka adalah perkiraan dari candle 1 menit.">ⓘ</span></span></div><span className="muted small">sejak buka · kolom Beli = porsi beli</span></div>
              <div className="chips mk-tbf"><button type="button" className="chip active" data-mk-day="acc">Akumulasi</button><button type="button" className="chip" data-mk-day="dist">Distribusi</button></div>
              <div id="mkDay"></div>
            </div>
          </div>
        </div>
      </section>
      <aside id="mkDetail" className="mk-drawer" hidden aria-label="Cek kondisi akumulasi"></aside>
    </>);

const Hot = () => (<>
      <div id="hotStatus" className="hotstatus muted small"></div>

      <div className="chips hsubnav" id="hotSub"><button type="button" className="chip active" data-hsub="radar">Peluang</button><button type="button" className="chip" data-hsub="alert">Alert</button></div>
<div className="hsub active" data-hsub="radar" data-pl="now">
<div className="pl-sum" id="plSum" role="group" aria-label="Ringkasan peluang"></div>
<div className="mk-seg pl-seg" id="plSeg" role="tablist" aria-label="Jenis peluang"><button type="button" className="active" role="tab" aria-selected="true" data-pl-go="now">🔥 Sedang ramai</button><button type="button" role="tab" aria-selected="false" data-pl-go="sup">🧲 Dekat support</button></div>
<div className="block pl-pane" data-pl-pane="now" data-feat="now" data-label="🔥 Sedang ramai">
        <div className="sectitle">Sedang ramai <span className="muted" id="hotNowInfo"></span></div>
        <div className="chips" id="hotSort">
          <button type="button" className="chip active" data-sort="score" title="Gabungan lonjakan cepat, volume beli, tekanan bid, dan kenaikan harian">Paling kuat</button>{' '}<button type="button" className="chip" data-sort="pct">% Hari ini</button>
        </div>
        <div id="hotNow" className="list"></div>
        <button type="button" id="hotMore" className="ghost wide-btn" hidden>Tampilkan 5 lagi</button>
      </div>
<div className="block pl-pane" data-pl-pane="sup" data-feat="sup" data-label="🧲 Dekat support">
        <div className="row between suphead">
          <div className="sectitle">Dekat support <span className="muted" id="supInfo"></span></div>
          <button type="button" id="supScan" className="ghost">Cari sekarang</button>
        </div>
        <div className="chips" id="supTabs">
          <button type="button" className="chip active" data-sup="all">Semua</button>{' '}<button type="button" className="chip" data-sup="good" title="Setup dengan nilai tertinggi: R:R bagus, tren searah, support teruji">✓ Menarik</button>{' '}<button type="button" className="chip" data-sup="bounce" title="Sudah menyentuh support lalu naik lagi">Mantul</button>{' '}<button type="button" className="chip" data-sup="near" title="Harga tinggal sedikit di atas support">Mendekati</button>
        </div>
        <div id="supStatus" className="muted small"></div>
        <div id="supList" className="list suplist"></div>
        <button type="button" id="supMore" className="ghost wide-btn" hidden>Tampilkan 5 lagi</button>
        <details className="hdet help"><summary>ⓘ Cara membaca</summary><div id="supNote" className="small muted"></div></details>
      </div>
</div>
<div className="hsub" data-hsub="alert">
<div className="block">
        <div className="sectitle">Evaluasi alert <span className="muted" id="evalInfo"></span></div>
        <div className="chips" id="evalH">
          <button type="button" className="chip" data-h="5">+5 mnt</button>{' '}<button type="button" className="chip active" data-h="15">+15 mnt</button>{' '}<button type="button" className="chip" data-h="30">+30 mnt</button>
        </div>
        <div className="chips" id="evalF">
          <button type="button" className="chip active" data-f="0" title="Alert yang dikirim ke kamu">Lolos filter</button>{' '}<button type="button" className="chip" data-f="1" title="Alert yang ditahan filter likuiditas & kualitas (tetap dilacak untuk perbandingan)">Disaring</button>
        </div>
        <div id="evalBox"></div>
        <div id="evalNote" className="muted small"></div>
        <button type="button" id="evalReset" className="ghost wide-btn" hidden>Reset evaluasi</button>
      </div>
<div className="block">
        <div className="sectitle">Riwayat alert <span className="muted" id="hotAlertsInfo"></span></div>
        <div id="hotAlerts" className="list"></div>
        <button type="button" id="hotAlertsMore" className="ghost wide-btn" hidden>Tampilkan 5 lagi</button>
      </div>
</div>

<div hidden>

<div className="block" data-feat="flow" data-label="🔁 Beruntun">
        <div className="sectitle">Akumulasi & distribusi <span className="muted" id="flowInfo"></span></div>
        <details className="hdet help"><summary>ⓘ Cara membaca</summary><div className="small muted" id="flowRule"></div><div className="small muted" id="flowNote"></div></details>
        <div className="chips" id="flowTabs">
          <button type="button" className="chip active" data-flow="all">Semua</button>{' '}<button type="button" className="chip" data-flow="acc" title="HAKA dominan: indikasi akumulasi">Akumulasi</button>{' '}<button type="button" className="chip" data-flow="dist" title="HAKI dominan: indikasi distribusi">Distribusi</button>
        </div>
        <div id="flowList" className="tbl"></div>
        <button type="button" id="flowMore" className="ghost wide-btn" hidden>Tampilkan 5 lagi</button>
      </div>
<div className="block" data-feat="big" data-label="⚡ Transaksi besar">
        <div className="sectitle">Transaksi besar <span className="muted" id="bigInfo"></span></div>
        <details className="hdet help"><summary>ⓘ Cara membaca</summary><div className="small muted" id="bigNote"></div><div className="small muted" id="brkNote"></div></details>
        <div className="row between">
          <div className="chips" id="bigTabs">
            <button type="button" className="chip active" data-big="haka" title="Beli agresif besar (perkiraan dari candle naik)">HAKA besar</button>{' '}<button type="button" className="chip" data-big="haki" title="Jual agresif besar (perkiraan dari candle turun)">HAKI besar</button>
          </div>
          <span className="small" id="bigSum"></span>
        </div>
        <div id="bigList" className="tbl"></div>
      </div>

<div className="block" data-feat="sw" data-label="👁 Pantauan">
        <div className="sectitle">👁 Pantauan support <span className="muted" id="swInfo"></span></div>
        <details className="hdet help"><summary>ⓘ Cara membaca</summary><div id="swNote" className="small muted"></div></details>
        <div id="swList" className="list"></div>
        <button type="button" id="swMore" className="ghost wide-btn" hidden>Tampilkan 5 lagi</button>
      </div>
<div className="block" data-feat="mkt" data-label="📊 Market">
        <div className="sectitle">📊 Pergerakan market <span className="muted" id="mktInfo"></span></div>
        <div className="chips" id="mktTabs">
          <button type="button" className="chip active" data-mkt="gainer">📈 Top Gainer</button>{' '}<button type="button" className="chip" data-mkt="loser">📉 Top Loser</button>{' '}<button type="button" className="chip" data-mkt="surge">💥 Transaksi melonjak</button>{' '}<button type="button" className="chip" data-mkt="dump">🔻 Jual besar-besaran</button>{' '}<button type="button" className="chip" data-mkt="whale">🐋 Whale</button>
        </div>
        <details className="hdet help"><summary>ⓘ Cara membaca</summary><div id="mktNote" className="small muted"></div></details>
        <div id="mktList" className="list"></div>
        <button type="button" id="mktMore" className="ghost wide-btn" hidden>Tampilkan 5 lagi</button>
      </div>
<div className="block" data-feat="tb" data-label="📚 TradeBook">
        <div className="sectitle">📚 TradeBook Scanner <span className="muted" id="tbInfo"></span></div>
        <details className="hdet help"><summary>ⓘ Cara membaca</summary><div className="small muted" id="tbRule"></div><div className="small muted" id="tbNote"></div></details>
        <div id="tbList" className="tbl"></div>
        <button type="button" id="tbMore" className="ghost wide-btn" hidden>Tampilkan 5 lagi</button>
      </div>
<div className="block" data-feat="pin" data-label="📌 Pin cepat">
        <div className="sectitle">📌 Pantauan cepat <span className="muted sub">· refresh 5 dtk</span></div>
        <form id="pinForm" className="row" autoComplete="off">
          <input id="pinSymbol" type="text" placeholder="Pin saham, mis. BBCA (maks. 3)" maxLength="6" spellCheck={false} />
          <button type="submit" className="ghost">+ Pin</button>
        </form>
        <div id="pinMsg"></div>
        <div id="pinList" className="list"></div>
      </div>
</div>
</>);

const Analisis = () => (<>
      <div id="msg"></div>

      <div id="anBody" className="an-body is-index" data-grp="ringkas" hidden>
        <div id="symHead"></div>
        <div id="anHero"></div>
        <div id="anStats"></div>
        <div className="an-nav">
          <div id="anView" className="chips an-view only-stock" role="group" aria-label="Jenis analisis">
            <button type="button" className="chip active" data-view="tek">📈 Teknikal</button>{' '}<button type="button" className="chip" data-view="fund">🏢 Fundamental</button>
          </div>
          
          <div id="anGrp" className="an-grp" role="tablist" aria-label="Bagian analisis">
            <span className="ag-ind" aria-hidden="true"></span>{' '}<button type="button" className="ag active" data-grp="ringkas" role="tab" aria-selected="true">Ringkasan</button>{' '}<button type="button" className="ag only-stock" data-grp="target" role="tab" aria-selected="false">Target</button>{' '}<button type="button" className="ag only-stock" data-grp="bubble" role="tab" aria-selected="false">Bubble Tape</button>{' '}<button type="button" className="ag only-stock" data-grp="rt" role="tab" aria-selected="false">Running Trade</button>{' '}<button type="button" className="ag only-stock" data-grp="fp" role="tab" aria-selected="false">Footprint</button>{' '}<button type="button" className="ag only-stock" data-grp="broker" role="tab" aria-selected="false">Broker</button>{' '}<button type="button" className="ag" data-grp="musiman" role="tab" aria-selected="false">Musiman</button>
          </div>
        </div>

        <div className="an-grid" data-grp="ringkas">
          <div className="an-main">
            
            <section id="sec-chart" className="block panel">
              <div className="tv">
                <div className="tv-bar">
                  <div className="blk-title">Chart</div>
                  <div className="chips" id="rangeChips">
                  <button type="button" className="chip" data-range="1D">1D</button>{' '}<button type="button" className="chip" data-range="1W">1W</button>{' '}<button type="button" className="chip" data-range="1M">1M</button>{' '}<button type="button" className="chip" data-range="3M">3M</button>{' '}<button type="button" className="chip detail-only" data-range="6M">6M</button>{' '}<button type="button" className="chip" data-range="YTD">YTD</button>{' '}<button type="button" className="chip active" data-range="1Y">1Y</button>{' '}<button type="button" className="chip" data-range="3Y">3Y</button>{' '}<button type="button" className="chip" data-range="5Y">5Y</button>{' '}<button type="button" className="chip detail-only" data-range="ALL">Semua</button>
                </div>
                  <div className="chips" id="intervalChips" hidden>
                  <button type="button" className="chip" data-interval="1">1 mnt</button>{' '}<button type="button" className="chip active" data-interval="5">5 mnt</button>{' '}<button type="button" className="chip" data-interval="15">15 mnt</button>
                </div>
                  <details className="menu"><summary>Indikator</summary><div className="pop"><div className="chips" id="toggleChips">
                  <button type="button" className="chip active" data-toggle="ma20">MA20</button>{' '}<button type="button" className="chip active" data-toggle="ma50">MA50</button>{' '}<button type="button" className="chip" data-toggle="ma200">MA200</button>{' '}<button type="button" className="chip active" data-toggle="volume">Vol</button>{' '}<button type="button" className="chip only-stock" data-toggle="nf">Net Foreign</button>{' '}<button type="button" className="chip" data-toggle="rsi">RSI</button>{' '}<button type="button" className="chip" data-toggle="macd">MACD</button>{' '}<button type="button" className="chip only-stock active" data-toggle="levels">Target</button>
                </div></div></details>
                  <details className="menu" id="autoToolsBox"><summary>Analisis otomatis</summary><div className="pop"><div id="autoTools" className="autotools">
                  <label className="tool"><span><b>Pola chart</b><small>Segitiga, baji, channel, double top/bottom, lengkap dengan targetnya</small></span><input type="checkbox" className="sw" data-toggle="pattern" defaultChecked /></label>{' '}<label className="tool"><span><b>Support &amp; Resistance</b><small>Garis harga yang sering jadi pantulan</small></span><input type="checkbox" className="sw" data-toggle="sr" defaultChecked /></label>{' '}<label className="tool"><span><b>Trendline</b><small>Garis miring atas dan bawah</small></span><input type="checkbox" className="sw" data-toggle="tl" defaultChecked /></label>{' '}<label className="tool"><span><b>Zona ambil untung &amp; beli</b><small>Area pushback (kuning) dan pullback (hijau) hasil gabungan level</small></span><input type="checkbox" className="sw" data-toggle="zone" defaultChecked /></label>{' '}<label className="tool"><span><b>Gap</b><small>Celah harga yang belum tertutup</small></span><input type="checkbox" className="sw" data-toggle="gap" defaultChecked /></label>{' '}<label className="tool"><span><b>Pola candle</b><small>Hammer, shooting star, engulfing</small></span><input type="checkbox" className="sw" data-toggle="cdl" /></label>
                </div></div></details>
                  <button type="button" className="chip" id="drawBtn" aria-pressed="false">Gambar</button>
                  <div className="tv-acts"><button type="button" className="chip" data-chart-act="shot" title="Unduh PNG" aria-label="Unduh PNG"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg></button><button type="button" className="chip" data-chart-act="copy" title="Salin gambar" aria-label="Salin gambar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 9h11v11H9zM5 15H4V4h11v1"/></svg></button><button type="button" className="chip" data-chart-act="share" title="Bagikan" aria-label="Bagikan"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4M5 13v7h14v-7"/></svg></button><button type="button" className="chip" id="wideBtn" data-chart-act="wide" title="Lebarkan chart" aria-label="Lebarkan chart"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M3 12h18"/></svg></button></div>
                </div>
                <div className="tv-main">
                  <div className="draw-tools" id="drawTools"><button type="button" className="chip active" data-draw="cursor" title="Pilih / geser (Esc)" aria-label="Pilih / geser (Esc)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l6 17 2-7 7-2z"/></svg></button><button type="button" className="chip" data-draw="trend" title="Garis tren" aria-label="Garis tren"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19L19 5M3 19a2 2 0 104 0a2 2 0 10-4 0M17 5a2 2 0 104 0a2 2 0 10-4 0"/></svg></button><button type="button" className="chip" data-draw="ray" title="Sinar" aria-label="Sinar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20L20 4M12 4h8v8"/></svg></button><button type="button" className="chip" data-draw="hline" title="Garis horizontal" aria-label="Garis horizontal"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18"/></svg></button><button type="button" className="chip" data-draw="rect" title="Kotak zona" aria-label="Kotak zona"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v12H4z"/></svg></button><button type="button" className="chip" data-draw="fib" title="Fibonacci" aria-label="Fibonacci"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18M3 10h18M3 14h18M3 19h18"/></svg></button><span className="draw-sep"></span><button type="button" className="chip" data-draw-act="undo" title="Urungkan" aria-label="Urungkan"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7L4 12l5 5M4 12h10a6 6 0 016 6"/></svg></button><button type="button" className="chip" data-draw-act="del" id="drawDel" disabled title="Hapus terpilih (Delete)" aria-label="Hapus terpilih (Delete)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/></svg></button><button type="button" className="chip" data-draw-act="clear" title="Hapus semua gambar" aria-label="Hapus semua gambar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
                  <div id="chartStage"><div id="chartLegend" className="legend small">&nbsp;</div><div id="chartBox"></div></div>
                </div>
                <div className="tv-foot small muted"><span id="drawHint"></span><span id="chartActMsg"></span></div>
                <div id="chartSummary" className="tv-sum"></div>
              </div>
              <div id="chartMsg"></div>
            </section>

            
            <section id="sec-ta" className="block panel">
              <div className="blk-title">Analisis teknikal</div>
              <div id="taBox"></div>
            </section>
          </div>

          <aside className="an-side">
            
            <section id="sec-rec" className="block panel only-index">
              <div className="row between">
                <div className="blk-title">Rekomendasi saham <span className="tip" tabIndex="0" data-tip="Dipindai dari ±45 saham likuid + watchlist lokalmu memakai analisis teknikal harian (tren, support/resistance, RSI, MACD, volume). Yang tampil: tren tidak turun, ada area entry jelas, dan risk:reward minimal 1:1,2. Alat bantu menyaring, bukan ajakan beli.">ⓘ</span></div>
                <button type="button" id="recScan" className="ghost">↻ Pindai</button>
              </div>
              <div className="chips" id="recFilter">
                <button type="button" className="chip active" data-rec="all">Semua</button>{' '}<button type="button" className="chip" data-rec="Dekat support">Dekat support</button>{' '}<button type="button" className="chip" data-rec="Tunggu pullback">Tunggu pullback</button>{' '}<button type="button" className="chip" data-rec="Swing">Swing</button>
              </div>
              <div id="recStatus" className="muted small"></div>
              <div id="recList" className="list"></div>
              <button type="button" id="recMore" className="ghost wide-btn" hidden>Tampilkan 5 lagi</button>
              <div className="muted small">Bukan rekomendasi investasi. Selalu cek fundamental, berita, dan batas risikomu sendiri.</div>
            </section>

            

            
            <section id="sec-ob" className="block panel only-stock">
              <div className="row between">
                <div className="blk-title">Orderbook</div>
                <div className="live-ctl"><select className="liveInt" aria-label="Interval refresh" title="Interval refresh otomatis" defaultValue="2000"><option value="0">Tanpa jeda</option><option value="1000">1 dtk</option><option value="2000">2 dtk</option><option value="3000">3 dtk</option><option value="5000">5 dtk</option></select><button type="button" id="obAuto" className="chip" title="Refresh otomatis saat bursa buka. Klik untuk menjeda.">● Live 2s</button></div>
              </div>
              <div id="obMsg"></div>
              <div id="obView"></div>
            </section>

            
            <section id="sec-tech" className="block panel">
              <div className="blk-title">Ringkasan teknikal <span className="tip" tabIndex="0" data-tip="Indikator dihitung dari candle harian. MA: harga di atas rata-rata = Bullish. MACD: di atas garis sinyal = Bullish. CCI, RSI, StochRSI, Fisher: menandai jenuh beli/jual, bukan sinyal beli atau jual sendirian. Tren volume = volume rata-rata 20 hari dibanding 20 hari sebelumnya.">ⓘ</span></div>
              <div id="techBox"></div>
            </section>
          </aside>
        </div>

    
        <section id="sec-target" className="block panel only-stock" data-grp="target">
          <div className="tgt-bar">
            <div className="tgt-head">
              <div className="blk-title">Target &amp; Broker</div>
              <div className="tgt-sub">Modal bandar, target harga, dan sinyal broker pada rentang tanggal yang dipilih.</div>
            </div>
            <div className="tgt-presets" id="tgtPresets" role="group" aria-label="Rentang cepat">
              <button type="button" className="chip" data-days="0">Hari ini</button>{' '}<button type="button" className="chip" data-days="3">3 hari</button>{' '}<button type="button" className="chip" data-days="7">1 minggu</button>{' '}<button type="button" className="chip" data-days="30">1 bulan</button>{' '}<button type="button" className="chip" data-days="90">3 bulan</button>
            </div>
            <div className="tgt-range">
              <label><span>Dari</span><input id="fromDate" type="date" /></label>{' '}<span className="tgt-arrow" aria-hidden="true">→</span>{' '}<label><span>Sampai</span><input id="toDate" type="date" /></label>
            </div>
            <button type="button" id="recalc" className="ghost tgt-go" title="Hitung ulang target dengan rentang tanggal ini">↻ Hitung</button>
          </div>
          <div id="result"></div>
          <div className="tgt-empty">
            <div><b>Modal bandar</b><span>Broker net beli terbesar beserta harga rata-ratanya.</span></div>
            <div><b>Target realistis &amp; max</b><span>Dihitung dari modal bandar, volume bandar, dan antrean bid/offer.</span></div>
            <div><b>Sinyal broker</b><span>Akumulasi/distribusi 5 broker teratas dan seluruh broker.</span></div>
          </div>
        </section>

        
        <section id="sec-bb" className="block panel only-stock rt-wide" data-grp="bubble">
          <div id="bbBox" hidden>
            <div className="bb-head" id="bbHead"></div>
            <div className="card bb-card" style={{'marginTop': 'var(--gap-s)'}}>
              <div className="row between bb-top">
                <div className="rt-top-l">
                  <div className="bb-title">Bubble Tape <span className="tip" tabIndex="0" data-tip="Tiap gelembung = satu order agresif (transaksi berurutan sisi sama pada detik yang sama digabung). HAKA (isi hijau) = beli yang menyambar antrean jual, HAKI (garis merah) = jual yang menghantam antrean beli. Besar gelembung = nilai rupiah. Cara membaca jejak smart money: (1) gelembung besar yang berulang di sisi yang sama, (2) harga di atas VWAP HAKA = pembeli agresif untung, di bawah VWAP HAKI = penjual menguasai, (3) bandingkan dengan kartu CVD di bawah: CVD naik bersama harga = sehat; harga naik tapi CVD turun = waspada distribusi, (4) POC (pita kuning) = harga paling ramai, sering jadi support/resisten. Penyaring arus, bukan sinyal beli/jual.">ⓘ</span></div>
                  <div className="muted small">Tiap gelembung satu order agresif · besar = nilai rupiah</div>
                </div>
                <div className="chips bb-ctl">
                  <span className="chips" id="bbRange">
                    <button type="button" className="chip active" data-bb-range="0" data-tip="Seluruh transaksi yang terbaca hari ini.">Hari ini</button>{' '}<button type="button" className="chip" data-bb-range="60" data-tip="60 menit bursa terakhir dari data terbaru (jeda siang tidak dihitung). Fase, skor, VWAP dan POC ikut dihitung ulang untuk jendela ini.">60 menit</button>
                  </span>{' '}<button type="button" className="chip active" id="bbLine" data-tip="Garis yang mengikuti naik turun harga: rata-rata harga tertimbang nilai per 3 menit (1 menit pada tampilan 60 menit).">Garis harga</button>{' '}<button type="button" className="chip" id="bbBreathe" data-tip="Gelembung transaksi besar (minimal Rp100 juta, 24 teratas) berdenyut; 8 terbesar juga memancarkan cincin.">Napas</button>{' '}<button type="button" className="chip" id="bbBig" data-tip="Tampilkan hanya order bernilai minimal Rp100 juta (setelah digabung). Matikan untuk melihat semua order.">≥ Rp100 jt</button>{' '}<button type="button" className="chip bb-play" id="bbPlay" data-tip="Putar ulang sesi dari awal sampai data terbaru: gelembung muncul berurutan seperti pita transaksi. Klik lagi untuk berhenti.">▶ Putar ulang sesi</button>
                </div>
              </div>
              <div id="bbLegend" className="bb-legend"></div>
              <div className="bb-wrap">
                <div id="bbChart"></div>
                <div id="bbTip" className="bb-tip" hidden></div>
              </div>
              <ul id="bbIns" className="bb-ins"></ul>
              <div id="bbNote" className="bb-note"></div>
            </div>
          </div>
        </section>

        
        <section id="sec-rt" className="block panel only-stock rt-wide" data-grp="rt">
          <div className="row between rt-top">
            <div className="rt-top-l">
              <div className="blk-title">Running Trade <span className="tip" tabIndex="0" data-tip="Data transaksi per saham dari Stockbit (1 request tiap refresh, 80 transaksi terbaru). Total dan grafik dihitung dari transaksi yang terbaca sejak Stracker mulai memantau saham ini hari ini (disimpan lokal, jadi tidak hilang saat halaman ditutup). Kalau halaman baru dibuka siang hari, bagian pagi bisa kosong. Hanya papan reguler yang masuk hitungan.">ⓘ</span></div>
              <div id="rtStat" className="muted small"></div>
            </div>
            <div className="live-ctl"><select className="liveInt" aria-label="Interval refresh" title="Interval refresh otomatis" defaultValue="2000"><option value="0">Tanpa jeda</option><option value="1000">1 dtk</option><option value="2000">2 dtk</option><option value="3000">3 dtk</option><option value="5000">5 dtk</option></select><button type="button" id="rtAuto" className="chip" data-tip="Refresh otomatis saat bursa buka dan halaman terlihat. Klik untuk menjeda.">● Live 2s</button></div>
          </div>
          <div id="rtMsg"></div>
          <div className="rt-grid">
            <div className="rt-left">
              <div id="rtCvd"></div>
              <div id="rtRatio"></div>
            </div>
            <div id="rtTape" className="card rtcard rt-tapecard" hidden>
              <div className="rt-tapein">
                <div className="rt-h">
                  <div className="rt-t"><span>Transaksi terbaru<span className="tip" tabIndex="0" data-tip="HAKA = transaksi di sisi beli (hijau), HAKI = sisi jual (merah). Baris tebal = minimal 500 lot atau Rp100 jt. Papan selain reguler (mis. NG) diberi tanda kecil dan tidak ikut total. Transaksi baru berkedip sebentar.">ⓘ</span></span></div>
                </div>
                <div className="rt-filters">
                  <div className="chips" id="rtSide">
                    <button type="button" className="chip active" data-rt-side="all">Semua</button>{' '}<button type="button" className="chip" data-rt-side="buy" data-tip="Hanya transaksi sisi beli (HAKA)">HAKA</button>{' '}<button type="button" className="chip" data-rt-side="sell" data-tip="Hanya transaksi sisi jual (HAKI)">HAKI</button>
                  </div>
                  <div className="chips" id="rtLot">
                    <button type="button" className="chip active" data-rt-lot="0">Semua lot</button>{' '}<button type="button" className="chip" data-rt-lot="100">≥ 100</button>{' '}<button type="button" className="chip" data-rt-lot="500">≥ 500</button>{' '}<button type="button" className="chip" data-rt-lot="1000">≥ 1.000</button>
                  </div>
                </div>
                <div id="rtView"></div>
              </div>
            </div>
          </div>
        </section>

        
        <section id="sec-fp" className="block panel only-stock" data-grp="fp">
          <div className="row between rt-top">
            <div className="rt-top-l">
              <div className="blk-title">Footprint <span className="tip" tabIndex="0" data-tip="Rincian lot beli (HAKA, hijau) dan jual (HAKI, merah) di setiap level harga per kolom waktu. Kotak kuning = harga paling ramai di kolom itu. Memakai running trade yang sama dengan panel di atas, jadi tidak ada request tambahan. Klik ⓘ pada tiap kartu untuk penjelasannya.">ⓘ</span></div>
              <div id="fpStat" className="muted small"></div>
            </div>
            <button type="button" id="fpAuto" className="chip" data-tip="Satu pengaturan dengan Running Trade: refresh otomatis saat bursa buka supaya footprint terisi real time. Klik untuk menjeda.">● Live 2s</button>
          </div>
          <div className="fp-ctl">
            <div className="chips" id="fpMode">
              <button type="button" className="chip" data-fp-mode="lot" data-tip="Lot jual × lot beli di setiap harga">Lot</button>{' '}<button type="button" className="chip active" data-fp-mode="delta" data-tip="Lot beli − lot jual di setiap harga">Delta</button>{' '}<button type="button" className="chip" data-fp-mode="vol" data-tip="Total lot (beli + jual) di setiap harga">Volume</button>
            </div>
            <div className="chips"><button type="button" className="chip active" data-fp-est="1" data-tip="Isi menit yang belum terbaca (sebelum Stracker mulai membaca) dengan estimasi dari candle 1 menit, supaya semua harga yang dilewati tampil. Sel estimasi tampil pudar dan bertanda ≈. Matikan untuk melihat data asli saja.">≈ Estimasi</button></div>
            <div className="chips" id="fpTf">
              <button type="button" className="chip" data-fp-tf="5">5 mnt</button>{' '}<button type="button" className="chip" data-fp-tf="15">15 mnt</button>{' '}<button type="button" className="chip" data-fp-tf="30">30 mnt</button>{' '}<button type="button" className="chip active" data-fp-tf="60">60 mnt</button>
            </div>
          </div>
          <div id="fpMsg"></div>
          <div id="fpSum" className="fp-sum"></div>
          <div id="fpGrid" className="fp-scroll"></div>
        </section>

        <div className="an-wide" data-grp="musiman">
          
          <section id="sec-season" className="block panel">
            <div className="row between">
              <div className="blk-title">Pola musiman <span className="muted sub" id="seaInfo"></span><span className="tip" tabIndex="0" data-tip="Return bulanan = penutupan akhir bulan dibanding akhir bulan sebelumnya. AVG = rata-rata return bulan itu di semua tahun. WIN = persentase tahun yang bulan itu naik. Pola masa lalu tidak menjamin masa depan; bulan berjalan belum final.">ⓘ</span></div>
              <div className="seg-legend small" id="seaLegend"></div>
            </div>
            <div id="seaMsg"></div>
            <div id="seaBox" className="hscroll"></div>
          </section>

          
        </div>

        <div className="bro-row only-stock" data-grp="broker">
          <section id="sec-sankey" className="block panel">
            <div className="row between">
              <div className="blk-title">Aliran broker <span className="muted sub" id="skInfo"></span></div>
              <div className="chips" id="skMode"><button type="button" className="chip active" data-mode="val">Nilai</button><button type="button" className="chip" data-mode="lot">Volume</button></div>
            </div>
            <div className="chips" id="skRange"><button type="button" className="chip active" data-n="5">5 hari</button><button type="button" className="chip" data-n="10">10 hari</button><button type="button" className="chip" data-n="20">20 hari</button></div>
            <div className="row between small"><span className="pos">Pembeli</span><b id="skTotal"></b><span className="neg">Penjual</span></div>
            <div id="skBox"></div>
            <div className="muted small">Pasangan pembeli–penjual adalah perkiraan proporsional. Klik broker untuk menyorot.</div>
          </section>
          <section id="sec-bf" className="block panel only-stock">
            <div className="row between">
              <div className="blk-title">Broker flow <span className="muted sub" id="bfInfo"></span><span className="tip" tabIndex="0" data-tip="Akumulasi bersih (beli − jual) per broker dari hari ke hari, dijumlahkan, dibanding harga (garis putus-putus). Sumbernya broker summary harian Stockbit yang hanya memuat broker net beli/jual terbesar, jadi ini perkiraan. Zona ideal = harga sekarang 0–5% di atas harga rata-rata broker net beli terbesar.">ⓘ</span></div>
              <span className="muted small">pilih maks. 5 broker</span>
            </div>
            <div id="bfMsg"></div>
            <div id="bfChips" className="chips"></div>
            <div id="bfLegend" className="legend small"></div>
            <div id="bfChart"></div>
            <div id="bfSum"></div>
          </section>
        </div>

        
        
        <div id="fundView" className="fund-view only-stock">
            <section id="sec-fund" className="block panel only-stock">
              <div className="blk-title">Fundamental</div>
              <div id="fundBox"></div>
            </section>
        <section id="sec-fin" className="block panel only-stock">
          <div className="blk-title">Laporan keuangan <span className="muted sub" id="finInfo"></span><span className="tip" tabIndex="0" data-tip="Angka per kuartal (bukan kumulatif) dalam miliar rupiah (B; juta/M untuk emiten kecil), negatif dalam kurung, EPS dalam rupiah, laba bersih = milik pemilik entitas induk. Blok hijau = tumbuh dibanding kuartal yang sama tahun lalu, merah = turun. Margin bersih = laba bersih ÷ pendapatan.">ⓘ</span></div>
          <div id="finMsg"></div>
          <div id="finBox" className="hscroll"></div>
          <div id="finAnalysis"></div>
        </section>
        </div>
      </div>
    </>);

const History = () => (<>
      <div className="toolbar card">
        <span className="muted small">Disimpan lokal di browser (maks. 100)</span>{' '}<button id="histClear" className="ghost">Hapus semua</button>
      </div>
      <div id="histList" className="list cols"></div>
      <button type="button" id="histMore" className="ghost wide-btn" hidden>Tampilkan 5 lagi</button>
    </>);

flushSync(() => {
  createRoot(document.getElementById('tab-pasar')).render(<Pasar />);
  createRoot(document.getElementById('tab-hot')).render(<Hot />);
  createRoot(document.getElementById('tab-analisis')).render(<Analisis />);
  createRoot(document.getElementById('tab-history')).render(<History />);
});
