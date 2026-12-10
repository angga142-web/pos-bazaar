import * as C from './core.js';
import * as DB from './db.js';
import { exportExcel, exportCSV, exportJSON } from './export.js';
import * as PR from './printer.js';

const { fmtRp, fmtNum, fmtShort } = C;
const fmtPrice = (v) => Math.abs(v) < 1000 && Math.round(v) !== v ? 'Rp' + fmtNum(v, 2) : fmtRp(v);
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const st = { S: null, txs: [], purchases: [], cart: {}, view: 'kasir', filter: '1' };
let stock = {};

// ---------- util UI ----------
let toastT;
function toast(msg, ms = 2500, action = null) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  if (action) {
    const b = document.createElement('button'); b.className = 'btn-sm'; b.textContent = action.label;
    b.onclick = () => { t.hidden = true; action.fn(); }; t.append(' ', b);
  }
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms);
}
function modal(html, full = false) {
  const m = $('#modal'); m.className = full ? 'full' : ''; m.innerHTML = `<div class="sheet">${html}</div>`; m.hidden = false;
  return m;
}
const closeModal = () => { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; };
function confirmBox(msg, okLabel = 'Ya') {
  return new Promise(res => {
    modal(`<p style="font-size:1.05rem">${msg}</p><div class="row"><button data-x="0">Batal</button><button class="btn-p" data-x="1">${esc(okLabel)}</button></div>`);
    $('#modal .sheet').onclick = (e) => { const b = e.target.closest('[data-x]'); if (b) { closeModal(); res(b.dataset.x === '1'); } };
  });
}
const bahanById = (id) => st.S.bahan.find(b => b.id === id);
const saveS = () => DB.setKV('settings', st.S);
const todayKey = () => C.dateKey();

function refresh() {
  stock = C.computeStock(st.S, st.txs, st.purchases);
  renderTop();
  ({ kasir: renderKasir, stok: renderStok, laporan: renderLaporan, atur: renderAtur })[st.view]();
}

function renderTop() {
  const d = C.dayIndex(todayKey(), st.S.tanggalMulai);
  const hari = d >= 1 && d <= st.S.jumlahHari ? `Hari ${d}` : 'Di luar jadwal';
  const tgl = new Intl.DateTimeFormat('id-ID', { timeZone: C.TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date());
  $('#top').innerHTML = `<b>${esc(st.S.profil.nama)}</b><span>${hari} · ${tgl} ${navigator.onLine ? '' : '<span class="off">offline</span>'}</span>`;
}

// ---------- KASIR ----------
function renderKasir() {
  const S = st.S, cart = st.cart;
  const total = S.menu.reduce((a, m) => a + (cart[m.id] || 0) * m.harga, 0);
  const lines = S.menu.filter(m => cart[m.id]).map(m =>
    `<div class="kv"><span>${cart[m.id]} × ${esc(m.nama)}</span><span class="num">${fmtRp(cart[m.id] * m.harga)}</span></div>`).join('');
  const ts = targetToday(), showT = !!ts;
  const kurang = Object.fromEntries((ts?.menus || []).map(x => [x.id, x.kurang]));
  const menus = S.menu.map(m => {
    const p = C.portionsLeft(S, m, stock, cart);
    const lim = bahanById(p.limiter);
    return `<div class="card menu">
      <div class="nm">${esc(m.nama)}${showT && kurang[m.id] > 0 ? ` <span class="badge">kurang ${kurang[m.id]}</span>` : ''}</div>
      <div class="qty"><button data-act="minus" data-id="${m.id}" ${cart[m.id] ? '' : 'disabled'}>−</button>
        <output>${cart[m.id] || 0}</output><button class="plus" data-act="plus" data-id="${m.id}">+</button></div>
      <div class="pr">${fmtRp(m.harga)}</div>
      <div class="left ${p.n < 10 ? 'low' : ''}">sisa ${p.n} porsi${p.n < 10 && lim ? ` · ${esc(lim.nama)}` : ''}</div>
    </div>`;
  }).join('');
  const today = st.txs.filter(t => t.tanggal === todayKey()).sort((a, b) => b.ts - a.ts);
  const hist = today.map(t => `<div class="hist ${t.status}">
      <span class="num">${C.timeStr(t.ts)}</span>
      <span class="tt">${esc(t.items.map(i => `${i.qty} ${i.nama}`).join(', '))}<br>
        <span class="tag ${t.status === 'void' ? 'void' : t.metode}">${t.status === 'void' ? 'VOID' : t.metode.toUpperCase()}</span>
        <span class="muted">${t.id}</span></span>
      <span class="right"><b class="num">${fmtRp(t.total)}</b><br>
        <button class="btn-sm" data-act="reprint" data-id="${t.id}" title="Print ulang">🖨</button>
        ${t.status === 'ok' ? `<button class="btn-sm" data-act="void" data-id="${t.id}">Void</button>` : ''}</span>
    </div>`).join('');
  const okToday = today.filter(t => t.status === 'ok');
  $('#v-kasir').innerHTML = `${targetBanner(ts)}${menus}
    <div class="card">${lines || '<p class="muted">Keranjang kosong — tekan + pada menu.</p>'}
      <div class="total num">${fmtRp(total)}</div>
      <div class="paybtns" style="margin-top:10px">
        <button class="btn-p" data-act="pay" data-m="qris" ${total ? '' : 'disabled'}>QRIS</button>
        <button class="btn-g" data-act="pay" data-m="tunai" ${total ? '' : 'disabled'}>Tunai</button>
      </div>
      ${total ? '<button data-act="clear" style="width:100%;margin-top:8px">Kosongkan</button>' : ''}
    </div>
    <h2>Riwayat hari ini <span class="muted">(${okToday.length} trx · ${fmtRp(okToday.reduce((a, t) => a + t.total, 0))})</span></h2>
    <div class="card" style="padding:0 12px">${hist || '<p class="muted">Belum ada transaksi.</p>'}</div>`;
}

/** status target hari ini (null kalau banner dimatikan / di luar hari acara) */
function targetToday() {
  const S = st.S, d = C.dayIndex(todayKey(), S.tanggalMulai);
  if (!S.tampilTarget || d < 1 || d > S.jumlahHari) return null;
  return C.targetStatus(S, st.txs, st.purchases, stock);
}
function targetBanner(ts) {
  if (!ts) return '';
  let h = '';
  const a = ts.active;
  if (a) {
    const pct = Math.min(100, ts.omzet / a.target * 100);
    h += `<div class="tbar ${a.jenis}"><div><b>${a.jenis === 'impas' ? 'Menuju impas' : 'Target utama'}:</b>
      ${fmtShort(ts.omzet)} / ${fmtShort(a.target, false)} — kurang ${fmtShort(a.kurang)} (±${a.porsiTop} porsi ${esc(a.topNama.toLowerCase())})</div>
      <div class="prog"><i style="width:${pct}%"></i></div>
      ${ts.pace ? `<div class="pace ${ts.pace.delta >= 0 ? 'up' : 'down'}">${ts.pace.delta >= 0 ? `▲ Di atas pace +${fmtShort(ts.pace.delta)}`
        : `▼ Ketinggalan ${fmtShort(-ts.pace.delta)} — perlu ±${ts.pace.perJam} porsi/jam sampai tutup`}</div>` : ''}</div>`;
    const kurangStok = ts.menus.filter(m => m.stokKurang);
    if (kurangStok.length) h += `<div class="warn">⚠ Stok tidak cukup kejar target: ${kurangStok.map(m => `${esc(m.nama)} kurang ${m.kurang}, stok cukup ${m.bisa}`).join('; ')}</div>`;
  }
  return h;
}

async function doPrint(tx) {
  try { const via = await PR.printReceipt(st.S, tx); if (via === 'rawbt' && st.S.printer.jalur === 'ble') toast('BLE gagal — struk dikirim ke RawBT', 3000); }
  catch (e) { console.warn(e); toast('Print gagal: ' + e.message, 7000, { label: 'Coba lagi', fn: () => doPrint(tx) }); }
}

async function addToCart(id, d) {
  const m = st.S.menu.find(x => x.id === id);
  if (d > 0 && C.portionsLeft(st.S, m, stock, st.cart).n < 1) {
    const lim = bahanById(C.portionsLeft(st.S, m, stock, {}).limiter);
    if (!await confirmBox(`Stok tercatat tidak cukup untuk <b>${esc(m.nama)}</b> (pembatas: ${esc(lim?.nama || '-')}). Tetap tambah?`, 'Tetap tambah')) return;
  }
  st.cart[id] = Math.max(0, (st.cart[id] || 0) + d);
  if (!st.cart[id]) delete st.cart[id];
  renderKasir();
}

function cartTotal() { return st.S.menu.reduce((a, m) => a + (st.cart[m.id] || 0) * m.harga, 0); }

function payQris() {
  const total = cartTotal();
  const img = st.S.qris ? `<img src="${st.S.qris}" alt="QRIS">` : '<p class="warn err">Gambar QRIS belum diupload (Pengaturan → QRIS).</p>';
  const m = modal(`<div class="muted" style="text-align:center">Ketik nominal ini di aplikasi pembayaran:</div>
    <div class="qris-amt num">${fmtRp(total)}</div>
    <div class="qris-img">${img}</div>
    <div class="row"><button data-x="batal">Batal</button><button class="btn-g" data-x="ok" style="flex:2;min-height:68px;font-size:1.2rem">Sudah dibayar</button></div>`, true);
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'batal') return closeModal();
    await saveTx('qris', total);
  };
}

function payTunai() {
  const total = cartTotal();
  const quick = [...new Set([total, 50000, 100000, 150000, 200000].filter(v => v >= total))].slice(0, 4);
  const m = modal(`<div class="muted">Total</div><div class="total num" style="text-align:left">${fmtRp(total)}</div>
    <label class="f">Uang diterima<input id="cash" inputmode="numeric" placeholder="0" autocomplete="off"></label>
    <div class="chips">${quick.map(v => `<button class="btn-sm" data-q="${v}">${v === total ? 'Uang pas' : fmtRp(v)}</button>`).join('')}</div>
    <div class="muted" style="margin-top:12px;text-align:center">Kembalian</div><div class="change num" id="chg">—</div>
    <div class="row" style="margin-top:12px"><button data-x="batal">Batal</button><button class="btn-g" data-x="ok" id="okCash" disabled style="flex:2">Simpan</button></div>`);
  const inp = $('#cash', m), upd = () => {
    const v = +inp.value.replace(/\D/g, '');
    inp.value = v ? v.toLocaleString('id-ID') : '';
    $('#chg', m).textContent = v >= total ? fmtRp(v - total) : (v ? `kurang ${fmtRp(total - v)}` : '—');
    $('#okCash', m).disabled = v < total;
    return v;
  };
  inp.oninput = upd; setTimeout(() => inp.focus(), 50);
  m.querySelector('.sheet').onclick = async (e) => {
    const q = e.target.closest('[data-q]'); if (q) { inp.value = q.dataset.q; upd(); return; }
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'batal') return closeModal();
    const v = upd(); if (v >= total) await saveTx('tunai', v);
  };
}

async function saveTx(metode, bayar) {
  const before = targetToday();
  const tx = C.buildTx(st.S, stock, st.cart, metode, bayar);
  await DB.put('tx', tx);
  st.txs.push(tx); st.cart = {};
  closeModal(); refresh();
  const after = targetToday();
  if (before && after && !before.tembus && after.tembus) toast('🎉 Target tembus!', 3000);
  else toast(`Tersimpan ${tx.id} · ${fmtRp(tx.total)}${metode === 'tunai' ? ` · kembali ${fmtRp(tx.kembali)}` : ''}`, 3500);
  if (st.S.printer.autoPrint) doPrint(tx); // tidak ditunggu: print gagal tidak memblokir kasir
}

async function voidTx(id) {
  const t = st.txs.find(x => x.id === id);
  if (!await confirmBox(`Void transaksi <b>${t.id}</b> (${fmtRp(t.total)}, ${t.metode.toUpperCase()})?<br>Stok bahan akan dikembalikan.`, 'Void')) return;
  t.status = 'void'; t.voidTs = Date.now();
  await DB.put('tx', t); refresh(); toast('Transaksi di-void, stok dikembalikan');
}

// ---------- STOK ----------
function renderStok() {
  const S = st.S;
  const porsi = S.menu.map(m => {
    const p = C.portionsLeft(S, m, stock);
    return `<div class="kv"><span><b>${esc(m.nama)}</b>: bisa dibuat <b>${p.n}</b> porsi lagi</span><span class="muted">pembatas: ${esc(bahanById(p.limiter)?.nama || '-')}</span></div>`;
  }).join('');
  const rows = S.bahan.map(b => {
    const s = stock[b.id];
    return `<tr class="${s.low ? 'low' : ''}"><td>${esc(b.nama)}${s.low ? ' ⚠' : ''}</td><td class="n"><b>${fmtNum(s.sisa)}</b></td><td>${esc(b.satuan)}</td>
      <td class="n">${fmtNum(s.awal)}</td><td class="n">${fmtNum(s.masuk)}</td><td class="n">${fmtNum(s.terpakai)}</td><td class="n">${fmtPrice(s.avg)}</td><td class="n">${fmtRp(s.nilai)}</td>
      <td><button class="btn-sm" data-act="addstock" data-id="${b.id}">+ Stok</button></td></tr>`;
  }).join('');
  const lows = S.bahan.filter(b => stock[b.id].low);
  const nilai = S.bahan.reduce((a, b) => a + stock[b.id].nilai, 0);
  const masuk = [...st.purchases].sort((a, b) => b.ts - a.ts).slice(0, 15).map(p =>
    `<div class="kv"><span>${esc(p.tanggal)} · ${esc(bahanById(p.bahanId)?.nama || p.bahanId)} +${fmtNum(p.qty)} ${esc(p.satuan || '')}<br><span class="muted">${esc(p.toko || '')}</span></span><span class="num">${fmtRp(p.total)}</span></div>`).join('');
  $('#v-stok').innerHTML = `<h2>Porsi yang masih bisa dibuat</h2><div class="card">${porsi}</div>
    ${lows.length ? `<div class="warn err">⚠ Sisa &lt; 10%: ${lows.map(b => esc(b.nama)).join(', ')}</div>` : ''}
    <h2>Bahan <span class="muted">· nilai sisa ${fmtRp(nilai)}</span></h2>
    <div class="tbl-wrap"><table><thead><tr><th>Bahan</th><th class="n">Sisa</th><th>Sat.</th><th class="n">Awal</th><th class="n">Masuk</th><th class="n">Terpakai</th><th class="n">Harga rata²</th><th class="n">Nilai sisa</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <h2>Stok masuk terakhir</h2><div class="card">${masuk || '<p class="muted">Belum ada.</p>'}</div>`;
}

function addStockModal(id) {
  const b = bahanById(id), s = stock[id];
  const m = modal(`<h3>Tambah stok: ${esc(b.nama)}</h3>
    <p class="muted">Sisa ${fmtNum(s.sisa)} ${esc(b.satuan)} · harga rata-rata ${fmtPrice(s.avg)}/${esc(b.satuan)}</p>
    <label class="f">Qty masuk (${esc(b.satuan)})<input id="aq" inputmode="decimal"></label>
    <div class="grid2"><label class="f">Harga per ${esc(b.satuan)}<input id="ah" inputmode="decimal"></label>
      <label class="f">Total harga beli<input id="at" inputmode="numeric"></label></div>
    <label class="f">Toko (opsional)<input id="ak"></label>
    <p class="muted" id="anew"></p>
    <div class="row"><button data-x="batal">Batal</button><button class="btn-p" data-x="ok">Simpan</button></div>`);
  const n = (sel) => parseNum($(sel, m).value);
  const upd = (src) => {
    const q = n('#aq');
    if (src === 'h' && q) $('#at', m).value = Math.round(q * n('#ah'));
    if (src === 't' && q) $('#ah', m).value = +(n('#at') / q).toFixed(2);
    if (src === 'q' && n('#ah')) $('#at', m).value = Math.round(q * n('#ah'));
    const tot = n('#at'), ns = s.sisa + q;
    $('#anew', m).textContent = q > 0 && ns > 0 ? `Harga rata-rata baru: ${fmtPrice((s.nilai + tot) / ns)}/${b.satuan}` : '';
  };
  $('#aq', m).oninput = () => upd('q'); $('#ah', m).oninput = () => upd('h'); $('#at', m).oninput = () => upd('t');
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'batal') return closeModal();
    const q = n('#aq'), tot = n('#at');
    if (!(q > 0)) return toast('Isi qty masuk');
    const now = Date.now();
    const p = { id: C.newId('P'), ts: now, tanggal: C.dateKey(now), toko: $('#ak', m).value.trim() || 'Manual', namaDiBon: '',
      bahanId: id, qty: q, satuan: b.satuan, hargaSatuan: tot / q, total: tot, bonId: '' };
    await DB.put('purchases', p); st.purchases.push(p); closeModal(); refresh();
    toast(`Stok ${b.nama} +${fmtNum(q)} ${b.satuan}`);
  };
}

// ---------- LAPORAN ----------
function renderLaporan() {
  const S = st.S, f = st.filter, r = C.report(S, st.txs, f);
  const kv = (k, v, cls = '') => `<div class="kv ${cls}"><span>${k}</span><span class="num">${v}</span></div>`;
  const chips = [...Array(S.jumlahHari)].map((_, i) => `<button data-filter="${i + 1}" class="${f == i + 1 ? 'on' : ''}">Hari ${i + 1}</button>`).join('')
    + `<button data-filter="all" class="${f === 'all' ? 'on' : ''}">Semua</button>`;
  const porsi = Object.values(r.porsi).map(p => kv(`${esc(p.nama)}`, `${p.qty} porsi · ${fmtRp(p.omzet)}`, 'sub')).join('');
  const sumQ = r.txQris.reduce((a, t) => a + t.total, 0), cocok = r.txQris.filter(t => t.cocok);
  const mut = S.rekon[f];
  const rek = r.txQris.sort((a, b) => a.ts - b.ts).map(t => `<label class="chk"><input type="checkbox" data-cocok="${t.id}" ${t.cocok ? 'checked' : ''}>
      <span class="num" style="flex:1">${t.tanggal.slice(5)} ${C.timeStr(t.ts)} · <span class="muted">${t.id}</span></span><b class="num">${fmtRp(t.total)}</b></label>`).join('');
  const nr = C.balance(S, st.txs, st.purchases), a = nr.awal, z = nr.akhir, bd = r.boothDetail;
  const dasarLbl = { semua: 'omzet', qris: 'omzet QRIS', tunai: 'omzet tunai' };
  const days = [...Array(S.jumlahHari)].map((_, i) => C.report(S, st.txs, String(i + 1)).boothDetail);
  const setoran = days.map((d, i) => kv(`Hari ${i + 1}`, fmtRp(d.setoran), 'sub')).join('');
  const jam = (t) => t ? C.timeStr(t) : '—';
  const tgt = C.targetPerDay(S, st.txs, st.purchases).map(d => `<div class="tday"><b>Hari ${d.hari}</b>
      ${kv('Omzet / target utama', `${fmtShort(d.omzet)} / ${fmtShort(d.utama, false)} (${d.utama ? Math.round(d.omzet / d.utama * 100) : 0}%)`)}
      ${kv('Target impas', fmtShort(d.impas))}${kv('Jam impas tercapai', jam(d.jamImpas))}${kv('Jam target utama tercapai', jam(d.jamUtama))}
      ${d.menus.map(m => kv(esc(m.nama), `${m.sold} / ${m.target} porsi ${m.sold >= m.target && m.target ? '✓' : ''}`, 'sub')).join('')}</div>`).join('');
  $('#v-laporan').innerHTML = `<div class="chips">${chips}</div>
    <div class="card" style="margin-top:10px"><div class="muted">Omzet</div><div class="big num">${fmtRp(r.omzet)}</div>
      <div class="muted">${r.nTx} transaksi${r.nVoid ? ` · ${r.nVoid} void` : ''}</div></div>
    <div class="card">${kv('Porsi terjual', Object.values(r.porsi).reduce((a, p) => a + p.qty, 0))}${porsi}
      ${kv('HPP', fmtRp(r.hpp))}${kv('Laba kotor', fmtRp(r.labaKotor), 'b')}${kv('Food cost', fmtNum(r.foodCost * 100, 1) + '%')}
      ${kv('Biaya operasional' + (f === 'all' ? '' : ` (1/${S.jumlahHari})`), fmtRp(r.ops))}${kv('Gas & listrik', fmtRp(r.gas), 'sub')}${kv('Tenaga', fmtRp(r.tenaga), 'sub')}
      ${kv('Biaya booth', fmtRp(r.booth))}${kv('Sewa flat' + (S.booth.model === 'perHari' ? ' (per hari)' : ''), fmtRp(bd.flat), 'sub')}
      ${kv(`Bagi hasil (${fmtNum(bd.pct * 100, 1)}% dari ${dasarLbl[S.booth.dasar]})`, fmtRp(bd.bagiHasil), 'sub')}${kv('Biaya lain penyelenggara', fmtRp(bd.lain), 'sub')}
      ${kv('Laba bersih', `<span class="${r.labaBersih < 0 ? 'red' : 'green'}">${fmtRp(r.labaBersih)}</span>`, 'b')}</div>
    <div class="card">${kv(`QRIS (${r.nQris})`, fmtRp(r.qris))}${kv(`Tunai (${r.nTunai})`, fmtRp(r.tunai))}</div>
    <h2>Estimasi setoran ke penyelenggara</h2>
    <div class="card">${setoran}${kv('Total', fmtRp(days.reduce((x, d) => x + d.setoran, 0)), 'b')}
      <p class="muted">${S.booth.dibayarDiMuka ? 'Sewa flat & biaya lain sudah dibayar di muka — setoran = bagi hasil.' : 'Termasuk sewa flat & biaya lain (belum dibayar).'}</p></div>
    <h2>Target vs realisasi</h2><div class="card">${tgt}</div>
    <h2>Rekonsiliasi QRIS</h2>
    <div class="card">${rek || '<p class="muted">Tidak ada transaksi QRIS.</p>'}
      ${kv('Cocok dengan mutasi', `${cocok.length}/${r.txQris.length}`)}
      ${kv('Total QRIS di aplikasi', fmtRp(sumQ))}
      <label class="f">Total mutasi QRIS dari bank<input id="mutasi" inputmode="numeric" value="${mut != null ? Number(mut).toLocaleString('id-ID') : ''}" placeholder="0"></label>
      ${mut != null && mut !== '' ? kv('Selisih (bank − aplikasi)', `<span class="${mut - sumQ ? 'red' : 'green'}">${fmtRp(mut - sumQ)}</span>`, 'b') : ''}</div>
    <h2>Neraca sederhana <span class="muted">· posisi saat ini</span></h2>
    <div class="card"><h3>Awal</h3>${kv('Kas operasional', fmtRp(a.kasOps))}${kv('Persediaan kemasan', fmtRp(a.persKemasan))}
      ${kv('Persediaan bahan', fmtRp(a.persBahan))}${kv('Deposit booth', fmtRp(a.deposit))}${kv('Modal', fmtRp(a.modal), 'b')}
      <h3>Akhir — Aset</h3>${kv('Kas operasional', fmtRp(z.kasOps))}
      ${kv('− biaya operasional', fmtRp(z.ops), 'sub')}${kv('− belanja stok', fmtRp(z.belanja), 'sub')}${kv('− bumbu flat', fmtRp(z.bumbu), 'sub')}
      ${z.boothPrepaid ? kv('− sewa & biaya lain (dibayar di muka)', fmtRp(z.boothPrepaid), 'sub') : ''}${z.depositKembali ? kv('+ deposit kembali', fmtRp(z.depositKembali), 'sub') : ''}
      ${kv('Kas penjualan', fmtRp(z.kasPenjualan))}${kv('Nilai sisa persediaan', fmtRp(z.persediaan))}${kv('Deposit booth', fmtRp(z.deposit))}
      ${kv('Total aset', fmtRp(z.totalAset), 'b')}
      <h3>Akhir — Kewajiban & Modal</h3>${kv('Setoran penyelenggara terutang', fmtRp(z.bagiHasilTerutang))}${kv('Modal', fmtRp(z.modal))}
      ${kv('Laba bersih', fmtRp(z.laba))}${kv('Total', fmtRp(z.totalPasiva), 'b')}
      <p style="text-align:center"><span class="ok-badge ${nr.seimbang ? 'y' : 'n'}">${nr.seimbang ? '✓ Seimbang' : '✗ Tidak seimbang'}</span></p></div>
    <h2>Export</h2>
    <div class="grid2"><button class="btn-p" data-act="xlsx">Excel (.xlsx)</button><button data-act="csv">CSV transaksi</button></div>
    <button data-act="json" style="width:100%;margin-top:8px">Backup JSON</button>`;
}

// ---------- PENGATURAN ----------
function inp(path, val, type = 'text', label = '', extra = '') {
  return `<label class="f">${label}<input data-k="${path}" data-t="${type === 'number' ? 'num' : 'text'}" ${type === 'number' ? 'inputmode="decimal"' : ''}
    type="${type === 'number' ? 'text' : type}" value="${esc(val)}" ${extra}></label>`;
}
const chk = (path, val, label) => `<label class="chk"><input type="checkbox" data-k="${path}" data-t="bool" ${val ? 'checked' : ''}><span>${label}</span></label>`;
const sel = (path, val, opts, label, t = 'text') => `<label class="f">${label}<select data-k="${path}" data-t="${t}">${
  Object.entries(opts).map(([k, v]) => `<option value="${k}" ${String(val) === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;
function renderAtur() {
  const S = st.S, B = S.booth, P = S.printer;
  const r = C.report(S, st.txs, 'all');
  const bahanOpts = (sel) => S.bahan.map(b => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${esc(b.nama)} (${esc(b.satuan)})</option>`).join('');
  const menus = S.menu.map((m, i) => `<details class="card"><summary>${esc(m.nama)} · ${fmtRp(m.harga)} · HPP ${fmtRp(C.hppPorsi(m, stock))}</summary>
      ${inp(`menu.${i}.nama`, m.nama, 'text', 'Nama')}
      <div class="grid2">${inp(`menu.${i}.harga`, m.harga, 'number', 'Harga jual')}${inp(`menu.${i}.target`, m.target, 'number', 'Target porsi (total)')}</div>
      ${inp(`menu.${i}.targetHari`, m.targetHari, 'number', 'Target porsi per hari (banner)')}
      ${inp(`menu.${i}.bumbu`, m.bumbu, 'number', 'Bumbu flat per porsi (Rp)')}
      <h3>Resep per porsi</h3>
      ${m.resep.map((r, j) => `<div class="resep-row"><select data-k="menu.${i}.resep.${j}.bahanId" data-t="text">${bahanOpts(r.bahanId)}</select>
        <input data-k="menu.${i}.resep.${j}.qty" data-t="num" inputmode="decimal" value="${r.qty}">
        <button class="btn-sm" data-act="delresep" data-i="${i}" data-j="${j}">✕</button></div>`).join('')}
      <button class="btn-sm" data-act="addresep" data-i="${i}">+ Bahan resep</button>
    </details>`).join('');
  const bahan = S.bahan.map((b, i) => `<details class="card"><summary>${esc(b.nama)} · ${fmtNum(b.stokAwal)} ${esc(b.satuan)} · ${fmtRp(b.harga)}</summary>
      <div class="bahan-ed"><div class="full">${inp(`bahan.${i}.nama`, b.nama, 'text', 'Nama')}</div>
        ${inp(`bahan.${i}.satuan`, b.satuan, 'text', 'Satuan')}
        <label class="f">Kategori<select data-k="bahan.${i}.kategori" data-t="text">
          <option value="bahan" ${b.kategori !== 'kemasan' ? 'selected' : ''}>bahan</option><option value="kemasan" ${b.kategori === 'kemasan' ? 'selected' : ''}>kemasan</option></select></label>
        ${inp(`bahan.${i}.stokAwal`, b.stokAwal, 'number', 'Stok awal')}${inp(`bahan.${i}.harga`, b.harga, 'number', 'Harga per satuan')}</div>
      <button class="btn-sm" data-act="delbahan" data-i="${i}">Hapus bahan</button></details>`).join('');
  $('#v-atur').innerHTML = `<h2>Profil usaha</h2><div class="card">
      ${inp('profil.nama', S.profil.nama, 'text', 'Nama usaha')}${inp('profil.info', S.profil.info, 'text', 'Info stand / IG')}${inp('profil.footer', S.profil.footer, 'text', 'Footer struk')}</div>
    <h2>Acara</h2><div class="card"><div class="grid2">${inp('tanggalMulai', S.tanggalMulai, 'date', 'Tanggal hari 1')}${inp('jumlahHari', S.jumlahHari, 'number', 'Jumlah hari')}</div>
      ${inp('kasOperasional', S.kasOperasional, 'number', 'Kas operasional awal (Rp)')}</div>
    <h2>Menu & resep</h2>${menus}
    <h2>Bahan</h2>${bahan}<button data-act="addbahan" style="width:100%">+ Bahan baru</button>
    <h2>Biaya operasional</h2><div class="card"><div class="grid2">${inp('ops.gas', S.ops.gas, 'number', 'Gas & listrik (Rp)')}${inp('ops.tenaga', S.ops.tenaga, 'number', 'Tenaga (Rp)')}</div>
      <h3>Sewa booth</h3>
      ${sel('booth.model', B.model, { flat: 'Flat total', perHari: 'Flat per hari × jumlah hari', persen: 'Bagi hasil % omzet', flatPersen: 'Flat + % omzet' }, 'Model')}
      <div class="grid2">${B.model !== 'persen' ? inp('booth.flat', B.flat, 'number', B.model === 'perHari' ? 'Sewa per hari (Rp)' : 'Sewa flat (Rp)') : ''}
        ${['persen', 'flatPersen'].includes(B.model) ? inp('booth.persen', B.persen, 'number', 'Bagi hasil (%)') : ''}</div>
      ${['persen', 'flatPersen'].includes(B.model) ? sel('booth.dasar', B.dasar, { semua: 'Semua metode', qris: 'Hanya QRIS', tunai: 'Hanya tunai' }, 'Dasar persen') : ''}
      ${chk('booth.dibayarDiMuka', B.dibayarDiMuka, 'Sewa flat & biaya lain sudah dibayar di muka')}
      ${inp('booth.deposit', B.deposit, 'number', 'Deposit booth (Rp) — bukan biaya')}
      ${chk('booth.depositKembali', B.depositKembali, 'Deposit sudah dikembalikan')}
      <h3>Biaya lain penyelenggara</h3>
      ${(B.lain || []).map((x, j) => `<div class="resep-row"><input data-k="booth.lain.${j}.nama" data-t="text" value="${esc(x.nama)}" placeholder="Nama">
        <input data-k="booth.lain.${j}.rp" data-t="num" inputmode="numeric" value="${x.rp}" placeholder="Rp"><button class="btn-sm" data-act="dellain" data-j="${j}">✕</button></div>`).join('')}
      <button class="btn-sm" data-act="addlain">+ Biaya lain</button>
      <p class="muted">Biaya booth saat ini: <b>${fmtRp(r.booth)}</b> (flat ${fmtRp(r.boothDetail.flat)} + bagi hasil ${fmtRp(r.boothDetail.bagiHasil)} + lain ${fmtRp(r.boothDetail.lain)})</p></div>
    <h2>Target sales</h2><div class="card">
      <div class="grid2">${inp('jamBuka', S.jamBuka, 'time', 'Jam buka')}${inp('jamTutup', S.jamTutup, 'time', 'Jam tutup')}</div>
      ${inp('targetHarian', S.targetHarian, 'number', 'Target utama per hari (Rp)')}
      ${inp('impasOverride', S.impasOverride || '', 'number', `Target impas per hari (kosong = otomatis ${fmtRp(C.impasAuto(S, st.purchases))})`)}
      ${chk('tampilTarget', S.tampilTarget, 'Tampilkan banner target di Kasir')}
      <p class="muted">Target porsi per hari diatur di tiap menu. Impas = (modal belanja + gas + tenaga + sewa flat + biaya lain) ÷ jumlah hari ÷ (1 − % bagi hasil).</p></div>
    <h2>Printer struk</h2><div class="card">
      ${sel('printer.jalur', P.jalur, { ble: 'Bluetooth BLE (Web Bluetooth)', rawbt: 'RawBT (Bluetooth Classic)' }, 'Jalur')}
      ${chk('printer.autoFallback', P.autoFallback, 'Auto-fallback ke RawBT kalau BLE gagal')}
      ${sel('printer.lebar', P.lebar, { 32: '58 mm (32 karakter)', 48: '80 mm (48 karakter)' }, 'Lebar kertas', 'num')}
      ${chk('printer.autoPrint', P.autoPrint, 'Auto print struk setelah transaksi')}
      ${chk('printer.tiketDapur', P.tiketDapur, 'Cetak tiket dapur (tanpa harga)')}
      <div class="grid2" style="margin-top:8px"><button data-act="blepick">🔗 Hubungkan BLE</button><button class="btn-p" data-act="testprint">Tes print</button></div>
      <p class="muted">Printer BLE: <b>${esc(PR.bleName() || 'belum dipilih')}</b>${PR.bleSupported() ? '' : ' · browser ini tidak mendukung Web Bluetooth'}</p>
      <button data-act="preview" style="width:100%">Pratinjau struk</button>
      <h3>Logo struk (opsional, ≤384px)</h3>
      ${P.logo ? `<img src="${P.logo}" style="max-width:192px;display:block;margin:0 auto 8px">` : ''}
      <div class="grid2"><label class="btn" style="display:flex;align-items:center;justify-content:center">Upload logo<input type="file" accept="image/*" id="logoFile" hidden></label>
        ${P.logo ? '<button data-act="dellogo">Hapus logo</button>' : ''}</div>
      <p class="muted">RawBT: untuk printer Bluetooth Classic (non-BLE). Install <a href="${PR.RAWBT_PLAY}" target="_blank" rel="noopener">RawBT di Play Store</a>,
        pair printer di Bluetooth Android, pilih printer di RawBT, lalu pilih jalur RawBT di sini.</p></div>
    <h2>QRIS statis</h2><div class="card">${S.qris ? `<img src="${S.qris}" style="max-width:220px;display:block;margin:0 auto 8px">` : '<p class="muted">Belum ada gambar.</p>'}
      <label class="btn" style="display:flex;align-items:center;justify-content:center">Upload gambar QRIS<input type="file" accept="image/*" id="qrisFile" hidden></label>
      ${S.qris ? '<button class="btn-sm" data-act="delqris" style="margin-top:8px">Hapus gambar</button>' : ''}</div>
    <h2>Backup</h2><div class="card"><button data-act="json" style="width:100%">Export JSON</button>
      <label class="btn" style="display:flex;align-items:center;justify-content:center;margin-top:8px">Import JSON<input type="file" accept="application/json,.json" id="importFile" hidden></label>
      <button data-act="reset" style="width:100%;margin-top:8px;color:var(--red)">Reset semua data</button>
      <p class="muted">Data hanya tersimpan di HP ini. Export JSON + Excel tiap malam.</p></div>`;
}

/** "45.000" / "45000" / "18,6" / "18.6" / "2.5" → angka */
function parseNum(s) {
  s = String(s).trim().replace(/\s|rp/gi, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return parseFloat(s) || 0;
}

function setPath(obj, path, val) {
  const ks = path.split('.'); let o = obj;
  for (const k of ks.slice(0, -1)) o = o[k];
  o[ks.at(-1)] = val;
}

async function onSettingChange(el) {
  let v = el.value;
  if (el.dataset.t === 'num') v = parseNum(v);
  if (el.dataset.t === 'bool') v = el.checked;
  if (el.dataset.k === 'jumlahHari') v = Math.max(1, Math.round(v));
  setPath(st.S, el.dataset.k, v);
  await saveS(); stock = C.computeStock(st.S, st.txs, st.purchases); renderTop();
  if (el.tagName === 'SELECT' || el.type === 'checkbox') {
    // perbarui ringkasan <summary> tanpa menutup <details>
    const open = [...document.querySelectorAll('#v-atur details')].map(d => d.open);
    renderAtur(); document.querySelectorAll('#v-atur details').forEach((d, i) => { d.open = open[i]; });
  }
  toast('Tersimpan', 1000);
}

async function rerenderAturKeepOpen(fn) {
  const open = [...document.querySelectorAll('#v-atur details')].map(d => d.open);
  const res = await fn(open);
  await saveS(); refresh();
  document.querySelectorAll('#v-atur details').forEach((d, i) => { d.open = res?.open?.[i] ?? open[i]; });
}

function fileToDataURL(file, maxSide = 1000) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL('image/png'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Gambar tidak bisa dibaca')); };
    img.src = url;
  });
}

function previewModal() {
  const S = st.S, w = S.printer.lebar || 32;
  const last = [...st.txs].sort((a, b) => b.ts - a.ts)[0];
  const tx = last || C.buildTx(S, stock, { [S.menu[0].id]: 2, [S.menu.at(-1).id]: 1 }, 'tunai', 100000);
  let txt = PR.previewText(PR.receiptLines(S, tx, w), w);
  if (S.printer.tiketDapur) txt += '\n\n' + PR.previewText(PR.kitchenLines(tx, w), w);
  const m = modal(`<h3>Pratinjau struk ${last ? '(transaksi terakhir)' : '(contoh)'}</h3><pre class="receipt">${esc(txt)}</pre>
    <button data-x="ok" style="width:100%">Tutup</button>`);
  m.querySelector('.sheet').onclick = (e) => { if (e.target.closest('[data-x]')) closeModal(); };
}

async function importJSON(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast('File JSON tidak valid'); }
  if (data.app !== 'pos-bazaar' || !data.settings || !Array.isArray(data.tx)) return toast('Bukan file backup POS Bazaar');
  if (!await confirmBox(`Import backup (${data.tx.length} transaksi, ${data.purchases?.length || 0} stok masuk, ${esc(data.exportedAt || '')})?<br><b>Data di HP ini akan diganti.</b>`, 'Import')) return;
  await DB.setKV('settings', data.settings); await DB.replaceAll('tx', data.tx); await DB.replaceAll('purchases', data.purchases || []);
  await load(); refresh(); toast('Backup berhasil di-import');
}

async function resetAll() {
  const m = modal(`<h3>Reset semua data</h3><p>Semua transaksi, stok masuk, dan pengaturan dihapus lalu kembali ke data awal. Pastikan sudah Export JSON.</p>
    <label class="f">Ketik <b>RESET</b> untuk konfirmasi<input id="rs" autocomplete="off"></label>
    <div class="row"><button data-x="batal">Batal</button><button class="btn-p" data-x="ok">Reset</button></div>`);
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'batal') return closeModal();
    if ($('#rs', m).value.trim() !== 'RESET') return toast('Ketik RESET (huruf besar)');
    await DB.clear('tx'); await DB.clear('purchases'); await DB.setKV('settings', C.seedSettings());
    closeModal(); st.cart = {}; await load(); refresh(); toast('Data direset');
  };
}

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const nav = e.target.closest('[data-nav]');
  if (nav) {
    st.view = nav.dataset.nav;
    document.querySelectorAll('[data-nav]').forEach(b => b.classList.toggle('on', b === nav));
    document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== 'v-' + st.view; });
    refresh(); window.scrollTo(0, 0); return;
  }
  const f = e.target.closest('[data-filter]');
  if (f) { st.filter = f.dataset.filter; renderLaporan(); return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const { act, id } = b.dataset, i = +b.dataset.i;
  try {
    switch (act) {
      case 'plus': return addToCart(id, 1);
      case 'minus': return addToCart(id, -1);
      case 'clear': st.cart = {}; return renderKasir();
      case 'pay': return b.dataset.m === 'qris' ? payQris() : payTunai();
      case 'void': return voidTx(id);
      case 'reprint': return doPrint(st.txs.find(t => t.id === id));
      case 'blepick': { const n = await PR.bleChoose(); toast('Terhubung: ' + n); return renderAtur(); }
      case 'testprint': await PR.printTest(st.S); return toast('Tes print terkirim');
      case 'preview': return previewModal();
      case 'dellogo': st.S.printer.logo = ''; await saveS(); return renderAtur();
      case 'addlain': return rerenderAturKeepOpen(() => { st.S.booth.lain.push({ nama: '', rp: 0 }); });
      case 'dellain': return rerenderAturKeepOpen(() => { st.S.booth.lain.splice(+b.dataset.j, 1); });
      case 'addstock': return addStockModal(id);
      case 'xlsx': b.disabled = true; toast('Membuat Excel…'); await exportExcel(st.S, st.txs, st.purchases); b.disabled = false; return;
      case 'csv': return exportCSV(st.txs);
      case 'json': return exportJSON(st.S, st.txs, st.purchases);
      case 'reset': return resetAll();
      case 'delqris': st.S.qris = ''; await saveS(); return renderAtur();
      case 'addresep': return rerenderAturKeepOpen(() => { st.S.menu[i].resep.push({ bahanId: st.S.bahan[0].id, qty: 1 }); });
      case 'delresep': return rerenderAturKeepOpen(() => { st.S.menu[i].resep.splice(+b.dataset.j, 1); });
      case 'addbahan': return rerenderAturKeepOpen((open) => {
        st.S.bahan.push({ id: C.newId('B'), nama: 'Bahan baru', satuan: 'g', stokAwal: 0, harga: 0, kategori: 'bahan' });
        return { open: [...open.slice(0, st.S.menu.length + st.S.bahan.length - 1), true] };
      });
      case 'delbahan': {
        const bh = st.S.bahan[i];
        const dipakai = st.S.menu.some(m => m.resep.some(r => r.bahanId === bh.id)) || st.txs.some(t => t.usage.some(u => u.bahanId === bh.id))
          || st.purchases.some(p => p.bahanId === bh.id);
        if (dipakai) return toast('Bahan dipakai di resep/riwayat — tidak bisa dihapus', 3500);
        if (!await confirmBox(`Hapus bahan ${esc(bh.nama)}?`, 'Hapus')) return;
        return rerenderAturKeepOpen(() => { st.S.bahan.splice(i, 1); });
      }
    }
  } catch (err) { console.error(err); toast('Gagal: ' + err.message, 4000); b.disabled = false; }
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.k) return onSettingChange(el);
  if (el.dataset.cocok) {
    const t = st.txs.find(x => x.id === el.dataset.cocok); t.cocok = el.checked; await DB.put('tx', t); return renderLaporan();
  }
  if (el.id === 'mutasi') {
    const v = el.value.replace(/\D/g, '');
    if (v === '') delete st.S.rekon[st.filter]; else st.S.rekon[st.filter] = +v;
    await saveS(); return renderLaporan();
  }
  if (el.id === 'qrisFile' && el.files[0]) {
    try { st.S.qris = await fileToDataURL(el.files[0]); await saveS(); renderAtur(); toast('Gambar QRIS tersimpan'); }
    catch (err) { toast(err.message); }
  }
  if (el.id === 'logoFile' && el.files[0]) {
    try { st.S.printer.logo = await fileToDataURL(el.files[0], 384); await saveS(); renderAtur(); toast('Logo tersimpan'); }
    catch (err) { toast(err.message); }
  }
  if (el.id === 'importFile' && el.files[0]) { await importJSON(el.files[0]); el.value = ''; }
});

window.addEventListener('online', renderTop);
window.addEventListener('offline', renderTop);

// ---------- start ----------
async function load() {
  st.S = await DB.getKV('settings');
  if (!st.S) st.S = C.seedSettings();
  C.withDefaults(st.S); await saveS();
  st.txs = await DB.all('tx'); st.purchases = await DB.all('purchases');
  const d = C.dayIndex(todayKey(), st.S.tanggalMulai);
  st.filter = d >= 1 && d <= st.S.jumlahHari ? String(d) : 'all';
}

(async () => {
  await load(); DB.persist(); refresh();
  // ganti tanggal saat aplikasi tetap terbuka → render ulang
  let lastDay = todayKey();
  setInterval(() => { if (todayKey() !== lastDay) { lastDay = todayKey(); refresh(); } }, 60000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.warn);
})();
