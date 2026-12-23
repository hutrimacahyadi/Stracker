// Penyimpanan lokal: watchlist sendiri + konfigurasi pemantau lonjakan (chrome.storage.local).

export const DEFAULT_HOT_CFG = {
  enabled: true,           // pemantauan selalu aktif (tidak ada tombol on/off)
  minPct: 5,               // naik harian >= X% dianggap "hot"
  jumpPct: 1.5,            // naik >= X% dalam ±3 menit dianggap lonjakan
  useWatchlist: true,      // pantau watchlist lokal
  useMarket: true,         // pantau top gainer market
  onlyMarketHours: true,   // hanya saat jam bursa (WIB)
  notify: true,            // notifikasi Chrome
  mktMaxPct: 0,            // daftar Top Gainer / Top Loser: batasi perubahan harian sampai ±X% (0 = tanpa batas, seperti market sebenarnya)
  useLoser: true,          // ikut ambil top loser market (bagian dari sumber market)
  useVol: true,            // alert volume beli anomali + lonjakan transaksi
  useDump: true,           // alert jual besar-besaran (volume jual anomali)
  volMult: 5,              // volume ±3 mnt terakhir >= X kali rata-rata per menit hari ini
  stopTk: 3,               // rencana scalping: stop N tick di bawah entry
  rr: 1.5,                 // target = stop x R:R (dalam tick)
  feePct: 0.4,             // biaya beli+jual (% dari nilai); sesuaikan dengan broker
  riskRp: 0,               // risiko per trade (Rp) untuk hitung lot; 0 = tidak tampil
  fadeTk: 2,               // pantauan cepat: turun >= N tick dari puncak 3 menit dianggap tanda fade
  whaleMinValue: 500,      // alert whale: nilai akumulasi/distribusi whale di satu jendela scan >= Rp X juta
  useWhale: true,          // alert whale masuk besar, pertukaran barang, distribusi
  useLiq: true,            // filter likuiditas & kualitas untuk alert
  liqMinValue: 1000,       // nilai transaksi hari ini minimal Rp X juta
  liqMinActive: 50,        // minimal X% menit perdagangan ada transaksinya
  maxSpreadTk: 4,          // spread maksimal (tick) agar layak ditradingkan
  minPrice: 50,            // harga minimal (abaikan gocap)
  volMinValue: 100,        // dan nilai transaksinya >= Rp X juta (buang saham sepi)
  supNearPct: 3,           // pencari support: dianggap "mendekati" kalau harga maks. X% di atas support
  supBouncePct: 1.5,       // dianggap "mantul" kalau sudah naik minimal X% dari titik terendah sentuhan support
  supDays: 5,              // sentuhan support dicek dalam X hari bursa terakhir
  supBg: true,             // pencari support jalan di background (ikut scan Hot, butuh Pantau ON untuk alert)
  supAlertNear: false,     // alert juga untuk status "Mendekati" (default hanya "Mantul", karena Mendekati bisa sering)
  supWatchAuto: true,      // saham yang masuk area support otomatis ditambahkan ke Pantauan support
  supBreakPct: 1,          // support dianggap jebol kalau harga <= support - X% (2 scan berturut-turut), lalu dikeluarkan dari pantauan
  tbOn: true,              // TradeBook Scanner + HAKA/HAKI besar (dari intraday saham yang discan)
  rtOn: true,              // pakai running trade ASLI (sisi beli/jual per transaksi) untuk ±15 saham teratas; +1 request per saham per scan
  tbSlotMin: 10,           // lebar 1 slot (menit); tampil 6 slot terakhir
  tbBuyPct: 55,            // slot dianggap "beli dominan" (hijau) kalau porsi beli >= X%
  tbMinStreak: 3,          // tampil di scanner kalau minimal X slot hijau berturut-turut (sampai slot terakhir)
  tbMinValue: 50,          // dan total nilai transaksi di slot-slot beruntun itu >= Rp X juta (buang saham sepi)
  tbBigValue: 100,         // HAKA/HAKI besar: nilai transaksi per menit >= Rp X juta
  tbBigMin: 15,
  flowMin: 15,             // HAKA/HAKI beruntun: jendela hitung total HAKA vs HAKI (menit)
  flowBuyPct: 65,          // fase Akumulasi kalau porsi HAKA >= X% di jendela itu (Distribusi kalau <= 100-X%)
  flowMinRun: 4,           // dianggap "terus-menerus" kalau minimal X menit terakhir berturut-turut di sisi yang sama
  flowMinValue: 300,       // dan nilai transaksi deretan itu >= Rp X juta
  flowAlert: true,         // kirim alert saat HAKA/HAKI beruntun terdeteksi            // dalam X menit terakhir
  supUseMarket: true,      // ikut cari di saham hasil scan Hot (top gainer/loser), bukan hanya watchlist saya
};

export async function getHotCfg() {
  const { hotCfg } = await chrome.storage.local.get('hotCfg');
  return { ...DEFAULT_HOT_CFG, ...(hotCfg || {}), enabled: true };   // pemantauan selalu aktif
}
export async function setHotCfg(patch) {
  const next = { ...(await getHotCfg()), ...patch };
  await chrome.storage.local.set({ hotCfg: next });
  return next;
}

export const isValidSymbol = (s) => /^[A-Z0-9]{4,6}$/.test(s);
const WL_MAX = 100;

export async function getLocalWatchlist() {
  const { localWatchlist } = await chrome.storage.local.get('localWatchlist');
  return Array.isArray(localWatchlist) ? localWatchlist : [];
}
export async function addLocal(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!isValidSymbol(sym)) throw new Error('Kode emiten tidak valid (4–6 karakter huruf/angka).');
  const list = await getLocalWatchlist();
  if (list.includes(sym)) return { list, added: false, symbol: sym };
  if (list.length >= WL_MAX) throw new Error(`Watchlist penuh (maks. ${WL_MAX} saham).`);
  const next = [...list, sym];
  await chrome.storage.local.set({ localWatchlist: next });
  return { list: next, added: true, symbol: sym };
}
export async function removeLocal(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  const next = (await getLocalWatchlist()).filter((s) => s !== sym);
  await chrome.storage.local.set({ localWatchlist: next });
  return next;
}

// Jalankan fn untuk tiap item dengan maksimal `limit` request paralel; urutan hasil sama dengan input.
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
