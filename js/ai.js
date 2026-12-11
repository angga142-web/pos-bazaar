// Baca foto bon / resep: Ollama di PC (utama) + Claude via Cloudflare Worker (fallback)
import { RECEIPT_SCHEMA, RECIPE_SCHEMA, RECEIPT_PROMPT, RECIPE_PROMPT, MATCH_PROMPT, ISI_PROMPT, CEK_HARGA_PROMPT } from './ai-schema.js';
import { similarity } from './core.js';

const JOBS = {
  receipt: { schema: RECEIPT_SCHEMA, prompt: RECEIPT_PROMPT, path: '/parse-receipt' },
  recipe: { schema: RECIPE_SCHEMA, prompt: RECIPE_PROMPT, path: '/parse-recipe' },
};
export const PROVIDER_LABEL = { ollama: 'PC (Ollama)', worker: 'Claude (Worker)' };
const trimUrl = (u) => String(u || '').trim().replace(/\/+$/, '');

// ---------- gambar ----------
function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Gambar tidak bisa dibaca')); i.src = src; });
}
async function toJpeg(src, maxSide, q) {
  const img = await loadImage(src);
  const k = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
/** kompres foto: sisi terpanjang 1600px, JPEG 0.7 → {dataURL, b64, thumb} */
export async function compressImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const dataURL = await toJpeg(url, 1600, 0.7);
    return { dataURL, b64: dataURL.slice(dataURL.indexOf(',') + 1), thumb: await toJpeg(dataURL, 160, 0.6) };
  } finally { URL.revokeObjectURL(url); }
}

// ---------- util ----------
function signalWith(signal, ms) {
  const sigs = [AbortSignal.timeout(ms)]; if (signal) sigs.push(signal);
  return AbortSignal.any(sigs);
}
function parseJSON(txt) {
  if (typeof txt !== 'string') return txt;
  const s = txt.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
}

// ---------- Ollama ----------
export async function ollamaTags(cfg) {
  const base = trimUrl(cfg.ollamaUrl);
  if (!base) throw new Error('Base URL Ollama belum diisi');
  const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Ollama HTTP ${r.status}`);
  return ((await r.json()).models || []).map(m => m.name);
}
async function ollamaChat(cfg, job, content, image, signal) {
  const msg = { role: 'user', content };
  if (image) msg.images = [image];
  const r = await fetch(`${trimUrl(cfg.ollamaUrl)}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    signal: signalWith(signal, (+cfg.timeout || 180) * 1000),
    body: JSON.stringify({ model: cfg.ollamaModel || 'qwen3-vl:8b-instruct-q4_K_M', stream: false, options: { temperature: 0, num_ctx: 8192 }, format: job.schema, messages: [msg] }), // num_ctx kecil: hemat VRAM/RAM, cukup untuk 1 foto
  });
  if (!r.ok) throw new Error(`Ollama HTTP ${r.status}: ${(await r.text()).slice(0, 120)}`);
  const j = await r.json();
  return j.message?.content;
}
async function ollamaRun(cfg, kind, images, text, signal, onStatus) {
  const job = JOBS[kind], parts = [];
  const units = images.length ? images.map((img, i) => ({ img, i })) : [{ img: null, i: 0 }];
  for (const { img, i } of units) {
    onStatus?.(`${PROVIDER_LABEL.ollama}${units.length > 1 ? ` · foto ${i + 1}/${units.length}` : ''}`);
    const content = job.prompt + (text ? `\n\nTeks dari pengguna:\n${text}` : '');
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) { // gagal parse → ulang 1x
      const raw = await ollamaChat(cfg, job, content, img, signal);
      try { parts.push(parseJSON(raw)); lastErr = null; break; } catch (e) { lastErr = new Error('Jawaban Ollama bukan JSON valid'); }
    }
    if (lastErr) throw lastErr;
  }
  return parts;
}

// ---------- Worker (Claude) ----------
async function workerPost(cfg, path, body, signal, ms = 120000) {
  const base = trimUrl(cfg.workerUrl);
  if (!base) throw new Error('URL Worker belum diisi');
  const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    signal: signalWith(signal, ms), body: JSON.stringify({ pin: cfg.pin || '', ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Worker HTTP ${r.status}`);
  return j;
}
export const workerCheck = (cfg) => workerPost(cfg, '/check', {}, null, 15000);
async function workerRun(cfg, kind, images, text, signal, onStatus) {
  onStatus?.(PROVIDER_LABEL.worker);
  return [await workerPost(cfg, JOBS[kind].path, { images, text: text || '' }, signal, Math.max(120, +cfg.timeout || 180) * 1000)];
}

// ---------- gabung hasil beberapa foto ----------
const num = (v) => { const n = typeof v === 'string' ? parseFloat(v.replace(/[^\d.,-]/g, '').replace(',', '.')) : +v; return Number.isFinite(n) ? n : 0; };
function mergeReceipt(parts) {
  const seen = new Set(), items = [];
  for (const p of parts) for (const it of p.items || []) {
    const row = { nama_di_bon: String(it.nama_di_bon || '').trim(), kode_barang: String(it.kode_barang || '').trim(), qty: num(it.qty), satuan: String(it.satuan || 'pcs').trim(),
      harga_satuan: num(it.harga_satuan), total: num(it.total), tidak_jelas: !!it.tidak_jelas };
    const key = JSON.stringify(row);
    if (seen.has(key)) continue; // duplikat persis (foto bon panjang yang tumpang tindih)
    seen.add(key); items.push(row);
  }
  return { tanggal: parts.map(p => p.tanggal).find(t => /^\d{4}-\d{2}-\d{2}$/.test(t || '')) || '',
    toko: parts.map(p => (p.toko || '').trim()).find(Boolean) || '',
    kontak_supplier: parts.map(p => (p.kontak_supplier || '').trim()).find(Boolean) || '',
    no_po: parts.map(p => (p.no_po || '').trim()).find(Boolean) || '',
    no_surat_jalan: parts.map(p => (p.no_surat_jalan || '').trim()).find(Boolean) || '',
    pajak: Math.max(0, ...parts.map(p => num(p.pajak))),
    total_bon: Math.max(0, ...parts.map(p => num(p.total_bon))), items };
}
function mergeRecipe(parts) {
  const seen = new Set(), items = [];
  for (const p of parts) for (const it of p.items || []) {
    const kali = num(it.pengali) > 0 ? num(it.pengali) : 1; // "400 gr x 3" → 1200 gr, dihitung di sini (bukan oleh AI)
    const row = { nama: String(it.nama || '').trim(), qty: +(num(it.qty) * kali).toFixed(4), satuan: String(it.satuan || '').trim(), tidak_jelas: !!it.tidak_jelas };
    const key = JSON.stringify(row); if (seen.has(key) || !row.nama) continue; seen.add(key); items.push(row);
  }
  return { porsi: parts.map(p => num(p.porsi)).find(n => n > 0) || 0, aturan_porsi: parts.map(p => p.aturan_porsi).find(a => a?.ada) || null, items };
}

/**
 * Jalankan baca foto/teks sesuai Pengaturan + fallback otomatis.
 * images: base64 JPEG tanpa prefix. Kembali {data, provider, errors}.
 */
export async function runAI(S, kind, { images = [], text = '' }, { signal, onStatus } = {}) {
  const cfg = S.ai;
  const order = cfg.provider === 'worker' ? ['worker', 'ollama'] : ['ollama', 'worker'];
  const configured = (p) => p === 'ollama' ? !!trimUrl(cfg.ollamaUrl) : !!trimUrl(cfg.workerUrl);
  const list = (cfg.autoFallback ? order : order.slice(0, 1)).filter(configured);
  if (!list.length) throw new Error('Belum ada provider AI yang diisi (Pengaturan → Setting AI Seraya)');
  const errors = [];
  for (const p of list) {
    try {
      const parts = p === 'ollama' ? await ollamaRun(cfg, kind, images, text, signal, onStatus) : await workerRun(cfg, kind, images, text, signal, onStatus);
      return { data: kind === 'receipt' ? mergeReceipt(parts) : mergeRecipe(parts), provider: p, errors };
    } catch (e) {
      if (signal?.aborted) throw new Error('Dibatalkan');
      errors.push(`${PROVIDER_LABEL[p]}: ${e.name === 'TimeoutError' ? 'waktu habis' : e.message}`);
      onStatus?.(`${PROVIDER_LABEL[p]} gagal — ${list.length > 1 ? 'mencoba provider lain…' : ''}`);
    }
  }
  throw new Error(errors.join(' · '));
}
export const _test = { mergeReceipt, mergeRecipe, parseJSON };

/**
 * Pencocokan pintar (tanpa internet, Ollama saja): barang → bahan stok.
 * rows: [{ i, nama, qty, satuan }] → [{ i, bahan_id, alasan }]; null kalau Ollama tidak diisi.
 */
export async function matchItems(S, rows, signal) {
  const cfg = S.ai;
  if (!trimUrl(cfg.ollamaUrl) || !rows.length) return null;
  const ids = [...S.bahan.map(b => b.id), '__baru', '__abaikan'];
  const schema = { type: 'object', additionalProperties: false, required: ['hasil'], properties: { hasil: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['i', 'barang', 'nama_bahan', 'bahan_id', 'alasan'], // barang & nama_bahan dulu: AI menyebut barangnya apa, baru memilih bahan
    properties: { i: { type: 'number' }, barang: { type: 'string' }, nama_bahan: { type: 'string' }, bahan_id: { type: 'string', enum: ids }, alasan: { type: 'string' } } } } } };
  const bahan = S.bahan.map(b => `${b.id} | ${b.nama} | ${b.satuan} | ${b.kategori || 'bahan'}`).join('\n');
  const barang = rows.map(r => `${r.i} | ${r.nama} | ${r.qty} ${r.satuan}`).join('\n');
  const raw = await ollamaChat(cfg, { schema }, `${MATCH_PROMPT}\n\nDAFTAR BAHAN (id | nama | satuan | kategori):\n${bahan}\n\nBARANG (i | nama | qty satuan):\n${barang}`, null, signal);
  // AI kecil kadang menggeser nomor baris: pakai nama barang yang ia salin untuk menemukan baris yang benar
  const pas = (h) => { const r = rows.find(r => r.i === num(h.i)); if (r && similarity(h.barang, r.nama) >= 0.6) return r.i;
    const best = rows.map(r => [r.i, similarity(h.barang, r.nama)]).sort((a, b) => b[1] - a[1])[0]; return best && best[1] >= 0.6 ? best[0] : null; };
  const out = new Map();
  for (const h of parseJSON(raw)?.hasil || []) { const i = pas(h); if (i !== null && ids.includes(h.bahan_id) && !out.has(i)) out.set(i, { ...h, i }); }
  return [...out.values()];
}

/** cek harian: harga per satuan yang tidak wajar. rows [{ id, nama, satuan, avg, beli }] → [{ bahan_id, masalah }] */
export async function cekHarga(S, rows, signal) {
  const cfg = S.ai;
  if (!trimUrl(cfg.ollamaUrl) || !rows.length) return null;
  const ids = rows.map(r => r.id);
  const schema = { type: 'object', additionalProperties: false, required: ['hasil'], properties: { hasil: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['bahan_id', 'wajar_min', 'wajar_max', 'masalah'],
    properties: { bahan_id: { type: 'string', enum: ids }, wajar_min: { type: 'number' }, wajar_max: { type: 'number' }, masalah: { type: 'string' } } } } } };
  const list = rows.map(r => `${r.id} | ${r.nama} | per ${r.satuan} | rata-rata Rp${Math.round(r.avg * 100) / 100} | beli terakhir Rp${Math.round(r.beli * 100) / 100}`).join('\n');
  const raw = await ollamaChat(cfg, { schema }, `${CEK_HARGA_PROMPT}\n\nBAHAN (id | nama | satuan | harga rata-rata per satuan | harga beli terakhir per satuan):\n${list}`, null, signal);
  // AI hanya memberi rentang harga wajar; aplikasi yang memutuskan: ditandai kalau meleset > 3× (AI kecil sering alarm palsu)
  return (parseJSON(raw)?.hasil || []).filter(h => {
    const r = rows.find(x => x.id === h.bahan_id), lo = num(h.wajar_min), hi = num(h.wajar_max);
    return r && lo > 0 && hi >= lo && (r.avg > hi * 3 || r.avg < lo / 3);
  }).map(h => ({ bahan_id: h.bahan_id, lo: num(h.wajar_min), hi: num(h.wajar_max), masalah: `${h.masalah} (wajar ±Rp${num(h.wajar_min)}-${num(h.wajar_max)})` }));
}

/** perkiraan isi kemasan: rows [{ i, nama, satuan, bahan, satuanBahan }] → [{ i, gram_per_satuan_bahan, isi_per_satuan_bon, alasan }] */
export async function estimateIsi(S, rows, signal) {
  const cfg = S.ai;
  if (!trimUrl(cfg.ollamaUrl) || !rows.length) return null;
  const schema = { type: 'object', additionalProperties: false, required: ['hasil'], properties: { hasil: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['i', 'gram_per_satuan_bahan', 'isi_per_satuan_bon', 'alasan'],
    properties: { i: { type: 'number' }, gram_per_satuan_bahan: { type: 'number' }, isi_per_satuan_bon: { type: 'number' }, alasan: { type: 'string' } } } } } };
  const list = rows.map(r => `${r.i} | barang "${r.nama}"${r.gram ? ` (isi 1 kemasan ${r.gram} g)` : ''}, satuan di bon: ${r.satuan} | bahan stok "${r.bahan}" dihitung per ${r.satuanBahan} → berapa gram SATU ${r.satuanBahan}?`).join('\n');
  const raw = await ollamaChat(cfg, { schema }, `${ISI_PROMPT}\n\nBARIS:\n${list}`, null, signal);
  return (parseJSON(raw)?.hasil || []).map(h => ({ i: num(h.i), gram_per_satuan_bahan: num(h.gram_per_satuan_bahan), isi_per_satuan_bon: num(h.isi_per_satuan_bon), alasan: String(h.alasan || '') }))
    .filter(h => rows.some(r => r.i === h.i));
}
