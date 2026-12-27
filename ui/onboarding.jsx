// Tampilan onboarding + login (React). Logika sesi tetap di extension/lib/onboarding.js: ia memanggil
// window.StrackerOnboardView(root, props) tiap tampilan berubah. hero/text adalah konstanta dari file itu
// (bukan data pengguna), karena itu aman dipasang sebagai HTML.
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

const Html = ({ as: Tag = 'div', html, ...rest }) => <Tag {...rest} dangerouslySetInnerHTML={{ __html: html }} />;
const Icon = ({ d }) => <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={d} /></svg>;
const Arrow = () => <Icon d="M5 12h14M13 6l6 6-6 6" />;

function View({ mode, msg, msgCls, step, steps, dir, hero, returning, waiting, busy }) {
  if (mode === 'none') return null;
  if (mode === 'splash') return (
    <div className="ob-splash"><img className="ob-logo" src="icons/logo.svg" alt="Stracker" />
      <div className="muted small"><span className="spin" />{msg || 'Memeriksa sesi…'}</div></div>
  );
  if (mode === 'success') return (
    <div className="ob-splash"><div className="ob-ico ob-ok"><Icon d="m5 12.5 4.5 4.5L19 7.5" /></div>
      <b className="ob-title">Berhasil masuk</b><div className="muted small">Menyiapkan Stracker…</div></div>
  );
  const s = steps[step], last = step === steps.length - 1;
  return (
    <div className="ob-card" data-dir={dir} tabIndex={-1}>
      <div className="ob-head">
        <span className="ob-id"><img className="ob-brand" src="icons/logo.svg" alt="" /><b>Stracker</b></span>
        {!last && !returning && <button type="button" className="ob-skip" data-ob="skip">Lewati</button>}
      </div>
      {/* key per langkah: elemen dipasang ulang sehingga animasi geser berjalan lagi */}
      <Html key={`s${step}`} className="ob-stage" data-step={step} html={hero} />
      <div key={`c${step}`} className="ob-copy" data-step={step}>
        <h1 className="ob-title" id="obTitle">{s.title}</h1>
        <Html as="p" className="ob-text" html={s.text} />
        {s.checks && <ul className="ob-ck">{s.checks.map((c) => <li key={c}>{c}</li>)}</ul>}
      </div>
      <div className={`ob-msg small ${msgCls}`} id="obMsg" role="status" aria-live="polite">{msg}</div>
      <div className={returning ? 'ob-foot solo' : 'ob-foot'}>
        {!returning && <div className="ob-dots" aria-hidden="true">{steps.map((x, i) => <i key={x.title} className={i === step ? 'on' : ''} />)}</div>}
        {last
          ? <button key="go" type="button" className="ob-go" data-ob="login" disabled={busy}><span>{waiting ? 'Buka lagi jendela login' : 'Masuk dengan Stockbit'}</span><Arrow /></button>
          : <button key="next" type="button" className="ob-next" data-ob="next" aria-label="Lanjut"><Arrow /></button>}
      </div>
    </div>
  );
}

let view;
window.StrackerOnboardView = (el, props) => {
  view ||= createRoot(el);
  flushSync(() => view.render(<View {...props} />));
};
