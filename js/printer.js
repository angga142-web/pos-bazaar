// Struk thermal ESC/POS: Web Bluetooth (BLE) + fallback RawBT (Bluetooth Classic, Android)
import { stampStr } from './core.js';

const SERVICES = ['000018f0-0000-1000-8000-00805f9b34fb', '0000ff00-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2'];
const CHUNK = 128, GAP_MS = 25;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- teks → ASCII ----------
const MAP = { '×': 'x', '–': '-', '—': '-', '−': '-', '•': '*', '·': '-', '“': '"', '”': '"', '‘': "'", '’': "'", '…': '...', '€': 'EUR', '²': '2' };
export const ascii = (s) => String(s ?? '').replace(/[×–—−•·“”‘’…€²]/g, c => MAP[c])
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7E]/g, '');
const num = (n) => Math.round(n).toLocaleString('id-ID');
const lr = (l, r, w) => { l = ascii(l); r = ascii(r); const sp = w - l.length - r.length; return sp >= 1 ? l + ' '.repeat(sp) + r : l.slice(0, Math.max(0, w - r.length - 1)) + ' ' + r; };
function wrap(s, w) {
  const out = []; let line = '';
  for (const word of ascii(s).split(' ')) {
    if ((line + ' ' + word).trim().length > w) { if (line) out.push(line); line = word.slice(0, w); } else line = (line + ' ' + word).trim();
  }
  if (line) out.push(line);
  return out.length ? out : [''];
}

// ---------- susun baris (dipakai untuk bytes & pratinjau) ----------
// item baris: { t: teks, a: 'l'|'c'|'r', b: bold, s: 0 normal | 1 dobel tinggi | 2 dobel lebar+tinggi }
export function receiptLines(S, tx, w = S.printer.lebar || 32) {
  const L = [], dash = { t: '-'.repeat(w) };
  L.push({ t: S.profil.nama, a: 'c', b: true, s: 1 });
  for (const x of wrap(S.profil.info, w)) L.push({ t: x, a: 'c' });
  L.push(dash);
  L.push({ t: lr('No', tx.id, w) });
  L.push({ t: lr('Waktu', stampStr(tx.ts).slice(0, 16), w) });
  L.push(dash);
  for (const it of tx.items) {
    for (const x of wrap(it.nama, w)) L.push({ t: x });
    L.push({ t: lr(`  ${it.qty} x ${num(it.harga)}`, num(it.subtotal), w) });
  }
  L.push(dash);
  L.push({ t: lr('TOTAL', 'Rp' + num(tx.total), w), b: true, s: 1 });
  L.push({ t: lr('Bayar', tx.metode === 'qris' ? 'QRIS' : 'Tunai', w) });
  if (tx.metode === 'tunai') {
    L.push({ t: lr('Dibayar', 'Rp' + num(tx.bayar), w) });
    L.push({ t: lr('Kembali', 'Rp' + num(tx.kembali), w) });
  }
  if (tx.status === 'void') L.push({ t: '*** VOID ***', a: 'c', b: true });
  L.push(dash);
  for (const x of wrap(S.profil.footer, w)) L.push({ t: x, a: 'c' });
  return L;
}

export function kitchenLines(tx, w = 32) {
  const L = [{ t: 'TIKET DAPUR', a: 'c', b: true, s: 1 }, { t: `${tx.id}  ${stampStr(tx.ts).slice(11, 16)}`, a: 'c' }, { t: '-'.repeat(w) }];
  for (const it of tx.items) for (const x of wrap(`${it.qty} x ${it.nama}`, Math.floor(w / 2))) L.push({ t: x, b: true, s: 2 });
  return L;
}

export function testLines(S, w = S.printer.lebar || 32) {
  return [{ t: S.profil.nama, a: 'c', b: true, s: 1 }, { t: 'TES PRINT', a: 'c', b: true },
    { t: '-'.repeat(w) }, { t: lr('Lebar', `${w} karakter`, w) }, { t: '1234567890'.repeat(5).slice(0, w) },
    { t: lr('Kiri', 'Kanan', w) }, { t: 'Rata tengah', a: 'c' }, { t: lr('TOTAL', 'Rp45.000', w), b: true, s: 1 }];
}

export const previewText = (L, w) => L.map(x => {
  const t = ascii(x.t);
  if (x.a === 'c') return ' '.repeat(Math.max(0, Math.floor((w / (x.s === 2 ? 2 : 1) - t.length) / 2))) + t;
  if (x.a === 'r') return t.padStart(w);
  return t;
}).join('\n');

// ---------- ESC/POS ----------
export function encode(L, { logo = null, feed = 3, cut = true } = {}) {
  const out = [0x1B, 0x40]; // init
  const push = (...b) => out.push(...b);
  if (logo) { push(0x1B, 0x61, 1); push(...logo); push(0x0A); }
  for (const x of L) {
    push(0x1B, 0x61, x.a === 'c' ? 1 : x.a === 'r' ? 2 : 0);
    push(0x1B, 0x45, x.b ? 1 : 0);
    push(0x1D, 0x21, x.s === 2 ? 0x11 : x.s === 1 ? 0x01 : 0x00);
    for (const ch of ascii(x.t)) out.push(ch.charCodeAt(0));
    push(0x0A);
  }
  push(0x1D, 0x21, 0, 0x1B, 0x45, 0, 0x1B, 0x61, 0);
  push(0x1B, 0x64, feed); // feed n baris
  if (cut) push(0x1D, 0x56, 0x42, 0x00); // partial cut (diabaikan printer yang tidak support)
  return new Uint8Array(out);
}

/** gambar (dataURL) → GS v 0 raster, lebar ≤ maxW titik */
export async function logoRaster(dataURL, maxW = 384) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataURL; });
  const w = Math.min(maxW, img.width) & ~7 || 8, h = Math.max(1, Math.round(img.height * w / img.width));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, bw = w / 8, out = [0x1D, 0x76, 0x30, 0x00, bw & 255, bw >> 8, h & 255, h >> 8];
  for (let y = 0; y < h; y++) for (let xb = 0; xb < bw; xb++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) { const i = (y * w + xb * 8 + b) * 4; if ((px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11) < 128 && px[i + 3] > 64) byte |= 0x80 >> b; }
    out.push(byte);
  }
  return out;
}

// ---------- Jalur 1: Web Bluetooth ----------
let dev = null, ch = null;
async function findWritable(server) {
  for (const svc of await server.getPrimaryServices()) {
    for (const c of await svc.getCharacteristics()) if (c.properties.writeWithoutResponse || c.properties.write) return c;
  }
  throw new Error('Characteristic tulis tidak ditemukan');
}
async function connectGatt() {
  const server = await dev.gatt.connect();
  ch = await findWritable(server);
}
export const bleSupported = () => !!navigator.bluetooth;
export const bleName = () => dev?.name || localStorage.getItem('pos-ble-name') || '';

/** pilih printer (harus dari klik pengguna) */
export async function bleChoose() {
  if (!bleSupported()) throw new Error('Browser tidak mendukung Web Bluetooth');
  dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
  localStorage.setItem('pos-ble-id', dev.id); localStorage.setItem('pos-ble-name', dev.name || 'Printer');
  dev.addEventListener('gattserverdisconnected', () => { ch = null; });
  await connectGatt();
  return dev.name || 'Printer';
}
async function ensureBle() {
  if (dev?.gatt?.connected && ch) return;
  if (!dev && navigator.bluetooth?.getDevices) {
    const id = localStorage.getItem('pos-ble-id');
    dev = (await navigator.bluetooth.getDevices()).find(d => d.id === id) || null;
    dev?.addEventListener('gattserverdisconnected', () => { ch = null; });
  }
  if (!dev) throw new Error('Printer belum dipilih (Pengaturan → Hubungkan printer)');
  await connectGatt();
}
export async function bleWrite(bytes) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await ensureBle();
      for (let i = 0; i < bytes.length; i += CHUNK) {
        const part = bytes.slice(i, i + CHUNK);
        if (ch.properties.writeWithoutResponse) await ch.writeValueWithoutResponse(part); else await ch.writeValueWithResponse(part);
        await sleep(GAP_MS);
      }
      return;
    } catch (e) { ch = null; if (attempt === 1 || /belum dipilih|tidak mendukung/.test(e.message)) throw e; await sleep(300); }
  }
}

// ---------- Jalur 2: RawBT ----------
export function rawbtUrl(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `intent:base64,${btoa(bin)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
}
export const RAWBT_PLAY = 'https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter';
function rawbtSend(bytes) {
  if (!/Android/i.test(navigator.userAgent)) throw new Error('RawBT hanya untuk Android');
  location.href = rawbtUrl(bytes);
}

// ---------- kirim sesuai pengaturan ----------
let logoCache = { src: '', bytes: null };
async function getLogo(S) {
  if (!S.printer.logo) return null;
  if (logoCache.src !== S.printer.logo) logoCache = { src: S.printer.logo, bytes: await logoRaster(S.printer.logo, S.printer.lebar >= 48 ? 576 : 384) };
  return logoCache.bytes;
}
export async function send(S, bytes) {
  const p = S.printer;
  if (p.jalur === 'rawbt') { rawbtSend(bytes); return 'rawbt'; }
  try { await bleWrite(bytes); return 'ble'; }
  catch (e) {
    if (p.autoFallback && /Android/i.test(navigator.userAgent)) { rawbtSend(bytes); return 'rawbt'; }
    throw e;
  }
}
export async function printReceipt(S, tx) {
  const w = S.printer.lebar || 32;
  let bytes = encode(receiptLines(S, tx, w), { logo: await getLogo(S) });
  if (S.printer.tiketDapur) { // satu kiriman: struk lalu tiket dapur
    const k = encode(kitchenLines(tx, w)), all = new Uint8Array(bytes.length + k.length);
    all.set(bytes); all.set(k, bytes.length); bytes = all;
  }
  return send(S, bytes);
}
export const printTest = (S) => send(S, encode(testLines(S)));
