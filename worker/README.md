# Worker AI (Claude) — fallback baca foto bon & resep

Cloudflare Worker gratis yang menerima foto dari POS, memanggil Claude (vision), lalu mengembalikan JSON yang sama dengan Ollama.
Foto **tidak disimpan** di Worker. API key & PIN disimpan sebagai *secret* Cloudflare, bukan di repo.

| Endpoint | Body | Hasil |
| --- | --- | --- |
| `POST /parse-receipt` | `{pin, images:[base64 JPEG]}` | `{tanggal, toko, items[], total_bon}` |
| `POST /parse-recipe` | `{pin, images:[…], text}` | `{porsi, items[]}` |
| `POST /check` | `{pin}` | `{ok, model}` — tes dari Pengaturan POS |
| `GET /health` | — | `{ok:true}` |

CORS hanya untuk origin di `ALLOWED_ORIGIN` (GitHub Pages kamu).

## Deploy (gratis)

1. Daftar/masuk [Cloudflare](https://dash.cloudflare.com) (plan Free cukup).
2. Buat API key Claude di [Claude Console](https://platform.claude.com) → *API Keys* (perlu saldo/credit).
3. Di folder `worker/`:
   ```
   npm install
   npx wrangler login
   ```
4. Edit `wrangler.toml`: ganti `<user>` di `ALLOWED_ORIGIN` dengan username GitHub (mis. `https://budi.github.io`).
   Model default `claude-sonnet-5-5` (ganti di `CLAUDE_MODEL` kalau perlu).
5. Simpan rahasia (diketik saat diminta, tidak masuk file):
   ```
   npx wrangler secret put ANTHROPIC_API_KEY
   npx wrangler secret put POS_PIN
   ```
   `POS_PIN` = PIN bebas (mis. 6–8 digit) yang juga diisi di Pengaturan POS.
6. Deploy:
   ```
   npx wrangler deploy
   ```
   Catat URL-nya, mis. `https://pos-bazaar-ai.<akun>.workers.dev`.
7. Di POS: **Pengaturan → Baca foto (AI)** → isi *URL Worker* + *PIN* → **Tes Worker**.

## Catatan

- Untuk model yang mendukungnya (`claude-sonnet-5-5`, dll.), Worker memakai *server-side refusal fallback* (`fallbacks: "default"`):
  kalau model menolak sebuah gambar, Claude otomatis mencoba ulang dengan model lain dalam request yang sama.
- Biaya: dibayar per token di akun Claude Console. Satu bon ±1–3 foto biasanya beberapa ribu token.
- Cek log: `npx wrangler tail`.
