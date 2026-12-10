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
6. **QRIS statis**: upload foto/screenshot QRIS.
7. Lakukan 1–2 transaksi tes → Void → cek stok kembali. (Atau Reset setelah tes.)

## Cara pakai singkat

- **Kasir**: tekan + / − per menu → **QRIS** (layar penuh: nominal besar + QR, tekan *Sudah dibayar*) atau **Tunai** (isi uang diterima → kembalian → Simpan).
  Tombol menu menampilkan *sisa porsi* yang masih bisa dibuat dari stok. Riwayat hari ini + **Void** di bawahnya.
- **Stok**: porsi yang bisa dibuat per menu + bahan pembatas, tabel bahan (merah = sisa < 10%), **+ Stok** untuk belanja tambahan.
- **Laporan**: filter Hari 1 / Hari 2 / Semua, rekonsiliasi QRIS (centang tiap transaksi yang cocok dengan mutasi, isi total mutasi bank → selisih), neraca, export.

## Rumus

- HPP per porsi = Σ(qty resep × harga rata-rata bahan) + bumbu flat.
- Harga rata-rata = **rata-rata tertimbang bergerak**: tiap tambah stok,
  `harga baru = (nilai sisa + total beli) ÷ (sisa + qty beli)`. Pemakaian dinilai dengan harga rata-rata saat transaksi
  (disimpan di transaksi; Void mengembalikan nilai yang sama).
- Laba kotor = omzet − HPP terjual. Laba bersih = laba kotor − biaya operasional − biaya booth.
- Filter per hari: biaya operasional dibagi rata per hari (total ÷ jumlah hari).
- Neraca (posisi saat ini):
  - Awal: kas operasional + persediaan kemasan + persediaan bahan = **modal**.
  - Akhir: kas operasional (− biaya operasional, − belanja stok, − bumbu flat) + kas penjualan + nilai sisa persediaan + deposit booth
    = bagi hasil terutang + modal + laba bersih. Bumbu flat dianggap dibayar dari kas operasional.

## Export Excel (`Bazaar_YYYY-MM-DD.xlsx`)

| Tab | Isi |
| --- | --- |
| Bahan | nama, satuan, stok awal, masuk, terpakai, sisa, harga rata-rata, nilai sisa — **rumus SUMIFS** ke Pembelian & Pemakaian (+ kolom bantu harga awal, kategori) |
| Pembelian | tanggal bon, toko, nama di bon, bahan, qty, satuan, harga satuan, total, id bon |
| Penjualan | timestamp, id, item, total, metode, HPP, status (+ kolom bantu tanggal) |
| Pemakaian | id transaksi, bahan, qty, nilai (void = baris negatif) |
| Rekap Harian | omzet, HPP, laba kotor, QRIS, tunai, biaya operasional, biaya booth, laba bersih per tanggal (rumus) |
| Neraca | awal & akhir (rumus) + cek SEIMBANG |

Di Android file dikirim lewat menu *Bagikan* (WA/Drive); di laptop langsung terunduh.

## Struktur

```
index.html            halaman tunggal
css/app.css           gaya (mobile-first, tombol ≥ 56px)
js/core.js            logika murni: stok, HPP, laporan, neraca (bisa dites di Node)
js/db.js              IndexedDB
js/export.js          Excel / CSV / JSON + Web Share
js/app.js             UI
sw.js                 service worker (offline)
manifest.webmanifest  PWA
vendor/               ExcelJS 4.4.0
```

## Tes lokal

```
python -m http.server 8770
```
Buka `http://localhost:8770/` (service worker hanya aktif di localhost / https).
