// Alat gambar di chart Stracker: garis tren, sinar, garis horizontal, kotak, Fibonacci retracement.
// Dibangun di atas primitive lightweight-charts (digambar di kanvas chart yang sama, jadi ikut tampil di screenshot).
// Titik disimpan sebagai { t: tanggal candle terdekat, o: selisih (dalam bar) dari candle itu, y: harga }
// sehingga tetap benar saat data diperpanjang, dan bisa ditaruh di kanan candle terakhir (masa depan).
// Hanya untuk candle harian (waktu 'YYYY-MM-DD'); di tampilan intraday alat gambar dimatikan.

const COLORS = { trend: '#4da3ff', ray: '#4da3ff', hline: '#f5b942', rect: '#a66bff', fib: '#f5b942' };
export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const TOOLS = ['cursor', 'trend', 'ray', 'hline', 'rect', 'fib'];
const NEED2 = new Set(['trend', 'ray', 'rect', 'fib']);
const HIT = 8;   // piksel

export const HINTS = {
  cursor: 'Klik gambar untuk memilih (Delete = hapus).',
  trend: 'Klik titik awal, lalu klik titik akhir.',
  ray: 'Klik titik awal, lalu klik titik yang dilewati.',
  hline: 'Klik pada harga yang diinginkan.',
  rect: 'Klik sudut pertama, lalu klik sudut seberangnya.',
  fib: 'Klik titik awal (0%→100%), lalu klik titik akhir.',
};

const fmtPrice = (p) => p.toLocaleString('id-ID', { maximumFractionDigits: Math.abs(p) >= 100 ? 0 : 2 });
const distSeg = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

export function createDrawing({ chart, series, getCandles, container, onChange, onTool }) {
  const ts = chart.timeScale();
  let list = [], tool = 'cursor', pending = null, selected = null, enabled = true, req = null, nid = 1;

  const refresh = () => req?.();
  const changed = () => { refresh(); onChange?.(list.map(({ id, type, p1, p2 }) => ({ type, p1, p2 }))); };

  // ---- konversi titik <-> koordinat
  const toPoint = (x, y) => {
    const c = getCandles(); if (!c.length) return null;
    const logical = ts.coordinateToLogical(x), price = series.coordinateToPrice(y);
    if (logical === null || price === null) return null;
    const idx = Math.max(0, Math.min(c.length - 1, Math.round(logical)));
    return { t: c[idx].time, o: logical - idx, y: price };
  };
  const toXY = (p) => {
    if (!p) return null;
    const idx = ts.timeToIndex(p.t, true); if (idx === null) return null;
    const x = ts.logicalToCoordinate(idx + (p.o || 0)), y = series.priceToCoordinate(p.y);
    return x === null || y === null ? null : { x, y };
  };

  // ---- hit test (piksel)
  function hitDist(d, x, y, W) {
    const a = toXY(d.p1), b = d.p2 ? toXY(d.p2) : null;
    if (!a) return Infinity;
    switch (d.type) {
      case 'hline': return Math.abs(y - a.y);
      case 'trend': return b ? distSeg(x, y, a.x, a.y, b.x, b.y) : Infinity;
      case 'ray': {
        if (!b) return Infinity;
        const k = b.x === a.x ? 0 : (b.y - a.y) / (b.x - a.x), ex = Math.max(W, b.x);
        return distSeg(x, y, a.x, a.y, ex, a.y + k * (ex - a.x));
      }
      case 'rect': {
        if (!b) return Infinity;
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return 0;
        return Math.min(distSeg(x, y, x0, y0, x1, y0), distSeg(x, y, x1, y0, x1, y1), distSeg(x, y, x1, y1, x0, y1), distSeg(x, y, x0, y1, x0, y0));
      }
      case 'fib': {
        if (!b) return Infinity;
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
        let m = Infinity;
        for (const lv of FIB_LEVELS) { const yy = series.priceToCoordinate(d.p2.y + (d.p1.y - d.p2.y) * lv); if (yy !== null) m = Math.min(m, distSeg(x, y, x0, yy, x1, yy)); }
        return m;
      }
    }
    return Infinity;
  }

  // ---- gambar
  function drawOne(ctx, d, W, H, isSel, isPreview) {
    const a = toXY(d.p1), b = d.p2 ? toXY(d.p2) : null;
    if (!a) return;
    const col = COLORS[d.type] || '#4da3ff';
    ctx.save();
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = isSel ? 2.5 : 1.5; ctx.setLineDash(isPreview ? [5, 4] : []);
    ctx.font = '600 10px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    const tag = (txt, x, y, align = 'left') => {
      const w = ctx.measureText(txt).width + 8, bx = align === 'right' ? x - w : x;
      ctx.save(); ctx.setLineDash([]); ctx.globalAlpha = 0.9; ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(bx, y - 8, w, 16, 3); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = '#10141a'; ctx.textAlign = 'left'; ctx.fillText(txt, bx + 4, y); ctx.restore();
    };
    const dot = (p) => { ctx.save(); ctx.setLineDash([]); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore(); };
    switch (d.type) {
      case 'hline':
        ctx.beginPath(); ctx.moveTo(0, a.y); ctx.lineTo(W, a.y); ctx.stroke();
        tag(fmtPrice(d.p1.y), W - 4, a.y, 'right');
        if (isSel) dot({ x: Math.min(W - 60, a.x), y: a.y });
        break;
      case 'trend':
        if (!b) break;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        if (isSel) { dot(a); dot(b); }
        break;
      case 'ray': {
        if (!b) break;
        const k = b.x === a.x ? 0 : (b.y - a.y) / (b.x - a.x), ex = Math.max(W, b.x);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(ex, a.y + k * (ex - a.x)); ctx.stroke();
        if (isSel) { dot(a); dot(b); }
        break;
      }
      case 'rect': {
        if (!b) break;
        const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        ctx.globalAlpha = 0.12; ctx.fillRect(x0, y0, w, h); ctx.globalAlpha = 1; ctx.strokeRect(x0, y0, w, h);
        if (isSel) { dot(a); dot(b); }
        break;
      }
      case 'fib': {
        if (!b) break;
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
        const ys = FIB_LEVELS.map((lv) => ({ lv, price: d.p2.y + (d.p1.y - d.p2.y) * lv })).map((o) => ({ ...o, y: series.priceToCoordinate(o.price) })).filter((o) => o.y !== null);
        ctx.globalAlpha = 0.08; for (let i = 0; i < ys.length - 1; i++) ctx.fillRect(x0, Math.min(ys[i].y, ys[i + 1].y), x1 - x0, Math.abs(ys[i + 1].y - ys[i].y)); ctx.globalAlpha = 1;
        for (const o of ys) {
          ctx.beginPath(); ctx.moveTo(x0, o.y); ctx.lineTo(x1, o.y); ctx.stroke();
          ctx.save(); ctx.setLineDash([]); ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText(`${(o.lv * 100).toFixed(1)}%  ${fmtPrice(o.price)}`, x0 + 4, o.y - 7); ctx.restore();
        }
        ctx.save(); ctx.globalAlpha = 0.5; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.restore();
        if (isSel) { dot(a); dot(b); }
        break;
      }
    }
    ctx.restore();
  }

  const prim = {
    attached({ requestUpdate }) { req = requestUpdate; },
    detached() { req = null; },
    updateAllViews() {},
    paneViews() {
      return [{
        zOrder: () => 'normal',   // 'normal' (bukan 'top') supaya ikut tampil di screenshot chart
        renderer: () => ({
          draw: (target) => target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            if (!enabled) return;
            for (const d of list) drawOne(context, d, mediaSize.width, mediaSize.height, d === selected, false);
            if (pending?.p2) drawOne(context, pending, mediaSize.width, mediaSize.height, false, true);
          }),
        }),
      }];
    },
  };
  series.attachPrimitive(prim);

  // ---- interaksi
  function setTool(t) {
    if (!TOOLS.includes(t)) return;
    tool = t; pending = null; if (t !== 'cursor') selected = null;
    container.style.cursor = t === 'cursor' ? '' : 'crosshair';
    onTool?.(tool); refresh();
  }
  function finish(d) { list.push({ id: nid++, ...d }); selected = null; pending = null; setTool('cursor'); changed(); }

  chart.subscribeClick((param) => {
    if (!enabled || !param.point) return;
    const { x, y } = param.point, W = container.clientWidth;
    if (tool === 'cursor') {
      let best = null, bd = HIT;
      for (const d of list) { const dd = hitDist(d, x, y, W); if (dd <= bd) { best = d; bd = dd; } }
      if (selected !== best) { selected = best; refresh(); onTool?.(tool); }
      return;
    }
    const p = toPoint(x, y); if (!p) return;
    if (tool === 'hline') return finish({ type: 'hline', p1: p });
    if (!pending) { pending = { type: tool, p1: p, p2: null }; refresh(); return; }
    finish({ type: pending.type, p1: pending.p1, p2: p });
  });
  chart.subscribeCrosshairMove((param) => {
    if (!enabled || !pending || !param.point) return;
    const p = toPoint(param.point.x, param.point.y); if (p) { pending.p2 = p; refresh(); }
  });
  document.addEventListener('keydown', (e) => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
    if (e.key === 'Escape') { if (pending || tool !== 'cursor') setTool('cursor'); else if (selected) { selected = null; refresh(); } }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); api.deleteSelected(); }
  });

  const api = {
    setTool, getTool: () => tool, hasSelection: () => !!selected, count: () => list.length,
    deleteSelected() { if (!selected) return; list = list.filter((d) => d !== selected); selected = null; changed(); onTool?.(tool); },
    undo() { if (!list.length) return; const last = list.pop(); if (selected === last) selected = null; changed(); onTool?.(tool); },
    clearAll() { if (!list.length) return; list = []; selected = null; changed(); onTool?.(tool); },
    load(items) { list = (items || []).filter((d) => d?.type && d.p1).map((d) => ({ id: nid++, ...d })); selected = null; pending = null; refresh(); onTool?.(tool); },
    setEnabled(on) { enabled = !!on; if (!enabled) { pending = null; if (tool !== 'cursor') setTool('cursor'); } refresh(); },
    isEnabled: () => enabled,
    refresh,
  };
  return api;
}
