// Rumus target harga

export function getFraksi(harga) {
  if (harga < 200) return 1;
  if (harga < 500) return 2;
  if (harga < 2000) return 5;
  if (harga < 5000) return 10;
  return 25;
}

export function calculateTargets(rataRataBandar, barangBandar, ara, arb, totalBid, totalOffer, harga) {
  const fraksi = getFraksi(harga);
  const totalPapan = (ara - arb) / fraksi;
  const rataRataBidOfer = (totalBid + totalOffer) / totalPapan;
  const a = rataRataBandar * 0.05;
  const p = barangBandar / rataRataBidOfer;
  const targetRealistis1 = rataRataBandar + a + (p / 2) * fraksi;
  const targetMax = rataRataBandar + a + p * fraksi;

  return {
    fraksi,
    totalPapan: Math.round(totalPapan),
    rataRataBidOfer: Math.round(rataRataBidOfer),
    a: Math.round(a),
    p: Math.round(p),
    targetRealistis1: Math.round(targetRealistis1),
    targetMax: Math.round(targetMax),
  };
}

export function parseLot(str) {
  if (!str) return 0;
  return Number(String(str).replace(/,/g, ''));
}

// Tanggal lokal (YYYY-MM-DD). Jangan pakai toISOString: itu UTC dan bisa mundur sehari di WIB.
export function toLocalISO(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Sabtu/Minggu mundur ke Jumat
export function getDefaultDate() {
  const d = new Date();
  const dow = d.getDay();
  if (dow === 6) d.setDate(d.getDate() - 1);
  else if (dow === 0) d.setDate(d.getDate() - 2);
  return toLocalISO(d);
}
