// Quarter Growth Screener: saham yang laba bersih kuartal terbarunya naik dibanding kuartal yang sama tahun lalu.
// Laporan kuartal yang positif sering memicu pergerakan dan kenaikan harga, jadi daftar ini dipakai sebagai penyaring awal.
//
// Sumber data: fetchFinancials() (laba rugi per kuartal, /findata-view/company/financial) untuk tiap saham di universe,
// lalu fetchQuote() (harga + % hari ini) hanya untuk saham yang lolos. Hasil disimpan di chrome.storage.local
// (qgFin = ringkasan laporan, qgQuote = harga, qgName = nama) supaya scan bisa dilanjutkan dan tidak diulang terus.
//
// Aturan lolos: laba kuartal terbaru > 0, laba kuartal yang sama tahun lalu > 0, dan yang terbaru lebih besar.
// (Rugi -> laba termasuk "berbalik positif", bukan pertumbuhan, jadi tidak masuk di sini.)
import { fetchFinancials, yoy } from './financials.js';
import { fetchQuote, fetchEmitenInfo, TokenError } from './stockbit.js';
import { logoUrl, pickName, pickLogo } from './emiten.js';
export { logoUrl };
import { getLocalWatchlist, mapLimit, isValidSymbol } from './store.js';

// Saham yang umum diperdagangkan di BEI (indeks besar dan menengah). Kode yang salah/sudah delisting
// otomatis dilewati. Tambahan lain: watchlist lokal, hasil scan Hot, dan kode yang kamu ketik sendiri.
const BASE = `
AALI ABBA ABDA ACES ACST ADCP ADES ADHI ADMF ADMR ADRO AGII AGRO AGRS AISA AKKU AKPI AKRA AKSI ALDO ALKA ALMI ALTO AMAG AMAR AMFG AMIN AMMN AMOR AMRT ANDI ANJT ANTM APEX APIC APLI APLN ARCI ARII ARKA ARNA ARTO ASBI ASDM ASGR ASII ASJT ASLC ASMI ASPI ASRI ASRM ASSA ATIC AUTO AVIA AYLS BABP BACA BAJA BALI BAPA BATA BAYU BBCA BBHI BBKP BBLD BBMD BBNI BBRI BBSI BBTN BBYB BCAP BCIC BCIP BDMN BEBS BEEF BEKS BELL BESS BEST BFIN BGTG BHIT BIKA BIMA BINA BIPI BIPP BIRD BISI BJBR BJTM BKDP BKSL BKSW BLTA BLTZ BLUE BMAS BMHS BMRI BMSR BMTR BNBA BNBR BNGA BNII BNLI BOGA BOLA BOLT BOSS BPFI BPII BPTR BRAM BREN BRIS BRMS BRNA BRPT BSDE BSIM BSSR BTEK BTEL BTON BTPN BTPS BUDI BUKA BUKK BULL BUMI BUVA BVIC BWPT BYAN CAKK CAMP CANI CARE CARS CASA CASS CBMF CCSI CEKA CENT CFIN CINT CITA CITY CLAY CLEO CLPI CMNP CMNT CMPP CMRY CNKO CNTX COCO COWL CPIN CPRO CSAP CSIS CSMI CSRA CTBN CTRA CTTH CUAN DADA DART DAYA DCII DEAL DEFI DEWA DFAM DGIK DGNS DIGI DILD DKFT DLTA DMAS DMMX DMND DNAR DNET DOID DPNS DPUM DSNG DSSA DUTI DVLA DWGL DYAN EAST ECII EDGE EKAD ELSA ELTY EMDE EMTK ENRG ENVY EPAC EPMT ERAA ERTX ESIP ESSA ESTA ESTI EXCL FAST FASW FILM FIMP FIRE FISH FITT FMII FOOD FORU FORZ FPNI GAMA GDST GDYR GEMS GGRM GGRP GHON GIAA GJTL GLOB GLVA GMTD GOLD GOLL GOOD GOTO GPRA GSMF GTBO GTSI GWSA GZCO HADE HAIS HALO HATM HDFA HEAL HELI HERO HEXA HITS HKMU HMSP HOKI HOME HOMI HOPE HRME HRTA HRUM IATA IBFN IBST ICBP ICON IDPR IFII IFSH IGAR IIKP IKAI IKBI IMAS IMJS IMPC INAF INAI INCF INCI INCO INDF INDO INDR INDS INDX INDY INKP INOV INPC INPP INPS INRU INTA INTD INTP IPCC IPCM IPOL IPTV IRRA ISAT ISSP ITIC ITMA ITMG JAST JAWA JECC JGLE JIHD JKON JPFA JRPT JSKY JSMR JSPT JTPE KAEF KARW KAYU KBAG KBLI KBLM KBLV KBRI KDSI KDTN KEEN KEJU KIAS KICI KIJA KINO KIOS KJEN KKGI KLBF KMDS KMTR KOBX KOIN KONI KOPI KOTA KPAL KPAS KRAS KREN LABA LAJU LAND LAPD LCGP LCKM LEAD LIFE LINK LION LMAS LMPI LMSH LPCK LPGI LPIN LPKR LPLI LPPF LPPS LRNA LSIP LTLS LUCK MABA MAGP MAIN MAMI MAPA MAPB MAPI MARI MARK MASA MAYA MBAP MBMA MBSS MBTO MCAS MCOL MCOR MDIA MDKA MDKI MDLN MDRN MEDC MEGA MERK META MFIN MFMI MGLV MGNA MGRO MICE MIDI MIKA MINA MIRA MITI MKNT MKPI MLBI MLIA MLPL MLPT MMLP MNCN MOLI MPMX MPOW MPPA MPRO MRAT MREI MSIN MSKY MTDL MTFN MTLA MTMH MTPS MTSM MTWI MYOH MYOR MYTX NASA NATO NAYZ NCKL NELY NETV NFCX NICK NICL NIKL NINE NIRO NISP NOBU NPGF NRCA NSSS NTBK OASA OBMD OCAP OILS OKAS OMED OMRE OPMS PADI PALM PAMG PANI PANR PANS PBID PBRX PBSA PCAR PDES PEGE PEHA PGAS PGEO PGJO PGLI PGUN PICO PJAA PKPK PLAN PLAS PLIN PMJS PMMP PNBN PNBS PNGO PNIN PNLF PNSE POLA POLI POLL POLU POLY POOL PORT POSA POWR PPGL PPRE PPRO PRAS PRDA PRIM PSAB PSDN PSGO PSKT PSSI PTBA PTDU PTIS PTPP PTPW PTRO PTSN PTSP PUDP PURA PURE PURI PWON PYFA PZZA RAJA RALS RANC RBMS RDTX REAL RELI RICY RIGS RIMO RISE RMKE RMKO ROCK RODA RONY ROTI RSCH RSGK RUIS RUNS SAFE SAME SAMF SAPX SATU SBAT SCCO SCMA SCNP SDMU SDPC SDRA SEMA SFAN SGER SGRO SHID SHIP SICO SIDO SILO SIMA SIMP SIPD SKBM SKLT SKRN SKYB SLIS SMAR SMBR SMCB SMDM SMDR SMGR SMKL SMMA SMMT SMRA SMRU SMSM SNLK SOCI SOFA SOHO SONA SOSS SOTS SPMA SPTO SQMI SRAJ SRIL SRSN SRTG SSIA SSMS SSTM STAA STAR STTP SUGI SULI SUPR SURE SWAT TALF TAMA TAMU TAPG TARA TAXI TAYS TBIG TBLA TBMS TCID TCPI TDPM TEBE TECH TELE TFAS TFCO TGKA TGRA TGUK TIFA TINS TIRA TIRT TKIM TLKM TMAS TMPO TNCA TOBA TOPS TOTL TOTO TOWR TOYS TPIA TPMA TRAM TRIL TRIM TRIN TRIO TRIS TRJA TRST TRUE TRUK TRUS TSPC TUGU TURI TYRE UANG UCID UFOE ULTJ UNIC UNIQ UNSP UNTR UNVR UVCR VICI VICO VINS VIVA VOKS VRNA WAPO WEGE WEHA WICO WIFI WIIM WIKA WINR WINS WIRG WMUU WMPP WOMF WOOD WSBP WSKT WTON YELO YPAS YULE ZATA ZBRA ZINC ZONE
`.split(/\s+/).filter(Boolean);

export const BASE_UNIVERSE = [...new Set(BASE)];

const K_FIN = 'qgFin', K_QUOTE = 'qgQuote', K_NAME = 'qgName', K_LOGO = 'qgLogo', K_EXTRA = 'qgExtra', K_META = 'qgMeta';
const FIN_TTL = 12 * 3600 * 1000;          // laporan keuangan jarang berubah: cukup tiap 12 jam
const NONE_TTL = 7 * 24 * 3600 * 1000;     // kode tanpa laporan kuartalan (salah / delisting / baru IPO): coba lagi seminggu kemudian
const QUOTE_TTL = 5 * 60 * 1000;

const store = async (keys) => chrome.storage.local.get(keys);

// ---------- logika murni (bisa dites di Node) ----------
// fin = hasil fetchFinancials. Mengembalikan ringkasan kuartal terbaru yang punya laba, atau null.
export function summarizeQuarter(fin) {
  if (!fin?.periods?.length) return null;
  const i = fin.ni.findIndex((v) => v !== null && v !== undefined);   // kuartal terbaru yang labanya sudah terbaca
  if (i < 0) return null;
  const p = fin.periods[i];
  const j = fin.periods.findIndex((x) => x.y === p.y - 1 && x.q === p.q);
  const ni = fin.ni[i], niPrev = j >= 0 ? fin.ni[j] : null;
  const rev = fin.revenue[i], revPrev = j >= 0 ? fin.revenue[j] : null;
  const g = (a, b) => (a === null || b === null || b === undefined || b === 0 ? null : ((a - b) / Math.abs(b)) * 100);
  return { y: p.y, q: p.q, ni, niPrev, rev, revPrev, labaYoy: g(ni, niPrev), omzetYoy: g(rev, revPrev) };
}
export const passesGrowth = (s) => !!s && s.ni > 0 && s.niPrev > 0 && s.ni > s.niPrev;
export const qLabel = (s) => (s ? `Q${s.q} ${s.y}` : '-');
const qKey = (s) => s.y * 10 + s.q;

// kuartal yang paling banyak dilaporkan = kuartal target ("sudah lapor Q3 2026")
export function targetQuarter(summaries) {
  const cnt = new Map();
  for (const s of summaries) if (s) cnt.set(qKey(s), (cnt.get(qKey(s)) || 0) + 1);
  let best = null;
  for (const [k, n] of cnt) if (!best || n > best.n || (n === best.n && k > best.k)) best = { k, n };
  return best ? { y: Math.floor(best.k / 10), q: best.k % 10 } : null;
}

// ---------- universe ----------
export async function getUniverse() {
  const [wl, st] = await Promise.all([getLocalWatchlist().catch(() => []), store([K_EXTRA, 'hotLast'])]);
  const hot = (st.hotLast?.items || []).map((x) => x.symbol);
  const extra = st[K_EXTRA] || [];
  return [...new Set([...BASE_UNIVERSE, ...extra, ...wl, ...hot])].filter(isValidSymbol);
}
export async function getExtra() { return (await store(K_EXTRA))[K_EXTRA] || []; }
export async function setExtra(list) {
  const clean = [...new Set(list.map((s) => String(s).trim().toUpperCase()).filter(isValidSymbol))];
  await chrome.storage.local.set({ [K_EXTRA]: clean });
  return clean;
}

// ---------- scan ----------
// onProgress(done, total, symbol, phase). signal.aborted menghentikan scan (hasil sementara tetap tersimpan).
export async function scanQuarterGrowth({ onProgress, signal, force = false } = {}) {
  const universe = await getUniverse();
  const st = await store([K_FIN]);
  const fin = { ...(st[K_FIN] || {}) };
  const now = Date.now();
  const todo = universe.filter((s) => force || !fin[s] || now - fin[s].at > (fin[s].none ? NONE_TTL : FIN_TTL));
  let done = 0, failed = 0, tokenErr = null, dirty = 0;
  const flush = async () => { dirty = 0; await chrome.storage.local.set({ [K_FIN]: fin }); };

  await mapLimit(todo, 3, async (sym) => {
    if (signal?.aborted || tokenErr) return;
    try {
      const f = await fetchFinancials(sym);
      const s = summarizeQuarter(f);
      fin[sym] = s ? { at: Date.now(), ...s } : { at: Date.now(), none: true };
    } catch (e) {
      if (e instanceof TokenError) tokenErr = e;
      else if (e?.status === 429 || e?.status >= 500) failed++;           // gangguan sementara: coba lagi di scan berikutnya
      else fin[sym] = { at: Date.now(), none: true };                     // 400/404/laporan tak terbaca: lewati seminggu
    } finally {
      done++; dirty++;
      if (dirty >= 25) await flush();
      onProgress?.(done, todo.length, sym, 'laporan');
    }
  });
  await flush();
  if (tokenErr) throw tokenErr;

  // harga + nama hanya untuk yang lolos
  const passers = Object.entries(fin).filter(([, s]) => !s.none && passesGrowth(s)).map(([k]) => k);
  const q = (await store([K_QUOTE, K_NAME, K_LOGO]));
  const quotes = { ...(q[K_QUOTE] || {}) }, names = { ...(q[K_NAME] || {}) }, logos = { ...(q[K_LOGO] || {}) };
  const need = passers.filter((s) => force || !quotes[s] || Date.now() - quotes[s].at > QUOTE_TTL || !(s in names) || !(s in logos));
  let qd = 0;
  await mapLimit(need, 3, async (sym) => {
    if (signal?.aborted || tokenErr) return;
    try {
      if (force || !quotes[sym] || Date.now() - quotes[sym].at > QUOTE_TTL) {
        const r = await fetchQuote(sym);
        if (r?.price) quotes[sym] = { at: Date.now(), price: r.price, pct: r.pct ?? null };
      }
      if (!(sym in names) || !(sym in logos)) {
        try {
          const info = await fetchEmitenInfo(sym);
          const d = info?.data || {};
          names[sym] = pickName(d) || names[sym] || '';
          logos[sym] = pickLogo(d);
        } catch (e) { if (e instanceof TokenError) throw e; if (!(sym in names)) names[sym] = ''; logos[sym] = ''; }
      }
    } catch (e) { if (e instanceof TokenError) tokenErr = e; else failed++; }
    finally { qd++; onProgress?.(qd, need.length, sym, 'harga'); }
  });
  await chrome.storage.local.set({ [K_QUOTE]: quotes, [K_NAME]: names, [K_LOGO]: logos, [K_META]: { at: Date.now(), total: universe.length, failed } });
  if (tokenErr) throw tokenErr;
  return { total: universe.length, failed, aborted: !!signal?.aborted };
}

// ---------- baca hasil dari cache ----------
// -> { items: [{symbol,name,price,pct,labaYoy,omzetYoy,y,q,label,reported}], target, scanned, withData, at }
export async function loadQuarterGrowth() {
  const st = await store([K_FIN, K_QUOTE, K_NAME, K_LOGO, K_META]);
  const fin = st[K_FIN] || {}, quotes = st[K_QUOTE] || {}, names = st[K_NAME] || {}, logos = st[K_LOGO] || {};
  const all = Object.entries(fin).filter(([, s]) => !s.none);
  const target = targetQuarter(all.map(([, s]) => s));
  const items = all.filter(([, s]) => passesGrowth(s)).map(([symbol, s]) => ({
    symbol, name: names[symbol] || '', logo: logos[symbol] || logoUrl(symbol), price: quotes[symbol]?.price ?? null, pct: quotes[symbol]?.pct ?? null,
    labaYoy: s.labaYoy, omzetYoy: s.omzetYoy, y: s.y, q: s.q, label: qLabel(s),
    reported: !!target && s.y === target.y && s.q === target.q,
  }));
  return { items, target, scanned: Object.keys(fin).length, withData: all.length, at: st[K_META]?.at || null };
}
