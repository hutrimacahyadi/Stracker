// Pengganti service worker (background.js) di Android: pindai lonjakan ("Hot") berkala selama aplikasi hidup.
// Di Chrome desktop ini dijalankan alarm; di sini cukup timer di halaman. Android bisa menghentikan proses
// kapan saja saat aplikasi di latar belakang, jadi notifikasi tidak dijamin saat layar mati.
import { scanOnce } from './lib/hot.js';
import { getHotCfg } from './lib/store.js';

let running = false;
async function tick() {
  if (running) return;
  running = true;
  try { const cfg = await getHotCfg(); if (cfg?.enabled) await scanOnce(); }
  catch (e) { console.warn('hot scan', e); }
  finally { running = false; }
}
setTimeout(tick, 6000);
setInterval(tick, 30000);
