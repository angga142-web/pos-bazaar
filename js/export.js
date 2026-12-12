// Export Excel (ExcelJS, rumus SUMIFS), CSV, JSON + Web Share
import { computeStock, report, balance, stampStr, dateKey, dayIndex, opsTotal, boothFlatTotal, boothPct, lainTotal } from './core.js';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const RP = '"Rp"#,##0;-"Rp"#,##0';

let excelLoading;
function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve();
  excelLoading ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = './vendor/exceljs-4.4.0.min.js';
    s.onload = res; s.onerror = () => { excelLoading = null; rej(new Error('Gagal memuat ExcelJS')); };
    document.head.append(s);
  });
  return excelLoading;
}

/** Kirim file lewat Web Share (WA/Drive) atau fallback download */
export async function shareOrDownload(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return 'share'; }
    catch (e) { if (e.name === 'AbortError') return 'batal'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'download';
}

const itemStr = (t) => t.items.map(i => `${i.qty}x ${i.nama}`).join(', ');

function sheet(wb, name, headers, widths) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(headers).font = { bold: true };
  ws.columns.forEach((c, i) => { c.width = widths[i] || 14; });
  return ws;
}
const F = (formula, result) => ({ formula, result });

export async function buildWorkbook(S, txs, purchases) {
  await loadExcelJS();
  const wb = new window.ExcelJS.Workbook();
  wb.creator = 'POS Bazaar'; wb.created = new Date();
  const stock = computeStock(S, txs, purchases);
  const nameOf = Object.fromEntries(S.bahan.map(b => [b.id, b.nama]));
  const sorted = [...txs].sort((a, b) => a.ts - b.ts);

  // 1. Bahan (diisi rumus setelah tab lain ada)
  const wsB = sheet(wb, 'Bahan', ['Nama', 'Satuan', 'Stok awal', 'Masuk', 'Terpakai', 'Sisa', 'Harga rata-rata', 'Nilai sisa', 'Harga awal', 'Kategori'],
    [26, 9, 11, 11, 11, 11, 15, 15, 12, 11]);
  // 2. Pembelian
  const wsP = sheet(wb, 'Pembelian', ['Tanggal bon', 'Toko', 'Nama di bon', 'Bahan', 'Qty', 'Satuan', 'Harga satuan', 'Total', 'ID bon'],
    [12, 16, 24, 26, 10, 9, 14, 14, 16]);
  for (const p of [...purchases].sort((a, b) => a.ts - b.ts)) {
    if (!nameOf[p.bahanId] || p.koreksi) continue;
    wsP.addRow([p.tanggal, p.toko || '', p.namaDiBon || '', nameOf[p.bahanId], +p.qty, p.satuan || '', +p.hargaSatuan, +p.total, p.bonId || p.id]);
  }
  // 3. Penjualan
  const wsJ = sheet(wb, 'Penjualan', ['Timestamp', 'ID', 'Item', 'Total', 'Metode', 'HPP', 'Status', 'Tanggal'],
    [20, 16, 36, 13, 9, 13, 8, 12]);
  for (const t of sorted) wsJ.addRow([stampStr(t.ts), t.id, itemStr(t), t.total, t.metode.toUpperCase(), t.hpp, t.status, t.tanggal]);
  // 4. Pemakaian (void: baris negatif tambahan)
  const wsU = sheet(wb, 'Pemakaian', ['ID transaksi', 'Bahan', 'Qty', 'Nilai'], [16, 26, 11, 14]);
  for (const t of sorted) {
    for (const u of t.usage) if (nameOf[u.bahanId]) wsU.addRow([t.id, nameOf[u.bahanId], u.qty, u.nilai]);
    if (t.status === 'void') for (const u of t.usage) if (nameOf[u.bahanId]) wsU.addRow([t.id + ' (void)', nameOf[u.bahanId], -u.qty, -u.nilai]);
  }
  // 4b. Koreksi stok manual (siapa, kapan, alasan)
  const wsK = sheet(wb, 'Koreksi Stok', ['Waktu', 'Admin', 'Bahan', 'Selisih', 'Nilai', 'Stok sebelum', 'Stok sesudah', 'Alasan', 'Harga sebelum', 'Harga sesudah'], [20, 14, 26, 11, 14, 12, 12, 30, 13, 13]);
  for (const p of [...purchases].filter(p => p.koreksi && nameOf[p.bahanId]).sort((a, b) => a.ts - b.ts))
    wsK.addRow([stampStr(p.ts), p.admin || '', nameOf[p.bahanId], +p.qty, +p.total, +p.sebelum, +p.sesudah, p.alasan || '', p.hargaSebelum ?? '', p.hargaSesudah ?? '']);
  // Bahan rows
  S.bahan.forEach((b, i) => {
    const r = i + 2, s = stock[b.id];
    wsB.addRow([b.nama, b.satuan, +b.stokAwal,
      F(`SUMIFS(Pembelian!$E:$E,Pembelian!$D:$D,A${r})`, s.masuk),
      F(`SUMIFS(Pemakaian!$C:$C,Pemakaian!$B:$B,A${r})`, s.terpakai),
      F(`C${r}+D${r}-E${r}+SUMIFS('Koreksi Stok'!$D:$D,'Koreksi Stok'!$C:$C,A${r})`, s.sisa),
      F(`IF(F${r}>0,H${r}/F${r},I${r})`, s.sisa > 1e-9 ? s.avg : +b.harga),
      F(`C${r}*I${r}+SUMIFS(Pembelian!$H:$H,Pembelian!$D:$D,A${r})-SUMIFS(Pemakaian!$D:$D,Pemakaian!$B:$B,A${r})+SUMIFS('Koreksi Stok'!$E:$E,'Koreksi Stok'!$C:$C,A${r})`, s.nilai),
      +b.harga, b.kategori]);
  });
  const nB = S.bahan.length + 1;

  // 5. Rekap Harian
  const wsR = sheet(wb, 'Rekap Harian', ['Tanggal', 'Omzet', 'HPP', 'Laba kotor', 'QRIS', 'Tunai', 'Biaya operasional', 'Biaya booth', 'Laba bersih', 'Setoran ke penyelenggara'],
    [12, 14, 14, 14, 14, 14, 16, 14, 14, 18]);
  const dates = new Set();
  for (let d = 0; d < S.jumlahHari; d++) dates.add(dateKey(Date.parse(S.tanggalMulai + 'T12:00:00+07:00') + d * 86400000));
  txs.forEach(t => dates.add(t.tanggal));
  const opsDay = opsTotal(S) / (S.jumlahHari || 1);
  const fixDay = (boothFlatTotal(S) + lainTotal(S)) / (S.jumlahHari || 1), pct = boothPct(S);
  const basisCol = { semua: 'B', qris: 'E', tunai: 'F' }[S.booth.dasar] || 'B', prepaid = !!S.booth.dibayarDiMuka;
  const dayList = [...dates].sort();
  dayList.forEach((dk, i) => {
    const r = i + 2, d = dayIndex(dk, S.tanggalMulai);
    const inEvent = d >= 1 && d <= S.jumlahHari;
    const rep = report(S, txs.filter(t => t.tanggal === dk), 'all');
    const k = (col, extra = '') => `SUMIFS(Penjualan!$${col}:$${col},Penjualan!$H:$H,$A${r},Penjualan!$G:$G,"ok"${extra})`;
    const ops = inEvent ? opsDay : 0, fix = inEvent ? fixDay : 0;
    const basis = { B: rep.omzet, E: rep.qris, F: rep.tunai }[basisCol], booth = fix + pct * basis;
    wsR.addRow([dk, F(k('D'), rep.omzet), F(k('F'), rep.hpp), F(`B${r}-C${r}`, rep.labaKotor),
      F(k('D', ',Penjualan!$E:$E,"QRIS"'), rep.qris), F(k('D', ',Penjualan!$E:$E,"TUNAI"'), rep.tunai), ops,
      F(`${fix}+${pct}*${basisCol}${r}`, booth), F(`D${r}-G${r}-H${r}`, rep.labaKotor - ops - booth),
      F(`${prepaid ? 0 : fix}+${pct}*${basisCol}${r}`, (prepaid ? 0 : fix) + pct * basis)]);
  });
  const last = dayList.length + 1, tr = last + 1;
  const tot = wsR.addRow(['TOTAL', ...'BCDEFGHIJ'.split('').map(c => F(`SUM(${c}2:${c}${last})`, undefined))]);
  tot.font = { bold: true };

  // 6. Neraca
  const nr = balance(S, txs, purchases);
  const wsN = sheet(wb, 'Neraca', ['Pos', 'Nilai'], [62, 16]);
  const add = (label, v, bold) => { const row = wsN.addRow([label, v]); if (bold) row.font = { bold: true }; return row.number; };
  add('NERACA AWAL', null, true);
  const rKas = add('Kas operasional', nr.awal.kasOps);
  const rKem = add('Persediaan kemasan', F(`SUMPRODUCT((Bahan!J2:J${nB}="kemasan")*Bahan!C2:C${nB}*Bahan!I2:I${nB})`, nr.awal.persKemasan));
  const rBah = add('Persediaan bahan', F(`SUMPRODUCT((Bahan!J2:J${nB}<>"kemasan")*Bahan!C2:C${nB}*Bahan!I2:I${nB})`, nr.awal.persBahan));
  const rDep0 = add('Deposit booth', nr.awal.deposit);
  const rModal = add('Modal', F(`B${rKas}+B${rKem}+B${rBah}+B${rDep0}`, nr.awal.modal), true);
  add('', null);
  add('NERACA AKHIR — Aset', null, true);
  const rBumbu = add('  (info) Bumbu flat terpakai', nr.akhir.bumbu);
  const rPre = add('  (info) Sewa & biaya lain dibayar di muka', nr.akhir.boothPrepaid);
  const rDepK = add('  (info) Deposit kembali', nr.akhir.depositKembali);
  const rKasAk = add('Kas operasional (− biaya, − belanja, − bumbu, − sewa di muka, + deposit kembali)',
    F(`B${rKas}-'Rekap Harian'!G${tr}-B${rPre}-SUM(Pembelian!H:H)-B${rBumbu}+B${rDepK}`, nr.akhir.kasOps));
  const rJual = add('Kas penjualan', F(`'Rekap Harian'!B${tr}`, nr.akhir.kasPenjualan));
  const rPers = add('Nilai sisa persediaan', F(`SUM(Bahan!H2:H${nB})`, nr.akhir.persediaan));
  const rDep = add('Deposit booth', nr.akhir.deposit);
  const rAset = add('Total aset', F(`B${rKasAk}+B${rJual}+B${rPers}+B${rDep}`, nr.akhir.totalAset), true);
  add('NERACA AKHIR — Kewajiban & Modal', null, true);
  const rBH = add('Setoran penyelenggara terutang', F(`'Rekap Harian'!J${tr}`, nr.akhir.bagiHasilTerutang));
  const rM2 = add('Modal', F(`B${rModal}`, nr.akhir.modal));
  const rLaba = add('Laba bersih', F(`'Rekap Harian'!I${tr}`, nr.akhir.laba));
  const rKor = add('Selisih koreksi stok (+ lebih / − hilang)', F(`SUM('Koreksi Stok'!E:E)`, nr.akhir.koreksi));
  const rPas = add('Total kewajiban + modal', F(`B${rBH}+B${rM2}+B${rLaba}+B${rKor}`, nr.akhir.totalPasiva), true);
  add('Cek', F(`IF(ABS(B${rAset}-B${rPas})<1,"SEIMBANG","TIDAK SEIMBANG")`, nr.seimbang ? 'SEIMBANG' : 'TIDAK SEIMBANG'), true);

  // Format Rupiah
  const fmt = (ws, cols) => cols.forEach(c => { ws.getColumn(c).numFmt = RP; });
  fmt(wsB, [7, 8, 9]); fmt(wsP, [7, 8]); fmt(wsK, [5, 9, 10]); fmt(wsJ, [4, 6]); fmt(wsU, [4]); fmt(wsR, [2, 3, 4, 5, 6, 7, 8, 9, 10]); fmt(wsN, [2]);
  wsB.getColumn(7).numFmt = '"Rp"#,##0.00';
  [3, 4, 5, 6].forEach(c => { wsB.getColumn(c).numFmt = '#,##0.##'; });
  wsU.getColumn(3).numFmt = '#,##0.##';
  return wb;
}

export async function exportExcel(S, txs, purchases) {
  const wb = await buildWorkbook(S, txs, purchases);
  const buf = await wb.xlsx.writeBuffer();
  return shareOrDownload(new Blob([buf], { type: XLSX_TYPE }), `Bazaar_${dateKey()}.xlsx`);
}

export function exportCSV(txs) {
  const esc = (v) => /[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v;
  const rows = [['timestamp', 'id', 'item', 'total', 'metode', 'hpp', 'status']];
  for (const t of [...txs].sort((a, b) => a.ts - b.ts)) rows.push([stampStr(t.ts), t.id, itemStr(t), t.total, t.metode, Math.round(t.hpp), t.status]);
  const blob = new Blob(['﻿' + rows.map(r => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' });
  return shareOrDownload(blob, `Transaksi_${dateKey()}.csv`);
}

/** CSV audit semua bon (foto/manual): baris 1 = total belanja, lalu rincian per barang */
export function exportBonCSV(S, bons) {
  const esc = (v) => /[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v;
  const nama = (id) => S.bahan.find(b => b.id === id)?.nama || '';
  const list = [...bons].sort((a, b) => (a.tanggal || '').localeCompare(b.tanggal || '') || a.ts - b.ts);
  const total = list.reduce((a, b) => a + (+b.total || 0), 0), pajak = list.reduce((a, b) => a + (+b.pajak || 0), 0);
  const tgl = list.map(b => b.tanggal).filter(Boolean);
  const rows = [
    ['TOTAL BELANJA', Math.round(total), 'Total pajak', Math.round(pajak), 'Jumlah bon', list.length, 'Periode', tgl.length ? `${tgl[0]} s/d ${tgl.at(-1)}` : ''],
    ['Per sumber dana', ...Object.entries(list.reduce((a, b) => { const k = b.sumberDana || '(belum diisi)'; a[k] = (a[k] || 0) + (+b.total || 0); return a; }, {}))
      .flatMap(([k, v]) => [k, Math.round(v)])],
    [],
    ['Tanggal', 'ID bon', 'Sumber dana', 'Supplier', 'Kontak supplier', 'No PO', 'No surat jalan', 'Kode barang', 'Nama barang', 'Jumlah', 'Satuan',
      'Harga satuan', 'Total', 'Promo / diskon', 'Pajak', 'Masuk stok sebagai', 'Dibaca oleh'],
  ];
  for (const b of list) {
    const head = [b.tanggal, b.id, b.sumberDana || '', b.toko || '', b.kontak || '', b.noPO || '', b.noSJ || ''];
    for (const it of b.items || []) {
      const harga = +it.harga_satuan || (it.qty ? Math.round((+it.total || 0) / it.qty) : 0);
      const ke = it.map === '__abaikan' ? 'tidak (bukan stok)' : nama(it.bahanId || it.map) || it.nama_di_bon;
      rows.push([...head, it.kode_barang || '', it.nama_di_bon, it.qty, it.satuan, harga, Math.round(+it.total || 0), it.promo ? `Promo diskon ${it.diskon}% (sebelum ${Math.round(it.totalSebelumDiskon || 0)})` : '', '', ke, b.provider || 'manual']);
    }
    rows.push([...head, '', '— TOTAL BON —', '', '', '', Math.round(+b.total || 0), '', Math.round(+b.pajak || 0), '', b.provider || 'manual']);
  }
  const blob = new Blob(['\ufeff' + rows.map(r => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' });
  return shareOrDownload(blob, `Audit_Belanja_${dateKey()}.csv`);
}

export function exportJSON(S, txs, purchases, bons = []) {
  const settings = { ...S, ai: { ...S.ai, pin: '' } }; // PIN Worker tidak ikut backup
  const data = { app: 'pos-bazaar', version: 1, exportedAt: new Date().toISOString(), settings, tx: txs, purchases, bons };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const stamp = stampStr(Date.now()).replace(/[: ]/g, '').slice(0, 13);
  return shareOrDownload(blob, `Backup_POS_${stamp}.json`);
}

// ---------- Stok opname: download → hitung fisik / revisi di Excel → upload ----------
const OP_HDR = ['ID', 'Bahan', 'Satuan', 'Stok sistem', 'Harga rata² sistem', 'Stok fisik', 'Harga per satuan', 'Selisih stok', 'Nilai selisih', 'Alasan'];
export async function exportOpname(S, stock) {
  await loadExcelJS();
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Stok Opname'), now = Date.now();
  ws.addRow([`Stok opname · ${S.profil?.nama || ''}`]).font = { bold: true, size: 14 };
  ws.addRow(['Isi kolom KUNING (stok fisik hasil hitung, harga, alasan), lalu upload file ini di tab Stok → ⬆ Upload hasil opname. Jangan ubah kolom ID.']);
  ws.addRow(['Diunduh', stampStr(now), now]);
  ws.getRow(3).getCell(3).font = { color: { argb: 'FFFFFFFF' } };
  const h = ws.addRow(OP_HDR); h.font = { bold: true }; h.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFEFEF' } }; });
  S.bahan.forEach((b, k) => {
    const s = stock[b.id] || { sisa: 0, avg: 0 }, r = 5 + k;
    ws.addRow([b.id, b.nama, b.satuan, s.sisa, s.avg, s.sisa, s.avg, { formula: `F${r}-D${r}` }, { formula: `F${r}*G${r}-D${r}*E${r}` }, '']);
    for (const c of ['F', 'G', 'J']) ws.getCell(`${c}${r}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2A8' } };
  });
  ws.columns.forEach((c, i) => { c.width = [10, 28, 8, 13, 16, 13, 16, 13, 15, 26][i]; });
  for (const c of ['D', 'F', 'H']) ws.getColumn(c).numFmt = '#,##0.##';
  for (const c of ['E', 'G']) ws.getColumn(c).numFmt = '"Rp"#,##0.##';
  ws.getColumn('I').numFmt = RP;
  ws.views = [{ state: 'frozen', ySplit: 4, xSplit: 2 }];
  const buf = await wb.xlsx.writeBuffer();
  return shareOrDownload(new Blob([buf], { type: XLSX_TYPE }), `Stok_opname_${dateKey()}.xlsx`);
}
/** baca file opname → { ts, rows: [{ id, nama, fisik, harga, alasan }] } (angka: null kalau kosong) */
export async function parseOpname(file) {
  await loadExcelJS();
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.getWorksheet('Stok Opname') || wb.worksheets[0];
  const val = (c) => { let v = c.value; if (v && typeof v === 'object') v = v.result ?? v.text ?? (v.richText ? v.richText.map(t => t.text).join('') : null); return v; };
  const num = (v) => v === null || v === undefined || v === '' ? null : typeof v === 'number' ? v
    : (n => Number.isFinite(n) ? n : null)(parseFloat(String(v).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')));
  let hdr = 0; const col = {};
  ws.eachRow((row, r) => { if (!hdr && OP_HDR.every((h, i) => String(val(row.getCell(i + 1)) ?? '').trim() === h)) hdr = r; });
  if (!hdr) throw new Error('Format tidak dikenali — pakai file dari tombol Download stok opname');
  OP_HDR.forEach((h, i) => { col[h] = i + 1; });
  const rows = [];
  ws.eachRow((row, r) => {
    if (r <= hdr) return;
    const id = String(val(row.getCell(col.ID)) ?? '').trim(); if (!id) return;
    rows.push({ id, nama: String(val(row.getCell(col.Bahan)) ?? ''), fisik: num(val(row.getCell(col['Stok fisik']))),
      harga: num(val(row.getCell(col['Harga per satuan']))), alasan: String(val(row.getCell(col.Alasan)) ?? '').trim() });
  });
  return { ts: +val(ws.getCell('C3')) || 0, rows };
}
