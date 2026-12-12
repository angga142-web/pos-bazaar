import * as C from './core.js';
import * as DB from './db.js';
import { exportExcel, exportCSV, exportJSON, exportBonCSV, exportOpname, parseOpname } from './export.js';
import * as PR from './printer.js';
import * as AI from './ai.js';

const { fmtRp, fmtNum, fmtShort } = C;
const fmtPrice = (v) => Math.abs(v) < 1000 && Math.round(v) !== v ? 'Rp' + fmtNum(v, 2) : fmtRp(v);
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const st = { S: null, txs: [], purchases: [], bons: [], cart: {}, view: 'kasir', filter: '1', aturSub: null };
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

/** halaman yang sedang dibuka diingat per tab, supaya refresh tetap di halaman yang sama */
const savePage = () => { try { sessionStorage.setItem('pos-page', JSON.stringify({ view: st.view, sub: st.aturSub })); } catch {} };
function restorePage() {
  try {
    const p = JSON.parse(sessionStorage.getItem('pos-page') || 'null');
    if (!p || !document.getElementById('v-' + p.view)) return;
    st.view = p.view; st.aturSub = p.view === 'atur' ? p.sub || null : null;
    const nav = p.view === 'belanja' ? 'atur' : p.view;
    document.querySelectorAll('[data-nav]').forEach(x => x.classList.toggle('on', x.dataset.nav === nav));
    document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== 'v-' + st.view; });
  } catch {}
}
function refresh() {
  savePage();
  stock = C.computeStock(st.S, st.txs, st.purchases);
  renderTop();
  ({ kasir: renderKasir, stok: renderStok, belanja: renderBelanja, target: renderTarget, laporan: renderLaporan, atur: renderAtur })[st.view]();
}
/** tampilkan satu view; navKey = tombol nav yang menyala */
function showView(view, navKey = view) {
  st.view = view;
  document.querySelectorAll('[data-nav]').forEach(x => x.classList.toggle('on', x.dataset.nav === navKey));
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== 'v-' + view; });
  refresh(); window.scrollTo(0, 0);
}

/** versi app = nama cache service worker yang aktif (pos-bazaar-vNN), dibaca sekali saat start */
let appVer = '';
if (window.caches) caches.keys().then(ks => {
  const v = ks.map(k => +(k.match(/^pos-bazaar-v(\d+)$/) || [])[1]).filter(n => n > 0).sort((a, b) => b - a)[0];
  if (v) { appVer = `v${v}`; if (st.S) renderTop(); }
}).catch(() => {});
function renderTop() {
  const d = C.dayIndex(todayKey(), st.S.tanggalMulai);
  const hari = d < 1 ? `H-${1 - d} event` : d <= st.S.jumlahHari ? `Hari ${d}` : 'Event selesai';
  const tgl = new Intl.DateTimeFormat('id-ID', { timeZone: C.TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date());
  $('#top').innerHTML = `<b>${esc(st.S.profil.nama)}${appVer ? ` <small class="ver">${appVer}</small>` : ''}</b><span>${hari} · ${tgl} ${navigator.onLine ? '' : '<span class="off">offline</span>'}</span>`;
  document.documentElement.style.setProperty('--toph', $('#top').offsetHeight + 'px'); // posisi pita status bon
}

// ---------- KASIR ----------
const MENU_IMG = { lasagna: 'img/lasagna.svg', pasta: 'img/pasta.svg', mac: 'img/mac.svg' };
const menuImg = (m) => m.foto || MENU_IMG[m.id] || 'img/menu.svg';
function renderKasir() {
  const S = st.S, cart = st.cart;
  const total = S.menu.reduce((a, m) => a + (cart[m.id] || 0) * m.harga, 0);
  const lines = S.menu.filter(m => cart[m.id]).map(m =>
    `<div class="kv"><span>${cart[m.id]} × ${esc(m.nama)}</span><span class="num">${fmtRp(cart[m.id] * m.harga)}</span></div>`).join('');
  const ts = targetToday(), showT = !!ts;
  const kurang = Object.fromEntries((ts?.menus || []).map(x => [x.id, x.kurang]));
  const menus = S.menu.slice(0, 3).map(m => {
    const p = C.portionsLeft(S, m, stock, cart);
    const lim = bahanById(p.limiter);
    return `<div class="mc ${cart[m.id] ? 'on' : ''}">
      <button class="mimg" data-act="plus" data-id="${m.id}" aria-label="Tambah ${esc(m.nama)}"><img src="${esc(menuImg(m))}" alt="">
        ${cart[m.id] ? `<span class="cnt">${cart[m.id]}</span>` : ''}</button>
      <div class="nm">${esc(m.nama)}</div>
      <div class="pr">${fmtRp(m.harga)}</div>
      <div class="left ${p.n < 10 ? 'low' : ''}" title="${p.n < 10 && lim ? esc(lim.nama) : ''}">sisa ${p.n}${showT && kurang[m.id] > 0 ? ` · <span class="badge">−${kurang[m.id]}</span>` : ''}</div>
      <div class="qty"><button data-act="minus" data-id="${m.id}" ${cart[m.id] ? '' : 'disabled'}>−</button>
        <button class="plus" data-act="plus" data-id="${m.id}">+</button></div>
    </div>`;
  }).join('');
  const okToday = st.txs.filter(t => t.tanggal === todayKey() && t.status === 'ok');
  const v = $('#v-kasir');
  // menu ke-4 dst = menu jarang dibeli: dipilih dari daftar di bawah 3 kartu (tiap pilih = +1 ke keranjang)
  const extra = S.menu.slice(3).map(m => {
    const p = C.portionsLeft(S, m, stock, cart);
    return `<option value="${m.id}">${esc(m.nama)} · ${fmtRp(m.harga)}${m.resep.some(r => r.qty > 0) ? ` · sisa ${p.n}` : ''}${cart[m.id] ? ` (×${cart[m.id]})` : ''}</option>`;
  }).join('');
  v.innerHTML = `${targetBanner(ts, true)}<div class="mgrid">${menus}</div>
    ${extra ? `<select class="xpick" id="xpick" aria-label="Pilih menu lain"><option value="">+ Pilih menu lain…</option>${extra}</select>` : ''}
    <div class="card cart">${lines || '<p class="muted">Ketuk gambar / + untuk menambah.</p>'}
      <div class="row tot"><button class="btn-sm" data-act="clear" ${total ? '' : 'disabled'} style="flex:none">Kosongkan</button><div class="total num">${fmtRp(total)}</div></div></div>
    <div class="paybtns float">
      <button class="btn-p" data-act="pay" data-m="qris" ${total ? '' : 'disabled'}>QRIS</button>
      <button class="btn-g" data-act="pay" data-m="tunai" ${total ? '' : 'disabled'}>Tunai</button>
    </div>
    <div class="simrow"><button class="simbtn ${simRows().length ? 'on' : ''}" data-act="simopen">${simRows().length ? '⚠ MODE SIMULASI AKTIF' : '🛠️ Mode simulasi'}</button>
      <button class="btn-sm" data-act="history" aria-label="Riwayat hari ini">📜 ${okToday.length} trx</button></div>`;
  fitKasir();
}
/** tinggi Kasir = layar − header − nav, supaya tanpa scroll */
function fitKasir() {
  const v = $('#v-kasir'); if (!v || v.hidden) return;
  const main = getComputedStyle($('main')), pb = parseFloat(getComputedStyle(document.body).paddingBottom);
  const h = window.innerHeight - $('#top').offsetHeight - pb - parseFloat(main.paddingTop) - parseFloat(main.paddingBottom);
  v.style.height = Math.max(420, h) + 'px';
}
window.addEventListener('resize', fitKasir);
function historyModal() {
  const today = st.txs.filter(t => t.tanggal === todayKey()).sort((a, b) => b.ts - a.ts);
  const okToday = today.filter(t => t.status === 'ok');
  const hist = today.map(t => `<div class="hist ${t.status}">
      <span class="num">${C.timeStr(t.ts)}</span>
      <span class="tt">${esc(t.items.map(i => `${i.qty} ${i.nama}`).join(', '))}<br>
        <span class="tag ${t.status === 'void' ? 'void' : t.metode}">${t.status === 'void' ? 'VOID' : t.metode.toUpperCase()}</span>
        <span class="muted">${t.id}</span></span>
      <span class="right"><b class="num">${fmtRp(t.total)}</b><br>
        <button class="btn-sm" data-act="reprint" data-id="${t.id}" title="Print ulang">🖨</button>
        ${t.status === 'ok' ? `<button class="btn-sm" data-act="void" data-id="${t.id}">Void</button>` : ''}</span>
    </div>`).join('');
  modal(`<div class="row"><h3 style="margin:0">Riwayat hari ini <span class="muted">(${okToday.length} trx · ${fmtRp(okToday.reduce((a, t) => a + t.total, 0))})</span></h3>
      <button class="btn-sm" data-x="tutup" style="flex:none">Tutup</button></div>
    ${hist || '<p class="muted">Belum ada transaksi.</p>'}`, true);
  $('#modal .sheet').onclick = (e) => { if (e.target.closest('[data-x="tutup"]')) closeModal(); };
}


/** status target hari ini (null kalau banner dimatikan / di luar hari acara) */
function targetToday() {
  const S = st.S, d = C.dayIndex(todayKey(), S.tanggalMulai);
  if (!S.tampilTarget || d < 1 || d > S.jumlahHari) return null;
  return C.targetStatus(S, st.txs, st.purchases, stock);
}
function targetBanner(ts, compact = false) {
  if (!ts) return '';
  let h = '';
  const a = ts.active;
  if (a) {
    const pct = Math.min(100, ts.omzet / a.target * 100);
    h += `<div class="tbar ${a.jenis} ${compact ? 'cmp' : ''}"><div><b>${a.jenis === 'impas' ? 'Menuju impas' : 'Target utama'}:</b>
      ${fmtShort(ts.omzet)} / ${fmtShort(a.target, false)} — kurang ${fmtShort(a.kurang)} (±${a.porsiTop} porsi ${esc(a.topNama.toLowerCase())})</div>
      <div class="prog"><i style="width:${pct}%"></i></div>
      ${ts.pace ? `<div class="pace ${ts.pace.delta >= 0 ? 'up' : 'down'}">${ts.pace.delta >= 0 ? `▲ Di atas pace +${fmtShort(ts.pace.delta)}`
        : `▼ Ketinggalan ${fmtShort(-ts.pace.delta)} — perlu ±${ts.pace.perJam} porsi/jam sampai tutup`}</div>` : ''}</div>`;
    const kurangStok = ts.menus.filter(m => m.stokKurang);
    if (kurangStok.length) h += compact ? `<div class="warn tiny">⚠ Stok kurang untuk target: ${kurangStok.map(m => `${esc(m.nama)} (cukup ${m.bisa})`).join(', ')}</div>`
      : `<div class="warn">⚠ Stok tidak cukup kejar target: ${kurangStok.map(m => `${esc(m.nama)} kurang ${m.kurang}, stok cukup ${m.bisa}`).join('; ')}</div>`;
  }
  return h;
}

async function doPrint(tx) {
  try { const via = await PR.printReceipt(st.S, tx); if (via === 'rawbt' && st.S.printer.jalur === 'ble') toast('BLE gagal — struk dikirim ke RawBT', 3000); }
  catch (e) { console.warn(e); toast('Print gagal: ' + e.message, 7000, { label: 'Coba lagi', fn: () => doPrint(tx) }); }
}

async function addToCart(id, d) {
  const m = st.S.menu.find(x => x.id === id);
  const adaResep = m.resep.some(r => r.qty > 0); // menu tanpa resep: stok tidak dicek
  if (d > 0 && adaResep && C.portionsLeft(st.S, m, stock, st.cart).n < 1) {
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
    return `<div class="kv porsi"><div><b>${esc(m.nama)}</b><small>pembatas: ${esc(bahanById(p.limiter)?.nama || '-')}</small></div>
      <div class="n"><b>${p.n}</b> <small>porsi lagi</small></div></div>`;
  }).join('');
  const cek = Object.fromEntries(S.bahan.map(b => [b.id, bahanCek(b)]));
  const nCek = S.bahan.filter(b => cek[b.id]).length;
  const rows = S.bahan.map(b => {
    const s = stock[b.id];
    return `<tr class="${s.low ? 'low' : ''} ${cek[b.id] ? 'cek' : ''}"><td><button class="lnk" data-act="fixbahan" data-id="${b.id}">${esc(b.nama)}${s.low ? ' ⚠' : ''}${cek[b.id] ? ' 🔧' : ''}</button>${cek[b.id] ? `<small class="cekm">${esc(cek[b.id])}</small>` : ''}</td><td class="n"><b>${fmtNum(s.sisa)}</b></td><td>${esc(b.satuan)}</td>
      <td class="n">${fmtNum(s.awal)}</td><td class="n">${fmtNum(s.masuk)}${s.koreksi ? `<br><small class="muted">kor ${s.koreksi > 0 ? '+' : ''}${fmtNum(s.koreksi)}</small>` : ''}</td><td class="n">${fmtNum(s.terpakai)}</td><td class="n">${fmtPrice(s.avg)}</td><td class="n">${fmtRp(s.nilai)}</td>
      <td style="white-space:nowrap"><button class="btn-sm" data-act="addstock" data-id="${b.id}">+ Stok</button> <button class="btn-sm" data-act="koreksi" data-id="${b.id}">✎ Edit stok/harga</button></td></tr>`;
  }).join('');
  const lows = S.bahan.filter(b => stock[b.id].low);
  const nilai = S.bahan.reduce((a, b) => a + stock[b.id].nilai, 0);
  const kor = st.purchases.filter(p => p.koreksi).sort((a, b) => b.ts - a.ts).map(p =>
    `<div class="kv"><span>${esc(p.tanggal)} ${C.timeStr(p.ts)} · <b>${esc(bahanById(p.bahanId)?.nama || p.bahanId)}</b>
      ${Math.abs(p.qty) > 1e-9 ? `stok ${fmtNum(p.sebelum)} → ${fmtNum(p.sesudah)} ${esc(p.satuan || '')} (${p.qty > 0 ? '+' : ''}${fmtNum(p.qty)})` : ''}
      ${p.hargaSebelum != null && Math.abs(p.hargaSesudah - p.hargaSebelum) > 1e-9 ? ` · harga ${fmtPrice(p.hargaSebelum)} → ${fmtPrice(p.hargaSesudah)}` : ''}<br><span class="muted">oleh <b>${esc(p.admin || '?')}</b> · ${esc(p.alasan || '')}</span></span><span class="num ${p.total < 0 ? 'red' : ''}">${fmtRp(p.total)}</span></div>`).join('');
  const masuk = [...st.purchases].filter(p => !p.koreksi).sort((a, b) => b.ts - a.ts).slice(0, 15).map(p =>
    `<div class="kv"><span>${esc(p.tanggal)} · ${esc(bahanById(p.bahanId)?.nama || p.bahanId)} +${fmtNum(p.qty)} ${esc(p.satuan || '')}<br><span class="muted">${esc(p.toko || '')}</span></span><span class="num">${fmtRp(p.total)}</span></div>`).join('');
  $('#v-stok').innerHTML = `${simWarn()}${anomaliCard()}<h2>Porsi yang masih bisa dibuat</h2><div class="card">${porsi}</div>
    ${lows.length ? `<div class="warn err">⚠ Sisa &lt; 10%: ${lows.map(b => esc(b.nama)).join(', ')}</div>` : ''}
    <h2>Bahan <span class="muted">· nilai sisa ${fmtRp(nilai)}</span></h2>
    <div class="grid2" style="margin-bottom:8px"><button class="btn-sm" data-act="opnamedl">⬇ Download stok opname (Excel)</button>
      <label class="btn btn-sm lbtn">⬆ Upload hasil opname<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" id="opnameFile" hidden></label></div>
    ${nCek ? `<div class="warn">🔧 ${nCek} bahan perlu dicek (satuan aneh / nama dari bon). Ketuk nama bahan untuk perbaiki.</div>` : '<p class="muted">Ketuk nama bahan untuk ganti nama, satuan, gabung, atau hapus.</p>'}
    <div class="tbl-wrap"><table><thead><tr><th>Bahan</th><th class="n">Sisa</th><th>Sat.</th><th class="n">Awal</th><th class="n">Masuk</th><th class="n">Terpakai</th><th class="n">Harga rata²</th><th class="n">Nilai sisa</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <h2>Stok masuk terakhir</h2><div class="card">${masuk || '<p class="muted">Belum ada.</p>'}</div>
    <h2>Riwayat edit stok / harga</h2><div class="card">${kor || '<p class="muted">Belum ada. Pakai tombol ✎ Edit stok/harga kalau stok fisik atau harga beda dengan sistem.</p>'}</div>`;
}

/** kartu cek anomali di atas tab Stok: aturan pasti (selalu) + hasil cek harga AI harian */
function anomaliCard() {
  const S = st.S, an = C.cekAnomali(S, stock, st.purchases), ai = (S.anomaliAI?.hasil || []).filter(h => bahanById(h.bahan_id) && stock[h.bahan_id]
    && (!(h.hi > 0) || stock[h.bahan_id].avg > h.hi * 3 || stock[h.bahan_id].avg < h.lo / 3)); // sudah diperbaiki → hilang
  const kapan = S.anomaliAI?.ts ? `${new Date(S.anomaliAI.ts).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })} ${C.timeStr(S.anomaliAI.ts)}` : 'belum pernah';
  // approval: temuan yang sudah dicek & dinyatakan wajar disembunyikan, sampai ada bon/stok masuk baru untuk bahan terkait
  const lb = (id) => Math.max(0, ...st.purchases.filter(p => !p.koreksi && p.bahanId === id).map(p => +p.ts || 0));
  const sig = (a) => String(a.menuId ? Math.max(0, ...(S.menu.find(m => m.id === a.menuId)?.resep || []).map(r => lb(r.bahanId))) : lb(a.bahanId));
  const semua = [...an.map(a => ({ ...a, sig: sig(a) })), ...ai.map(h => ({ lvl: 'warn', key: 'ai:' + h.bahan_id, bahanId: h.bahan_id, judul: `${bahanById(h.bahan_id).nama} (AI)`, detail: h.masalah, sig: sig({ bahanId: h.bahan_id }) }))];
  const ok = S.anomaliOK || {}, aktif = semua.filter(a => ok[a.key]?.sig !== a.sig), sudah = semua.filter(a => ok[a.key]?.sig === a.sig);
  const cb = (a, on) => `<label class="chk" style="margin:2px 0 0"><input type="checkbox" data-act="anomok" data-key="${esc(a.key)}" data-sig="${a.sig}" ${on ? 'checked' : ''}><span style="font-size:.8rem">${on ? `Approved${ok[a.key]?.admin ? ` oleh ${esc(ok[a.key].admin)}` : ''}` : 'Approve (sudah dicek, wajar)'}</span></label>`;
  const fix = (id) => id && bahanById(id) ? `<button class="btn-sm" data-act="koreksi" data-id="${id}" style="flex:none">✎ Perbaiki</button>` : '';
  const row = (a, on = false) => `<div class="kv"><span>${on ? '✅' : a.lvl === 'err' ? '🔴' : '🟡'} <b>${esc(a.judul)}</b>${a.detail ? `<br><span class="muted" style="font-size:.8rem">${esc(a.detail)}</span>` : ''}${cb(a, on)}</span>
    <span style="flex:none">${a.menuId ? `<button class="btn-sm" data-act="editresep" data-id="${a.menuId}">✎ Edit resep</button> ` : ''}${fix(a.bahanId)}</span></div>`;
  const n = aktif.length;
  return `<div class="card ${n ? 'anom' : ''}"><h3 style="margin-top:0">🔎 Cek anomali ${n ? `· ${n} temuan` : '· ✓ aman'}</h3>
    ${aktif.map(a => row(a)).join('')}
    ${sudah.length ? `<details><summary class="muted" style="font-size:.85rem">✅ ${sudah.length} sudah di-approve (muncul lagi kalau ada bon baru untuk bahannya)</summary>${sudah.map(a => row(a, true)).join('')}</details>` : ''}
    <div class="row" style="align-items:center"><span class="muted" style="flex:1;font-size:.8rem">Cek harga AI (Ollama) otomatis 1× sehari · terakhir ${kapan}</span>
      ${S.ai.ollamaUrl ? `<button class="btn-sm" data-act="cekai" style="flex:none">Cek sekarang</button>` : ''}</div></div>`;
}
let cekJalan = false;
/** cek harga dengan Ollama, maksimal 1× sehari (kecuali dipaksa); diam-diam kalau PC tidak terjangkau */
async function cekHarian(paksa = false) {
  const S = st.S;
  if (cekJalan || !S.ai.ollamaUrl || (!paksa && Date.now() - (S.anomaliAI?.ts || 0) < 864e5)) return;
  cekJalan = true; if (paksa) toast('AI memeriksa harga…', 3000);
  try {
    const rows = S.bahan.filter(b => stock[b.id]).map(b => ({ id: b.id, nama: b.nama, satuan: b.satuan, avg: stock[b.id].avg, beli: stock[b.id].lastPrice }));
    const hasil = await AI.cekHarga(S, rows) || [];
    S.anomaliAI = { ts: Date.now(), hasil }; await saveS();
    if (st.view === 'stok') renderStok();
    if (hasil.length || paksa) toast(hasil.length ? `🔎 Cek harian AI: ${hasil.length} harga tidak wajar — lihat tab Stok` : 'Cek AI: semua harga wajar', 5000);
  } catch (e) { if (paksa) toast('Cek AI gagal: ' + e.message, 5000); }
  finally { cekJalan = false; }
}

/** alasan bahan perlu dicek, '' kalau wajar */
function bahanCek(b) {
  const u = C.normUnit(b.satuan);
  if (!C.KNOWN_UNITS.has(u)) return `satuan "${b.satuan}" tidak dikenal`;
  if ((b.kategori || 'bahan') === 'bahan' && ['pcs', 'pack', 'btl'].includes(u) && C.packGrams(b.nama)) // kemasan (thin wall 650ml) memang per pcs return `nama berisi ukuran (${fmtNum(C.packGrams(b.nama))} g) tapi dihitung per ${b.satuan}`;
  return '';
}
const SATUAN = ['g', 'ml', 'pcs', 'lembar', 'pack', 'btl'];
/** faktor otomatis: 1 satuan lama = ? satuan baru */
function tebakFaktor(b, ke) {
  const dari = C.normUnit(b.satuan);
  if (dari === ke) return 1;
  if (dari === 'kg' && ke === 'g') return 1000; if (dari === 'l' && ke === 'ml') return 1000;
  if (['g', 'ml'].includes(ke) && C.packGrams(b.nama)) return C.packGrams(b.nama);
  if (!C.KNOWN_UNITS.has(dari)) return 1; // satuan salah ketik (mis. grx → g)
  return '';
}
/** perbaiki bahan: nama, satuan (+konversi semua data), gabung ke bahan lain, hapus */
function fixBahanModal(id) {
  const b = bahanById(id), s = stock[id], lain = st.S.bahan.filter(x => x.id !== id);
  const dipakai = st.S.menu.some(m => m.resep.some(r => r.bahanId === id)) || st.txs.some(t => t.usage.some(u => u.bahanId === id)) || st.purchases.some(p => p.bahanId === id);
  const ke0 = SATUAN.includes(C.normUnit(b.satuan)) ? C.normUnit(b.satuan) : 'g';
  const m = modal(`<h3>🔧 Perbaiki bahan</h3>${bahanCek(b) ? `<p class="warn">${esc(bahanCek(b))}</p>` : ''}
    <p class="muted">Sisa ${fmtNum(s.sisa)} ${esc(b.satuan)} · masuk ${fmtNum(s.masuk)} · terpakai ${fmtNum(s.terpakai)}</p>
    <label class="f">Nama bahan<input id="fbNama" value="${esc(b.nama)}"></label>
    <div class="grid2"><label class="f">Satuan<select id="fbSat">${SATUAN.map(u => `<option ${u === ke0 ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
      <label class="f" id="fbFw">1 ${esc(b.satuan)} = ? <span id="fbSl"></span><input id="fbF" inputmode="decimal"></label></div>
    <p class="muted" id="fbHasil"></p>
    <div class="row"><button data-x="batal">Batal</button><button class="btn-p" data-x="simpan" style="flex:2">Simpan</button></div>
    <h3 style="margin-top:14px">Gabung ke bahan lain</h3><p class="muted">Untuk bahan dobel (mis. dari bon dengan nama lain). Semua stok masuk, pemakaian & resep dipindah, lalu bahan ini dihapus.</p>
    <label class="f">Gabung ke<select id="fbTo"><option value="">— pilih —</option>${lain.map(x => `<option value="${x.id}">${esc(x.nama)} (${esc(x.satuan)})</option>`).join('')}</select></label>
    <label class="f" id="fbGw" hidden>1 ${esc(b.satuan)} = ? <span id="fbGl"></span><input id="fbG" inputmode="decimal"></label>
    <button data-x="gabung" style="width:100%">Gabungkan</button>
    <button data-x="hapus" style="width:100%;margin-top:8px;color:var(--red)">${dipakai ? 'Hapus (tidak bisa — sudah dipakai, gabungkan saja)' : 'Hapus bahan'}</button>`);
  const sat = $('#fbSat', m), f = $('#fbF', m);
  const upd = () => {
    const ke = sat.value, same = ke === C.normUnit(b.satuan) && C.KNOWN_UNITS.has(ke);
    $('#fbFw', m).hidden = same; $('#fbSl', m).textContent = ke;
    const n = same ? 1 : parseNum(f.value);
    $('#fbHasil', m).textContent = n > 0 ? `Sisa jadi ${fmtNum(s.sisa * n)} ${ke}${same ? '' : ` (semua stok masuk, resep & pemakaian ikut dikali ${fmtNum(n)})`}` : 'Isi konversi satuan';
  };
  sat.onchange = () => { f.value = tebakFaktor(b, sat.value); upd(); }; f.oninput = upd;
  f.value = tebakFaktor(b, sat.value); upd();
  const to = $('#fbTo', m), g = $('#fbG', m);
  to.onchange = () => { const t = bahanById(to.value); $('#fbGw', m).hidden = !t; if (t) { $('#fbGl', m).textContent = t.satuan; g.value = tebakFaktor(b, C.normUnit(t.satuan)); } };
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'batal') return closeModal();
    if (x === 'simpan') {
      const ke = sat.value, same = ke === C.normUnit(b.satuan) && C.KNOWN_UNITS.has(ke), n = same ? 1 : parseNum(f.value);
      if (!(n > 0)) return toast('Isi konversi satuan');
      b.nama = $('#fbNama', m).value.trim() || b.nama;
      if (!same) await konversiBahan(b, b, n, ke);
      await saveS(); closeModal(); refresh(); return toast('Bahan diperbaiki');
    }
    if (x === 'gabung') {
      const t = bahanById(to.value); if (!t) return toast('Pilih bahan tujuan');
      const n = parseNum(g.value); if (!(n > 0)) return toast(`Isi konversi: 1 ${b.satuan} = ? ${t.satuan}`);
      if (!await confirmBox(`Gabungkan <b>${esc(b.nama)}</b> ke <b>${esc(t.nama)}</b>? Sisa ${fmtNum(s.sisa)} ${esc(b.satuan)} → +${fmtNum(s.sisa * n)} ${esc(t.satuan)}.`, 'Gabungkan')) return fixBahanModal(id);
      await konversiBahan(b, t, n, t.satuan);
      st.S.bahan = st.S.bahan.filter(x => x.id !== b.id);
      await saveS(); closeModal(); refresh(); return toast('Bahan digabung');
    }
    if (x === 'hapus') {
      if (dipakai) return toast('Sudah dipakai di resep/riwayat — gunakan Gabung', 3500);
      if (!await confirmBox(`Hapus bahan ${esc(b.nama)}?`, 'Hapus')) return fixBahanModal(id);
      st.S.bahan = st.S.bahan.filter(x => x.id !== b.id); await saveS(); closeModal(); refresh(); return toast('Bahan dihapus');
    }
  };
}
/** pindahkan / konversi semua data bahan `dari` ke bahan `ke` (boleh sama) dengan 1 satuan lama = n satuan baru */
async function konversiBahan(dari, ke, n, satuanBaru) {
  const S = st.S, beda = dari.id !== ke.id;
  for (const p of st.purchases.filter(p => p.bahanId === dari.id)) {
    p.qty = +p.qty * n; p.hargaSatuan = p.qty ? +p.total / p.qty : 0; p.satuan = satuanBaru; p.bahanId = ke.id;
    if (p.koreksi) { p.sebelum = +p.sebelum * n; p.sesudah = +p.sesudah * n; }
    await DB.put('purchases', p);
  }
  for (const t of st.txs.filter(t => t.usage.some(u => u.bahanId === dari.id))) {
    for (const u of t.usage) if (u.bahanId === dari.id) { u.qty *= n; u.bahanId = ke.id; }
    await DB.put('tx', t);
  }
  for (const mn of S.menu) {
    for (const r of mn.resep) if (r.bahanId === dari.id) { r.qty = Math.round(r.qty * n * 1000) / 1000; r.bahanId = ke.id; }
    if (beda) { // resep yang punya kedua bahan → jumlahkan
      const seen = {}; mn.resep = mn.resep.filter(r => { if (seen[r.bahanId]) { seen[r.bahanId].qty += r.qty; return false; } seen[r.bahanId] = r; return true; });
    }
  }
  for (const k of Object.keys(S.konversi || {})) if (k.endsWith('>' + dari.id)) { const v = S.konversi[k] * n; delete S.konversi[k]; S.konversi[k.replace(/>.*$/, '>' + ke.id)] = v; }
  for (const k of Object.keys(S.bonMap || {})) if (S.bonMap[k] === dari.id) S.bonMap[k] = ke.id;
  for (const bn of st.bons.filter(bn => (bn.items || []).some(it => it.bahanId === dari.id || it.map === dari.id))) {
    for (const it of bn.items) { if (it.bahanId === dari.id) it.bahanId = ke.id; if (it.map === dari.id) it.map = ke.id; }
    await DB.put('bons', bn);
  }
  if (beda) ke.stokAwal = (+ke.stokAwal || 0) + (+dari.stokAwal || 0) * n;
  else { dari.stokAwal = (+dari.stokAwal || 0) * n; dari.harga = (+dari.harga || 0) / n; dari.satuan = satuanBaru; }
}
/** koreksi stok manual: isi stok fisik hasil hitung; selisih dicatat atas nama admin + alasan, dinilai dg harga rata-rata */
const ALASAN_KOREKSI = ['Hitung ulang (stok opname)', 'Rusak / basi', 'Tumpah / jatuh', 'Salah input'];
function koreksiModal(id) {
  const b = bahanById(id), s = stock[id];
  const isi = (v) => String(Math.round(v * 100) / 100).replace('.', ','); // koma desimal: "1.850" dibaca ribuan oleh parseNum
  const m = modal(`<h3>✎ Edit stok / harga: ${esc(b.nama)}</h3>
    <p class="muted">Di sistem: sisa <b>${fmtNum(s.sisa)} ${esc(b.satuan)}</b> · harga rata-rata <b>${fmtPrice(s.avg)}/${esc(b.satuan)}</b>.
      Ubah yang perlu saja; perubahan dicatat sebagai koreksi atas nama admin (bukan belanja).</p>
    <div class="grid2"><label class="f">Stok fisik (${esc(b.satuan)})<input id="kfis" inputmode="decimal" value="${isi(s.sisa)}"></label>
      <label class="f">Harga per ${esc(b.satuan)}<input id="kh" inputmode="decimal" value="${isi(s.avg)}"></label></div>
    <p class="muted" id="kdel"></p>
    <label class="f">Alasan (wajib)<input id="kal" autocomplete="off"></label>
    <div class="chips sd">${ALASAN_KOREKSI.map(a => `<button type="button" data-x="al" data-v="${esc(a)}">${esc(a)}</button>`).join('')}</div>
    <label class="f">Nama admin (wajib)<input id="kadm" value="${esc(st.S.adminTerakhir || '')}" placeholder="mis. Angga" autocomplete="off"></label>
    <div class="row"><button data-x="batal">Batal</button><button class="btn-p" data-x="ok">Simpan</button></div>`);
  const val = (sel, asal) => { const v = $(sel, m).value.trim(); if (v === '') return null; const n = parseNum(v); return Math.abs(n - Math.round(asal * 100) / 100) < 0.005 ? asal : n; };
  const hitung = () => {
    const f = val('#kfis', s.sisa), h = val('#kh', s.avg);
    if (f === null || h === null) return null;
    const d = f - s.sisa, total = f * h - s.nilai; // nilai baru = stok fisik × harga baru (tidak dibulatkan: stok kecil → harga rata² tetap tepat)
    return { f, h, d, total, ubahQty: Math.abs(d) > 1e-9, ubahHarga: Math.abs(h - s.avg) > 1e-9 };
  };
  const info = () => {
    const r = hitung();
    $('#kdel', m).innerHTML = !r ? '' : !r.ubahQty && !r.ubahHarga ? 'Belum ada perubahan.'
      : `${r.ubahQty ? `Stok <b class="${r.d < 0 ? 'red' : 'green'}">${r.d > 0 ? '+' : ''}${fmtNum(r.d)} ${esc(b.satuan)}</b> · ` : ''}${r.ubahHarga ? `harga ${fmtPrice(s.avg)} → <b>${fmtPrice(r.h)}</b> · ` : ''}nilai persediaan ${r.total > 0 ? '+' : ''}${fmtRp(r.total)}`;
  };
  $('#kfis', m).oninput = info; $('#kh', m).oninput = info;
  m.querySelector('.sheet').onclick = async (e) => {
    const el = e.target.closest('[data-x]'), x = el?.dataset.x; if (!x) return;
    if (x === 'batal') return closeModal();
    if (x === 'al') { $('#kal', m).value = el.dataset.v; m.querySelectorAll('[data-x="al"]').forEach(c => c.classList.toggle('on', c === el)); return; }
    const r = hitung(), alasan = $('#kal', m).value.trim(), adm = $('#kadm', m).value.trim();
    if (!r || r.f < 0 || r.h < 0) return toast('Isi stok fisik dan harga (0 atau lebih)');
    if (!r.ubahQty && !r.ubahHarga) return toast('Tidak ada perubahan');
    if (!alasan) return toast('Isi alasan');
    if (!adm) return toast('Isi nama admin');
    await simpanKoreksi(id, r.f, r.h, adm, alasan);
    st.S.adminTerakhir = adm; await saveS(); closeModal(); refresh();
    toast(`${b.nama} diedit oleh ${adm}`, 3000);
  };
}
/** catat koreksi: stok fisik f & harga h; selisih nilai = f×h − nilai sistem */
async function simpanKoreksi(id, f, h, adm, alasan, now = Date.now()) {
  const b = bahanById(id), s = stock[id];
  const p = { id: C.newId('K'), ts: now, tanggal: C.dateKey(now), toko: `KOREKSI · ${adm}`, namaDiBon: '', bahanId: id, qty: f - s.sisa, satuan: b.satuan,
    hargaSatuan: h, total: f * h - s.nilai, bonId: '', koreksi: true, admin: adm, alasan, sebelum: s.sisa, sesudah: f, hargaSebelum: s.avg, hargaSesudah: h };
  await DB.put('purchases', p); st.purchases.push(p);
}
/** upload hasil stok opname (Excel) → pratinjau perubahan → simpan sebagai koreksi */
async function uploadOpname(file) {
  let data;
  try { data = await parseOpname(file); } catch (e) { return toast('Gagal membaca file: ' + e.message, 5000); }
  const sama = (n, asal) => n === null || Math.abs(n - asal) < 0.005;
  const ubah = data.rows.map(r => ({ ...r, b: bahanById(r.id), s: stock[r.id] })).filter(r => r.b && r.s)
    .map(r => ({ ...r, f: sama(r.fisik, r.s.sisa) ? r.s.sisa : r.fisik, h: sama(r.harga, r.s.avg) ? r.s.avg : r.harga }))
    .filter(r => r.f !== r.s.sisa || r.h !== r.s.avg);
  const asing = data.rows.filter(r => !bahanById(r.id)), neg = ubah.filter(r => r.f < 0 || r.h < 0);
  const lakuSejak = data.ts ? st.txs.filter(t => t.status === 'ok' && t.ts > data.ts).length : 0;
  if (!ubah.length) return toast(`Tidak ada perubahan di file (${data.rows.length} bahan dicek)`, 4000);
  const tot = ubah.reduce((a, r) => a + r.f * r.h - r.s.nilai, 0);
  const m = modal(`<h3>⬆ Hasil stok opname · ${ubah.length} bahan berubah</h3>
    ${lakuSejak ? `<p class="warn">⚠ Ada ${lakuSejak} transaksi sejak file diunduh (${esc(C.timeStr(data.ts))}). Stok fisik di file akan jadi stok sekarang — pastikan hitungannya setelah transaksi itu.</p>` : ''}
    ${asing.length ? `<p class="warn">${asing.length} baris dilewati (ID tidak dikenal): ${asing.map(r => esc(r.nama || r.id)).join(', ')}</p>` : ''}
    ${neg.length ? `<p class="warn err">Angka minus: ${neg.map(r => esc(r.b.nama)).join(', ')} — perbaiki di Excel lalu upload lagi.</p>` : ''}
    ${ubah.map(r => `<div class="kv"><span><b>${esc(r.b.nama)}</b><br><span class="muted" style="font-size:.8rem">
      ${r.f !== r.s.sisa ? `stok ${fmtNum(r.s.sisa)} → <b>${fmtNum(r.f)}</b> ${esc(r.b.satuan)}` : ''}${r.f !== r.s.sisa && r.h !== r.s.avg ? ' · ' : ''}${r.h !== r.s.avg ? `harga ${fmtPrice(r.s.avg)} → <b>${fmtPrice(r.h)}</b>` : ''}
      ${r.alasan ? ` · ${esc(r.alasan)}` : ''}</span></span><span class="num ${r.f * r.h - r.s.nilai < 0 ? 'red' : ''}">${fmtRp(r.f * r.h - r.s.nilai)}</span></div>`).join('')}
    <div class="kv"><span>Total selisih nilai persediaan</span><b class="num">${fmtRp(tot)}</b></div>
    <label class="f">Alasan untuk baris yang kosong<input id="opal" value="${esc(ALASAN_KOREKSI[0])}"></label>
    <label class="f">Nama admin (wajib)<input id="opadm" value="${esc(st.S.adminTerakhir || '')}" placeholder="mis. Angga" autocomplete="off"></label>
    <div class="row"><button data-x="batal">Batal</button><button class="btn-p" data-x="ok" ${neg.length ? 'disabled' : ''}>Jadikan final (${ubah.length})</button></div>`);
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'batal') return closeModal();
    const adm = $('#opadm', m).value.trim(), al = $('#opal', m).value.trim() || ALASAN_KOREKSI[0];
    if (!adm) return toast('Isi nama admin');
    const now = Date.now();
    for (const [k, r] of ubah.entries()) await simpanKoreksi(r.id, r.f, r.h, adm, r.alasan || al, now + k);
    st.S.adminTerakhir = adm; await saveS(); closeModal(); refresh();
    toast(`Stok opname final: ${ubah.length} bahan dikoreksi oleh ${adm}`, 4000);
  };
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

// ---------- ADMIN: simulasi stok ----------
const simRows = () => st.purchases.filter(p => p.simulasi);
function simWarn() {
  const r = simRows(); if (!r.length) return '';
  return `<div class="warn">⚠ Ada stok simulasi oleh ${esc([...new Set(r.map(p => p.admin))].join(', '))} (${fmtRp(r.reduce((a, p) => a + p.total, 0))}). Hapus di Pengaturan → Admin sebelum bazar dimulai.</div>`;
}
/** kebutuhan bahan untuk target porsi semua menu, dikurangi sisa stok sekarang */
function simPlan() {
  const S = st.S, need = {};
  for (const m of S.menu) {
    const n = +m.target || (+m.targetHari || 0) * (S.jumlahHari || 1) || 50;
    for (const r of m.resep) if (r.qty > 0) need[r.bahanId] = (need[r.bahanId] || 0) + r.qty * n;
  }
  return S.bahan.map(b => ({ b, q: +((need[b.id] || 0) - Math.max(0, stock[b.id].sisa)).toFixed(3) })).filter(x => x.q > 0);
}
async function simIsi() {
  const nama = $('#admNama')?.value.trim();
  if (!nama) return toast('Isi nama admin dulu');
  const plan = simPlan();
  if (!plan.length) return toast('Stok sudah cukup untuk target semua menu');
  const harga = (b) => +b.harga || stock[b.id].lastPrice || 0;
  const tot = plan.reduce((a, x) => a + x.q * harga(x.b), 0);
  if (!await confirmBox(`Isi stok simulasi atas nama <b>${esc(nama)}</b>?<br><span class="muted" style="font-size:.85rem">${
    plan.map(x => `${esc(x.b.nama)} +${fmtNum(x.q)} ${esc(x.b.satuan)}`).join(' · ')}</span><br>Total ${fmtRp(tot)} — cukup untuk target porsi tiap menu.`, 'Isi stok')) return;
  const now = Date.now();
  for (const { b, q } of plan) {
    const p = { id: C.newId('P'), ts: now, tanggal: C.dateKey(now), toko: `SIMULASI · ${nama}`, namaDiBon: '', bahanId: b.id, qty: q, satuan: b.satuan,
      hargaSatuan: harga(b), total: Math.round(q * harga(b)), bonId: '', simulasi: true, admin: nama };
    await DB.put('purchases', p); st.purchases.push(p);
  }
  st.S.adminTerakhir = nama; await saveS(); refresh();
  toast(`Stok simulasi terisi (${plan.length} bahan)`);
}
async function startFresh() {
  const nama = $('#admNama')?.value.trim();
  if (!nama) return toast('Isi nama admin dulu');
  const keep = $('#frBon')?.value || '', hapusTx = !!$('#frTx')?.checked;
  const kb = st.bons.find(b => b.id === keep);
  const pDel = st.purchases.filter(p => !keep || p.bonId !== keep), bDel = st.bons.filter(b => b.id !== keep);
  if (!await confirmBox(`<b>Mulai fresh</b> atas nama <b>${esc(nama)}</b>:<br>• stok awal ${st.S.bahan.length} bahan jadi 0<br>• hapus ${pDel.length} stok masuk & ${bDel.length} bon lain
    <br>• ${kb ? `yang tersisa hanya bon <b>${esc(kb.toko || 'tanpa nama')}</b> (${fmtRp(kb.total)})` : 'tidak ada bon yang disisakan'}${hapusTx ? `<br>• hapus ${st.txs.length} transaksi penjualan` : ''}
    <br><br>Tidak bisa dibatalkan. Sudah Export JSON (Backup) dulu?`, 'Mulai fresh')) return;
  for (const p of pDel) await DB.del('purchases', p.id);
  for (const b of bDel) await DB.del('bons', b.id);
  st.purchases = st.purchases.filter(p => !pDel.includes(p)); st.bons = st.bons.filter(b => !bDel.includes(b));
  if (hapusTx) { await DB.clear('tx'); st.txs = []; st.cart = {}; }
  st.S.bahan.forEach(b => { b.stokAwal = 0; });
  st.S.adminTerakhir = nama; await saveS(); refresh();
  toast('Stok dimulai fresh', 3000);
}
async function simHapus() {
  const nama = $('#admNama')?.value.trim();
  if (!nama) return toast('Isi nama admin dulu');
  const r = simRows();
  if (!await confirmBox(`Hapus ${r.length} baris stok simulasi (${fmtRp(r.reduce((a, p) => a + p.total, 0))}) atas nama <b>${esc(nama)}</b>?<br>Kalau sudah ada penjualan, sisa stok bisa jadi minus.`, 'Hapus')) return;
  for (const p of r) await DB.del('purchases', p.id);
  st.purchases = st.purchases.filter(p => !p.simulasi);
  st.S.adminTerakhir = nama; await saveS(); refresh();
  toast('Stok simulasi dihapus');
}

// ---------- TARGET: event, target sales, sisa hutang ----------
/** hutang per sumber dana = total bon dari sumber itu − pembayaran tercatat */
function hutangList() {
  const S = st.S, ex = S.danaBukanHutang || [], bayar = S.bayarHutang || [], per = {};
  const add = (k, f, rp) => { per[k] = per[k] || { belanja: 0, booth: 0, kas: 0 }; per[k][f] += rp; };
  for (const b of st.bons) add(b.sumberDana || '(belum diisi)', 'belanja', +b.total || 0);
  const booth = C.boothFlatTotal(S) + C.lainTotal(S); // sewa flat (× hari bila per hari) + biaya lain penyelenggara
  if (booth > 0) add(S.booth.sumberDana || '(sumber dana booth belum diisi)', 'booth', booth);
  for (const k of S.kasKecil || []) add(k.sumber || '(belum diisi)', 'kas', +k.rp || 0);
  return Object.entries(per).map(([nama, x]) => {
    const total = x.belanja + x.booth + x.kas, dibayar = bayar.filter(p => p.sumber === nama).reduce((a, p) => a + p.rp, 0);
    return { nama, ...x, total, dibayar, sisa: Math.max(0, total - dibayar), bukan: ex.includes(nama) };
  });
}
function renderTarget() {
  const S = st.S, all = C.report(S, st.txs, 'all'), hi = C.dayIndex(todayKey(), S.tanggalMulai), aktif = hi >= 1 && hi <= S.jumlahHari;
  const today = aktif ? C.report(S, st.txs, String(hi)).omzet : 0, tTot = (+S.targetHarian || 0) * S.jumlahHari;
  const pct = (a, b) => b ? Math.min(100, Math.round(a / b * 100)) : 0;
  const hl = hutangList(), sisa = hl.filter(h => !h.bukan).reduce((a, h) => a + h.sisa, 0), bayar = S.bayarHutang || [];
  $('#v-target').innerHTML = `<div class="card"><label class="f">Nama event<input data-k="event" data-t="text" value="${esc(S.event || '')}" placeholder="mis. Bazaar Natal"></label>
      <div class="muted">${esc(S.tanggalMulai)} · ${S.jumlahHari} hari${aktif ? ` · sekarang Hari ${hi}` : ''}</div></div>
    <div class="card"><h3>Target sales</h3>${inp('targetHarian', S.targetHarian, 'number', 'Target per hari (Rp)')}
      <div class="kv"><span>${aktif ? `Hari ini (Hari ${hi})` : 'Hari ini'}</span><b class="num">${fmtRp(today)} / ${fmtRp(S.targetHarian)}</b></div><div class="prog"><i style="width:${pct(today, S.targetHarian)}%"></i></div>
      <div class="kv"><span>Total event</span><b class="num">${fmtRp(all.omzet)} / ${fmtRp(tTot)}</b></div><div class="prog"><i style="width:${pct(all.omzet, tTot)}%"></i></div></div>
    <div class="card"><h3>Sisa hutang</h3>
      <div class="kv"><span>Harus dibayar</span><b class="num ${sisa ? 'red' : 'green'}" style="font-size:1.6rem">${fmtRp(sisa)}</b></div>
      ${hl.length ? hl.map(h => `<div class="hut ${h.bukan ? 'skip' : ''}"><div class="kv"><b>${esc(h.nama)}</b><b class="num">${h.bukan ? '—' : fmtRp(h.sisa)}</b></div>
        <div class="muted" style="font-size:.8rem">${[h.belanja ? `belanja ${fmtRp(h.belanja)}` : '', h.booth ? `sewa booth ${fmtRp(h.booth)}` : '', h.kas ? `kas kecil ${fmtRp(h.kas)}` : ''].filter(Boolean).join(' + ')} · dibayar ${fmtRp(h.dibayar)}</div>
        <div class="row"><label class="chk" style="flex:1"><input type="checkbox" data-bh="${esc(h.nama)}" ${h.bukan ? 'checked' : ''}><span>Bukan hutang</span></label>
        ${!h.bukan && h.sisa > 0 ? `<button class="btn-sm" data-act="bayarhutang" data-v="${esc(h.nama)}" style="flex:none">+ Bayar</button>` : ''}</div></div>`).join('')
        : '<p class="muted">Belum ada bon belanja.</p>'}
      ${bayar.length ? `<h3>Riwayat pembayaran</h3>${bayar.map((p, i) => `<div class="kv"><span>${esc(p.tanggal)} · ${esc(p.sumber)}</span>
        <span class="num">${p.bukti ? `<button class="btn-sm" data-act="lihatbukti" data-v="bayar:${i}">📎</button> ` : ''}${fmtRp(p.rp)} <button class="btn-sm" data-act="delbayar" data-i="${i}">✕</button></span></div>`).join('')}` : ''}
      <p class="muted">Hutang = bon belanja + sewa booth & biaya lain + kas kecil, per sumber dana, dikurangi pembayaran. Bagi hasil % tidak termasuk. Omzet terkumpul: ${fmtRp(all.omzet)}.</p></div>`;
}
function bayarModal(nama) {
  const h = hutangList().find(x => x.nama === nama);
  const m = modal(`<h3>Bayar hutang · ${esc(nama)}</h3><p class="muted">Sisa ${fmtRp(h.sisa)}</p>
    <label class="f">Jumlah dibayar (Rp)<input id="byRp" inputmode="numeric" value="${h.sisa}"></label>
    <label class="f">Tanggal<input id="byTgl" type="date" value="${todayKey()}"></label>
    <label class="btn" style="display:flex;align-items:center;justify-content:center;margin-bottom:8px">📎 Upload bukti bayar (opsional)<input type="file" accept="image/*" id="byBukti" hidden></label>
    <div class="phs" id="byPh"></div>
    <div class="row"><button data-x="batal">Batal</button><button class="btn-p" data-x="ok">Simpan</button></div>`);
  let bukti = '';
  $('#byBukti', m).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { bukti = await fileToDataURL(f, 1400, 'image/jpeg'); $('#byPh', m).innerHTML = `<div class="ph"><img src="${bukti}" alt=""></div>`; } catch (err) { toast(err.message); }
  };
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'batal') return closeModal();
    const rp = parseNum($('#byRp').value); if (!(rp > 0)) return toast('Isi jumlah dibayar');
    (st.S.bayarHutang = st.S.bayarHutang || []).push({ sumber: nama, rp, tanggal: $('#byTgl').value || todayKey(), ts: Date.now(), ...(bukti ? { bukti } : {}) });
    await saveS(); closeModal(); renderTarget(); toast('Pembayaran tercatat');
  };
}

/** kas kecil masuk: jumlah, sumber uang (centang satu), foto bukti transfer */
function kasKecilModal() {
  const L = st.S.sumberDana || [];
  const m = modal(`<h3>+ Kas kecil</h3>
    <div class="grid2"><label class="f">Jumlah (Rp)<input id="kkRp" inputmode="numeric"></label><label class="f">Tanggal<input id="kkTgl" type="date" value="${todayKey()}"></label></div>
    <div class="f">Sumber uang (centang satu)</div>
    ${L.map(d => `<label class="chk"><input type="checkbox" data-kksd value="${esc(d)}"><span>${esc(d)}</span></label>`).join('')}
    <label class="f">${L.length ? 'Atau sumber lain' : 'Sumber uang'}<input id="kkLain" autocomplete="off" placeholder="mis. Transfer Angga"></label>
    <label class="f">Keterangan (opsional)<input id="kkKet" autocomplete="off" placeholder="mis. modal kembalian"></label>
    <label class="btn" style="display:flex;align-items:center;justify-content:center;margin-bottom:8px">📎 Upload foto bukti transfer<input type="file" accept="image/*" id="kkBukti" hidden></label>
    <div class="phs" id="kkPh"></div>
    <div class="row"><button data-x="batal">Batal</button><button class="btn-p" data-x="ok">Simpan</button></div>`);
  let bukti = '';
  const cks = [...m.querySelectorAll('[data-kksd]')];
  cks.forEach(c => { c.onchange = () => { if (c.checked) { cks.forEach(o => { if (o !== c) o.checked = false; }); $('#kkLain', m).value = ''; } }; });
  $('#kkLain', m).oninput = (e) => { if (e.target.value.trim()) cks.forEach(o => { o.checked = false; }); };
  $('#kkBukti', m).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { bukti = await fileToDataURL(f, 1400, 'image/jpeg'); $('#kkPh', m).innerHTML = `<div class="ph"><img src="${bukti}" alt=""></div>`; } catch (err) { toast(err.message); }
  };
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'batal') return closeModal();
    const rp = parseNum($('#kkRp', m).value), sumber = cks.find(c => c.checked)?.value || $('#kkLain', m).value.trim();
    const tanggal = $('#kkTgl', m).value || todayKey(), ket = $('#kkKet', m).value.trim(); // dibaca sebelum confirmBox (modal diganti)
    if (!(rp > 0)) return toast('Isi jumlah kas kecil');
    if (!sumber) return toast('Centang / isi sumber uang');
    if (!bukti && !await confirmBox('Simpan tanpa foto bukti transfer?', 'Simpan')) return kasKecilModal();
    const S = st.S;
    (S.kasKecil = S.kasKecil || []).push({ id: C.newId('KK'), rp, tanggal, sumber, ket, ts: Date.now(), ...(bukti ? { bukti } : {}) });
    if (!L.some(d => d.toLowerCase() === sumber.toLowerCase())) (S.sumberDana = L).push(sumber); // diingat jadi pilihan
    await saveS(); closeModal(); renderAtur(); toast(`Kas kecil ${fmtRp(rp)} tercatat`);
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
  const jam = (t) => t ? C.timeStr(t) : '—';
  const hariIni = C.dayIndex(todayKey(), S.tanggalMulai);
  const tgt = C.targetPerDay(S, st.txs, st.purchases).map(d => `<details class="tday" ${d.hari === hariIni ? 'open' : ''}>
      <summary><b>Hari ${d.hari}</b> · omzet ${fmtShort(d.omzet)} / ${fmtShort(d.utama, false)} (${d.utama ? Math.round(d.omzet / d.utama * 100) : 0}%)</summary>
      ${kv('Target impas', fmtShort(d.impas))}${kv('Jam impas tercapai', jam(d.jamImpas))}${kv('Jam target utama tercapai', jam(d.jamUtama))}
      ${d.menus.map(m => kv(esc(m.nama), `${m.sold} / ${m.target} porsi ${m.sold >= m.target && m.target ? '✓' : ''}`, 'sub')).join('')}</details>`).join('');
  // ringkasan laba-rugi dibuat padat: rincian jadi satu baris kecil di bawah tiap pos (muat 1 layar HP)
  const det = (arr) => `<div class="det">${arr.join(' · ')}</div>`;
  // analisis per menu (CVP): untung per porsi setelah HPP & bagi hasil, food cost, saran harga, impas dalam porsi
  const pct = C.boothPct(S), tfc = Math.min(0.9, Math.max(0.05, (+S.targetFoodCost || 33) / 100)), rAll = C.report(S, st.txs, 'all');
  const am = S.menu.filter(m => m.harga > 0).map(m => {
    const hpp = C.hppPorsi(m, stock), bh = m.harga * pct, cm = m.harga - hpp - bh, sold = rAll.porsi[m.id]?.qty || 0;
    const saran = hpp > 0 ? Math.ceil(hpp / (tfc * (1 - pct)) / 1000) * 1000 : 0;
    return { m, hpp, bh, cm, fc: hpp / m.harga, saran, sold, adaResep: m.resep.some(r => r.qty > 0) };
  }).sort((a, b) => b.cm - a.cm);
  const tetap = C.opsTotal(S) + C.boothFlatTotal(S) + C.lainTotal(S);
  const soldTot = am.reduce((a, x) => a + x.sold, 0), inti = am.filter(x => S.menu.slice(0, 3).includes(x.m));
  const cmRata = soldTot ? am.reduce((a, x) => a + x.cm * x.sold, 0) / soldTot : (inti.length ? inti.reduce((a, x) => a + x.cm, 0) / inti.length : 0);
  const impasPorsi = cmRata > 0 ? Math.ceil(tetap / cmRata) : 0;
  const analisis = `<div class="card am">${am.map((x, k) => `<div class="amr">
      <div class="kv"><b>${k === 0 && x.cm > 0 ? '⭐ ' : ''}${esc(x.m.nama)} <small class="muted">${fmtRp(x.m.harga)}</small></b><b class="num ${x.cm < 0 ? 'red' : 'green'}">${fmtRp(x.cm)}<small>/porsi</small></b></div>
      <div class="det">${x.adaResep ? `HPP ${fmtRp(x.hpp)} · food cost <b class="${x.fc > tfc ? 'red' : ''}">${fmtNum(x.fc * 100, 0)}%</b>${pct ? ` · bagi hasil ${fmtRp(x.bh)}` : ''}
        ${x.saran > x.m.harga ? ` · <b class="red">naikkan ke ${fmtRp(x.saran)}</b>` : ' · harga aman ✓'}` : 'resep belum diisi — HPP belum dihitung'}</div></div>`).join('')}
    ${am.length && am[0].cm > 0 ? `<p class="muted">⭐ = untung per porsi paling besar → dorong menu ini (taruh depan, tawarkan duluan, stok cukup).</p>` : ''}
    <div class="kv b"><span>Impas biaya tetap</span><span class="num">${impasPorsi ? `±${impasPorsi} porsi` : '—'}</span></div>
    <div class="det">biaya tetap ${fmtRp(tetap)} (sewa, biaya lain, gas, tenaga) ÷ untung rata-rata ${fmtRp(cmRata)}/porsi${soldTot ? ` · terjual ${soldTot} porsi${soldTot >= impasPorsi && impasPorsi ? ' ✓ sudah lewat impas' : ''}` : ' (campuran menu belum ada → rata-rata 3 menu utama)'}</div>
    <label class="f" style="margin-top:8px">Target food cost (%) untuk saran harga<input data-k="targetFoodCost" data-t="num" inputmode="decimal" value="${fmtNum(tfc * 100, 0)}"></label>
    <p class="muted">Untung per porsi = harga − HPP${pct ? ` − bagi hasil ${fmtNum(pct * 100, 1)}%` : ''}. Kalau food cost di atas target, muncul saran harga minimal = HPP ÷ (target food cost${pct ? ' × sisa setelah bagi hasil' : ''}), dibulatkan ke atas ribuan.</p></div>`;
  $('#v-laporan').innerHTML = `${simWarn()}<div class="chips">${chips}</div>
    <div class="card lr">
      <div class="kv omz"><span>Omzet<small>${r.nTx} transaksi${r.nVoid ? ` · ${r.nVoid} void` : ''}</small></span><span class="num">${fmtRp(r.omzet)}</span></div>
      ${kv('Porsi terjual', Object.values(r.porsi).reduce((a, p) => a + p.qty, 0))}
      ${det(Object.values(r.porsi).map(p => `${esc(p.nama)} ${p.qty} (${fmtRp(p.omzet)})`))}
      ${kv(`HPP <small>food cost ${fmtNum(r.foodCost * 100, 1)}%</small>`, fmtRp(r.hpp))}${kv('Laba kotor', fmtRp(r.labaKotor), 'b')}
      ${kv('Biaya operasional' + (f === 'all' ? '' : ` (1/${S.jumlahHari})`), fmtRp(r.ops))}${det([`Gas & listrik ${fmtRp(r.gas)}`, `Tenaga ${fmtRp(r.tenaga)}`])}
      ${kv('Biaya booth', fmtRp(r.booth))}
      ${det([`Sewa flat${S.booth.model === 'perHari' ? ' (per hari)' : ''} ${fmtRp(bd.flat)}`, `Bagi hasil ${fmtNum(bd.pct * 100, 1)}% dari ${dasarLbl[S.booth.dasar]} ${fmtRp(bd.bagiHasil)}`, `Lain ${fmtRp(bd.lain)}`])}
      ${kv('Laba bersih', `<span class="${r.labaBersih < 0 ? 'red' : 'green'}">${fmtRp(r.labaBersih)}</span>`, 'b lb')}</div>
    <div class="card">${kv(`QRIS (${r.nQris})`, fmtRp(r.qris))}${kv(`Tunai (${r.nTunai})`, fmtRp(r.tunai))}</div>
    <h2>Target vs realisasi</h2><div class="card">${tgt}</div>
    <h2>Analisis per menu</h2>${analisis}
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
      ${kv('Laba bersih', fmtRp(z.laba))}${z.koreksi ? kv('Selisih koreksi stok (+ lebih / − hilang)', fmtRp(z.koreksi)) : ''}${kv('Total', fmtRp(z.totalPasiva), 'b')}
      <p style="text-align:center"><span class="ok-badge ${nr.seimbang ? 'y' : 'n'}">${nr.seimbang ? '✓ Seimbang' : '✗ Tidak seimbang'}</span></p></div>
    <h2>Export</h2>
    <div class="grid2"><button class="btn-p" data-act="xlsx">Excel (.xlsx)</button><button data-act="csv">CSV transaksi</button></div>
    <button data-act="json" style="width:100%;margin-top:8px">Backup JSON</button>`;
}

// ---------- BELANJA: foto bon → stok (Fase 3) ----------
const bon = { photos: [] };      // foto yang dipilih: {dataURL, b64, thumb}
let rv = null;                   // state layar review bon
const rs = { photos: [], i: 0, text: '', porsi: 1, rv: null }; // resep dari foto/teks

function aiLabel() {
  const a = st.S.ai, has = { ollama: !!a.ollamaUrl, worker: !!a.workerUrl };
  const order = a.provider === 'worker' ? ['worker', 'ollama'] : ['ollama', 'worker'];
  const list = (a.autoFallback ? order : order.slice(0, 1)).filter(p => has[p]);
  return list.map(p => AI.PROVIDER_LABEL[p]).join(' → ');
}
function renderBelanja() {
  const prov = aiLabel();
  const thumbs = bon.photos.map((p, i) => `<div class="ph"><img src="${p.thumb}" alt=""><button data-act="delphoto" data-i="${i}">✕</button></div>`).join('');
  const hist = [...st.bons].sort((a, b) => b.ts - a.ts).map(b => `<div class="bon"><div class="thumbs" ${(b.thumbs || []).length ? `data-act="bonfoto" data-id="${b.id}" role="button" aria-label="Lihat foto bon"` : ''}>${(b.thumbs || []).slice(0, 3).map(t => `<img src="${t}" alt="">`).join('')}</div>
      <div style="flex:1"><b>${esc(b.toko || 'Tanpa nama toko')}</b><br><span class="muted">${esc(b.tanggal)} · ${b.nMasuk} masuk stok / ${b.items.length} baris · ${esc(AI.PROVIDER_LABEL[b.provider] || 'manual')}${b.sumberDana ? ` · dana: ${esc(b.sumberDana)}` : ''}</span>
        <br><button class="btn-sm" data-act="bonsd" data-id="${b.id}" style="margin-top:4px;${b.sumberDana ? '' : 'color:var(--red)'}">${b.sumberDana ? '✎ Ubah sumber dana' : '⚠ Isi sumber dana'}</button>
        <button class="btn-sm" data-act="bonrekap" data-id="${b.id}" style="margin-top:4px">↻ Rekap ulang</button>
        <button class="btn-sm" data-act="bondel" data-id="${b.id}" style="margin-top:4px;color:var(--red)">🗑 Hapus bon</button></div>
      <b class="num">${fmtRp(b.total)}</b></div>`).join('');
  $('#v-belanja').innerHTML = `<div class="subhead"><button class="btn-sm" data-act="belanjaback">← Pengaturan</button><h2>🧾 Belanja (bon)</h2></div>
    <h3>Foto bon belanja</h3><div class="card">
      <div class="grid2"><button class="btn-p" data-act="boncam">📷 Foto bon</button><input type="file" accept="image/*" capture="environment" id="bonCam" hidden>
        <label class="btn lbtn">🖼 Galeri<input type="file" accept="image/*" multiple id="bonGal" hidden></label></div>
      <p class="muted">Bisa pilih beberapa foto sekaligus dari Galeri, atau foto berkali-kali. Tiap foto dibaca sebagai bon sendiri.</p>
      ${thumbs ? `<div class="phs">${thumbs}</div>` : ''}
      ${bon.photos.length > 1 ? `<label class="chk"><input type="checkbox" id="bonGabung" ${bon.gabung ? 'checked' : ''}><span>Gabung jadi 1 bon (bon panjang difoto per bagian)</span></label>` : ''}
      <button class="btn-g" data-act="bonproc" style="width:100%;margin-top:10px" ${bon.photos.length ? '' : 'disabled'}>${
        bon.photos.length > 1 && !bon.gabung ? `Baca ${bon.photos.length} bon` : `Baca bon (${bon.photos.length} foto)`}</button>
      ${prov ? `<p class="muted">Dibaca oleh: ${esc(prov)}</p>` : '<p class="warn">Isi dulu Pengaturan → Setting AI Seraya.</p>'}
      <button data-act="bonmanual" style="width:100%">Isi bon manual (tanpa AI)</button></div>
    <h2>Riwayat bon</h2><div class="card">
      ${st.bons.length ? `<button data-act="boncsv" style="width:100%;margin-bottom:8px">⬇ CSV audit belanja (${st.bons.length} bon · ${fmtRp(st.bons.reduce((a, b) => a + (+b.total || 0), 0))})</button>` : ''}
      ${hist || '<p class="muted">Belum ada bon.</p>'}</div>`;
}

/** jalankan AI dengan layar loading + timer + tombol batal */
async function aiWithLoading(kind, input, judul) {
  const ctrl = new AbortController(), t0 = Date.now();
  let status = 'Menyiapkan';
  const m = modal(`<h3>${judul}</h3><p id="aist" style="font-size:1.1rem"></p><p class="muted">Jangan tutup aplikasi.</p>
    <button data-x="batal" style="width:100%">Batal</button>`);
  const tick = () => { const e = $('#aist', m); if (e) e.textContent = `Memproses di ${status}… ${Math.floor((Date.now() - t0) / 1000)} detik`; };
  const iv = setInterval(tick, 1000); tick();
  m.querySelector('.sheet').onclick = (e) => { if (e.target.closest('[data-x]')) ctrl.abort(); };
  try { return await AI.runAI(st.S, kind, input, { signal: ctrl.signal, onStatus: (x) => { status = x; tick(); } }); }
  finally { clearInterval(iv); closeModal(); }
}

/**
 * Baca bon di belakang layar: foto langsung dilepas, AI membaca + mencocokkan bahan,
 * sementara kasir tetap bisa dipakai. Hasil masuk antrian review (bg.ready), dibuka lewat tombol status.
 */
const bg = { jobs: 0, done: 0, status: '', t0: 0, ctrl: null, ready: [], total: 0 };
function processBon() {
  const photos = bon.photos, jobs = photos.length < 2 || bon.gabung ? [photos] : photos.map(p => [p]);
  bon.photos = []; renderBelanja();
  bg.jobs += jobs.length;
  if (!bg.ctrl) runBg(jobs); else bg.queue.push(...jobs); // sudah ada yang jalan → tambah ke antrian
  toast('Bon dibaca di belakang layar — kasir tetap bisa dipakai', 3500);
}
async function runBg(jobs) {
  bg.queue = jobs; bg.ctrl = new AbortController(); bg.t0 = Date.now();
  const iv = setInterval(renderBg, 1000); renderBg();
  try {
    while (bg.queue.length) {
      const ph = bg.queue.shift(), thumbs = ph.map(p => p.thumb);
      let item;
      try {
        bg.status = 'membaca';  renderBg();
        const res = await AI.runAI(st.S, 'receipt', { images: ph.map(p => p.b64) }, { signal: bg.ctrl.signal, onStatus: (x) => { bg.status = 'membaca di ' + x; } });
        if (res.errors.length) toast('Pakai fallback: ' + res.errors.join(' · '), 5000);
        bg.status = 'mencocokkan bahan'; renderBg();
        item = { prep: await prepareReview(res.data, res.provider, thumbs, '', bg.ctrl.signal) };
      } catch (e) {
        if (bg.ctrl.signal.aborted) break;
        item = { prep: await prepareReview({ tanggal: '', toko: '', total_bon: 0, items: [] }, 'manual', thumbs, e.message) };
      }
      item.prep.fotos = ph.map(p => p.dataURL); // foto ukuran penuh disimpan bersama bon (lihat fullscreen / download)
      bg.ready.push(item); bg.total++; bg.done++; renderBg();
    }
  } finally {
    clearInterval(iv);
    if (bg.ctrl.signal.aborted) toast('Baca bon dibatalkan');
    else if (bg.ready.length) { toast(`✅ ${bg.ready.length} bon selesai dibaca — ketuk "Review" di atas`, 5000); navigator.vibrate?.(200); }
    bg.ctrl = null; bg.jobs = 0; bg.done = 0; bg.queue = []; renderBg();
  }
}
/** pita status di bawah header: proses berjalan / bon siap direview */
function renderBg() {
  const el = $('#bgjob'); if (!el) return;
  const run = !!bg.ctrl, n = bg.ready.length;
  el.hidden = !run && !n;
  if (el.hidden) return;
  el.className = run ? 'run' : 'ready';
  el.innerHTML = run
    ? `<span>🤖 Bon ${Math.min(bg.done + 1, bg.jobs)}/${bg.jobs}: ${esc(bg.status)}… ${Math.floor((Date.now() - bg.t0) / 1000)} dtk${n ? ` · ${n} siap` : ''}</span>
       ${n ? '<button data-act="bgreview">Review</button>' : ''}<button data-act="bgstop">Batal</button>`
    : `<span>✅ ${n} bon siap direview</span><button data-act="bgreview">Review</button>`;
}
/** buka review bon berikutnya di antrian; false kalau habis */
function nextQueued() {
  const it = bg.ready.shift(); renderBg();
  if (!it) { bg.total = 0; return false; }
  const urut = bg.total > 1 ? `${bg.total - bg.ready.length}/${bg.total}` : '';
  rv = { ...it.prep, urut }; renderReview();
  return true;
}

/** kamera di dalam aplikasi: jepret beberapa bon berturut-turut tanpa keluar ke app kamera */
async function bonCamera() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  } catch (e) { toast('Kamera tidak bisa dibuka — pakai kamera bawaan (1 foto per jepret)', 3500); return $('#bonCam').click(); }
  const n0 = bon.photos.length;
  const m = modal(`<div class="cam"><video playsinline autoplay muted></video><div class="camflash"></div></div>
    <div class="phs" id="camPh"></div>
    <div class="camctl"><button data-x="done">Selesai</button><button class="btn-p camshot" data-x="shot">📸 Jepret</button></div>
    <p class="muted" style="text-align:center;margin:4px 0 0">Tiap jepretan = 1 bon. Jepret terus, lalu tekan Selesai.</p>`, true);
  const v = $('video', m); v.srcObject = stream;
  const stop = () => stream.getTracks().forEach(t => t.stop());
  const thumbs = () => { $('#camPh', m).innerHTML = bon.photos.slice(n0).map(p => `<div class="ph"><img src="${p.thumb}" alt=""></div>`).join('');
    $('[data-x="done"]', m).textContent = `Selesai (${bon.photos.length - n0})`; };
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'done') { stop(); closeModal(); return renderBelanja(); }
    if (!v.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    $('.camflash', m).classList.remove('go'); void m.offsetWidth; $('.camflash', m).classList.add('go');
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
    try { bon.photos.push(await AI.compressImage(blob)); thumbs(); } catch (err) { toast(err.message); }
  };
}

// --- baris mapping bahan (dipakai review bon & resep) ---
function mapRow(nama, satuan) {
  const m = C.bestMatch(st.S, nama);
  const row = { map: m.pilih, skor: m.skor, ingat: !!m.ingat, kategori: 'bahan', factor: 1 };
  setFactor(row, satuan, nama);
  return row;
}
function setFactor(row, satuan, nama = row.nama_di_bon ?? row.nama) {
  const b = bahanById(row.map); row.dariNama = false;
  if (!b) { row.factor = 1; return; }
  const u = C.normUnit(satuan);
  // satuan kemasan (PC/pack/...) ke bahan berat/volume: pakai isi di nama barang ("500 GR") sebelum aturan yang diingat
  if (u && u !== C.normUnit(b.satuan) && !['g', 'kg', 'ml', 'l'].includes(u)) {
    const p = C.packFactor(nama, b);
    if (p) { row.factor = p; row.dariNama = true; return; }
  }
  row.factor = C.unitFactor(st.S, satuan, b);
}
const mapSelect = (attr, row) => `<select ${attr}>${st.S.bahan.map(b => `<option value="${b.id}" ${row.map === b.id ? 'selected' : ''}>${esc(b.nama)} (${esc(b.satuan)})</option>`).join('')}
  <option value="__baru" ${row.map === '__baru' ? 'selected' : ''}>➕ Bahan baru</option><option value="__abaikan" ${row.map === '__abaikan' ? 'selected' : ''}>✕ Abaikan (bukan stok)</option></select>`;
function convHtml(attr, row, satuan) {
  const b = bahanById(row.map);
  if (!b || C.normUnit(satuan) === C.normUnit(b.satuan)) return '';
  return `<div class="conv">1 ${esc(satuan || '?')} =<input ${attr} inputmode="decimal" value="${row.factor ?? ''}" placeholder="?">${esc(b.satuan)}</div>`;
}
/** bahan baru dari baris bon: dihitung dalam g/ml kalau ada ukuran di nama ("500G") atau satuannya berat/volume */
function baruUnit(it) {
  const u = C.normUnit(it.satuan);
  if (!['g', 'kg', 'ml', 'l'].includes(u)) for (const s of ['g', 'ml']) { const f = C.packFactor(it.nama_di_bon, { satuan: s }); if (f) return { satuan: s, factor: f }; }
  if (u === 'kg') return { satuan: 'g', factor: 1000 };
  if (u === 'l') return { satuan: 'ml', factor: 1000 };
  return { satuan: u || 'pcs', factor: 1 };
}
const namaBaru = (it) => (it.namaBaru || '').trim() || it.nama_di_bon.trim();
const katSelect = (attr, row, i = null) => row.map === '__baru' ? `${i !== null ? `<div class="conv">Nama bahan baru <input style="flex:1;width:auto" data-rv="${i}.namaBaru" value="${esc(row.namaBaru || '')}" placeholder="${esc(row.nama_di_bon)}"></div>` : ''}
  <div class="conv">Bahan baru, kategori <select ${attr}>
  <option value="bahan" ${row.kategori !== 'kemasan' ? 'selected' : ''}>bahan</option><option value="kemasan" ${row.kategori === 'kemasan' ? 'selected' : ''}>kemasan</option></select></div>` : '';
function newBahan(nama, satuan, harga, kategori) {
  const b = { id: C.newId('B'), nama: nama.trim() || 'Bahan baru', satuan: C.normUnit(satuan) || 'pcs', stokAwal: 0, harga: +harga || 0, kategori };
  st.S.bahan.push(b); return b;
}
function rememberUnit(satuan, bahan, factor) {
  const f = C.normUnit(satuan);
  if (f && f !== C.normUnit(bahan.satuan) && factor > 0) st.S.konversi[`${f}>${bahan.id}`] = factor;
}

/** hapus bon + semua stok masuk dari bon itu (mis. bon di-upload ulang, supaya tidak dobel) */
async function hapusBon(id) {
  const b = st.bons.find(x => x.id === id), ps = st.purchases.filter(p => p.bonId === id);
  const isi = ps.slice(0, 6).map(p => `${esc(bahanById(p.bahanId)?.nama || p.namaDiBon || '?')} −${fmtNum(p.qty)} ${esc(p.satuan || '')}`).join('<br>');
  if (!await confirmBox(`<b>Hapus bon ${esc(b.toko || 'tanpa nama')}</b> (${esc(b.tanggal || '')}, ${fmtRp(b.total)})?<br><br>
    Stok masuk dari bon ini (${ps.length} baris) ikut dihapus:<br><small>${isi}${ps.length > 6 ? '<br>…' : ''}</small><br><br>Tidak bisa dibatalkan.`, 'Hapus bon')) return;
  for (const p of ps) await DB.del('purchases', p.id);
  await DB.del('bons', id);
  st.purchases = st.purchases.filter(p => p.bonId !== id); st.bons = st.bons.filter(x => x.id !== id);
  refresh(); toast('Bon & stoknya dihapus', 3000);
}
/** foto bon fullscreen + download (bon lama hanya punya thumbnail kecil) */
function bonFotoViewer(id) {
  const b = st.bons.find(x => x.id === id), full = (b.fotos || []).length > 0, list = full ? b.fotos : b.thumbs || [];
  const nama = (k) => `Bon_${(b.toko || 'tanpa-nama').replace(/[^\w-]+/g, '_').slice(0, 30)}_${b.tanggal || ''}${list.length > 1 ? `_${k + 1}` : ''}.jpg`;
  const m = modal(`<div class="row" style="align-items:center"><h3 style="flex:1;margin:0">${esc(b.toko || 'Tanpa nama')} · ${esc(b.tanggal || '')}</h3><button data-x="tutup" style="flex:none">✕ Tutup</button></div>
    ${full ? '' : '<p class="warn">Bon ini disimpan sebelum foto ukuran penuh tersedia — hanya ada thumbnail kecil.</p>'}
    <div class="fviewer">${list.map((src, k) => `<img src="${src}" alt="Foto bon ${k + 1}">
      <button data-x="dl" data-k="${k}" style="width:100%">⬇ Download${list.length > 1 ? ` foto ${k + 1}` : ''}</button>`).join('')}</div>`, true);
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]'); if (!x) return;
    if (x.dataset.x === 'tutup') return closeModal();
    const k = +x.dataset.k, blob = await (await fetch(list[k])).blob();
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nama(k);
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Foto bon diunduh');
  };
}
/** foto resep yang dulu di-upload lewat "Resep dari foto" */
async function resepFotoViewer(i) {
  const mn = st.S.menu[i], list = await DB.getKV('resepFoto:' + mn.id) || [];
  if (!list.length) return toast('Foto resep tidak ditemukan');
  const m = modal(`<div class="row" style="align-items:center"><h3 style="flex:1;margin:0">Resep ${esc(mn.nama)}</h3><button data-x="tutup" style="flex:none">✕ Tutup</button></div>
    <div class="fviewer">${list.map((src, k) => `<img src="${src}" alt="Foto resep ${k + 1}">
      <button data-x="dl" data-k="${k}" style="width:100%">⬇ Download${list.length > 1 ? ` foto ${k + 1}` : ''}</button>`).join('')}</div>`, true);
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]'); if (!x) return;
    if (x.dataset.x === 'tutup') return closeModal();
    const a = document.createElement('a'); a.href = list[+x.dataset.k];
    a.download = `Resep_${mn.nama.replace(/[^\w-]+/g, '_')}${list.length > 1 ? `_${+x.dataset.k + 1}` : ''}.jpg`;
    document.body.append(a); a.click(); a.remove(); toast('Foto resep diunduh');
  };
}
/** isi / ubah sumber dana bon yang sudah tersimpan (ikut ke stok masuk dari bon itu) */
function bonSumberModal(id) {
  const b = st.bons.find(x => x.id === id), list = st.S.sumberDana || [];
  const m = modal(`<h3>Sumber dana · ${esc(b.toko || 'Tanpa nama')} ${fmtRp(b.total)}</h3>
    <label class="f">Sumber dana<input id="bsd" value="${esc(b.sumberDana || st.S.sumberTerakhir || '')}" autocomplete="off"></label>
    ${list.length ? `<div class="chips sd">${list.map(d => `<button type="button" data-x="sd" data-v="${esc(d)}">${esc(d)}</button>`).join('')}</div>` : ''}
    <div class="row"><button data-x="batal">Batal</button><button class="btn-p" data-x="ok">Simpan</button></div>`);
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]'); if (!x) return;
    if (x.dataset.x === 'sd') { $('#bsd').value = x.dataset.v; return; }
    if (x.dataset.x === 'batal') return closeModal();
    const v = $('#bsd').value.trim(); if (!v) return toast('Isi sumber dana dulu');
    b.sumberDana = v; await DB.put('bons', b);
    for (const p of st.purchases.filter(p => p.bonId === id)) { p.sumberDana = v; await DB.put('purchases', p); }
    st.S.sumberDana = list; if (!list.some(d => d.toLowerCase() === v.toLowerCase())) list.push(v);
    st.S.sumberTerakhir = v; await saveS(); closeModal(); refresh(); toast('Sumber dana tersimpan');
  };
}

// --- review bon ---
async function openReview(data, provider, thumbs = bon.photos.map(p => p.thumb), urut = '', gagal = '') {
  rv = { ...await prepareReview(data, provider, thumbs, gagal), urut }; renderReview();
}
/** susun state review dari hasil baca (+ pencocokan AI); silent bila ada signal (jalan di belakang layar) */
/** AI kadang menaruh ukuran isi di satuan ("250gr") → satuan jadi pcs, ukuran pindah ke nama supaya isi kemasan terhitung.
 *  Satuan kosong + nama "…/KG" (barang timbangan) → satuan kg. */
function sizeUnit(it) {
  const per = !String(it.satuan || '').trim() && String(it.nama_di_bon || '').match(/\/\s*(kg|gr?|grm|ltr?|l)\b/i);
  if (per) return { ...it, satuan: per[1].toLowerCase() };
  if (!/^\s*\d/.test(it.satuan || '')) return it;
  const nama = C.packGrams(it.nama_di_bon) ? it.nama_di_bon : `${it.nama_di_bon} ${it.satuan.trim()}`;
  return { ...it, nama_di_bon: nama, satuan: 'pcs' };
}
async function prepareReview(data, provider, thumbs, gagal = '', signal = null, lama = null) {
  const r = { tanggal: data.tanggal || todayKey(), toko: data.toko || '', total_bon: data.total_bon || 0, provider, urut: '', gagal,
    kontak: data.kontak_supplier || '', no_po: data.no_po || '', no_sj: data.no_surat_jalan || '', pajak: data.pajak || 0,
    sumber: st.S.sumberTerakhir || '',
    thumbs,
    items: data.items.map(sizeUnit).map(it => ({ ...it, ...mapRow(it.nama_di_bon, it.satuan) })).map(it => lama ? pakaiLama(it, lama) : it) };
  if (!r.items.length) r.items.push(blankBonRow());
  else await smartMatch(r.items, 'nama_di_bon', signal);
  return r;
}

/** rekap ulang: baris yang dulu sudah dipasang ke bahan (termasuk hasil Gabung) tetap ke bahan itu; satuan & isi dihitung ulang dari bon */
function pakaiLama(it, lama) {
  const o = lama.map(o => ({ o, s: C.similarity(o.nama_di_bon, it.nama_di_bon) })).filter(x => x.s >= 0.8 && (x.o.map === '__abaikan' || bahanById(x.o.bahanId)))
    .sort((a, b) => b.s - a.s)[0]?.o;
  if (!o) return it;
  it.map = o.map === '__abaikan' ? '__abaikan' : o.bahanId; it.skor = 1; it.ingat = true;
  setFactor(it, it.satuan); return it;
}
/** rekap ulang bon tersimpan: baca ulang (foto + AI, atau hasil baca tersimpan) → review → stok masuk bon lama diganti */
async function rekapBon(id) {
  const b = st.bons.find(x => x.id === id), bisaAI = (b.fotos || []).length && aiLabel();
  const pilih = await new Promise(res => {
    modal(`<h3>↻ Rekap ulang bon ${esc(b.toko || '')} · ${esc(b.tanggal || '')}</h3>
      <p class="muted">Bon dihitung ulang: barang yang sudah dipasang ke bahan (termasuk yang sudah di-Gabung) tetap ke bahan itu, tapi qty, satuan &amp; isi kemasan dibaca langsung dari bon.
        Setelah dicek di layar review, stok masuk lama dari bon ini (${st.purchases.filter(p => p.bonId === id).length} baris) <b>diganti</b>.</p>
      ${bisaAI ? '<button class="btn-p" data-x="ai" style="width:100%">🤖 Baca ulang foto bon (AI)</button>' : ''}
      <button data-x="simpan" style="width:100%;margin-top:6px">Pakai hasil baca tersimpan</button>
      <button data-x="batal" style="width:100%;margin-top:6px">Batal</button>`);
    $('#modal .sheet').onclick = (e) => { const x = e.target.closest('[data-x]')?.dataset.x; if (x) { closeModal(); res(x); } };
  });
  if (pilih === 'batal') return;
  let data, provider = b.provider || 'manual';
  if (pilih === 'ai') {
    try {
      const res = await aiWithLoading('receipt', { images: b.fotos.map(f => f.slice(f.indexOf(',') + 1)) }, '🤖 Membaca ulang bon…');
      data = res.data; provider = res.provider;
    } catch (e) { return toast('Gagal membaca ulang: ' + e.message, 4000); }
  } else data = { items: b.items.map(it => ({ nama_di_bon: it.nama_di_bon, kode_barang: it.kode_barang || '', qty: it.qty, satuan: it.satuan, harga_satuan: it.harga_satuan,
    total: it.totalSebelumDiskon ?? it.total, ...(it.promo ? { promo: true, diskon: it.diskon } : {}) })) };
  const p = await prepareReview({ ...data, tanggal: data.tanggal || b.tanggal, toko: data.toko || b.toko, total_bon: data.total_bon || b.total,
    kontak_supplier: data.kontak_supplier || b.kontak, no_po: data.no_po || b.noPO, no_surat_jalan: data.no_surat_jalan || b.noSJ, pajak: data.pajak || b.pajak }, provider, b.thumbs || [], '', null, b.items);
  rv = { ...p, sumber: b.sumberDana || p.sumber, fotos: b.fotos || [], urut: '', rekap: id }; renderReview();
}

/**
 * Pencocokan pintar AI (Ollama, tanpa internet) untuk baris yang belum yakin:
 * 1) barang → bahan stok, 2) perkiraan isi kemasan kalau konversi satuan belum ketemu.
 */
/** "Bawang bombay" vs "Bawang putih": kata pokok sama tapi kata jenisnya beda → bahan lain */
const KATA_UMUM = new Set('pasta sheet lembar kering segar instan instant cair blok parut iris cacah bubuk asli premium'.split(' '));
function bedaJenis(a, b) {
  const wa = C.normName(a).split(' ').filter(w => w.length > 2 && !KATA_UMUM.has(w)), wb = C.normName(b).split(' ').filter(w => w.length > 2 && !KATA_UMUM.has(w));
  const ada = (w, L) => L.some(x => C.similarity(w, x) >= 0.6);
  const xa = wa.filter(w => !ada(w, wb)), xb = wb.filter(w => !ada(w, wa));
  return wa.length > xa.length && xa.length > 0 && xb.length > 0;
}
async function smartMatch(items, key, bgSignal = null) {
  if (!st.S.ai.ollamaUrl) return;
  const ctrl = new AbortController();
  if (bgSignal) bgSignal.addEventListener('abort', () => ctrl.abort());
  else {
    const m = modal(`<h3>🤖 Mencocokkan bahan…</h3><p class="muted">AI mencocokkan barang ke daftar stok & memperkirakan isi kemasan.</p>
      <button data-x="skip" style="width:100%">Lewati</button>`);
    m.querySelector('.sheet').onclick = (e) => { if (e.target.closest('[data-x]')) ctrl.abort(); };
  }
  try {
    const need = items.map((it, i) => ({ it, i })).filter(({ it }) => !it.ingat && it.qty > 0 && (it.map === '__baru' || it.skor < 0.8));
    const hasil = await AI.matchItems(st.S, need.map(({ it, i }) => ({ i, nama: it[key], qty: it.qty, satuan: it.satuan })), ctrl.signal) || [];
    for (const h of hasil) {
      const it = items[h.i], b = bahanById(h.bahan_id);
      // AI kecil kadang asal pilih ("Oregano" → Saus sambal): kalau nama yang ia sebut sendiri tidak mirip bahan itu, jadikan bahan baru
      const ragu = b && b.kategori !== 'kemasan' && h.nama_bahan && ((C.similarity(h.nama_bahan, b.nama) < 0.45 && C.similarity(it[key], b.nama) < 0.45) || bedaJenis(h.nama_bahan, b.nama));
      it.map = ragu ? '__baru' : h.bahan_id; it.skor = 1; it.ai = h.alasan;
      // nama bersih dari AI dipakai hanya kalau masih nyambung dengan nama di bon (AI kecil kadang menulis "__baru" / "Garam" untuk lada)
      if (it.map === '__baru' && h.nama_bahan && !h.nama_bahan.startsWith('__') && C.similarity(h.nama_bahan, it[key]) >= 0.25) it.namaBaru = h.nama_bahan;
      setFactor(it, it.satuan);
    }
    const isi = items.map((it, i) => ({ it, i, b: bahanById(it.map) })).filter(({ it, b }) => b && !(it.factor > 0));
    const est = await AI.estimateIsi(st.S, isi.map(({ it, i, b }) => ({ i, nama: it[key], gram: C.packGrams(it[key]), satuan: it.satuan, bahan: b.nama, satuanBahan: b.satuan })), ctrl.signal) || [];
    for (const h of est) {
      const it = items[h.i], g = C.packGrams(it[key]);
      const okG = g && h.gram_per_satuan_bahan > 0 && h.gram_per_satuan_bahan <= g / 2; // berat 1 lembar/pcs harus jauh di bawah berat kemasan
      const f = okG ? Math.round(g / h.gram_per_satuan_bahan) : h.isi_per_satuan_bon > 1 ? h.isi_per_satuan_bon : 0;
      if (f > 0) { it.factor = f; it.dariAI = true; it.aiIsi = okG ? `${fmtNum(g)} g ÷ ±${fmtNum(h.gram_per_satuan_bahan)} g = ${f}` : h.alasan; }
    }
  } catch (e) { if (!ctrl.signal.aborted) toast('Pencocokan AI dilewati: ' + e.message, 4000); }
  finally { if (!bgSignal) closeModal(); }
}
const blankBonRow = () => ({ nama_di_bon: '', kode_barang: '', qty: 1, satuan: 'pcs', harga_satuan: 0, total: 0, tidak_jelas: false, map: '__baru', skor: 0, kategori: 'bahan', factor: 1 });
/** total baris setelah diskon promo (item promo default diskon 100% = gratis) */
const netTotal = (it) => { const t = +it.total || (+it.qty || 0) * (+it.harga_satuan || 0); return it.promo ? Math.round(t * (1 - Math.min(100, Math.max(0, +it.diskon || 0)) / 100)) : t; };
function rowFlags(it) {
  const f = [];
  if (it.tidak_jelas) f.push('tidak jelas di foto — cek ulang');
  if (it.dariAI && it.map !== '__abaikan') f.push(`isi kemasan perkiraan AI (${it.aiIsi}) — cek`);
  if (it.map !== '__abaikan') {
    if (!(it.qty > 0)) f.push('qty kosong');
    const exp = it.qty * it.harga_satuan;
    if (!it.promo && it.harga_satuan && it.total && Math.abs(exp - it.total) > Math.max(1, it.total * 0.005)) f.push(`qty × harga = ${fmtRp(exp)} ≠ total ${fmtRp(it.total)}`);
    if (bahanById(it.map) && !(it.factor > 0)) f.push('isi konversi satuan');
  }
  return f;
}
function reviewSummary() {
  const sum = rv.items.reduce((a, it) => a + netTotal(it), 0);
  const masuk = rv.items.filter(it => it.map !== '__abaikan');
  const s1 = sum - rv.total_bon, s2 = sum + (+rv.pajak || 0) - rv.total_bon; // harga item bisa belum / sudah termasuk pajak
  const sel = rv.total_bon ? (Math.abs(s2) < Math.abs(s1) ? s2 : s1) : 0;
  return `<div class="kv"><span>Total item</span><b class="num">${fmtRp(sum)}</b></div>
    ${+rv.pajak ? `<div class="kv"><span>Pajak</span><b class="num">${fmtRp(rv.pajak)}</b></div>` : ''}
    <div class="kv"><span>Total bon</span><b class="num">${fmtRp(rv.total_bon)}</b></div>
    ${rv.total_bon && Math.abs(sel) >= 1 ? `<div class="warn">⚠ Selisih ${fmtRp(sel)} — cek baris yang terlewat / salah baca</div>` : ''}
    ${!+rv.pajak && rv.total_bon && Math.abs(sum - rv.total_bon) < 1 ? '<div class="muted">Ada PPN di bon? Isi kolom Pajak dan pastikan Total bon = nilai yang harus dibayar (setelah pajak).</div>' : ''}
    ${rv.items.some(it => it.promo) ? `<div class="muted">${rv.items.filter(it => it.promo).length} item promo — total item sudah dikurangi diskon</div>` : ''}
    <div class="muted">${masuk.length} baris masuk stok (${fmtRp(masuk.reduce((a, it) => a + netTotal(it), 0))})</div>`;
}
function renderReview() {
  const rows = rv.items.map((it, i) => {
    const fl = rowFlags(it), b = bahanById(it.map);
    const bu = it.map === '__baru' && baruUnit(it);
    const stokIn = b && it.factor > 0 ? `→ masuk ${fmtNum(it.qty * it.factor)} ${esc(b.satuan)}${it.dariNama ? ' (isi dari nama barang)' : ''}`
      : bu ? `→ bahan baru "${esc(namaBaru(it))}", masuk ${fmtNum(it.qty * bu.factor)} ${esc(bu.satuan)}` : '';
    return `<div class="rv-row ${fl.length ? 'bad' : ''} ${it.map === '__abaikan' ? 'skip' : ''}" id="rvr${i}">
      <div class="row"><input data-rv="${i}.nama_di_bon" value="${esc(it.nama_di_bon)}" placeholder="Nama di bon"><input data-rv="${i}.kode_barang" value="${esc(it.kode_barang || '')}" placeholder="Kode" style="flex:0 0 84px"><button class="btn-sm" data-x="del" data-i="${i}" style="flex:none">✕</button></div>
      <div class="g4"><label>Qty<input data-rv="${i}.qty" inputmode="decimal" value="${it.qty}"></label><label>Satuan<input data-rv="${i}.satuan" value="${esc(it.satuan)}"></label>
        <label>Harga satuan<input data-rv="${i}.harga_satuan" inputmode="numeric" value="${it.harga_satuan}"></label><label>Total<input data-rv="${i}.total" inputmode="numeric" value="${it.total}"></label></div>
      <div class="row promo"><label class="chk" style="flex:1"><input type="checkbox" data-rvpromo="${i}" ${it.promo ? 'checked' : ''}><span>Item promo</span></label>
        ${it.promo ? `<label class="dsk">Diskon<input data-rv="${i}.diskon" inputmode="decimal" value="${it.diskon ?? 100}">%</label><span class="muted" id="rvn${i}">= ${fmtRp(netTotal(it))}</span>` : ''}</div>
      ${mapSelect(`data-rvmap="${i}"`, it)}
      <div class="muted" style="font-size:.78rem">${it.ingat ? 'diingat dari bon sebelumnya' : it.ai ? `🤖 ${esc(it.ai)}` : it.map !== '__baru' && it.map !== '__abaikan' ? `cocok ${Math.round(it.skor * 100)}%` : ''} ${stokIn}</div>
      ${convHtml(`data-rv="${i}.factor"`, it, it.satuan)}${katSelect(`data-rvkat="${i}"`, it, i)}
      <div class="rv-flag" id="rvf${i}">${fl.map(esc).join(' · ')}</div></div>`;
  }).join('');
  const m = $('#modal'), keep = m.querySelector('.sheet')?.scrollTop || 0;
  modal(`<h3>Review bon${rv.urut ? ` ${rv.urut}` : ''} <span class="muted">· dibaca ${esc(AI.PROVIDER_LABEL[rv.provider] || 'manual')}</span></h3>
    ${rv.rekap ? '<p class="warn">↻ Rekap ulang: saat disimpan, stok masuk lama dari bon ini diganti dengan hasil di bawah.</p>' : ''}
    ${rv.gagal ? `<p class="warn">Foto ini gagal dibaca (${esc(rv.gagal)}). Isi manual, atau Batal untuk lanjut ke bon berikutnya.</p>` : ''}
    ${rv.thumbs.length ? `<div class="phs">${rv.thumbs.map(t => `<div class="ph"><img src="${t}" alt=""></div>`).join('')}</div>` : ''}
    <div class="grid2"><label class="f">Tanggal bon<input type="date" data-rvh="tanggal" value="${esc(rv.tanggal)}"></label><label class="f">Supplier / toko<input data-rvh="toko" value="${esc(rv.toko)}"></label></div>
    <label class="f">Sumber dana (wajib)<input data-rvh="sumber" value="${esc(rv.sumber)}" placeholder="mis. Kas bazar / Dana pribadi Angga" autocomplete="off"></label>
    ${(st.S.sumberDana || []).length ? `<div class="chips sd">${st.S.sumberDana.map(d => `<button type="button" data-x="sd" data-v="${esc(d)}" class="${d === rv.sumber ? 'on' : ''}">${esc(d)}</button>`).join('')}</div>` : ''}
    <label class="f">Kontak supplier<input data-rvh="kontak" value="${esc(rv.kontak)}" placeholder="telepon / alamat"></label>
    <div class="grid2"><label class="f">No PO<input data-rvh="no_po" value="${esc(rv.no_po)}"></label><label class="f">No surat jalan<input data-rvh="no_sj" value="${esc(rv.no_sj)}"></label></div>
    <div class="grid2"><label class="f">Total bon (Rp)<input data-rvh="total_bon" inputmode="numeric" value="${rv.total_bon}"></label><label class="f">Pajak (Rp)<input data-rvh="pajak" inputmode="numeric" value="${rv.pajak}"></label></div>
    ${rows}<button class="btn-sm" data-x="add" style="width:100%">+ Baris</button>
    <div class="rv-foot"><div id="rvsum">${reviewSummary()}</div>
      <div class="row" style="margin-top:8px"><button data-x="batal">Batal</button><button class="btn-g" data-x="simpan" style="flex:2">Simpan ke Stok</button></div></div>`, true);
  const sh = m.querySelector('.sheet'); sh.scrollTop = keep;
  sh.oninput = (e) => {
    const el = e.target;
    if (el.dataset.rvh) { rv[el.dataset.rvh] = ['total_bon', 'pajak'].includes(el.dataset.rvh) ? parseNum(el.value) : el.value; }
    else if (el.dataset.rv) {
      const [i, k] = el.dataset.rv.split('.'), it = rv.items[+i];
      it[k] = ['nama_di_bon', 'satuan', 'kode_barang', 'namaBaru'].includes(k) ? el.value : parseNum(el.value);
      if (k === 'factor') it.dariAI = false; // diisi/diubah sendiri → boleh diingat
      if (k === 'satuan') setFactor(it, it.satuan);
      if (it.promo && $(`#rvn${i}`)) $(`#rvn${i}`).textContent = `= ${fmtRp(netTotal(it))}`;
      const f = rowFlags(it); $(`#rvf${i}`).textContent = f.join(' · '); $(`#rvr${i}`).classList.toggle('bad', f.length > 0);
    } else return;
    $('#rvsum').innerHTML = reviewSummary();
  };
  sh.onchange = (e) => {
    const el = e.target;
    if (el.dataset.rvmap) { const it = rv.items[+el.dataset.rvmap]; it.map = el.value; it.ingat = false; it.skor = 1; it.ai = ''; it.dariAI = false; setFactor(it, it.satuan); renderReview(); }
    if (el.dataset.rvkat) rv.items[+el.dataset.rvkat].kategori = el.value;
    if (el.dataset.rvpromo) { const it = rv.items[+el.dataset.rvpromo]; it.promo = el.checked; if (it.promo && it.diskon == null) it.diskon = 100; renderReview(); }
    if (el.dataset.rv?.endsWith('.satuan')) renderReview();
  };
  sh.onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'batal') { if (await confirmBox('Buang hasil baca bon ini?', 'Buang')) { rv = null; nextQueued(); } else renderReview(); return; }
    if (x === 'del') { rv.items.splice(+e.target.closest('[data-x]').dataset.i, 1); return renderReview(); }
    if (x === 'add') { rv.items.push(blankBonRow()); return renderReview(); }
    if (x === 'simpan') return saveReview();
    if (x === 'sd') { rv.sumber = e.target.closest('[data-x]').dataset.v; return renderReview(); }
  };
}
async function saveReview() {
  const bad = rv.items.findIndex(it => it.map !== '__abaikan' && (!(it.qty > 0) || (bahanById(it.map) && !(it.factor > 0)) || (it.map === '__baru' && !it.nama_di_bon.trim())));
  if (bad >= 0) { $(`#rvr${bad}`)?.scrollIntoView({ block: 'center' }); return toast(`Baris ${bad + 1}: lengkapi qty / nama / konversi satuan`, 3500); }
  const sumber = rv.sumber.trim();
  if (!sumber) { $('[data-rvh="sumber"]')?.focus(); return toast('Isi sumber dana dulu', 3000); }
  // bon yang sama sudah pernah disimpan? (toko + tanggal + total sama, atau no PO / surat jalan sama)
  const tot = rv.total_bon || rv.items.reduce((a, it) => a + netTotal(it), 0), nt = C.normName(rv.toko);
  const dobel = st.bons.find(b => b.id !== rv.rekap && ((rv.no_po.trim() && b.noPO === rv.no_po.trim()) || (rv.no_sj.trim() && b.noSJ === rv.no_sj.trim())
    || (nt && C.normName(b.toko) === nt && b.tanggal === rv.tanggal && Math.abs((+b.total || 0) - tot) < 1)));
  if (dobel && !await confirmBox(`⚠ Sepertinya bon ini <b>sudah pernah disimpan</b>: ${esc(dobel.toko || '')} · ${esc(dobel.tanggal || '')} · ${fmtRp(dobel.total)}.
    <br><br>Kalau disimpan lagi, stok terhitung dobel. Hapus bon lama dulu di Riwayat bon kalau mau ganti.`, 'Tetap simpan')) return renderReview();
  const lama = rv.rekap && st.bons.find(b => b.id === rv.rekap);
  const S = st.S, now = lama ? lama.ts : Date.now(), bonId = lama ? lama.id : C.newId('BON'), rows = []; // rekap: id & waktu bon lama dipertahankan
  if (lama) { // ganti stok masuk lama dari bon ini
    for (const p of st.purchases.filter(p => p.bonId === bonId)) await DB.del('purchases', p.id);
    st.purchases = st.purchases.filter(p => p.bonId !== bonId); st.bons = st.bons.filter(b => b.id !== bonId);
  }
  rv.items.forEach((it, k) => {
    const key = C.normName(it.nama_di_bon);
    if (it.map === '__abaikan') { if (key) S.bonMap[key] = '__abaikan'; return; }
    let b = bahanById(it.map), factor = it.factor;
    if (it.map === '__baru') { // nama bersih dari AI; baris dengan nama sama (mis. 3× bawang bombay) masuk ke satu bahan
      const nm = namaBaru(it), bu = baruUnit(it);
      b = S.bahan.find(x => C.normName(x.nama) === C.normName(nm)) || newBahan(nm, bu.satuan, 0, it.kategori);
      factor = C.normUnit(b.satuan) === bu.satuan ? bu.factor : (C.unitFactor(S, it.satuan, b) || 1);
      if (!(+b.harga > 0) && it.qty * factor) b.harga = netTotal(it) / (it.qty * factor);
    }
    else if (!it.dariNama && !it.dariAI) rememberUnit(it.satuan, b, factor); // isi dari nama / perkiraan AI tidak diingat (kemasan lain bisa beda)
    if (key) S.bonMap[key] = b.id;
    it.bahanId = b.id;
    const qty = it.qty * factor, total = netTotal(it); // promo: modal = harga setelah diskon
    rows.push({ id: C.newId('P'), ts: now + k, tanggal: rv.tanggal || todayKey(), toko: rv.toko, namaDiBon: it.nama_di_bon,
      bahanId: b.id, qty, satuan: b.satuan, hargaSatuan: qty ? total / qty : 0, total, bonId, sumberDana: sumber, ...(it.promo ? { promo: true, diskon: +it.diskon || 0 } : {}) });
  });
  for (const p of rows) { await DB.put('purchases', p); st.purchases.push(p); }
  const rec = { id: bonId, ts: now, tanggal: rv.tanggal, toko: rv.toko, total: rv.total_bon || rv.items.reduce((a, it) => a + netTotal(it), 0),
    kontak: rv.kontak.trim(), noPO: rv.no_po.trim(), noSJ: rv.no_sj.trim(), pajak: +rv.pajak || 0, sumberDana: sumber,
    nMasuk: rows.length, provider: rv.provider, thumbs: rv.thumbs, fotos: rv.fotos || [],
    items: rv.items.map(it => ({ nama_di_bon: it.nama_di_bon, kode_barang: it.kode_barang || '', qty: it.qty, satuan: it.satuan, harga_satuan: it.harga_satuan, total: netTotal(it), map: it.map, factor: it.factor, bahanId: it.bahanId || '',
      ...(it.promo ? { promo: true, diskon: +it.diskon || 0, totalSebelumDiskon: +it.total || it.qty * it.harga_satuan } : {}) })) };
  await DB.put('bons', rec); st.bons.push(rec);
  S.sumberDana = S.sumberDana || [];
  if (!S.sumberDana.some(d => d.toLowerCase() === sumber.toLowerCase())) S.sumberDana.push(sumber); // diingat jadi pilihan berikutnya
  S.sumberTerakhir = sumber;
  await saveS(); rv = null; closeModal(); refresh();
  toast(lama ? `Bon direkap ulang: ${rows.length} baris stok masuk` : `Stok bertambah dari ${rows.length} baris bon`, 3000);
  if (lama) return renderBelanja();
  if (!nextQueued()) { bon.photos = []; renderBelanja(); }
}

// --- resep dari foto / teks ---
function recipeInput(i) {
  if (i !== undefined && rs.i !== i) { rs.i = i; rs.photos = []; rs.text = ''; rs.porsi = 1; rs.catatan = ''; }
  const menu = st.S.menu[rs.i];
  const m = modal(`<h3>Resep ${esc(menu.nama)} dari foto / teks</h3>
    <label class="f">Resep ini untuk berapa porsi?<input id="rcPorsi" inputmode="numeric" value="${rs.porsi}"></label>
    <label class="f">Tulis resep (satu bahan per baris)<textarea id="rcText" rows="7" placeholder="Daging giling 700 g&#10;Lasagna sheet 50 lembar&#10;Mozzarella 300 g">${esc(rs.text)}</textarea></label>
    <div class="grid2"><label class="btn lbtn">📷 Foto resep<input type="file" accept="image/*" capture="environment" id="rcCam" hidden></label>
      <label class="btn lbtn">🖼 Galeri<input type="file" accept="image/*" multiple id="rcGal" hidden></label></div>
    <div class="phs" id="rcPh">${rs.photos.map(p => `<div class="ph"><img src="${p.thumb}" alt=""></div>`).join('')}</div>
    <label class="f">Catatan untuk AI (opsional)<textarea id="rcNote" rows="2" placeholder="mis. 1 kg bahan jadi 8 porsi — hitung per porsinya">${esc(rs.catatan || '')}</textarea></label>
    <div class="grid2" style="margin-top:10px"><button class="btn-p" data-x="ai">Baca dengan AI</button><button data-x="local">Baca teks (tanpa AI)</button></div>
    <button data-x="batal" style="width:100%;margin-top:8px">Batal</button>`);
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    rs.text = $('#rcText').value; rs.catatan = $('#rcNote').value.trim(); rs.porsi = Math.max(1, parseNum($('#rcPorsi').value) || 1);
    if (x === 'batal') { rs.photos = []; return closeModal(); }
    if (x === 'local') {
      if (!rs.text.trim()) return toast('Tulis resepnya dulu');
      return openRecipeReview(C.parseRecipeText(rs.text), 'manual');
    }
    if (!rs.text.trim() && !rs.photos.length) return toast('Foto atau tulis resepnya dulu');
    try {
      const text = rs.text + (rs.catatan ? `\n\nCATATAN PENGGUNA (instruksi, bukan bahan): ${rs.catatan}` : '');
      const res = await aiWithLoading('recipe', { images: rs.photos.map(p => p.b64), text }, 'Membaca resep');
      openRecipeReview(res.data, res.provider);
    } catch (err) { toast('Gagal baca resep: ' + err.message, 7000); recipeInput(); }
  };
}
async function openRecipeReview(data, provider) {
  const hit = C.porsiDariAturan(data.items, data.aturan_porsi);
  rs.rv = { porsi: hit?.porsi > 0 ? hit.porsi : data.porsi > 0 ? data.porsi : rs.porsi, hitungan: hit?.teks || '', provider, ganti: true,
    items: data.items.map(it => { const r = { ...it, ...mapRow(it.nama, it.satuan) }; if (!(it.qty > 0)) r.map = '__abaikan'; return r; }) };
  await smartMatch(rs.rv.items, 'nama');
  renderRecipeReview();
}
function renderRecipeReview() {
  const R = rs.rv, menu = st.S.menu[rs.i];
  const rows = R.items.map((it, i) => {
    const b = bahanById(it.map), per = b && it.factor > 0 ? `= ${fmtNum(it.qty * it.factor / R.porsi, 3)} ${esc(b.satuan)}/porsi`
      : it.map === '__baru' ? `= ${fmtNum(it.qty / R.porsi, 3)} ${esc(C.normUnit(it.satuan) || 'pcs')}/porsi` : '';
    const warn = it.map !== '__abaikan' && (!(it.qty > 0) || (b && !(it.factor > 0)));
    return `<div class="rv-row ${warn || it.tidak_jelas ? 'bad' : ''} ${it.map === '__abaikan' ? 'skip' : ''}">
      <div class="row"><input data-rr="${i}.nama" value="${esc(it.nama)}"><button class="btn-sm" data-x="del" data-i="${i}" style="flex:none">✕</button></div>
      <div class="g4" style="grid-template-columns:1fr 1fr"><label>Qty (total resep)<input data-rr="${i}.qty" inputmode="decimal" value="${it.qty}"></label><label>Satuan<input data-rr="${i}.satuan" value="${esc(it.satuan)}"></label></div>
      ${mapSelect(`data-rrmap="${i}"`, it)}${convHtml(`data-rr="${i}.factor"`, it, it.satuan)}${katSelect(`data-rrkat="${i}"`, it)}
      <div class="muted" style="font-size:.8rem">${it.ai ? `🤖 ${esc(it.ai)} · ` : ''}${per}${it.dariAI ? ` · ⚠ isi perkiraan AI (${esc(it.aiIsi)}) — cek` : ''}${it.tidak_jelas ? ' · ⚠ tidak jelas' : ''}</div></div>`;
  }).join('');
  const m = $('#modal'), keep = m.querySelector('.sheet')?.scrollTop || 0;
  modal(`<h3>Review resep ${esc(menu.nama)} <span class="muted">· ${esc(AI.PROVIDER_LABEL[R.provider] || 'teks')}</span></h3>
    <label class="f">Resep ini untuk berapa porsi?<input data-rrh="porsi" inputmode="numeric" value="${R.porsi}"></label>
    ${R.hitungan ? `<p class="muted" style="margin:-4px 0 8px;font-size:.85rem">🧮 Dari catatan: ${esc(R.hitungan)} — cek dulu, angka porsi bisa diubah.</p>` : ''}
    ${rows}<button class="btn-sm" data-x="add" style="width:100%">+ Bahan</button>
    <label class="chk"><input type="checkbox" id="rrGanti" ${R.ganti ? 'checked' : ''}><span>Ganti bahan resep lama (kemasan tetap). Kalau tidak dicentang: hanya tambah / perbarui bahan yang sama</span></label>
    <p class="muted">Bahan "Abaikan" tidak dilacak stok (masukkan biayanya ke bumbu flat).</p>
    <div class="rv-foot"><div class="row"><button data-x="batal">Batal</button><button class="btn-g" data-x="simpan" style="flex:2">Simpan resep</button></div></div>`, true);
  const sh = m.querySelector('.sheet'); sh.scrollTop = keep;
  sh.onchange = (e) => {
    const el = e.target;
    if (el.id === 'rrGanti') { R.ganti = el.checked; return; }
    if (el.dataset.rrh) R.porsi = Math.max(1, parseNum(el.value) || 1);
    else if (el.dataset.rrmap) { const it = R.items[+el.dataset.rrmap]; it.map = el.value; it.ai = ''; it.dariAI = false; setFactor(it, it.satuan); }
    else if (el.dataset.rrkat) { R.items[+el.dataset.rrkat].kategori = el.value; return; }
    else if (el.dataset.rr) { const [i, k] = el.dataset.rr.split('.'), it = R.items[+i]; it[k] = ['nama', 'satuan'].includes(k) ? el.value : parseNum(el.value); if (k === 'factor') it.dariAI = false; if (k === 'satuan') setFactor(it, it.satuan); }
    else return;
    renderRecipeReview();
  };
  sh.onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'batal') return recipeInput();
    if (x === 'del') { R.items.splice(+e.target.closest('[data-x]').dataset.i, 1); return renderRecipeReview(); }
    if (x === 'add') { R.items.push({ nama: '', qty: 0, satuan: 'g', tidak_jelas: false, map: '__baru', skor: 0, kategori: 'bahan', factor: 1 }); return renderRecipeReview(); }
    if (x === 'simpan') return saveRecipe();
  };
}
async function saveRecipe() {
  const R = rs.rv, menu = st.S.menu[rs.i];
  const bad = R.items.findIndex(it => it.map !== '__abaikan' && (!(it.qty > 0) || (bahanById(it.map) && !(it.factor > 0)) || !it.nama.trim()));
  if (bad >= 0) return toast(`Bahan ${bad + 1}: lengkapi qty / nama / konversi satuan`, 3500);
  // ganti: bahan lama diganti, kemasan (tray, sfork, …) tetap kecuali ada di resep baru
  const resep = menu.resep.filter(r => !R.ganti || bahanById(r.bahanId)?.kategori === 'kemasan').map(r => ({ ...r })), baru = [], added = new Set();
  for (const it of R.items) {
    if (it.map === '__abaikan') continue;
    let b = bahanById(it.map), factor = it.factor;
    if (it.map === '__baru') { b = newBahan(it.nama, it.satuan, 0, it.kategori); factor = 1; baru.push(b.nama); }
    else if (!it.dariNama && !it.dariAI) rememberUnit(it.satuan, b, factor); // isi dari nama / perkiraan AI tidak diingat (kemasan lain bisa beda)
    st.S.bonMap[C.normName(it.nama)] = b.id;
    const qty = Math.round(it.qty * factor / R.porsi * 10000) / 10000;
    const ex = resep.find(r => r.bahanId === b.id);
    if (ex) ex.qty = added.has(b.id) ? ex.qty + qty : qty; else resep.push({ bahanId: b.id, qty });
    added.add(b.id);
  }
  menu.resep = resep;
  if (rs.photos.length) { // foto resep disimpan terpisah dari settings (besar) supaya bisa dilihat lagi
    await DB.setKV('resepFoto:' + menu.id, rs.photos.map(p => p.dataURL)); menu.resepFotoN = rs.photos.length;
  }
  await saveS(); closeModal(); rs.photos = []; rs.rv = null; rs.text = '';
  refresh();
  toast(`Resep ${menu.nama} disimpan (${resep.length} bahan)${baru.length ? ` · isi stok awal & harga untuk: ${baru.join(', ')}` : ''}`, baru.length ? 7000 : 3000);
}

async function testOllama() {
  const out = $('#ollamaRes'); out.textContent = 'Menghubungi…';
  try {
    const models = await AI.ollamaTags(st.S.ai), want = st.S.ai.ollamaModel;
    const ada = models.some(n => n === want || n === want + ':latest');
    out.innerHTML = ada ? `✓ Terhubung · model <b>${esc(want)}</b> tersedia` :
      `<span class="red">⚠ Terhubung, tapi model ${esc(want)} belum ada. Jalankan di PC: <b>ollama pull ${esc(want)}</b></span>`;
  } catch (e) { out.innerHTML = `<span class="red">✗ ${esc(e.name === 'TimeoutError' ? 'Waktu habis' : e.message)}</span> — cek Tailscale aktif di HP, URL, dan OLLAMA_ORIGINS. Kalau Chrome menanyakan izin <b>perangkat di jaringan lokal</b>, pilih <b>Izinkan</b> (atau Setelan situs → Akses jaringan lokal).`; }
}
async function testWorker() {
  const out = $('#workerRes'); out.textContent = 'Menghubungi…';
  try { const r = await AI.workerCheck(st.S.ai); out.innerHTML = `✓ Worker OK · model ${esc(r.model)}`; }
  catch (e) { out.innerHTML = `<span class="red">✗ ${esc(e.message)}</span>`; }
}

// ---------- PENGATURAN ----------
/** baris resep: (qty per porsi kalau mode batch) + harga komponen per porsi = qty × harga rata-rata stok */
function hppKomp(r, N) {
  const b = bahanById(r.bahanId), avg = stock[r.bahanId]?.avg || 0, sat = esc(b?.satuan || '');
  return `${N ? `= ${fmtNum(r.qty, 3)} ${sat} per porsi · ` : ''}HPP <b>${fmtRp(r.qty * avg)}</b>/porsi <span style="opacity:.75">(@ ${fmtPrice(avg)}/${sat}${N ? ` · ${fmtRp(r.qty * N * avg)}/batch` : ''})</span>`;
}
/** perbarui harga komponen + total HPP menu tanpa render ulang (input tetap fokus) */
function hppRefresh(i) {
  const m = st.S.menu[i], N = m.resepMode === 'batch' ? +m.batchPorsi || 1 : 0;
  m.resep.forEach((r, j) => { const h = $(`#rp-${i}-${j}`); if (h) h.innerHTML = hppKomp(r, N); });
  const t = $(`#hpp-${i}`); if (t) t.textContent = fmtRp(C.hppPorsi(m, stock));
}
function inp(path, val, type = 'text', label = '', extra = '') {
  return `<label class="f">${label}<input data-k="${path}" data-t="${type === 'number' ? 'num' : 'text'}" ${type === 'number' ? 'inputmode="decimal"' : ''}
    type="${type === 'number' ? 'text' : type}" value="${esc(val)}" ${extra}></label>`;
}
const chk = (path, val, label) => `<label class="chk"><input type="checkbox" data-k="${path}" data-t="bool" ${val ? 'checked' : ''}><span>${label}</span></label>`;
const sel = (path, val, opts, label, t = 'text') => `<label class="f">${label}<select data-k="${path}" data-t="${t}">${
  Object.entries(opts).map(([k, v]) => `<option value="${k}" ${String(val) === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;
function renderAtur() {
  savePage();
  const S = st.S, B = S.booth, P = S.printer;
  const r = C.report(S, st.txs, 'all');
  const bahanOpts = (sel) => S.bahan.map(b => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${esc(b.nama)} (${esc(b.satuan)})</option>`).join('');
  const menus = S.menu.map((m, i) => `<details class="card"><summary>${esc(m.nama)} · ${fmtRp(m.harga)} · HPP ${fmtRp(C.hppPorsi(m, stock))}</summary>
      ${inp(`menu.${i}.nama`, m.nama, 'text', 'Nama')}
      <div class="grid2">${inp(`menu.${i}.harga`, m.harga, 'number', 'Harga jual')}${inp(`menu.${i}.target`, m.target, 'number', 'Target porsi (total)')}</div>
      ${inp(`menu.${i}.targetHari`, m.targetHari, 'number', 'Target porsi per hari (banner)')}
      ${inp(`menu.${i}.bumbu`, m.bumbu, 'number', 'Bumbu flat per porsi (Rp)')}
      <div class="row" style="margin:6px 0"><img src="${esc(menuImg(m))}" alt="" style="width:96px;height:72px;object-fit:cover;border-radius:10px;flex:none">
        <label class="btn btn-sm lbtn">📷 Foto menu<input type="file" accept="image/*" data-foto="${i}" hidden></label>
        ${m.foto ? `<button class="btn-sm" data-act="delfoto" data-i="${i}">Hapus foto</button>` : ''}</div>
      <h3>Resep</h3>
      <div class="grid2">${sel(`menu.${i}.resepMode`, m.resepMode || 'porsi', { porsi: 'Per porsi', batch: 'Per batch (sesuai buku resep)' }, 'Isi resep')}
        ${m.resepMode === 'batch' ? inp(`menu.${i}.batchPorsi`, m.batchPorsi, 'number', '1 batch = … porsi') : ''}</div>
      ${m.resep.map((r, j) => { const N = m.resepMode === 'batch' ? +m.batchPorsi || 1 : 0, sat = esc(S.bahan.find(b => b.id === r.bahanId)?.satuan || '');
        return `<div class="resep-row"><select data-k="menu.${i}.resep.${j}.bahanId" data-t="text">${bahanOpts(r.bahanId)}<option value="__baru">➕ Bahan baru…</option></select>
        <input data-k="menu.${i}.resep.${j}.${N ? 'qtyBatch' : 'qty'}" data-t="num" inputmode="decimal" value="${N ? Math.round(r.qty * N * 1e4) / 1e4 : r.qty}">
        <button class="btn-sm" data-act="delresep" data-i="${i}" data-j="${j}">✕</button></div>
        <div class="muted" id="rp-${i}-${j}" style="font-size:.78rem;margin:-4px 0 6px">${hppKomp(r, N)}</div>`; }).join('')}
      <div class="kv"><span>HPP per porsi${m.bumbu ? ` (termasuk bumbu flat ${fmtRp(m.bumbu)})` : ''}</span><b class="num" id="hpp-${i}">${fmtRp(C.hppPorsi(m, stock))}</b></div>
      <div class="grid2"><button class="btn-sm" data-act="addresep" data-i="${i}">+ Bahan resep</button>
        <button class="btn-sm" data-act="resepai" data-i="${i}">📷 Resep dari foto / teks</button></div>
      ${m.resepFotoN ? `<button class="btn-sm" data-act="lihatresep" data-i="${i}" style="width:100%;margin-top:6px">🖼 Lihat foto resep (${m.resepFotoN})</button>` : ''}
      ${S.menu.length > 1 ? `<button class="btn-sm" data-act="delmenu" data-i="${i}" style="margin-top:8px">Hapus menu</button>` : ''}
    </details>`).join('');
  const bahan = S.bahan.map((b, i) => `<details class="card"><summary>${esc(b.nama)} · ${fmtNum(b.stokAwal)} ${esc(b.satuan)} · ${fmtRp(b.harga)}</summary>
      <div class="bahan-ed"><div class="full">${inp(`bahan.${i}.nama`, b.nama, 'text', 'Nama')}</div>
        ${inp(`bahan.${i}.satuan`, b.satuan, 'text', 'Satuan')}
        <label class="f">Kategori<select data-k="bahan.${i}.kategori" data-t="text">
          <option value="bahan" ${b.kategori !== 'kemasan' ? 'selected' : ''}>bahan</option><option value="kemasan" ${b.kategori === 'kemasan' ? 'selected' : ''}>kemasan</option></select></label>
        ${inp(`bahan.${i}.stokAwal`, b.stokAwal, 'number', 'Stok awal')}${inp(`bahan.${i}.harga`, b.harga, 'number', 'Harga per satuan')}</div>
      <button class="btn-sm" data-act="delbahan" data-i="${i}">Hapus bahan</button></details>`).join('');
  const sec = {
    profil: { ic: '🏪', t: 'Profil & Acara', d: S.profil.nama || '-', h: `<div class="card">
      ${inp('profil.nama', S.profil.nama, 'text', 'Nama usaha')}${inp('profil.info', S.profil.info, 'text', 'Info stand / IG')}${inp('profil.footer', S.profil.footer, 'text', 'Footer struk')}</div>
      <h2>Acara</h2><div class="card"><div class="grid2">${inp('tanggalMulai', S.tanggalMulai, 'date', 'Tanggal hari 1')}${inp('jumlahHari', S.jumlahHari, 'number', 'Jumlah hari')}</div>
      ${(S.kasKecil || []).length ? `<div class="kv"><span>Kas operasional awal</span><b class="num">${fmtRp(C.kasKecilTotal(S))}</b></div><p class="muted">= total kas kecil, atur di 💰 Keuangan.</p>`
        : `${inp('kasOperasional', S.kasOperasional, 'number', 'Kas operasional awal (Rp)')}<p class="muted">Atau isi kas kecil per transfer (dengan sumber & bukti) di 💰 Keuangan.</p>`}</div>` },
    menu: { ic: '🍝', t: 'Menu & Resep', d: `${S.menu.length} menu`, h: `<p class="muted">3 menu teratas tampil besar di Kasir, sisanya jadi daftar kecil di bawahnya.</p>${menus}
      <button data-act="addmenu" style="width:100%">+ Menu baru</button>` },
    belanja: { ic: '🧾', t: 'Belanja (bon)', d: `${st.bons.length} bon`, h: '' },
    keuangan: { ic: '💰', t: 'Keuangan', d: (S.kasKecil || []).length ? `kas kecil ${fmtRp(C.kasKecilTotal(S))}` : 'kas kecil', h: `<div class="card"><h3>Kas kecil</h3>
      <div class="kv"><span>Total kas kecil</span><b class="num" style="font-size:1.3rem">${fmtRp(C.kasKecilTotal(S))}</b></div>
      ${(S.kasKecil || []).map((k, i) => `<div class="kv"><span>${esc(k.tanggal)} · <b>${esc(k.sumber)}</b>${k.ket ? `<br><span class="muted">${esc(k.ket)}</span>` : ''}</span>
        <span class="num">${k.bukti ? `<button class="btn-sm" data-act="lihatbukti" data-v="kas:${i}">📎</button> ` : '<span class="muted" style="font-size:.75rem">tanpa bukti</span> '}${fmtRp(k.rp)} <button class="btn-sm" data-act="delkas" data-i="${i}">✕</button></span></div>`).join('')
        || '<p class="muted">Belum ada. Kas operasional awal masih pakai angka di Profil & Acara.</p>'}
      <button class="btn-p" data-act="addkas" style="width:100%;margin-top:8px">+ Tambah kas kecil</button>
      <p class="muted">Total kas kecil jadi kas operasional awal di neraca, dan tercatat sebagai hutang ke sumber uangnya (centang "Bukan hutang" di tab Target kalau uang sendiri).</p></div>` },
    bahan: { ic: '🥫', t: 'Bahan', d: `${S.bahan.length} bahan`, h: `${bahan}<button data-act="addbahan" style="width:100%">+ Bahan baru</button>` },
    biaya: { ic: '💸', t: 'Biaya & Booth', d: `booth ${fmtShort(r.booth)}`, h: `<div class="card"><div class="grid2">${inp('ops.gas', S.ops.gas, 'number', 'Gas & listrik (Rp)')}${inp('ops.tenaga', S.ops.tenaga, 'number', 'Tenaga (Rp)')}</div>
      <h3>Sewa booth</h3>
      ${sel('booth.model', B.model, { flat: 'Flat total', perHari: 'Flat per hari × jumlah hari', persen: 'Bagi hasil % omzet', flatPersen: 'Flat + % omzet' }, 'Model')}
      <div class="grid2">${B.model !== 'persen' ? inp('booth.flat', B.flat, 'number', B.model === 'perHari' ? 'Sewa per hari (Rp)' : 'Sewa flat (Rp)') : ''}
        ${['persen', 'flatPersen'].includes(B.model) ? inp('booth.persen', B.persen, 'number', 'Bagi hasil (%)') : ''}</div>
      ${['persen', 'flatPersen'].includes(B.model) ? sel('booth.dasar', B.dasar, { semua: 'Semua metode', qris: 'Hanya QRIS', tunai: 'Hanya tunai' }, 'Dasar persen') : ''}
      <label class="f">Sumber dana sewa booth & biaya lain<input data-k="booth.sumberDana" data-t="text" value="${esc(B.sumberDana || '')}" placeholder="mis. CC Ibu Risna" autocomplete="off"></label>
      ${(S.sumberDana || []).length ? `<div class="chips sd">${S.sumberDana.map(d => `<button type="button" data-act="boothsd" data-v="${esc(d)}" class="${d === B.sumberDana ? 'on' : ''}">${esc(d)}</button>`).join('')}</div>` : ''}
      <div class="f">Bukti bayar sewa booth</div>
      <div class="phs">${(B.bukti || []).map((_, j) => `<div class="ph"><img src="${B.bukti[j]}" alt="" data-act="lihatbukti" data-v="booth:${j}"><button data-act="delbukti" data-j="${j}">✕</button></div>`).join('')}</div>
      <label class="btn" style="display:flex;align-items:center;justify-content:center;margin-bottom:8px">📎 Upload bukti bayar<input type="file" accept="image/*" id="boothBukti" multiple hidden></label>
      ${chk('booth.dibayarDiMuka', B.dibayarDiMuka, 'Sewa flat & biaya lain sudah dibayar di muka')}
      ${inp('booth.deposit', B.deposit, 'number', 'Deposit booth (Rp) — bukan biaya')}
      ${chk('booth.depositKembali', B.depositKembali, 'Deposit sudah dikembalikan')}
      <h3>Biaya lain penyelenggara</h3>
      ${(B.lain || []).map((x, j) => `<div class="resep-row"><input data-k="booth.lain.${j}.nama" data-t="text" value="${esc(x.nama)}" placeholder="Nama">
        <input data-k="booth.lain.${j}.rp" data-t="num" inputmode="numeric" value="${x.rp}" placeholder="Rp"><button class="btn-sm" data-act="dellain" data-j="${j}">✕</button></div>`).join('')}
      <button class="btn-sm" data-act="addlain">+ Biaya lain</button>
      <p class="muted">Biaya booth saat ini: <b>${fmtRp(r.booth)}</b> (flat ${fmtRp(r.boothDetail.flat)} + bagi hasil ${fmtRp(r.boothDetail.bagiHasil)} + lain ${fmtRp(r.boothDetail.lain)})</p></div>` },
    target: { ic: '🎯', t: 'Target Sales', d: `${fmtShort(S.targetHarian)}/hari`, h: `<div class="card">
      <div class="grid2">${inp('jamBuka', S.jamBuka, 'time', 'Jam buka')}${inp('jamTutup', S.jamTutup, 'time', 'Jam tutup')}</div>
      ${inp('targetHarian', S.targetHarian, 'number', 'Target utama per hari (Rp)')}
      ${inp('impasOverride', S.impasOverride || '', 'number', `Target impas per hari (kosong = otomatis ${fmtRp(C.impasAuto(S, st.purchases))})`)}
      ${chk('tampilTarget', S.tampilTarget, 'Tampilkan banner target di Kasir')}
      <p class="muted">Target porsi per hari diatur di tiap menu. Impas = (modal belanja + gas + tenaga + sewa flat + biaya lain) ÷ jumlah hari ÷ (1 − % bagi hasil).</p></div>` },
    printer: { ic: '🖨️', t: 'Setting Printer', d: PR.bleName() || (P.jalur === 'rawbt' ? 'RawBT' : 'belum dipilih'), h: `<div class="card">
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
        pair printer di Bluetooth Android, pilih printer di RawBT, lalu pilih jalur RawBT di sini.</p></div>` },
    ai: { ic: '🤖', t: 'Setting AI Seraya', d: S.ai.ollamaUrl || S.ai.workerUrl ? (S.ai.provider === 'worker' ? 'Claude' : 'Ollama') : 'belum diisi', h: `<div class="card">
      ${sel('ai.provider', S.ai.provider, { ollama: 'Ollama di PC (utama)', worker: 'Claude via Worker (utama)' }, 'Provider utama')}
      ${chk('ai.autoFallback', S.ai.autoFallback, 'Fallback otomatis ke provider lain kalau gagal')}
      <h3>Ollama di PC (lewat Tailscale)</h3>
      ${inp('ai.ollamaUrl', S.ai.ollamaUrl, 'url', 'Base URL (mis. https://nama-pc.tailXXXX.ts.net)', 'placeholder="https://…" autocomplete="off"')}
      <div class="grid2">${inp('ai.ollamaModel', S.ai.ollamaModel, 'text', 'Model')}${inp('ai.timeout', S.ai.timeout, 'number', 'Timeout (detik)')}</div>
      <button data-act="tesollama" style="width:100%">Tes koneksi Ollama</button><p class="muted" id="ollamaRes"></p>
      <h3>Claude via Cloudflare Worker</h3>
      ${inp('ai.workerUrl', S.ai.workerUrl, 'url', 'URL Worker', 'placeholder="https://….workers.dev" autocomplete="off"')}
      ${inp('ai.pin', S.ai.pin, 'password', 'PIN Worker', 'autocomplete="off"')}
      <button data-act="tesworker" style="width:100%">Tes Worker</button><p class="muted" id="workerRes"></p>
      <p class="muted">URL & PIN hanya tersimpan di HP ini; PIN tidak ikut file Export JSON.</p></div>` },
    qris: { ic: '📱', t: 'QRIS Statis', d: S.qris ? 'terpasang' : 'belum ada', h: `<div class="card">${S.qris ? `<img src="${S.qris}" style="max-width:220px;display:block;margin:0 auto 8px">` : '<p class="muted">Belum ada gambar.</p>'}
      <label class="btn" style="display:flex;align-items:center;justify-content:center">Upload gambar QRIS<input type="file" accept="image/*" id="qrisFile" hidden></label>
      ${S.qris ? '<button class="btn-sm" data-act="delqris" style="margin-top:8px">Hapus gambar</button>' : ''}</div>` },
    admin: { ic: '🛠️', t: 'Admin', d: simRows().length ? 'stok simulasi aktif' : 'simulasi & reset stok', h: `<div class="card">
      <label class="f">Nama admin (wajib untuk semua aksi di halaman ini)<input id="admNama" value="${esc(S.adminTerakhir || '')}" placeholder="mis. Angga" autocomplete="off"></label></div>
      <div class="card"><h3>Simulasi stok</h3><p class="muted">Isi semua bahan sampai cukup untuk target porsi tiap menu, supaya kasir bisa langsung dicoba.
      Tercatat sebagai stok masuk "SIMULASI" atas nama admin, dan bisa dihapus sekaligus.</p>
      <button class="btn-p" data-act="simisi" style="width:100%">Isi stok simulasi</button>
      ${simRows().length ? `${simWarn()}<button data-act="simhapus" style="width:100%">Hapus stok simulasi</button>` : ''}</div>
      <div class="card"><h3>Mulai fresh</h3><p class="muted">Stok awal semua bahan jadi 0 dan semua stok masuk dihapus (manual, simulasi, bon lain), kecuali bon yang dipilih.</p>
      ${st.bons.length ? `<label class="f">Simpan hanya stok dari bon<select id="frBon">${[...st.bons].sort((a, b) => b.ts - a.ts).map(b =>
        `<option value="${b.id}">${esc(b.toko || 'Tanpa nama')} · ${esc(b.tanggal)} · ${fmtRp(b.total)}</option>`).join('')}<option value="">(tidak ada — kosongkan semua)</option></select></label>` : ''}
      ${st.txs.length ? `<label class="chk"><input type="checkbox" id="frTx"><span>Hapus juga semua transaksi penjualan (${st.txs.length} trx, mis. uji coba)</span></label>` : ''}
      <button data-act="fresh" style="width:100%;color:var(--red)">Mulai fresh</button></div>
      ${(S.sumberDana || []).length ? `<div class="card"><h3>Sumber dana tersimpan</h3>${S.sumberDana.map((d, i) =>
        `<div class="kv"><span>${esc(d)}</span><button class="btn-sm" data-act="delsd" data-i="${i}" style="flex:none">✕</button></div>`).join('')}</div>` : ''}` },
    backup: { ic: '💾', t: 'Backup & Reset', d: 'export / import', h: `<div class="card"><button data-act="json" style="width:100%">Export JSON</button>
      <label class="btn" style="display:flex;align-items:center;justify-content:center;margin-top:8px">Import JSON<input type="file" accept="application/json,.json" id="importFile" hidden></label>
      <button data-act="reset" style="width:100%;margin-top:8px;color:var(--red)">Reset semua data</button>
      <p class="muted">Data hanya tersimpan di HP ini. Export JSON + Excel tiap malam.</p></div>` },
  };
  const cur = sec[st.aturSub];
  $('#v-atur').innerHTML = cur
    ? `<div class="subhead"><button class="btn-sm" data-act="aturback">← Kembali</button><h2>${cur.ic} ${cur.t}</h2></div>${cur.h}`
    : `<h2>Pengaturan</h2><div class="tiles">${Object.entries(sec).map(([k, x]) => `<button class="tile" data-act="aturopen" data-id="${k}">
        <span class="ic">${x.ic}</span><b>${x.t}</b><small>${esc(x.d)}</small></button>`).join('')}</div>`;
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
  if (v === '__baru' && /^menu\.\d+\.resep\.\d+\.bahanId$/.test(el.dataset.k)) return bahanBaruResep(el.dataset.k);
  if (el.dataset.t === 'num') v = parseNum(v);
  if (el.dataset.t === 'bool') v = el.checked;
  const rb = el.dataset.k.match(/^menu\.(\d+)\.(resep\.(\d+)\.qtyBatch|batchPorsi|resepMode)$/);
  if (rb) { // resep per batch (buku resep) → disimpan per porsi = qty batch ÷ porsi per batch
    const mn = st.S.menu[+rb[1]];
    if (rb[2] === 'batchPorsi' && !(v > 0)) { el.value = mn.batchPorsi || ''; return toast('Isi jumlah porsi per batch (> 0)'); }
    if (rb[2] === 'resepMode' && v === 'batch' && !(mn.batchPorsi > 0)) mn.batchPorsi = 10;
    if (rb[3] != null) {
      const r = mn.resep[+rb[3]]; r.qty = Math.round(v / (+mn.batchPorsi || 1) * 1e6) / 1e6;
      await saveS(); stock = C.computeStock(st.S, st.txs, st.purchases); renderTop(); hppRefresh(+rb[1]); return toast('Tersimpan', 1000);
    }
  }
  if (el.dataset.k === 'jumlahHari') v = Math.max(1, Math.round(v));
  if (el.dataset.k === 'booth.sumberDana') v = String(v).trim();
  setPath(st.S, el.dataset.k, v);
  if (el.dataset.k === 'booth.sumberDana' && v) { // diingat jadi pilihan sumber dana
    const L = st.S.sumberDana = st.S.sumberDana || [];
    if (!L.some(d => d.toLowerCase() === v.toLowerCase())) L.push(v);
  }
  await saveS(); stock = C.computeStock(st.S, st.txs, st.purchases); renderTop();
  const mq = el.dataset.k.match(/^menu\.(\d+)\.(resep\.\d+\.qty|bumbu)$/); if (mq) hppRefresh(+mq[1]);
  if (el.tagName === 'SELECT' || el.type === 'checkbox' || rb) {
    // perbarui ringkasan <summary> tanpa menutup <details>
    const open = [...document.querySelectorAll('#v-atur details')].map(d => d.open);
    renderAtur(); document.querySelectorAll('#v-atur details').forEach((d, i) => { d.open = open[i]; });
  }
  if (st.view === 'target') renderTarget();
  if (st.view === 'laporan') renderLaporan();
  toast('Tersimpan', 1000);
}

/** dari baris resep: buat bahan baru lalu langsung pasang ke baris itu */
function bahanBaruResep(key) {
  const m = modal(`<h3>➕ Bahan baru untuk resep</h3>
    <label class="f">Nama bahan<input id="nbNama" autocomplete="off" placeholder="mis. Bawang putih"></label>
    <div class="grid2"><label class="f">Satuan<select id="nbSat">${SATUAN.map(u => `<option ${u === 'g' ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
      <label class="f">Kategori<select id="nbKat"><option value="bahan">bahan</option><option value="kemasan">kemasan</option></select></label></div>
    <label class="f">Harga per satuan (opsional)<input id="nbHarga" inputmode="decimal" placeholder="0"></label>
    <p class="muted">Stok bahan baru 0. Isi stok lewat bon atau + Stok di tab Stok.</p>
    <div class="row"><button data-x="batal">Batal</button><button class="btn-p" data-x="ok">Tambah</button></div>`);
  setTimeout(() => $('#nbNama', m)?.focus(), 50);
  m.querySelector('.sheet').onclick = async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'batal') { closeModal(); return rerenderAturKeepOpen(() => {}); } // kembalikan pilihan lama
    const nama = $('#nbNama', m).value.trim();
    if (!nama) return toast('Isi nama bahan');
    const ada = st.S.bahan.find(b => C.normName(b.nama) === C.normName(nama));
    const b = ada || newBahan(nama, $('#nbSat', m).value, parseNum($('#nbHarga', m).value || '0'), $('#nbKat', m).value);
    closeModal();
    await rerenderAturKeepOpen(() => { setPath(st.S, key, b.id); });
    toast(ada ? `${b.nama} sudah ada — dipakai di resep` : `Bahan ${b.nama} ditambahkan ke resep`, 2500);
  };
}
async function rerenderAturKeepOpen(fn) {
  const open = [...document.querySelectorAll('#v-atur details')].map(d => d.open);
  const res = await fn(open);
  await saveS(); refresh();
  document.querySelectorAll('#v-atur details').forEach((d, i) => { d.open = res?.open?.[i] ?? open[i]; });
}

function fileToDataURL(file, maxSide = 1000, type = 'image/png') {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL(type, 0.82));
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
  data.settings.ai = { ...data.settings.ai, pin: st.S.ai?.pin || '' }; // PIN tidak ikut file backup
  await DB.setKV('settings', data.settings); await DB.replaceAll('tx', data.tx); await DB.replaceAll('purchases', data.purchases || []);
  await DB.replaceAll('bons', data.bons || []);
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
    await DB.clear('tx'); await DB.clear('purchases'); await DB.clear('bons'); await DB.setKV('settings', C.seedSettings());
    closeModal(); st.cart = {}; await load(); refresh(); toast('Data direset');
  };
}

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const nav = e.target.closest('[data-nav]');
  if (nav) {
    if (nav.dataset.nav === 'atur' && st.aturSub) { st.aturSub = null; if (history.state?.atur) history.back(); }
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
      case 'history': return historyModal();
      case 'delfoto': delete st.S.menu[i].foto; await saveS(); return renderAtur();
      case 'delphoto': bon.photos.splice(i, 1); return renderBelanja();
      case 'bonproc': return processBon();
      case 'boncam': return bonCamera();
      case 'boncsv': return exportBonCSV(st.S, st.bons);
      case 'bonsd': return bonSumberModal(id);
      case 'fixbahan': return fixBahanModal(id);
      case 'bondel': return hapusBon(id);
      case 'bonrekap': return rekapBon(id);
      case 'bonfoto': return bonFotoViewer(id);
      case 'bgreview': if (rv) return toast('Selesaikan review bon yang sedang dibuka dulu'); return nextQueued();
      case 'bgstop': if (await confirmBox('Batalkan baca bon yang sedang berjalan? (bon yang sudah selesai tetap bisa direview)', 'Batalkan')) bg.ctrl?.abort(); return;
      case 'bonmanual': bon.photos = []; return openReview({ tanggal: '', toko: '', total_bon: 0, items: [] }, 'manual');
      case 'resepai': return recipeInput(i);
      case 'lihatresep': return resepFotoViewer(i);
      case 'aturopen': if (id === 'belanja') { history.pushState({ belanja: 1 }, ''); return showView('belanja', 'atur'); }
        st.aturSub = id; history.pushState({ atur: id }, ''); renderAtur(); return window.scrollTo(0, 0);
      case 'aturback': return history.state?.atur ? history.back() : (st.aturSub = null, renderAtur());
      case 'simopen': st.aturSub = 'admin'; history.pushState({ atur: 'admin' }, ''); return showView('atur'); // Kasir → Pengaturan › Admin
      case 'belanjaback': return history.state?.belanja ? history.back() : showView('atur');
      case 'bayarhutang': return bayarModal(b.dataset.v);
      case 'addkas': return kasKecilModal();
      case 'delkas': { const k = st.S.kasKecil[+b.dataset.i];
        if (!await confirmBox(`Hapus kas kecil ${fmtRp(k.rp)} dari ${esc(k.sumber)} (${esc(k.tanggal)})?`, 'Hapus')) return;
        st.S.kasKecil.splice(+b.dataset.i, 1); await saveS(); return renderAtur(); }
      case 'lihatbukti': { const [k, j] = b.dataset.v.split(':'), src = k === 'booth' ? st.S.booth.bukti[+j] : k === 'kas' ? st.S.kasKecil[+j].bukti : st.S.bayarHutang[+j].bukti;
        const m = modal(`<img src="${src}" alt="" style="width:100%;border-radius:8px"><div class="row"><button data-x="tutup">Tutup</button></div>`);
        m.querySelector('[data-x="tutup"]').onclick = closeModal; return; }
      case 'delbukti': if (!await confirmBox('Hapus bukti bayar ini?', 'Hapus')) return;
        st.S.booth.bukti.splice(+b.dataset.j, 1); await saveS(); return renderAtur();
      case 'boothsd': st.S.booth.sumberDana = b.dataset.v; await saveS(); return renderAtur();
      case 'delbayar': if (!await confirmBox('Hapus catatan pembayaran ini?', 'Hapus')) return;
        st.S.bayarHutang.splice(i, 1); await saveS(); return renderTarget();
      case 'simisi': return simIsi();
      case 'simhapus': return simHapus();
      case 'fresh': return startFresh();
      case 'delsd': st.S.sumberDana.splice(i, 1); await saveS(); return renderAtur();
      case 'tesollama': return testOllama();
      case 'tesworker': return testWorker();
      case 'blepick': { const n = await PR.bleChoose(); toast('Terhubung: ' + n); return renderAtur(); }
      case 'testprint': await PR.printTest(st.S); return toast('Tes print terkirim');
      case 'preview': return previewModal();
      case 'dellogo': st.S.printer.logo = ''; await saveS(); return renderAtur();
      case 'addlain': return rerenderAturKeepOpen(() => { st.S.booth.lain.push({ nama: '', rp: 0 }); });
      case 'dellain': return rerenderAturKeepOpen(() => { st.S.booth.lain.splice(+b.dataset.j, 1); });
      case 'addstock': return addStockModal(id);
      case 'koreksi': return koreksiModal(id);
      case 'cekai': return cekHarian(true);
      case 'opnamedl': try { await exportOpname(st.S, stock); } catch (e) { toast('Gagal: ' + e.message, 4000); } return;
      case 'editresep': { // dari Cek anomali → Pengaturan › Menu & Resep, menu itu terbuka
        st.aturSub = 'menu'; history.pushState({ atur: 'menu' }, ''); showView('atur');
        const k = st.S.menu.findIndex(m => m.id === id), d = document.querySelectorAll('#v-atur details.card')[k];
        if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); } return; }
      case 'anomok': {
        const S = st.S, k = b.dataset.key; S.anomaliOK = S.anomaliOK || {};
        if (b.checked) {
          const adm = (prompt('Nama admin yang approve:', S.adminTerakhir || '') || '').trim();
          if (!adm) { b.checked = false; return toast('Approval butuh nama admin'); }
          S.anomaliOK[k] = { sig: b.dataset.sig, admin: adm, ts: Date.now() }; S.adminTerakhir = adm;
        } else delete S.anomaliOK[k];
        await saveS(); return renderStok();
      }
      case 'xlsx': b.disabled = true; toast('Membuat Excel…'); await exportExcel(st.S, st.txs, st.purchases); b.disabled = false; return;
      case 'csv': return exportCSV(st.txs);
      case 'json': return exportJSON(st.S, st.txs, st.purchases, st.bons);
      case 'reset': return resetAll();
      case 'delqris': st.S.qris = ''; await saveS(); return renderAtur();
      case 'addresep': return rerenderAturKeepOpen(() => { const mn = st.S.menu[i]; mn.resep.push({ bahanId: st.S.bahan[0].id, qty: mn.resepMode === 'batch' ? 1 / (+mn.batchPorsi || 1) : 1 }); });
      case 'delresep': return rerenderAturKeepOpen(() => { st.S.menu[i].resep.splice(+b.dataset.j, 1); });
      case 'addmenu': return rerenderAturKeepOpen((open) => {
        st.S.menu.push({ id: C.newId('M'), nama: 'Menu baru', harga: 0, target: 0, targetHari: 0, bumbu: 0, resep: [] });
        return { open: [...open, true] };
      });
      case 'delmenu': {
        const mn = st.S.menu[i];
        if (st.txs.some(t => (t.items || []).some(x => x.menuId === mn.id))) return toast('Menu sudah pernah terjual — tidak bisa dihapus', 3500);
        if (!await confirmBox(`Hapus menu ${esc(mn.nama)}?`, 'Hapus')) return;
        delete st.cart[mn.id];
        return rerenderAturKeepOpen((open) => { st.S.menu.splice(i, 1); return { open: open.filter((_, k) => k !== i) }; });
      }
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
  if (el.id === 'xpick') { const id = el.value; el.value = ''; if (id) addToCart(id, 1); return; }
  if (el.dataset.k) return onSettingChange(el);
  if (el.dataset.bh !== undefined) { // sumber dana bukan hutang (mis. kas sendiri)
    const ex = st.S.danaBukanHutang = st.S.danaBukanHutang || [], k = el.dataset.bh;
    if (el.checked) ex.push(k); else ex.splice(ex.indexOf(k), 1);
    await saveS(); return renderTarget();
  }
  if (el.dataset.cocok) {
    const t = st.txs.find(x => x.id === el.dataset.cocok); t.cocok = el.checked; await DB.put('tx', t); return renderLaporan();
  }
  if (el.id === 'mutasi') {
    const v = el.value.replace(/\D/g, '');
    if (v === '') delete st.S.rekon[st.filter]; else st.S.rekon[st.filter] = +v;
    await saveS(); return renderLaporan();
  }
  if (el.id === 'opnameFile' && el.files[0]) { const f = el.files[0]; el.value = ''; return uploadOpname(f); }
  if (el.id === 'qrisFile' && el.files[0]) {
    try { st.S.qris = await fileToDataURL(el.files[0]); await saveS(); renderAtur(); toast('Gambar QRIS tersimpan'); }
    catch (err) { toast(err.message); }
  }
  if (el.id === 'logoFile' && el.files[0]) {
    try { st.S.printer.logo = await fileToDataURL(el.files[0], 384); await saveS(); renderAtur(); toast('Logo tersimpan'); }
    catch (err) { toast(err.message); }
  }
  if (el.dataset.foto && el.files[0]) {
    try { st.S.menu[+el.dataset.foto].foto = await fileToDataURL(el.files[0], 360, 'image/jpeg'); await saveS(); renderAtur(); toast('Foto menu tersimpan'); }
    catch (err) { toast(err.message); }
    return;
  }
  if (el.id === 'bonGabung') { bon.gabung = el.checked; return renderBelanja(); }
  if (['bonCam', 'bonGal', 'rcCam', 'rcGal'].includes(el.id) && el.files.length) {
    const isBon = el.id.startsWith('bon'), target = isBon ? bon.photos : rs.photos;
    for (const f of el.files) { try { target.push(await AI.compressImage(f)); } catch (err) { toast(err.message); } }
    el.value = '';
    if (isBon) renderBelanja(); else $('#rcPh').innerHTML = rs.photos.map(p => `<div class="ph"><img src="${p.thumb}" alt=""></div>`).join('');
    return;
  }
  if (el.id === 'boothBukti' && el.files.length) {
    const L = st.S.booth.bukti = st.S.booth.bukti || [];
    for (const f of el.files) { try { L.push(await fileToDataURL(f, 1400, 'image/jpeg')); } catch (err) { toast(err.message); } }
    el.value = ''; await saveS(); renderAtur(); return toast('Bukti bayar tersimpan');
  }
  if (el.id === 'importFile' && el.files[0]) { await importJSON(el.files[0]); el.value = ''; }
});

// tombol Back Android: dari sub-menu Pengaturan kembali ke grid ikon
window.addEventListener('popstate', () => { if (st.view === 'belanja') { st.aturSub = null; return showView('atur'); } if (st.aturSub) { st.aturSub = null; if (st.view === 'atur') { renderAtur(); window.scrollTo(0, 0); } } });
window.addEventListener('online', renderTop);
window.addEventListener('offline', renderTop);

// ---------- start ----------
async function load() {
  st.S = await DB.getKV('settings');
  if (!st.S) st.S = C.seedSettings();
  C.withDefaults(st.S); await saveS();
  st.txs = await DB.all('tx'); st.purchases = await DB.all('purchases'); st.bons = await DB.all('bons');
  const d = C.dayIndex(todayKey(), st.S.tanggalMulai);
  st.filter = d >= 1 && d <= st.S.jumlahHari ? String(d) : 'all';
}

(async () => {
  await load(); DB.persist(); restorePage(); refresh(); renderBg();
  setTimeout(() => cekHarian(), 8000); // cek anomali harga AI 1× sehari, setelah app siap
  setInterval(() => cekHarian(), 3600000); // app dibiarkan terbuka seharian → tetap jalan
  // ganti tanggal saat aplikasi tetap terbuka → render ulang
  let lastDay = todayKey();
  setInterval(() => { if (todayKey() !== lastDay) { lastDay = todayKey(); refresh(); } }, 60000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.warn);
})();
