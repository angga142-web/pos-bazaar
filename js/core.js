// Logika inti POS (tanpa DOM) — bisa dites di Node.
export const TZ = 'Asia/Jakarta';

const dkFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const tmFmt = new Intl.DateTimeFormat('id-ID', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });

/** 'YYYY-MM-DD' menurut waktu Jakarta */
export const dateKey = (ts = Date.now()) => dkFmt.format(new Date(ts));
/** 'HH.MM' waktu Jakarta */
export const timeStr = (ts) => tmFmt.format(new Date(ts)).replace(':', '.');
/** 'YYYY-MM-DD HH:MM:SS' waktu Jakarta */
export const stampStr = (ts) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}`;
};

export const fmtRp = (n) => {
  const v = Math.round(Number(n) || 0);
  return (v < 0 ? '-Rp' : 'Rp') + Math.abs(v).toLocaleString('id-ID');
};
export const fmtNum = (n, d = 2) => (Math.round((Number(n) || 0) * 10 ** d) / 10 ** d).toLocaleString('id-ID');

export const newId = (prefix = 'T') => prefix + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();

/** Hari ke-berapa (1-based) relatif ke tanggal mulai */
export const dayIndex = (dk, start) => Math.round((Date.parse(dk) - Date.parse(start)) / 86400000) + 1;

// ---------- Seed ----------
export function seedSettings(today = dateKey()) {
  const B = (id, nama, satuan, stokAwal, harga, kategori = 'bahan') => ({ id, nama, satuan, stokAwal, harga, kategori });
  return {
    profil: { nama: 'Pasta Bazaar', info: 'Stand No. __ • IG @__', footer: 'Terima kasih! Selamat menikmati :)' },
    tanggalMulai: today,
    jumlahHari: 2,
    kasOperasional: 400000,
    ops: { gas: 100000, tenaga: 300000 },
    qris: '',
    rekon: {},
    bahan: [
      B('daging', 'Daging giling', 'g', 7500, 90),
      B('sheet', 'Lasagna sheet', 'lembar', 300, 1467),
      B('mozza', 'Mozzarella', 'g', 4500, 120),
      B('parmesan', 'Parmesan', 'g', 1000, 180),
      B('pasta', 'Spaghetti + fettuccine', 'g', 4750, 38),
      B('macaroni', 'Macaroni', 'g', 1800, 33),
      B('sauTomat', 'Saus tomat Del Monte', 'g', 8000, 19),
      B('sauSpageti', 'Saus spageti Del Monte', 'g', 4000, 32),
      B('susu', 'Susu UHT', 'ml', 18000, 18.6),
      B('terigu', 'Terigu', 'g', 3000, 13),
      B('tray', 'Tray AX360 + lid', 'pcs', 200, 2250, 'kemasan'),
      B('thinwall', 'Thin wall 650ml', 'pcs', 400, 700, 'kemasan'),
      B('cup', 'Cup OX160 + lid', 'pcs', 200, 1100, 'kemasan'),
      B('sfork', 'Sfork', 'pcs', 200, 400, 'kemasan'),
      B('sambal', 'Saus sambal sachet', 'pcs', 240, 270),
      B('plastik', 'Plastik', 'pcs', 400, 150, 'kemasan'),
    ],
    menu: [
      { id: 'lasagna', nama: 'Lasagna', harga: 45000, target: 120, bumbu: 1000, resep: [
        ['daging', 35], ['sheet', 2.5], ['mozza', 15], ['parmesan', 3], ['sauTomat', 30], ['sauSpageti', 20],
        ['susu', 50], ['terigu', 5], ['tray', 1], ['sfork', 1], ['plastik', 1]].map(([bahanId, qty]) => ({ bahanId, qty })) },
      { id: 'pasta', nama: 'Pasta', harga: 35000, target: 80, bumbu: 800, resep: [
        ['pasta', 60], ['daging', 25], ['sauSpageti', 40], ['sauTomat', 30], ['parmesan', 3], ['thinwall', 1],
        ['sfork', 1], ['sambal', 1], ['plastik', 1]].map(([bahanId, qty]) => ({ bahanId, qty })) },
      { id: 'mac', nama: 'Mac n Cheese', harga: 25000, target: 120, bumbu: 500, resep: [
        ['macaroni', 35], ['mozza', 15], ['susu', 40], ['terigu', 5], ['cup', 1], ['sfork', 1]]
        .map(([bahanId, qty]) => ({ bahanId, qty })) },
    ],
  };
}

// ---------- Stok (rata-rata bergerak; dihitung ulang dari riwayat) ----------
/**
 * sisa  = stok awal + masuk − terpakai(transaksi ok)
 * nilai = stok awal×harga + Σ total pembelian − Σ nilai pemakaian(transaksi ok)
 * harga rata-rata = nilai / sisa  (pemakaian dinilai dg harga rata-rata saat transaksi)
 */
export function computeStock(settings, txs, purchases) {
  const st = {};
  for (const b of settings.bahan) {
    st[b.id] = { id: b.id, awal: +b.stokAwal || 0, masuk: 0, terpakai: 0, nilai: (+b.stokAwal || 0) * (+b.harga || 0),
      pembelian: 0, lastPrice: +b.harga || 0 };
  }
  for (const p of [...purchases].sort((a, b) => a.ts - b.ts)) {
    const s = st[p.bahanId]; if (!s) continue;
    s.masuk += +p.qty; s.nilai += +p.total; s.pembelian += +p.total;
    if (+p.qty > 0) s.lastPrice = +p.total / +p.qty;
  }
  for (const t of txs) {
    if (t.status !== 'ok') continue;
    for (const u of t.usage) { const s = st[u.bahanId]; if (!s) continue; s.terpakai += u.qty; s.nilai -= u.nilai; }
  }
  for (const s of Object.values(st)) {
    s.sisa = s.awal + s.masuk - s.terpakai;
    s.avg = s.sisa > 1e-9 ? s.nilai / s.sisa : s.lastPrice;
    s.pct = (s.awal + s.masuk) > 0 ? s.sisa / (s.awal + s.masuk) : 0;
    s.low = s.pct < 0.10;
  }
  return st;
}

/** HPP per porsi = Σ(qty resep × harga rata-rata) + bumbu flat */
export const hppPorsi = (menu, stock) =>
  menu.resep.reduce((a, r) => a + r.qty * (stock[r.bahanId]?.avg || 0), 0) + (+menu.bumbu || 0);

/** pemakaian bahan untuk keranjang {menuId: qty} */
export function cartUsage(settings, cart) {
  const use = {};
  for (const m of settings.menu) {
    const q = cart[m.id] || 0; if (!q) continue;
    for (const r of m.resep) use[r.bahanId] = (use[r.bahanId] || 0) + r.qty * q;
  }
  return use;
}

/** porsi yang masih bisa dibuat + bahan pembatas (setelah dikurangi keranjang) */
export function portionsLeft(settings, menu, stock, cart = {}) {
  const used = cartUsage(settings, cart);
  let n = Infinity, limiter = null;
  for (const r of menu.resep) {
    if (!(r.qty > 0)) continue;
    const sisa = (stock[r.bahanId]?.sisa || 0) - (used[r.bahanId] || 0);
    const k = Math.max(0, Math.floor(sisa / r.qty + 1e-9));
    if (k < n) { n = k; limiter = r.bahanId; }
  }
  return { n: n === Infinity ? 0 : n, limiter };
}

/** Bentuk transaksi dari keranjang. bayar = uang diterima (tunai). */
export function buildTx(settings, stock, cart, metode, bayar = 0, ts = Date.now()) {
  const items = [], usageMap = {};
  let total = 0, hpp = 0, bumbu = 0;
  for (const m of settings.menu) {
    const qty = cart[m.id] || 0; if (!qty) continue;
    const hp = hppPorsi(m, stock);
    items.push({ menuId: m.id, nama: m.nama, qty, harga: +m.harga, subtotal: qty * m.harga, hppPorsi: hp });
    total += qty * m.harga; hpp += qty * hp; bumbu += qty * (+m.bumbu || 0);
    for (const r of m.resep) usageMap[r.bahanId] = (usageMap[r.bahanId] || 0) + r.qty * qty;
  }
  const usage = Object.entries(usageMap).map(([bahanId, qty]) => ({ bahanId, qty, nilai: qty * (stock[bahanId]?.avg || 0) }));
  return { id: newId('T'), ts, tanggal: dateKey(ts), items, total, metode, bayar: metode === 'tunai' ? bayar : total,
    kembali: metode === 'tunai' ? bayar - total : 0, hpp, bumbu, usage, status: 'ok', cocok: false };
}

// ---------- Laporan ----------
export const opsTotal = (s) => (+s.ops.gas || 0) + (+s.ops.tenaga || 0);
export const boothCost = (_s, _omzet) => 0; // Fase 2

export function inFilter(settings, tx, filter) {
  return filter === 'all' || dayIndex(tx.tanggal, settings.tanggalMulai) === +filter;
}

export function report(settings, txs, filter = 'all') {
  const ok = txs.filter(t => t.status === 'ok' && inFilter(settings, t, filter));
  const voids = txs.filter(t => t.status === 'void' && inFilter(settings, t, filter));
  const porsi = Object.fromEntries(settings.menu.map(m => [m.id, { nama: m.nama, qty: 0, omzet: 0 }]));
  let omzet = 0, hpp = 0, bumbu = 0, qris = 0, tunai = 0, nQris = 0, nTunai = 0;
  for (const t of ok) {
    omzet += t.total; hpp += t.hpp; bumbu += t.bumbu || 0;
    if (t.metode === 'qris') { qris += t.total; nQris++; } else { tunai += t.total; nTunai++; }
    for (const it of t.items) {
      porsi[it.menuId] ??= { nama: it.nama, qty: 0, omzet: 0 };
      porsi[it.menuId].qty += it.qty; porsi[it.menuId].omzet += it.subtotal;
    }
  }
  const frac = filter === 'all' ? 1 : 1 / (settings.jumlahHari || 1);
  const ops = opsTotal(settings) * frac;
  const booth = boothCost(settings, omzet);
  const labaKotor = omzet - hpp;
  return { nTx: ok.length, nVoid: voids.length, omzet, hpp, bumbu, hppBahan: hpp - bumbu, labaKotor,
    foodCost: omzet ? hpp / omzet : 0, ops, gas: (+settings.ops.gas || 0) * frac, tenaga: (+settings.ops.tenaga || 0) * frac,
    booth, labaBersih: labaKotor - ops - booth, qris, tunai, nQris, nTunai, porsi, txQris: ok.filter(t => t.metode === 'qris') };
}

export function balance(settings, txs, purchases) {
  const stock = computeStock(settings, txs, purchases);
  let persBahan = 0, persKemasan = 0, persAkhir = 0;
  for (const b of settings.bahan) {
    const v = (+b.stokAwal || 0) * (+b.harga || 0);
    if (b.kategori === 'kemasan') persKemasan += v; else persBahan += v;
    persAkhir += stock[b.id].nilai;
  }
  const kasOps = +settings.kasOperasional || 0;
  const modal = kasOps + persKemasan + persBahan;
  const r = report(settings, txs, 'all');
  const belanja = purchases.reduce((a, p) => a + (+p.total || 0), 0);
  const kasOpsAkhir = kasOps - r.ops - belanja - r.bumbu;
  const deposit = 0, bagiHasilTerutang = 0; // Fase 2
  const totalAset = kasOpsAkhir + r.omzet + persAkhir + deposit;
  const totalPasiva = bagiHasilTerutang + modal + r.labaBersih;
  return { awal: { kasOps, persKemasan, persBahan, modal },
    akhir: { kasOps: kasOpsAkhir, belanja, bumbu: r.bumbu, ops: r.ops, kasPenjualan: r.omzet, persediaan: persAkhir, deposit,
      totalAset, bagiHasilTerutang, modal, laba: r.labaBersih, totalPasiva },
    seimbang: Math.abs(totalAset - totalPasiva) < 0.5 };
}
