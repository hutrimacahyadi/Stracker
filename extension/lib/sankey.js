// Aliran broker: pembeli ↔ penjual. Broker summary tidak memuat pasangan transaksi,
// jadi lebar pita adalah PERKIRAAN proporsional (porsi beli × porsi jual).
const num = (v) => Math.abs(Number(String(v ?? '').replace(/,/g, '')) || 0);
const TOP = 7, W = 600, H = 460, PAL = ['#4285f4', '#f5873d', '#f5c451', '#e8569b', '#a869f5', '#f2a07a', '#4fc3d9'];

export function sides(md, mode) {
  const s = md?.data?.broker_summary || {};
  const take = (rows, k) => (rows || []).map((b) => ({ code: b.netbs_broker_code, v: num(b[k]) })).filter((x) => x.code && x.v).sort((a, b) => b.v - a.v);
  return { buy: take(s.brokers_buy, mode === 'lot' ? 'blot' : 'bval'), sell: take(s.brokers_sell, mode === 'lot' ? 'slot' : 'sval') };
}

export function sankeySvg({ buy, sell }, focus, fmtV) {
  const sum = (a) => a.reduce((s, x) => s + x.v, 0), total = Math.max(sum(buy), sum(sell));
  if (!total) return null;
  const nodes = (a) => {
    const top = a.slice(0, TOP).map((x, i) => ({ ...x, color: PAL[i] }));
    const rest = total - sum(top);
    if (rest > total * 0.005) top.push({ code: 'Lainnya', v: rest, color: '#6b7788' });
    const k = (H - 6 * (top.length - 1)) / total;
    let y = 0;
    return top.map((n) => { const o = { ...n, y, h: n.v * k, at: y }; y += o.h + 6; return o; });
  };
  const L = nodes(buy), R = nodes(sell);
  let links = '';
  for (const a of L) for (const b of R) {
    const wa = (a.h * b.v) / total, wb = (b.h * a.v) / total;
    const on = !focus || focus === `b:${a.code}` || focus === `s:${b.code}`;
    links += `<path fill="${focus?.startsWith('s:') ? a.color : b.color}" opacity="${on ? (focus ? 0.6 : 0.28) : 0.04}" d="M8 ${a.at}C300 ${a.at} 300 ${b.at} 592 ${b.at}v${wb}C300 ${b.at + wb} 300 ${a.at + wa} 8 ${a.at + wa}Z"/>`;
    a.at += wa; b.at += wb;
  }
  const draw = (list, side) => list.map((n) => {
    const x = side === 'b' ? 0 : W - 8, tx = side === 'b' ? 14 : W - 14;
    return `<g class="sk-node" data-sk="${side}:${n.code}" tabindex="0"><rect x="${x}" y="${n.y}" width="8" height="${Math.max(2, n.h)}" rx="2" fill="${n.color}"/>`
      + (n.h >= 11 ? `<text x="${tx}" y="${n.y + n.h / 2 + 4}" text-anchor="${side === 'b' ? 'start' : 'end'}">${n.code} · ${fmtV(n.v)}</text>` : '') + '</g>';
  }).join('');
  return { total, svg: `<svg class="sksvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Aliran broker pembeli ke penjual">${links}${draw(L, 'b')}${draw(R, 's')}</svg>` };
}
