// Chart candlestick (TradingView Lightweight Charts, dibundel lokal di lib/vendor/).
// Library dimuat lewat <script> di app.html dan tersedia sebagai window.LightweightCharts.

import { createDrawing } from './draw.js';
const LW = () => window.LightweightCharts;

export function sma(candles, n) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= n) sum -= candles[i - n].close;
    if (i >= n - 1) out.push({ time: candles[i].time, value: sum / n });
  }
  return out;
}

// RSI Wilder (default 14). Nilai pertama muncul di candle ke-(n+1).
export function rsi(candles, n = 14) {
  const out = [];
  if (candles.length <= n) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = candles[i].close - candles[i - 1].close;
    if (d >= 0) gain += d; else loss -= d;
  }
  let ag = gain / n, al = loss / n;
  const val = () => (al === 0 ? 100 : 100 - 100 / (1 + ag / al));
  out.push({ time: candles[n].time, value: val() });
  for (let i = n + 1; i < candles.length; i++) {
    const d = candles[i].close - candles[i - 1].close;
    ag = (ag * (n - 1) + Math.max(d, 0)) / n;
    al = (al * (n - 1) + Math.max(-d, 0)) / n;
    out.push({ time: candles[i].time, value: val() });
  }
  return out;
}

// EMA diawali SMA periode pertama. values: [{time, value}]
function ema(values, n) {
  const out = [];
  if (values.length < n) return out;
  const k = 2 / (n + 1);
  let prev = values.slice(0, n).reduce((s, v) => s + v.value, 0) / n;
  out.push({ time: values[n - 1].time, value: prev });
  for (let i = n; i < values.length; i++) {
    prev = values[i].value * k + prev * (1 - k);
    out.push({ time: values[i].time, value: prev });
  }
  return out;
}

// MACD (12, 26, 9): garis MACD, sinyal, dan histogram
export function macd(candles, fast = 12, slow = 26, sig = 9) {
  const closes = candles.map((c) => ({ time: c.time, value: c.close }));
  const f = ema(closes, fast), s = ema(closes, slow);
  const fMap = new Map(f.map((p) => [p.time, p.value]));
  const line = s.map((p) => ({ time: p.time, value: fMap.get(p.time) - p.value }));
  const signal = ema(line, sig);
  const sMap = new Map(signal.map((p) => [p.time, p.value]));
  const hist = signal.map((p) => ({ time: p.time, value: line.find((l) => l.time === p.time).value - p.value }));
  return { line, signal, hist };
}

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const withAlpha = (hex, a) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

// Rentang tampilan (hari kalender). 1D/1W/1M diberi minimal beberapa candle supaya chart tetap terbaca,
// karena data yang tersedia harian (belum intraday).
export const RANGES = { '1D': 1, '1W': 7, '1M': 30, '3M': 91, '6M': 182, get YTD() { const n = new Date(); return Math.ceil((n - new Date(n.getFullYear(), 0, 1)) / 864e5); }, '1Y': 365, '3Y': 1095, '5Y': 1826, 'ALL': 5500 };
const MIN_BARS = { '1D': 10, '1W': 12, '1M': 20, '3M': 60, '6M': 60, '1Y': 60 };

export function createStockChart(container, { onLegend, onDraw, onDrawTool, onOverlay } = {}) {
  const L = LW();
  if (!L) throw new Error('Library chart gagal dimuat (lib/vendor/lightweight-charts...).');

  const state = { candles: [], symbol: null, pattern: true, gap: true, zone: true, cdl: false, ma: { 20: true, 50: true, 200: false }, volume: true, nf: false, rsi: false, macd: false, levels: true, levelData: null, sr: true, tl: true, overlay: null, intraday: false };
  const maSeries = {}, levelLines = [], srLines = [], tlSeries = [];
  let saved = null;
  let candle, volume, nf, rsiS, rsiLines = [], macdS = null;

  const chart = L.createChart(container, {
    autoSize: true,
    layout: { attributionLogo: false, background: { color: 'transparent' }, textColor: css('--muted'), fontSize: 11, panes: { separatorColor: css('--border') } },
    grid: { vertLines: { visible: false }, horzLines: { color: withAlpha(css('--border'), 0.5) } },
    rightPriceScale: { borderColor: css('--border') },
    timeScale: { borderColor: css('--border'), rightOffset: 14 },
    crosshair: { mode: L.CrosshairMode.Normal },
    localization: { locale: 'id-ID' },
  });

  const up = () => css('--good'), down = () => css('--bad');

  function makeBase() {
    candle = chart.addSeries(L.CandlestickSeries, {
      upColor: up(), downColor: down(), borderUpColor: up(), borderDownColor: down(), wickUpColor: up(), wickDownColor: down(),
      priceFormat: { type: 'price', precision: 0, minMove: 1 },
    });
    volume = chart.addSeries(L.HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    candle.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.22 } });
  }
  makeBase();

  // Primitive kanvas: zona gap, area pola (segitiga/baji/channel), label, dan target.
  const zones = { data: null, req: null };
  const prim = {
    attached({ requestUpdate }) { zones.req = requestUpdate; },
    detached() { zones.req = null; },
    updateAllViews() {},
    paneViews() { return [{ zOrder: () => 'bottom', renderer: () => ({ draw: (target) => target.useBitmapCoordinateSpace((sc) => drawZones(sc)) }) }]; },
  };
  candle.attachPrimitive(prim);
  const markers = L.createSeriesMarkers(candle, []);
  const drawing = createDrawing({ chart, series: candle, container, getCandles: () => state.candles, onChange: (l) => onDraw?.(l), onTool: (t) => onDrawTool?.(t) });

  function drawZones({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr, bitmapSize }) {
    const d = zones.data; if (!d) return;
    const ts = chart.timeScale();
    const X = (t) => { const x = ts.timeToCoordinate(t); return x === null ? null : x * hr; };
    const Y = (p) => { const y = candle.priceToCoordinate(p); return y === null ? null : y * vr; };
    const right = bitmapSize.width, px = (n) => n * hr;
    const green = css('--good'), red = css('--bad'), purple = '#a66bff';
    const text = (t, x, y, color, align = 'left') => {
      ctx.font = `600 ${px(10)}px system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle';
      const w = ctx.measureText(t).width, bx = align === 'right' ? x - w - px(10) : x, h = px(16);
      ctx.fillStyle = 'rgba(20,22,26,0.82)'; ctx.beginPath(); ctx.roundRect(bx, y - h / 2, w + px(10), h, px(4)); ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, px(1)); ctx.stroke();
      ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.fillText(t, bx + px(5), y);
    };
    for (const g of d.gaps || []) {
      const x0 = X(g.time), y0 = Y(g.top), y1 = Y(g.bottom); if (x0 === null || y0 === null || y1 === null) continue;
      const col = g.dir === 'up' ? green : red;
      ctx.fillStyle = withAlpha(col, 0.16); ctx.fillRect(x0, y0, Math.max(0, right - x0), y1 - y0);
      ctx.strokeStyle = withAlpha(col, 0.7); ctx.setLineDash([px(4), px(3)]); ctx.lineWidth = Math.max(1, px(1));
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(right, y0); ctx.moveTo(x0, y1); ctx.lineTo(right, y1); ctx.stroke(); ctx.setLineDash([]);
      text('Gap', x0 + px(2), (y0 + y1) / 2, col);
    }
    // zona pushback (ambil untung, kuning) dan pullback (beli, hijau): minimalis, pita tipis hanya dari ±12 candle terakhir
    if (d.trade) {
      const warn = css('--warn') || '#e8b04a';
      const x0 = Math.max(0, X(d.trade.t0) ?? 0);
      for (const z of d.trade.zones) {
        const y0 = Y(z.hi), y1 = Y(z.lo); if (y0 === null || y1 === null) continue;
        const col = z.side === 'tp' ? warn : green, h = Math.max(px(2), y1 - y0);
        ctx.fillStyle = withAlpha(col, z.main ? 0.12 : 0.06); ctx.fillRect(x0, y0, Math.max(0, right - x0), h);
        ctx.fillStyle = withAlpha(col, z.main ? 0.85 : 0.45); ctx.fillRect(x0, z.side === 'tp' ? y1 - Math.max(1, px(1)) : y0, Math.max(0, right - x0), Math.max(1, px(1)));   // garis tipis hanya di tepi yang menghadap harga
        ctx.font = `600 ${px(9)}px system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillStyle = withAlpha(col, 0.9); ctx.fillText(z.tag, x0 + px(3), y0 - px(2));
      }
    }
    const used = [];
    for (const l of d.levels || []) {
      const y = Y(l.price); if (y === null || used.some((u) => Math.abs(u - y) < 18 * vr)) continue;
      used.push(y); text(l.tag, right - px(4), y - 9 * vr, l.color, 'right');
    }
    const p = d.pattern; if (!p) return;
    const col = p.bias === 'bull' ? green : p.bias === 'bear' ? red : purple;
    if (p.neck) {
      const y = Y(p.neck); if (y === null) return;
      ctx.strokeStyle = withAlpha(col, 0.9); ctx.setLineDash([px(6), px(4)]); ctx.lineWidth = px(1.5);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(right, y); ctx.stroke(); ctx.setLineDash([]);
      text(`${p.label} · neckline ${Math.round(p.neck).toLocaleString('id-ID')}`, right - px(4), y - px(12), col, 'right');
      return;
    }
    const xa = X(p.t0), xb = X(p.t1), yu0 = Y(p.upper[0]), yu1 = Y(p.upper[1]), yl0 = Y(p.lower[0]), yl1 = Y(p.lower[1]);
    if ([xa, xb, yu0, yu1, yl0, yl1].some((v) => v === null)) return;
    ctx.fillStyle = withAlpha(purple, 0.13); ctx.beginPath();
    ctx.moveTo(xa, yu0); ctx.lineTo(xb, yu1); ctx.lineTo(xb, yl1); ctx.lineTo(xa, yl0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = withAlpha(purple, 0.9); ctx.lineWidth = px(1.5);
    ctx.beginPath(); ctx.moveTo(xa, yu0); ctx.lineTo(xb, yu1); ctx.moveTo(xa, yl0); ctx.lineTo(xb, yl1); ctx.stroke();
    for (const t of p.targets || []) {
      const y = Y(t.price); if (y === null) continue;
      ctx.strokeStyle = withAlpha(col, 0.7); ctx.setLineDash([px(5), px(4)]); ctx.lineWidth = Math.max(1, px(1));
      ctx.beginPath(); ctx.moveTo(xb, y); ctx.lineTo(right, y); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  chart.timeScale().subscribeVisibleLogicalRangeChange(() => zones.req?.());

  function syncZones() {
    const o = state.overlay;
    zones.data = o ? { gaps: state.gap ? o.gaps : [], trade: state.zone && o.trade ? { zones: o.trade.zones, t0: state.candles[Math.max(0, state.candles.length - 12)]?.time } : null, pattern: state.pattern ? o.pattern : null, levels: state.sr ? [
      ...o.resistances.map((l, i) => ({ price: l.price, tag: `R${i + 1}`, color: down() })),
      ...o.supports.map((l, i) => ({ price: l.price, tag: `S${i + 1}`, color: up() }))] : [] } : null;
    markers.setMarkers(o && state.cdl ? (o.candles || []).map((m) => ({
      time: m.time, position: m.bull ? 'belowBar' : 'aboveBar', color: m.bull ? up() : down(),
      shape: m.bull ? 'arrowUp' : 'arrowDown', text: m.text,
    })) : []);
    zones.req?.();
  }

  const maColors = { 20: '#f5a623', 50: '#4aa3ff', 200: '#b36bff' };

  function applyData() {
    const c = state.candles;
    candle.setData(c.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
    volume.setData(c.map((x) => ({ time: x.time, value: x.volume, color: withAlpha(x.close >= x.open ? up() : down(), 0.45) })));
    volume.applyOptions({ visible: state.volume });
    syncMA(); syncNF(); syncRSI(); syncMACD(); syncLevels(); syncOverlay(); layoutPanes();
  }

  function syncMA() {
    for (const n of [20, 50, 200]) {
      if (state.ma[n] && state.candles.length >= n) {
        if (!maSeries[n]) maSeries[n] = chart.addSeries(L.LineSeries, { color: maColors[n], lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
        maSeries[n].setData(sma(state.candles, n));
      } else if (maSeries[n]) { chart.removeSeries(maSeries[n]); delete maSeries[n]; }
    }
  }

  function syncNF() {
    const has = state.candles.some((c) => c.netForeign !== null);
    if (state.nf && has) {
      if (!nf) nf = chart.addSeries(L.HistogramSeries, { priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false }, 1);
      nf.setData(state.candles.filter((c) => c.netForeign !== null).map((c) => ({ time: c.time, value: c.netForeign, color: c.netForeign >= 0 ? up() : down() })));
    } else if (nf) { chart.removeSeries(nf); nf = null; }
    layoutPanes();
    return has;
  }


  function layoutPanes() {
    const panes = chart.panes();
    panes.forEach((p, i) => p.setStretchFactor(i === 0 ? 1 : 0.3));
    container.style.height = `${(window.matchMedia('(max-width: 767px)').matches ? 280 : document.body.classList.contains('chart-wide') ? 680 : 480) + 110 * (panes.length - 1)}px`;
  }

  function syncRSI() {
    if (state.rsi && state.candles.length > 15) {
      if (!rsiS) {
        rsiS = chart.addSeries(L.LineSeries, {
          color: '#ab7bff', lineWidth: 1, lastValueVisible: true, priceLineVisible: false, title: 'RSI 14',
          autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
        }, chart.panes().length);
        for (const p of [70, 30]) rsiLines.push(rsiS.createPriceLine({ price: p, color: css('--muted'), lineWidth: 1, lineStyle: L.LineStyle.Dashed, axisLabelVisible: true, title: '' }));
      }
      rsiS.setData(rsi(state.candles));
    } else if (rsiS) { chart.removeSeries(rsiS); rsiS = null; rsiLines = []; }
  }

  function syncMACD() {
    if (state.macd && state.candles.length > 35) {
      if (!macdS) {
        const idx = chart.panes().length;
        macdS = {
          hist: chart.addSeries(L.HistogramSeries, { lastValueVisible: false, priceLineVisible: false, priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, idx),
          line: chart.addSeries(L.LineSeries, { color: '#4aa3ff', lineWidth: 1, lastValueVisible: false, priceLineVisible: false, title: 'MACD' }, idx),
          signal: chart.addSeries(L.LineSeries, { color: '#f5a623', lineWidth: 1, lastValueVisible: false, priceLineVisible: false, title: 'Sinyal' }, idx),
        };
      }
      const m = macd(state.candles);
      macdS.line.setData(m.line); macdS.signal.setData(m.signal);
      macdS.hist.setData(m.hist.map((h) => ({ time: h.time, value: h.value, color: withAlpha(h.value >= 0 ? up() : down(), 0.6) })));
    } else if (macdS) { for (const s of Object.values(macdS)) chart.removeSeries(s); macdS = null; }
  }

  function syncLevels() {
    while (levelLines.length) candle.removePriceLine(levelLines.pop());
    const d = state.levelData;
    if (!state.levels || !d || d.emiten !== state.symbol) return;
    const add = (price, color, title) => {
      if (!price) return;
      levelLines.push(candle.createPriceLine({ price, color, lineWidth: 1, lineStyle: L.LineStyle.Dashed, axisLabelVisible: true, title }));
    };
    add(d.avg, '#4aa3ff', 'Avg Bandar'); add(d.t1, up(), 'Target 1'); add(d.t2, '#f5a623', 'Target Max');
  }

  // Support/Resistance (garis harga) + trendline (garis miring) hasil analisis otomatis
  function syncOverlay() {
    syncZones();
    onOverlay?.(state.overlay);
    while (srLines.length) candle.removePriceLine(srLines.pop());
    while (tlSeries.length) chart.removeSeries(tlSeries.pop());
    const o = state.overlay;
    if (!o) return;
    if (state.sr) {
      o.resistances.forEach((l, i) => srLines.push(candle.createPriceLine({
        price: l.price, color: withAlpha(down(), 0.55), lineWidth: 1, lineStyle: L.LineStyle.Dotted,
        axisLabelVisible: true, title: '',
      })));
      o.supports.forEach((l, i) => srLines.push(candle.createPriceLine({
        price: l.price, color: withAlpha(up(), 0.55), lineWidth: 1, lineStyle: L.LineStyle.Dotted,
        axisLabelVisible: true, title: '',
      })));
    }
    if (state.tl) {
      for (const ln of o.lines) {
        const s = chart.addSeries(L.LineSeries, {
          color: ln.kind === 'upper' ? down() : up(), lineWidth: 2, lineStyle: L.LineStyle.Solid,
          lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false,
        });
        s.setData(ln.points);
        tlSeries.push(s);
      }
    }
  }

  chart.subscribeCrosshairMove((p) => {
    if (!onLegend) return;
    const bar = p.time ? p.seriesData.get(candle) : null;
    const idx = bar ? state.candles.findIndex((c) => c.time === p.time) : state.candles.length - 1;
    const c = state.candles[idx];
    if (!c) return onLegend(null);
    const prev = state.candles[idx - 1];
    const ma = Object.entries(maSeries).map(([n, s]) => ({ n, color: maColors[n], value: s.data().find((d) => d.time === c.time)?.value })).filter((m) => m.value);
    onLegend({ ...c, ma, chg: prev ? ((c.close - prev.close) / prev.close) * 100 : null });
  });

  const retheme = () => {
    chart.applyOptions({
      layout: { textColor: css('--muted'), panes: { separatorColor: css('--border') } },
      grid: { vertLines: { visible: false }, horzLines: { color: withAlpha(css('--border'), 0.5) } },
      rightPriceScale: { borderColor: css('--border') }, timeScale: { borderColor: css('--border') },
    });
    candle.applyOptions({ upColor: up(), downColor: down(), borderUpColor: up(), borderDownColor: down(), wickUpColor: up(), wickDownColor: down() });
    applyData();
  };
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', retheme);
  window.addEventListener('themechange', retheme);   // pilihan tema manual (lib/theme.js)

  return {
    setCandles(symbol, candles, opts = {}) {
      state.symbol = symbol; state.candles = candles; state.overlay = null; state.intraday = !!opts.intraday;
      chart.applyOptions({ timeScale: { timeVisible: state.intraday, secondsVisible: false } });
      drawing.setEnabled(!state.intraday);
      applyData(); drawing.refresh(); onLegend?.(candles.at(-1) ? { ...candles.at(-1), chg: candles.length > 1 ? ((candles.at(-1).close - candles.at(-2).close) / candles.at(-2).close) * 100 : null } : null); },
    screenshot() { return chart.takeScreenshot(); },
    draw: drawing,
    setRange(key) {
      const c = state.candles; if (!c.length) return;
      if (key === 'ALL' || state.intraday) { chart.timeScale().fitContent(); return; }
      const days = RANGES[key];
      const lastDate = new Date(c.at(-1).time + 'T00:00:00');
      lastDate.setDate(lastDate.getDate() - days);
      let idx = c.findIndex((x) => new Date(x.time + 'T00:00:00') >= lastDate);
      if (idx < 0) idx = 0;
      idx = Math.min(idx, Math.max(0, c.length - (MIN_BARS[key] || 10)));
      chart.timeScale().setVisibleRange({ from: c[idx].time, to: c.at(-1).time });
      chart.timeScale().scrollToPosition(saved ? 1 : 14, false);   // ruang kosong untuk label level
    },
    // Pratinjau: candle polos. Semua indikator kembali saat detail dibuka.
    preview(on) {
      if (on === !!saved) return;
      const keys = ['ma20', 'ma50', 'ma200', 'volume', 'nf', 'rsi', 'macd', 'levels', 'sr', 'tl', 'pattern', 'gap', 'cdl', 'zone'];
      if (on) {
        saved = keys.filter((k) => (k.startsWith('ma') && k !== 'macd' ? state.ma[k.slice(2)] : state[k]));
        saved.forEach((k) => this.toggle(k, false));
      } else {
        const back = saved; saved = null;
        back.forEach((k) => this.toggle(k, true));
      }
    },
    toggle(key, on) {
      if (/^ma\d+$/.test(key)) { state.ma[key.slice(2)] = on; syncMA(); }
      else if (key === 'volume') { state.volume = on; volume.applyOptions({ visible: on }); }
      else if (key === 'nf') { state.nf = on; return syncNF(); }
      else if (key === 'rsi') { state.rsi = on; syncRSI(); layoutPanes(); }
      else if (key === 'macd') { state.macd = on; syncMACD(); layoutPanes(); }
      else if (key === 'levels') { state.levels = on; syncLevels(); }
      else if (key === 'sr') { state.sr = on; syncOverlay(); }
      else if (key === 'tl') { state.tl = on; syncOverlay(); }
      else if (key === 'pattern' || key === 'gap' || key === 'cdl' || key === 'zone') { state[key] = on; syncZones(); }
    },
    setLevels(data) { state.levelData = data; syncLevels(); },
    setOverlays(o) { state.overlay = o; syncOverlay(); },
    hasNetForeign: () => state.candles.some((c) => c.netForeign !== null),
    destroy() { chart.remove(); },
  };
}
