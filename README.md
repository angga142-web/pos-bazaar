# POS Bazaar Pasta

Aplikasi kasir web (PWA) untuk bazaar 2 hari: Lasagna, Pasta, Mac n Cheese.
Pembayaran QRIS statis + tunai, stok otomatis dari resep, laporan laba, rekonsiliasi QRIS, neraca, export Excel.

- Static site, tanpa server. Data di **IndexedDB HP kasir**, jalan offline (service worker).
- Tanpa build step: HTML + CSS + vanilla JS (ES modules). ExcelJS 4.4.0 di `vendor/` (versi di-pin, ikut di-cache offline).
- Tidak ada API key / PIN / URL rahasia di repo. Semua diisi di halaman **Pengaturan** dan tersimpan di HP.

## ⚠ Data tersimpan per-device

Semua transaksi, stok, dan pengaturan **hanya ada di HP kasir** (browser Chrome tersebut).
Hapus data Chrome / ganti HP = data hilang. Karena itu **wajib tiap malam**:

1. **Laporan → Excel (.xlsx)** → kirim ke WA/Drive (arsip & laporan).
2. **Pengaturan → Export JSON** → kirim ke WA/Drive (backup untuk dipulihkan dengan **Import JSON**).

## Deploy ke GitHub Pages

1. Buat repo baru di GitHub (mis. `pos-bazaar`, boleh publik — tidak ada rahasia di kode).
2. Dari folder ini:
   ```
   git remote add origin https://github.com/<user>/pos-bazaar.git
   git push -u origin main
   ```
3. GitHub → repo → **Settings → Pages** → Source: *Deploy from a branch* → Branch `main`, folder `/ (root)` → Save.
4. Tunggu ±1 menit, buka `https://<user>.github.io/pos-bazaar/`.
5. Di HP kasir (Chrome Android): buka URL itu → menu ⋮ → **Tambahkan ke layar utama** / **Instal aplikasi**.
6. Buka sekali saat online supaya semua file ter-cache; setelah itu bisa jalan tanpa sinyal.

**Update aplikasi:** setiap mengubah file, naikkan `VERSION` di `sw.js` (mis. `pos-bazaar-v2`) lalu push.
Di HP: buka aplikasi saat online, tutup, buka lagi → versi baru aktif. Data tidak hilang.

Semua path relatif (`./…`) sehingga jalan di subfolder `https://<user>.github.io/<repo>/`.

## Persiapan sebelum hari H

1. **Pengaturan → Acara**: isi *Tanggal hari 1*, *Jumlah hari*, *Kas operasional awal*.
2. **Profil usaha**: nama, info stand/IG, footer struk.
3. **Menu & resep**: harga jual, target porsi, bumbu flat, resep per porsi (sesuaikan chef).
4. **Bahan**: stok awal & harga per satuan sesuai belanja; kategori *bahan* / *kemasan*.
5. **Biaya operasional**: gas & listrik, tenaga.
   Di bagian yang sama: **sewa booth** (model, nominal/persen, dasar persen, dibayar di muka, deposit, biaya lain penyelenggara).
6. **QRIS statis**: upload foto/screenshot QRIS.
7. **Target sales**: jam buka–tutup, target utama per hari, target porsi per menu per hari (di tiap menu), impas (otomatis / override).
8. **Setting Printer**: pilih jalur, lebar kertas, **Hubungkan BLE** → **Tes print** (lihat bagian Printer di bawah).
9. Lakukan 1–2 transaksi tes → Void → cek stok kembali. (Atau Reset setelah tes.)

## Cara pakai singkat

- **Kasir**: tekan + / − per menu → **QRIS** (layar penuh: nominal besar + QR, tekan *Sudah dibayar*) atau **Tunai** (isi uang diterima → kembalian → Simpan).
  Tombol menu menampilkan *sisa porsi* yang masih bisa dibuat dari stok. Riwayat hari ini + **Void** di bawahnya.
- **Stok**: porsi yang bisa dibuat per menu + bahan pembatas, tabel bahan (merah = sisa < 10%), **+ Stok** untuk belanja tambahan.
- **Laporan**: filter Hari 1 / Hari 2 / Semua, rekonsiliasi QRIS (centang tiap transaksi yang cocok dengan mutasi, isi total mutasi bank → selisih), neraca, export.

## Sewa booth (Fase 2)

| Model | Biaya booth |
| --- | --- |
| Flat total | nominal flat |
| Flat per hari | nominal × jumlah hari |
| Bagi hasil | % × omzet (dasar: semua / hanya QRIS / hanya tunai) |
| Flat + % | flat + % × omzet |

- Biaya booth = flat + % × omzet + biaya lain penyelenggara (dihitung real-time).
- *Sudah dibayar di muka*: sewa flat + biaya lain dianggap sudah keluar dari kas operasional. Kalau tidak, ikut masuk setoran.
- **Estimasi setoran ke penyelenggara** = bagi hasil (+ sewa & biaya lain kalau belum dibayar), per hari & total. Yang belum disetor = kewajiban di neraca.
- **Deposit booth** bukan biaya: aset di neraca sampai dicentang *Deposit sudah dikembalikan* (lalu kembali ke kas).
- Filter per hari: sewa flat & biaya lain dibagi rata per hari.

## Target sales (Fase 2)

Banner tipis di atas tombol menu Kasir, hanya pada hari acara, hanya transaksi *ok* hari ini (void mengurangi progres):
1. Belum impas → *Menuju impas: Rp1,8 jt / 2,5 jt — kurang Rp700 rb (±16 porsi lasagna)*.
2. Sudah impas → bar target utama.
3. Target utama tembus → toast *Target tembus!* 3 detik, banner hilang (muncul lagi kalau ada void).

- Impas harian otomatis = (modal belanja + gas + tenaga + sewa flat + biaya lain) ÷ jumlah hari ÷ (1 − % bagi hasil).
  Modal belanja = nilai stok awal + belanja tambahan. Bisa di-override.
- Pace = target × (waktu berjalan ÷ jam buka–tutup). Hijau *Di atas pace*, merah *Ketinggalan … perlu ±N porsi/jam sampai tutup*.
- Badge *kurang N* di tiap tombol menu (target porsi per hari), plus peringatan kalau sisa stok tidak cukup mengejar target.
- Laporan: target vs realisasi per hari, jam impas & jam target utama tercapai.

## Printer struk thermal (Fase 2)

ESC/POS 58 mm (32 karakter) atau 80 mm (48 karakter). Karakter non-ASCII diganti padanannya. Logo opsional (≤384 px, GS v 0).

**Jalur 1 — Bluetooth BLE (Web Bluetooth, Chrome Android):**
1. Nyalakan Bluetooth + Lokasi di HP, nyalakan printer.
2. Pengaturan → Setting Printer → **Hubungkan BLE** → pilih printer dari daftar.
3. **Tes print**. Printer diingat; kalau putus, aplikasi mencoba menyambung ulang otomatis.
   Kalau setelah aplikasi ditutup printer tidak tersambung lagi, tekan **Hubungkan BLE** sekali lagi.

**Jalur 2 — RawBT (printer Bluetooth Classic / non-BLE):**
1. Install [RawBT](https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter) dari Play Store.
2. Pair printer di pengaturan Bluetooth Android, lalu pilih printer di aplikasi RawBT.
3. Di POS pilih jalur **RawBT** (atau biarkan BLE + centang *Auto-fallback ke RawBT*).

- *Auto print struk* (default ON) mencetak setelah tiap transaksi; **🖨** di riwayat = print ulang.
- *Tiket dapur*: item & qty huruf besar, tanpa harga, dicetak setelah struk.
- Print gagal **tidak memblokir kasir**: transaksi tetap tersimpan, muncul toast dengan tombol *Coba lagi*.
- **Pratinjau struk** di Pengaturan untuk cek tata letak tanpa printer.

## Foto bon & resep dengan AI (Fase 3)

Tab **🧾 Belanja**: foto bon (kamera atau galeri, boleh beberapa foto untuk bon panjang) → **Baca bon** → layar **Review**:
- tiap baris dicocokkan ke bahan (otomatis mirip-nama, dan **diingat** untuk bon berikutnya), atau **Bahan baru** / **Abaikan (bukan stok)**;
- satuan beda (mis. `slop` → `pcs`) ditanya sekali "1 slop = … pcs" lalu disimpan sebagai aturan; kg→g dan l→ml otomatis;
- baris kuning = qty × harga ≠ total, tidak jelas di foto, atau konversi belum diisi; selisih total item vs total bon ditampilkan;
- **Simpan ke Stok** baru menambah stok (harga rata-rata tertimbang) + tercatat di Pembelian. Tidak ada yang tersimpan otomatis.
Riwayat bon (dengan thumbnail) ada di bawahnya. Tanpa AI: **Isi bon manual**.

**Resep dari foto / teks**: Pengaturan → Menu → **📷 Resep dari foto / teks**. Isi "resep untuk berapa porsi", tulis resep
(satu bahan per baris, mis. `Daging giling 2 kg`) dan/atau foto resep → **Baca dengan AI** atau **Baca teks (tanpa AI)**.
Qty dibagi jumlah porsi. "Ganti bahan resep lama" mempertahankan kemasan (tray, sfork, …). Bahan baru dibuat dengan stok 0 & harga 0 —
isi stok awal & harganya di Pengaturan → Bahan.

Urutan provider diatur di **Pengaturan → Setting AI Seraya** (utama + fallback otomatis). URL & PIN hanya disimpan di HP, PIN tidak ikut Export JSON.

### A. Ollama di PC (gratis, utama)

1. Install [Ollama](https://ollama.com) di PC. Model vision default (sudah terpasang di PC ini; di PC lain unduh dulu):
   ```
   ollama pull qwen3-vl:8b-instruct-q4_K_M
   ```
2. Izinkan halaman GitHub Pages memanggil Ollama — set environment variable (Windows: *Edit the system environment variables*):
   ```
   OLLAMA_ORIGINS=https://<user>.github.io
   ```
   lalu **restart Ollama** (keluar dari tray, buka lagi).
3. Install [Tailscale](https://tailscale.com) di PC **dan** HP, login akun yang sama. Di admin console Tailscale aktifkan **MagicDNS** dan **HTTPS Certificates**.
4. Di PC, buka HTTPS ke Ollama di jaringan Tailscale (port 1234, hanya tailnet — **jangan** pakai Funnel):
   ```
   tailscale serve --bg --https=1234 http://127.0.0.1:11434
   ```
   Pakai port sendiri (1234) supaya tidak menimpa layanan lain yang sudah di-serve di port 443.
   Alamatnya mis. `https://nama-pc.tailXXXX.ts.net:1234` (lihat `tailscale serve status`).
5. Di POS: Pengaturan → Setting AI Seraya → **Base URL** = alamat itu, Model `qwen3-vl:8b-instruct-q4_K_M`, Timeout 180 → **Tes koneksi Ollama**.
   Pertama kali, Chrome di HP menanyakan izin **akses perangkat di jaringan lokal** → pilih **Izinkan**
   (kalau terlanjur ditolak: ikon gembok di address bar → Setelan situs → Akses jaringan lokal → Izinkan).

PC harus menyala & Tailscale aktif di HP selama bazar. Satu foto bon ±20–90 detik tergantung GPU.

### B. Claude via Cloudflare Worker (fallback berbayar per pemakaian)

Lihat [`worker/README.md`](worker/README.md): `npm install`, ganti `<user>` di `wrangler.toml`,
`npx wrangler secret put ANTHROPIC_API_KEY`, `npx wrangler secret put POS_PIN`, `npx wrangler deploy`.
Lalu isi **URL Worker** + **PIN** di Pengaturan → **Tes Worker**. Model default `claude-sonnet-5-5`.

### Tes fallback

Matikan PC (atau isi Base URL Ollama yang salah) → Baca bon → muncul toast "Pakai fallback…" dan Review bertanda "dibaca Claude (Worker)".

## Rumus

- HPP per porsi = Σ(qty resep × harga rata-rata bahan) + bumbu flat.
- Harga rata-rata = **rata-rata tertimbang bergerak**: tiap tambah stok,
  `harga baru = (nilai sisa + total beli) ÷ (sisa + qty beli)`. Pemakaian dinilai dengan harga rata-rata saat transaksi
  (disimpan di transaksi; Void mengembalikan nilai yang sama).
- Laba kotor = omzet − HPP terjual. Laba bersih = laba kotor − biaya operasional − biaya booth.
- Filter per hari: biaya operasional dibagi rata per hari (total ÷ jumlah hari).
- Neraca (posisi saat ini):
  - Awal: kas operasional + persediaan kemasan + persediaan bahan + deposit booth = **modal**.
  - Akhir: kas operasional (− biaya operasional, − belanja stok, − bumbu flat, − sewa di muka, + deposit kembali) + kas penjualan
    + nilai sisa persediaan + deposit booth = setoran penyelenggara terutang + modal + laba bersih.
    Bumbu flat dianggap dibayar dari kas operasional.

## Export Excel (`Bazaar_YYYY-MM-DD.xlsx`)

| Tab | Isi |
| --- | --- |
| Bahan | nama, satuan, stok awal, masuk, terpakai, sisa, harga rata-rata, nilai sisa — **rumus SUMIFS** ke Pembelian & Pemakaian (+ kolom bantu harga awal, kategori) |
| Pembelian | tanggal bon, toko, nama di bon, bahan, qty, satuan, harga satuan, total, id bon |
| Penjualan | timestamp, id, item, total, metode, HPP, status (+ kolom bantu tanggal) |
| Pemakaian | id transaksi, bahan, qty, nilai (void = baris negatif) |
| Rekap Harian | omzet, HPP, laba kotor, QRIS, tunai, biaya operasional, biaya booth, laba bersih, setoran ke penyelenggara per tanggal (rumus) |
| Neraca | awal & akhir termasuk deposit & setoran terutang (rumus) + cek SEIMBANG |

Di Android file dikirim lewat menu *Bagikan* (WA/Drive); di laptop langsung terunduh.

## Struktur

```
index.html            halaman tunggal
css/app.css           gaya (mobile-first, tombol ≥ 56px)
js/core.js            logika murni: stok, HPP, laporan, neraca (bisa dites di Node)
js/db.js              IndexedDB
js/export.js          Excel / CSV / JSON + Web Share
js/printer.js         struk ESC/POS, Web Bluetooth, RawBT
js/ai.js              baca foto: kompres, Ollama, Worker, fallback
js/ai-schema.js       skema JSON + prompt (dipakai app & Worker)
js/app.js             UI
sw.js                 service worker (offline)
manifest.webmanifest  PWA
vendor/               ExcelJS 4.4.0
worker/               Cloudflare Worker (Claude) — tidak ikut di-serve sebagai app
```

## Tes lokal

```
python -m http.server 8770
```
Buka `http://localhost:8770/` (service worker hanya aktif di localhost / https).
