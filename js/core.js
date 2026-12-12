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
    booth: { model: 'flat', flat: 0, persen: 0, dasar: 'semua', dibayarDiMuka: true, deposit: 0, depositKembali: false, lain: [] },
    jamBuka: '10:00', jamTutup: '21:00', targetHarian: 5600000, tampilTarget: true, impasOverride: 0,
    printer: { jalur: 'ble', autoFallback: true, lebar: 32, autoPrint: true, tiketDapur: false, logo: '' },
    ai: { provider: 'ollama', autoFallback: true, ollamaUrl: '', ollamaModel: 'qwen3-vl:8b-instruct-q4_K_M', timeout: 180, workerUrl: '', pin: '' },
    bonMap: {}, konversi: {},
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
      { id: 'lasagna', nama: 'Lasagna', harga: 45000, target: 120, targetHari: 60, bumbu: 1000, resep: [
        ['daging', 35], ['sheet', 2.5], ['mozza', 15], ['parmesan', 3], ['sauTomat', 30], ['sauSpageti', 20],
        ['susu', 50], ['terigu', 5], ['tray', 1], ['sfork', 1], ['plastik', 1]].map(([bahanId, qty]) => ({ bahanId, qty })) },
      { id: 'pasta', nama: 'Pasta', harga: 35000, target: 80, targetHari: 40, bumbu: 800, resep: [
        ['pasta', 60], ['daging', 25], ['sauSpageti', 40], ['sauTomat', 30], ['parmesan', 3], ['thinwall', 1],
        ['sfork', 1], ['sambal', 1], ['plastik', 1]].map(([bahanId, qty]) => ({ bahanId, qty })) },
      { id: 'mac', nama: 'Mac n Cheese', harga: 25000, target: 120, targetHari: 60, bumbu: 500, resep: [
        ['macaroni', 35], ['mozza', 15], ['susu', 40], ['terigu', 5], ['cup', 1], ['sfork', 1]]
        .map(([bahanId, qty]) => ({ bahanId, qty })) },
    ],
  };
}

// ---------- Stok (rata-rata bergerak; dihitung ulang dari riwayat) ----------
/**
 * sisa  = stok awal + masuk + koreksi manual (±) − terpakai(transaksi ok)
 * nilai = stok awal×harga + Σ total pembelian − Σ nilai pemakaian(transaksi ok)
 * harga rata-rata = nilai / sisa  (pemakaian dinilai dg harga rata-rata saat transaksi)
 */
export function computeStock(settings, txs, purchases) {
  const st = {};
  for (const b of settings.bahan) {
    st[b.id] = { id: b.id, awal: +b.stokAwal || 0, masuk: 0, terpakai: 0, nilai: (+b.stokAwal || 0) * (+b.harga || 0),
      pembelian: 0, koreksi: 0, lastPrice: +b.harga || 0 };
  }
  for (const p of [...purchases].sort((a, b) => a.ts - b.ts)) {
    const s = st[p.bahanId]; if (!s) continue;
    if (p.koreksi) { // koreksi stok fisik / harga: bukan belanja; harga koreksi jadi patokan kalau stok habis
      s.koreksi += +p.qty; s.nilai += +p.total; if (p.hargaSesudah != null) s.lastPrice = +p.hargaSesudah; continue;
    }
    s.masuk += +p.qty; s.nilai += +p.total; s.pembelian += +p.total;
    if (+p.qty > 0) s.lastPrice = +p.total / +p.qty;
  }
  for (const t of txs) {
    if (t.status !== 'ok') continue;
    for (const u of t.usage) { const s = st[u.bahanId]; if (!s) continue; s.terpakai += u.qty; s.nilai -= u.nilai; }
  }
  for (const s of Object.values(st)) {
    s.sisa = s.awal + s.masuk + s.koreksi - s.terpakai;
    s.avg = s.sisa > 1e-9 ? s.nilai / s.sisa : s.lastPrice;
    const dasar = s.awal + s.masuk + s.koreksi; // koreksi ikut: stok masuk yang salah input (mis. 10 juta → 1) tidak bikin tanda menipis
    s.pct = dasar > 0 ? s.sisa / dasar : 0;
    s.low = s.pct < 0.10;
  }
  return st;
}

// ---------- Cek anomali (aturan pasti; AI hanya menilai kewajaran harga) ----------
const fmtH = (v) => Math.abs(v) < 1000 ? 'Rp' + fmtNum(v, 2) : fmtRp(v);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; }; // median bawah: 1 pembelian rusak tidak jadi patokan
const fmtQ = (q) => Math.abs(q) > 0 && Math.abs(q) < 0.01 ? String(+q.toPrecision(2)).replace('.', ',') : fmtNum(q);
/** hasil: [{ lvl: 'err'|'warn', bahanId?, menuId?, judul, detail }] */
export function cekAnomali(S, stock, purchases) {
  const out = [];
  for (const b of S.bahan) {
    const s = stock[b.id]; if (!s) continue;
    const korTs = Math.max(0, ...purchases.filter(p => p.koreksi && p.bahanId === b.id).map(p => +p.ts || 0));
    const sat = b.satuan, beli = purchases.filter(p => p.bahanId === b.id && !p.koreksi && +p.qty > 0 && +p.total > 0 && !(+p.ts < korTs)); // yang sudah dikoreksi tidak jadi patokan
    const hs = beli.map(p => p.total / p.qty), m = median(hs); // patokan hanya dari pembelian nyata (harga master bisa sisa salah lama)
    const batas = ['g', 'ml'].includes(normUnit(sat)) ? 5000 : 5000000; // tidak ada bahan bazar > Rp5.000/g atau > Rp5 juta/pcs
    const dasar = s.awal + s.masuk + s.koreksi;
    const sebab = s.sisa <= 1e-9 ? `stok ${s.sisa < 0 ? 'minus' : 'habis'}, jadi harga pakai harga beli terakhir ${fmtH(s.lastPrice)}/${sat}`
      : dasar > 0 && s.sisa < dasar * 0.01 ? `sisa stok tinggal ${fmtQ(s.sisa)} ${sat} tapi nilai persediaan masih ${fmtRp(s.nilai)} — dibagi angka kecil jadi membengkak`
      : m > 0 && Math.abs(s.avg - m) <= m * 0.01 ? 'harga beli per satuannya sendiri sudah tidak wajar — cek qty stok masuk (konversi satuan)'
      : `nilai persediaan ${fmtRp(s.nilai)} untuk sisa ${fmtQ(s.sisa)} ${sat}`;
    if (!isFinite(s.avg) || s.avg < 0) out.push({ lvl: 'err', key: 'avg:' + b.id, bahanId: b.id, judul: `${b.nama}: harga rata-rata tidak valid`, detail: sebab });
    else if (s.avg > batas || (m > 0 && (s.avg > 10 * m || s.avg < m / 10)))
      out.push({ lvl: 'err', key: 'avg:' + b.id, bahanId: b.id, judul: `${b.nama}: harga rata² ${fmtH(s.avg)}/${sat}${m > 0 && Math.abs(s.avg - m) > m * 0.01 ? ` (harga beli biasanya ${fmtH(m)}/${sat})` : ''}`, detail: sebab });
    for (const p of beli) {
      const h = p.total / p.qty;
      if (p.qty > 1e6 || h > batas || (hs.length >= 2 && (h > 10 * m || h < m / 10)))
        out.push({ lvl: 'warn', key: 'beli:' + p.id, bahanId: b.id, judul: `${b.nama}: stok masuk ${p.tanggal || ''} ${p.toko || ''} — ${fmtQ(p.qty)} ${sat} @ ${fmtH(h)}`,
          detail: 'qty atau harga per satuan tidak wajar — kemungkinan konversi satuan salah' });
    }
    if (s.sisa < -1e-9) out.push({ lvl: 'warn', key: 'minus:' + b.id, bahanId: b.id, judul: `${b.nama}: stok minus ${fmtNum(s.sisa)} ${sat}`, detail: 'terpakai melebihi stok tercatat' });
  }
  for (const mn of S.menu) {
    const hpp = hppPorsi(mn, stock);
    if (!(+mn.harga > 0) || hpp <= mn.harga) continue;
    const top = mn.resep.filter(r => r.qty > 0).map(r => ({ r, b: S.bahan.find(x => x.id === r.bahanId), avg: stock[r.bahanId]?.avg || 0 }))
      .map(x => ({ ...x, c: x.r.qty * x.avg })).sort((a, b) => b.c - a.c)[0];
    out.push({ lvl: 'err', key: 'hpp:' + mn.id, menuId: mn.id, bahanId: top?.b?.id, judul: `${mn.nama}: HPP ${fmtRp(hpp)} > harga jual ${fmtRp(mn.harga)}`,
      detail: top ? `terbesar dari ${top.b?.nama || '?'}: ${fmtNum(top.r.qty)} ${top.b?.satuan || ''} × ${fmtH(top.avg)} = ${fmtRp(top.c)}`
        + (top.c > mn.harga && !out.some(a => !a.menuId && a.lvl === 'err' && a.bahanId === top.r.bahanId) ? ` — qty di resep tidak wajar (per porsi), ubah di Menu & Resep` : '') : '' });
  }
  return out;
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

// ---------- Booth (Fase 2) ----------
export const opsTotal = (s) => (+s.ops.gas || 0) + (+s.ops.tenaga || 0);
/** sewa flat untuk seluruh acara */
export const boothFlatTotal = (S) => {
  const b = S.booth, f = +b.flat || 0;
  return b.model === 'perHari' ? f * (S.jumlahHari || 1) : b.model === 'persen' ? 0 : f;
};
export const boothPct = (S) => ['persen', 'flatPersen'].includes(S.booth.model) ? (+S.booth.persen || 0) / 100 : 0;
export const lainTotal = (S) => (S.booth.lain || []).reduce((a, x) => a + (+x.rp || 0), 0);
/** frac = porsi biaya tetap (1 = seluruh acara, 1/jumlahHari = satu hari) */
export function boothCalc(S, omzet, qris, tunai, frac = 1) {
  const basis = S.booth.dasar === 'qris' ? qris : S.booth.dasar === 'tunai' ? tunai : omzet;
  const flat = boothFlatTotal(S) * frac, lain = lainTotal(S) * frac, pct = boothPct(S), bagiHasil = pct * basis;
  const prepaid = !!S.booth.dibayarDiMuka;
  return { flat, lain, pct, basis, bagiHasil, total: flat + lain + bagiHasil, setoran: bagiHasil + (prepaid ? 0 : flat + lain) };
}

// ---------- Laporan ----------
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
  const bo = boothCalc(settings, omzet, qris, tunai, frac);
  const labaKotor = omzet - hpp;
  return { nTx: ok.length, nVoid: voids.length, omzet, hpp, bumbu, hppBahan: hpp - bumbu, labaKotor,
    foodCost: omzet ? hpp / omzet : 0, ops, gas: (+settings.ops.gas || 0) * frac, tenaga: (+settings.ops.tenaga || 0) * frac,
    booth: bo.total, boothDetail: bo, labaBersih: labaKotor - ops - bo.total, qris, tunai, nQris, nTunai, porsi,
    txQris: ok.filter(t => t.metode === 'qris') };
}

/** total kas kecil yang sudah diisi (menu Keuangan) */
export const kasKecilTotal = (S) => (S.kasKecil || []).reduce((a, k) => a + (+k.rp || 0), 0);
export function balance(settings, txs, purchases) {
  const stock = computeStock(settings, txs, purchases);
  let persBahan = 0, persKemasan = 0, persAkhir = 0;
  for (const b of settings.bahan) {
    const v = (+b.stokAwal || 0) * (+b.harga || 0);
    if (b.kategori === 'kemasan') persKemasan += v; else persBahan += v;
    persAkhir += stock[b.id].nilai;
  }
  const kasOps = (settings.kasKecil || []).length ? kasKecilTotal(settings) : +settings.kasOperasional || 0; // kas kecil (menu Keuangan) menggantikan angka manual
  const depositAwal = +settings.booth.deposit || 0, kembali = !!settings.booth.depositKembali;
  const modal = kasOps + persKemasan + persBahan + depositAwal;
  const r = report(settings, txs, 'all'), bo = r.boothDetail;
  const belanja = purchases.filter(p => !p.koreksi).reduce((a, p) => a + (+p.total || 0), 0);
  const koreksi = purchases.filter(p => p.koreksi).reduce((a, p) => a + (+p.total || 0), 0); // selisih stok fisik (+ lebih / − hilang)
  const boothPrepaid = settings.booth.dibayarDiMuka ? bo.flat + bo.lain : 0;
  const kasOpsAkhir = kasOps - r.ops - belanja - r.bumbu - boothPrepaid + (kembali ? depositAwal : 0);
  const deposit = kembali ? 0 : depositAwal, bagiHasilTerutang = bo.setoran;
  const totalAset = kasOpsAkhir + r.omzet + persAkhir + deposit;
  const totalPasiva = bagiHasilTerutang + modal + r.labaBersih + koreksi;
  return { awal: { kasOps, persKemasan, persBahan, deposit: depositAwal, modal },
    akhir: { kasOps: kasOpsAkhir, belanja, bumbu: r.bumbu, ops: r.ops, boothPrepaid, depositKembali: kembali ? depositAwal : 0,
      kasPenjualan: r.omzet, persediaan: persAkhir, deposit, totalAset, bagiHasilTerutang, modal, laba: r.labaBersih, koreksi, totalPasiva },
    seimbang: Math.abs(totalAset - totalPasiva) < 0.5 };
}

// ---------- Target sales (Fase 2) ----------
const hhmm = (s) => { const [h, m] = String(s || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
export function minutesNow(ts = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour12: false, hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return (+p.hour % 24) * 60 + +p.minute;
}
/** Target impas omzet per hari */
export function impasAuto(S, purchases) {
  const modalBelanja = S.bahan.reduce((a, b) => a + (+b.stokAwal || 0) * (+b.harga || 0), 0)
    + purchases.filter(p => !p.koreksi).reduce((a, p) => a + (+p.total || 0), 0);
  const tetap = opsTotal(S) + boothFlatTotal(S) + lainTotal(S);
  return (modalBelanja + tetap) / (S.jumlahHari || 1) / Math.max(0.01, 1 - boothPct(S));
}
export const impasHarian = (S, purchases) => (+S.impasOverride > 0 ? +S.impasOverride : impasAuto(S, purchases));

/** jam (ts) saat omzet kumulatif hari itu pertama kali ≥ nilai */
export function reachedAt(okTxsSorted, value) {
  let cum = 0;
  for (const t of okTxsSorted) { cum += t.total; if (cum >= value) return t.ts; }
  return null;
}

export function targetStatus(S, txs, purchases, stock, now = Date.now()) {
  const dk = dateKey(now);
  const ok = txs.filter(t => t.status === 'ok' && t.tanggal === dk).sort((a, b) => a.ts - b.ts);
  const omzet = ok.reduce((a, t) => a + t.total, 0);
  const sold = {}; let porsiTot = 0;
  for (const t of ok) for (const i of t.items) { sold[i.menuId] = (sold[i.menuId] || 0) + i.qty; porsiTot += i.qty; }
  const impas = impasHarian(S, purchases), utama = +S.targetHarian || 0;
  const active = omzet < impas ? { jenis: 'impas', target: impas } : omzet < utama ? { jenis: 'utama', target: utama } : null;
  const topMenu = [...S.menu].sort((a, b) => b.harga - a.harga)[0];
  const avgPorsi = porsiTot ? omzet / porsiTot : S.menu.reduce((a, m) => a + +m.harga, 0) / (S.menu.length || 1);
  let pace = null;
  if (active) {
    active.kurang = active.target - omzet;
    active.porsiTop = topMenu ? Math.ceil(active.kurang / topMenu.harga) : 0;
    active.topNama = topMenu?.nama || '';
    const open = hhmm(S.jamBuka), close = hhmm(S.jamTutup), m = minutesNow(now);
    if (close > open && m >= open && m < close) {
      const expected = active.target * (m - open) / (close - open);
      const jamSisa = (close - m) / 60;
      pace = { delta: omzet - expected, perJam: Math.ceil(active.kurang / avgPorsi / Math.max(jamSisa, 1 / 60)), jamSisa };
    }
  }
  const menus = S.menu.map(mn => {
    const kurang = Math.max(0, (+mn.targetHari || 0) - (sold[mn.id] || 0));
    const bisa = portionsLeft(S, mn, stock).n;
    return { id: mn.id, nama: mn.nama, sold: sold[mn.id] || 0, target: +mn.targetHari || 0, kurang, bisa, stokKurang: kurang > bisa };
  });
  return { dk, omzet, impas, utama, active, pace, menus, tembus: utama > 0 && omzet >= utama };
}

/** target vs realisasi per hari acara */
export function targetPerDay(S, txs, purchases) {
  const impas = impasHarian(S, purchases), out = [];
  for (let d = 1; d <= S.jumlahHari; d++) {
    const ok = txs.filter(t => t.status === 'ok' && dayIndex(t.tanggal, S.tanggalMulai) === d).sort((a, b) => a.ts - b.ts);
    const omzet = ok.reduce((a, t) => a + t.total, 0);
    const sold = {}; for (const t of ok) for (const i of t.items) sold[i.menuId] = (sold[i.menuId] || 0) + i.qty;
    out.push({ hari: d, omzet, impas, utama: +S.targetHarian || 0, jamImpas: reachedAt(ok, impas),
      jamUtama: +S.targetHarian > 0 ? reachedAt(ok, +S.targetHarian) : null,
      menus: S.menu.map(m => ({ nama: m.nama, sold: sold[m.id] || 0, target: +m.targetHari || 0 })) });
  }
  return out;
}

/** Rp singkat: 1,8 jt / 700 rb */
export function fmtShort(n, rp = true) {
  const v = Math.round(Number(n) || 0), a = Math.abs(v), sg = v < 0 ? '-' : '';
  const body = a >= 1e6 ? (Math.round(a / 1e5) / 10).toLocaleString('id-ID') + ' jt'
    : a >= 1e3 ? Math.round(a / 1e3).toLocaleString('id-ID') + ' rb' : a.toLocaleString('id-ID');
  return sg + (rp ? 'Rp' : '') + body;
}

// ---------- Default untuk data lama ----------
export function withDefaults(S) {
  const seed = seedSettings(S.tanggalMulai);
  for (const k of ['booth', 'jamBuka', 'jamTutup', 'targetHarian', 'tampilTarget', 'impasOverride', 'printer', 'ai', 'bonMap', 'konversi'])
    if (S[k] === undefined) S[k] = seed[k];
  S.booth = { ...seed.booth, ...S.booth }; S.printer = { ...seed.printer, ...S.printer }; S.ai = { ...seed.ai, ...S.ai };
  const th = { lasagna: 60, pasta: 40, mac: 60 };
  for (const m of S.menu) if (m.targetHari === undefined) m.targetHari = th[m.id] ?? Math.round((+m.target || 0) / (S.jumlahHari || 1));
  return S;
}

// ---------- Foto bon / resep → bahan (Fase 3) ----------
export const normName = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const bigrams = (s) => { const t = ' ' + s + ' ', out = []; for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2)); return out; };
/** kemiripan 0..1 (Dice bigram + bonus kata yang sama) */
export function similarity(a, b) {
  a = normName(a); b = normName(b); if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a), B = bigrams(b), pool = [...B]; let hit = 0;
  for (const g of A) { const i = pool.indexOf(g); if (i >= 0) { hit++; pool.splice(i, 1); } }
  const dice = 2 * hit / (A.length + B.length);
  const wa = a.split(' ').filter(w => w.length > 2), wb = new Set(b.split(' ').filter(w => w.length > 2));
  const share = wa.filter(w => wb.has(w) || [...wb].some(x => x.startsWith(w) || w.startsWith(x))).length;
  return Math.min(1, dice + (share ? 0.25 : 0));
}
/** pilihan mapping: id bahan | '__abaikan' | '__baru' (+ skor) */
export function bestMatch(S, nama, memory = S.bonMap || {}) {
  const mem = memory[normName(nama)];
  if (mem && (mem === '__abaikan' || S.bahan.some(b => b.id === mem))) return { pilih: mem, skor: 1, ingat: true };
  let best = null, skor = 0;
  for (const b of S.bahan) { const k = similarity(nama, b.nama); if (k > skor) { skor = k; best = b.id; } }
  return skor >= 0.45 ? { pilih: best, skor } : { pilih: '__baru', skor };
}

const UNIT = { kg: 'kg', kilo: 'kg', kilogram: 'kg', g: 'g', gr: 'g', grm: 'g', gram: 'g', l: 'l', lt: 'l', ltr: 'l', liter: 'l',
  ml: 'ml', mili: 'ml', pcs: 'pcs', pc: 'pcs', bh: 'pcs', buah: 'pcs', biji: 'pcs', bj: 'pcs', butir: 'pcs', unit: 'pcs',
  lbr: 'lembar', lembar: 'lembar', sheet: 'lembar', btl: 'btl', botol: 'btl', pak: 'pack', pack: 'pack', pck: 'pack', pk: 'pack' };
export const KNOWN_UNITS = new Set(Object.values(UNIT));
export const normUnit = (u) => { const k = String(u || '').toLowerCase().replace(/[^a-z]/g, ''); return UNIT[k] || k; };
const BASE = { kg: ['g', 1000], g: ['g', 1], l: ['ml', 1000], ml: ['ml', 1] };
/** faktor konversi satuan bon → satuan bahan; null kalau harus ditanya */
export function unitFactor(S, fromUnit, bahan) {
  const f = normUnit(fromUnit), t = normUnit(bahan.satuan);
  if (f === t || !f) return 1;
  const rule = S.konversi?.[`${f}>${bahan.id}`]; if (rule > 0) return rule;
  if (BASE[f] && BASE[t] && BASE[f][0] === BASE[t][0]) return BASE[f][1] / BASE[t][1];
  return null;
}

/** "1 kg bahan jadi 8 porsi" → total porsi resep. Dihitung di sini (pasti), AI hanya membaca aturannya. */
const BERAT = { kg: 1000, g: 1, ons: 100, l: 1000, ml: 1 }; // 1 ml dianggap ≈ 1 g
export function porsiDariAturan(items, a) {
  const per = BERAT[normUnit(a?.satuan)];
  if (!a?.ada || !per || !(a.jumlah > 0) || !(a.porsi > 0)) return null;
  const nb = normName(a.bahan);
  const dasar = items.filter(it => !nb || normName(it.nama).includes(nb) || nb.includes(normName(it.nama)) || similarity(it.nama, a.bahan) >= 0.6);
  let total = 0; const lewat = [];
  for (const it of dasar) { const k = BERAT[normUnit(it.satuan)]; if (k && it.qty > 0) total += it.qty * k; else if (it.qty > 0) lewat.push(it.nama); }
  if (!(total > 0)) return null;
  const n = Math.floor(total / (a.jumlah * per) * a.porsi + 1e-9);
  const f = (x) => x.toLocaleString('id-ID', { maximumFractionDigits: 2 });
  return { porsi: n, teks: `${a.bahan || 'semua bahan'} ${f(total / per)} ${normUnit(a.satuan)} ÷ ${f(a.jumlah)} ${normUnit(a.satuan)} × ${f(a.porsi)} porsi = ${n} porsi`
    + (lewat.length ? ` (tidak dihitung karena bukan satuan berat/volume: ${lewat.join(', ')})` : '') };
}
/** isi kemasan dari nama barang, mis. "PASTA SPAGHETTI 500 GR" + bahan (g) → 500; null kalau tidak ada / beda jenis satuan */
const packOf = (nama) => {
  const m = String(nama || '').match(/(\d+(?:[.,]\d+)?)\s*(kg|kilo|gr|grm|gram|g|ml|lt|ltr|liter|l)\b/i);
  const u = m && BASE[normUnit(m[2])];
  return u ? { v: parseFloat(m[1].replace(',', '.')) * u[1], base: u[0] } : null;
};
export function packFactor(nama, bahan) {
  const p = packOf(nama), t = bahan && BASE[normUnit(bahan.satuan)];
  if (!p || !t || p.base !== t[0]) return null;
  const v = p.v / t[1];
  return v > 0 ? v : null;
}
/** berat/volume isi kemasan dari nama barang dalam g/ml ("250 GR" → 250), null kalau tidak tertulis */
export const packGrams = (nama) => packOf(nama)?.v || null;
const UNIT_WORDS = 'g gr gram kg kilo ml l lt liter ltr sdm sdt lembar lbr pcs pc buah bh butir siung slice pack pak sachet btl botol cup tray ons'.split(' ');
const qtyVal = (s) => { s = s.replace(',', '.'); if (s.includes('/')) { const [a, b] = s.split('/').map(Number); return b ? a / b : 0; } return parseFloat(s) || 0; };
/** parser resep teks sederhana (tanpa AI): satu bahan per baris */
export function parseRecipeText(text) {
  let porsi = 0; const items = [];
  const lines = String(text || '').split(/\n|;|,(?=\s*[a-zA-Z])/).map(l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
  const Q = '(\\d+(?:[.,]\\d+)?(?:\\/\\d+)?)';
  for (let line of lines) {
    let kali = 1; // "Margarine 400 gr x 3" → 1200 gr
    const km = line.match(/\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*$/i);
    if (km && /\d/.test(line.slice(0, km.index))) { kali = qtyVal(km[1]) || 1; line = line.slice(0, km.index).trim(); }
    const pm = line.match(/(?:untuk|utk|jadi|hasil)?\s*(\d+)\s*porsi/i); if (pm && !/\d\s*(g|gr|ml|kg)\b/i.test(line)) { porsi = +pm[1]; continue; }
    let m = line.match(new RegExp(`^(.+?)\\s*[:=]?\\s+${Q}\\s*([a-zA-Z]+)?\\.?$`));
    if (m && (!m[3] || UNIT_WORDS.includes(m[3].toLowerCase()))) { items.push({ nama: m[1].replace(/[:=]$/, '').trim(), qty: qtyVal(m[2]) * kali, satuan: m[3] || 'pcs', tidak_jelas: false }); continue; }
    m = line.match(new RegExp(`^${Q}\\s*([a-zA-Z]+)?\\s+(.+)$`));
    if (m) {
      const u = (m[2] || '').toLowerCase();
      if (UNIT_WORDS.includes(u)) items.push({ nama: m[3].trim(), qty: qtyVal(m[1]) * kali, satuan: m[2], tidak_jelas: false });
      else items.push({ nama: ((m[2] || '') + ' ' + m[3]).trim(), qty: qtyVal(m[1]) * kali, satuan: 'pcs', tidak_jelas: false });
      continue;
    }
    items.push({ nama: line, qty: 0, satuan: '', tidak_jelas: true });
  }
  return { porsi, items };
}
