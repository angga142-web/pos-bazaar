// Cloudflare Worker: baca foto bon / resep dengan Claude (fallback dari Ollama di PC).
// Foto tidak disimpan — hanya diteruskan ke Claude lalu dibuang.
import Anthropic from '@anthropic-ai/sdk';
import { RECEIPT_SCHEMA, RECIPE_SCHEMA, RECEIPT_PROMPT, RECIPE_PROMPT } from '../../js/ai-schema.js';

const JOBS = {
  '/parse-receipt': { schema: RECEIPT_SCHEMA, prompt: RECEIPT_PROMPT, needImage: true },
  '/parse-recipe': { schema: RECIPE_SCHEMA, prompt: RECIPE_PROMPT, needImage: false },
};
const MAX_IMAGES = 6, MAX_B64 = 6_500_000, MAX_TEXT = 8000; // ±4,8 MB per foto (batas API 5 MB)
// model yang mendukung server-side fallback saat menolak (refusal)
const FALLBACK_MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-2', 'claude-fable-5-1'];

const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });

async function pinOk(given, expected) {
  if (!expected || typeof given !== 'string') return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(given)), crypto.subtle.digest('SHA-256', enc.encode(expected))]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0; for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin');
    const allowed = String(env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
    const cors = origin && allowed.includes(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } : {};
    if (origin && !cors['Access-Control-Allow-Origin']) return json({ error: 'Origin tidak diizinkan' }, 403, {});
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const path = new URL(req.url).pathname.replace(/\/+$/, '');
    if (req.method === 'GET' && path === '/health') return json({ ok: true }, 200, cors);
    if (req.method !== 'POST') return json({ error: 'Gunakan POST' }, 405, cors);

    let body;
    try { body = await req.json(); } catch { return json({ error: 'Body bukan JSON' }, 400, cors); }
    if (!(await pinOk(body.pin, env.POS_PIN))) return json({ error: 'PIN salah' }, 401, cors);
    const model = env.CLAUDE_MODEL || 'claude-sonnet-5-5';
    if (path === '/check') return json({ ok: true, model }, 200, cors);

    const job = JOBS[path];
    if (!job) return json({ error: 'Endpoint tidak dikenal' }, 404, cors);
    const images = Array.isArray(body.images) ? body.images : [];
    const text = typeof body.text === 'string' ? body.text.slice(0, MAX_TEXT) : '';
    if (images.length > MAX_IMAGES) return json({ error: `Maksimal ${MAX_IMAGES} foto` }, 400, cors);
    if (images.some(b => typeof b !== 'string' || !b || b.length > MAX_B64)) return json({ error: 'Foto tidak valid / terlalu besar' }, 400, cors);
    if (job.needImage ? !images.length : !images.length && !text.trim()) return json({ error: 'Tidak ada foto/teks' }, 400, cors);
    if (!env.ANTHROPIC_API_KEY) return json({ error: 'ANTHROPIC_API_KEY belum di-set di Worker' }, 500, cors);

    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    const content = [
      ...images.map(data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })),
      { type: 'text', text: job.prompt + (text ? `\n\nTeks dari pengguna:\n${text}` : '') },
    ];
    const params = { model, max_tokens: 16000, messages: [{ role: 'user', content }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: job.schema } } };
    if (FALLBACK_MODELS.includes(model)) Object.assign(params, { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });

    try {
      const msg = await client.beta.messages.create(params);
      if (msg.stop_reason === 'refusal') return json({ error: 'Claude menolak memproses gambar ini' }, 422, cors);
      if (msg.stop_reason === 'max_tokens') return json({ error: 'Jawaban Claude terpotong (bon terlalu panjang?)' }, 502, cors);
      const out = msg.content.find(b => b.type === 'text')?.text;
      return json(JSON.parse(out), 200, cors);
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) return json({ error: 'ANTHROPIC_API_KEY ditolak' }, 500, cors);
      if (e instanceof Anthropic.RateLimitError) return json({ error: 'Batas pemakaian Claude tercapai, coba lagi nanti' }, 429, cors);
      if (e instanceof Anthropic.BadRequestError) return json({ error: 'Permintaan ditolak Claude: ' + e.message.slice(0, 160) }, 400, cors);
      if (e instanceof Anthropic.APIConnectionError) return json({ error: 'Tidak bisa menghubungi Claude' }, 502, cors);
      if (e instanceof Anthropic.APIError) return json({ error: `Claude error ${e.status ?? ''}` }, 502, cors);
      if (e instanceof SyntaxError) return json({ error: 'Jawaban Claude bukan JSON valid' }, 502, cors);
      throw e;
    }
  },
};
