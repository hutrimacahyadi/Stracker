// Layar Pengaturan (React). Hanya tampilan: app.js, theme.js, dan onboarding.js tetap mengisi elemen lewat id.
// Karena itu: input sengaja tidak dikontrol React, semua panel tetap terpasang, dan atribut yang diubah
// kode lama (hidden, checked, value, teks status) tidak boleh dijadikan state.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

const Card = ({ title, note, action, children, ...rest }) => (
  <div className="rs-card" {...rest}>
    <div className="rs-head"><div><h2>{title}</h2>{note && <p>{note}</p>}</div>{action}</div>
    {children}
  </div>
);
const Num = ({ id, label, unit, min, max, step }) => (
  <label className="rs-row"><span>{label}</span>
    <span className="rs-num"><input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} /><i>{unit}</i></span>
  </label>
);
const Switch = ({ id, label }) => (
  <label className="rs-row"><span>{label}</span><input type="checkbox" className="sw" id={id} /></label>
);

const TABS = [['alert', 'Alert'], ['extra', 'Tambahan'], ['support', 'Support'], ['trade', 'Trade']];

function Hot() {
  const [tab, setTab] = useState('alert');
  const panel = (key, note, children) => (
    <div className="rs-panel" role="tabpanel" id={`rs-${key}`} hidden={tab !== key}><p className="rs-note">{note}</p>{children}</div>
  );
  return (
    <Card title="Pengaturan Hot" note="Tersimpan otomatis."
      action={<button type="button" id="hotCfgReset" className="ghost">Kembalikan default</button>}>
      <div className="mk-seg" role="tablist" aria-label="Bagian pengaturan Hot">
        {TABS.map(([key, name]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} aria-controls={`rs-${key}`}
            className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{name}</button>
        ))}
      </div>
      {panel('alert', 'Seberapa besar gerakan harga dianggap hot.', <>
        <Num id="hotMinPct" label="Naik harian minimal" unit="%" min="0.5" max="50" step="0.5" />
        <Num id="hotJumpPct" label="Lonjakan ±3 menit minimal" unit="%" min="0.2" max="20" step="0.1" />
      </>)}
      {panel('extra', 'Whale, volume anomali, dan jual besar-besaran.', <>
        <Switch id="hotUseWhale" label="Alert whale: masuk besar, pertukaran barang, distribusi" />
        <div id="hotWhaleCfg"><Num id="hotWhaleMin" label="Whale: nilai minimal" unit="Rp juta" min="50" max="100000" step="50" /></div>
        <Switch id="hotUseVol" label="Alert volume beli anomali & transaksi melonjak" />
        <Switch id="hotUseDump" label="Alert jual besar-besaran" />
        <div id="hotVolCfg">
          <Num id="hotVolMult" label="Volume minimal dari rata-rata per menit" unit="×" min="2" max="50" step="0.5" />
          <Num id="hotVolMin" label="Nilai minimal" unit="Rp juta" min="10" max="100000" step="10" />
        </div>
      </>)}
      {panel('support', 'Kriteria mantul, mendekati, dan jebol.', <>
        <Num id="hotSupNear" label="Mendekati: maksimal di atas support" unit="%" min="0.5" max="15" step="0.5" />
        <Num id="hotSupBounce" label="Mantul: naik dari titik terendah minimal" unit="%" min="0.5" max="20" step="0.5" />
        <Num id="hotSupDays" label="Cek sentuhan dalam" unit="hari bursa" min="1" max="12" step="1" />
        <Num id="hotSupBreak" label="Jebol: harga di bawah support minimal" unit="%" min="0.2" max="10" step="0.2" />
        <Switch id="hotSupBg" label="Cari otomatis di latar belakang + alert “Mantul”" />
        <Switch id="hotSupAlertNear" label="Alert juga untuk “Mendekati” (bisa sering)" />
        <Switch id="hotSupWatch" label="Otomatis masukkan saham di area support ke Pantauan support" />
        <Switch id="hotSupMkt" label="Ikut periksa saham hasil scan Hot (top gainer/loser)" />
      </>)}
      {panel('trade', 'Rencana scalping: stop, target, biaya, dan risiko.', <>
        <Num id="hotStopTk" label="Stop" unit="tick" min="1" max="30" step="1" />
        <Num id="hotRR" label="Target R:R" unit="× stop" min="1" max="5" step="0.1" />
        <Num id="hotFee" label="Biaya beli + jual" unit="%" min="0" max="2" step="0.05" />
        <Num id="hotRisk" label="Risiko per trade (0 = mati)" unit="Rp" min="0" max="1000000000" step="10000" />
        <Num id="hotFadeTk" label="Fade: turun minimal" unit="tick" min="1" max="20" step="1" />
      </>)}
    </Card>
  );
}

const Settings = () => (<>
  <Card title="Akun Stockbit" note="Sesi yang dipakai semua data pasar.">
    <div className="rs-row">
      <div id="tokenStatus" className="token"><span className="dot" /><span id="tokenText">…</span></div>
      <button type="button" id="signOutBtn" className="ghost danger">Sign out</button>
    </div>
    <p className="rs-note">Sign out menghapus sesi di perangkat ini. Watchlist dan pengaturan tetap tersimpan.</p>
  </Card>
  <Card title="Tampilan">
    <div className="mk-seg" id="themeSeg" role="radiogroup" aria-label="Tema">
      {[['system', 'Sistem'], ['light', 'Terang'], ['dark', 'Gelap']].map(([v, name]) =>
        <button key={v} type="button" role="radio" aria-checked="false" data-theme-pref={v}>{name}</button>)}
    </div>
    <p className="rs-note" id="themeNote" />
  </Card>
  <Hot />
  <Card title="Pembaruan" id="updCard" hidden>
    <p className="rs-note" id="updVer" />
    <div id="updMsg" className="small" role="status" />
    <button type="button" id="updBtn" className="ghost">Cek pembaruan</button>
    <button type="button" id="updGo" className="primary" hidden />
    <p className="rs-note">Grafik memakai <a href="https://www.tradingview.com/" target="_blank" rel="noopener">TradingView</a> Lightweight Charts™.</p>
  </Card>
</>);

const host = document.getElementById('tab-settings');
// flushSync: elemen harus sudah ada sebelum app.js (module berikutnya) mencari id-nya.
flushSync(() => createRoot(host).render(<Settings />));
