// Skema JSON + prompt untuk baca foto. Dipakai app (Ollama) dan Cloudflare Worker (Claude).

const item = (props) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });

export const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    tanggal: { type: 'string', description: 'Tanggal di bon format YYYY-MM-DD, kosong kalau tidak ada' },
    toko: { type: 'string', description: 'Nama toko/penjual, kosong kalau tidak ada' },
    kontak_supplier: { type: 'string', description: 'Telepon / alamat / email toko di bon, kosong kalau tidak ada' },
    no_po: { type: 'string', description: 'Nomor PO / purchase order, kosong kalau tidak ada' },
    no_surat_jalan: { type: 'string', description: 'Nomor surat jalan / delivery order, kosong kalau tidak ada' },
    pajak: { type: 'number', description: 'Total pajak (PPN dll) di bon dalam Rupiah, 0 kalau tidak ada' },
    items: {
      type: 'array',
      items: item({
        nama_di_bon: { type: 'string' },
        kode_barang: { type: 'string', description: 'Kode / SKU / PLU / barcode barang di bon, kosong kalau tidak ada' },
        qty: { type: 'number' },
        satuan: { type: 'string', description: 'apa adanya: kg, g, pack, slop, pcs, btl, ...' },
        harga_satuan: { type: 'number', description: 'Rupiah tanpa titik/koma' },
        total: { type: 'number', description: 'Rupiah tanpa titik/koma' },
        tidak_jelas: { type: 'boolean' },
      }),
    },
    total_bon: { type: 'number', description: 'Total akhir di bon, 0 kalau tidak ada' },
  },
  required: ['tanggal', 'toko', 'kontak_supplier', 'no_po', 'no_surat_jalan', 'pajak', 'items', 'total_bon'],
  additionalProperties: false,
};

export const RECIPE_SCHEMA = {
  type: 'object',
  properties: {
    porsi: { type: 'number', description: 'Jumlah porsi yang dihasilkan resep, 0 kalau tidak disebut' },
    aturan_porsi: item({ // dari catatan pengguna; hitungannya dikerjakan aplikasi, bukan AI
      ada: { type: 'boolean', description: 'true kalau catatan pengguna menyebut hasil porsi per jumlah bahan' },
      jumlah: { type: 'number', description: 'Jumlah bahan acuan, mis. 1 dari "1 kg bahan jadi 8 porsi"' },
      satuan: { type: 'string', description: 'Satuan acuan: g, kg, ml, l, ons' },
      porsi: { type: 'number', description: 'Porsi yang dihasilkan per jumlah acuan itu' },
      bahan: { type: 'string', description: 'Nama bahan acuan kalau disebut (mis. "per kg macaroni"), kosong kalau semua bahan' },
    }),
    items: {
      type: 'array',
      items: item({
        nama: { type: 'string' },
        qty: { type: 'number' },
        satuan: { type: 'string' },
        pengali: { type: 'number', description: 'Angka setelah "x" di baris itu (mis. "400 gr x 3" → 3), 1 kalau tidak ada' },
        tidak_jelas: { type: 'boolean' },
      }),
    },
  },
  required: ['porsi', 'aturan_porsi', 'items'],
  additionalProperties: false,
};

export const RECEIPT_PROMPT = `Baca struk/nota belanja pada gambar ini (bisa struk minimarket cetak atau nota tulisan tangan).
Kembalikan JSON sesuai skema:
- tanggal: tanggal transaksi format YYYY-MM-DD (kosong "" kalau tidak ada). Bon Indonesia menulis tanggal HARI/BULAN/TAHUN: "11/12/2026" = 11 Desember 2026 → "2026-12-11".
- toko: nama toko/penjual (kosong "" kalau tidak ada). kontak_supplier: telepon/alamat/email toko kalau tertulis.
- no_po: nomor PO (bisa tertulis "Customer PO", "PO No", "No. PO"). no_surat_jalan: nomor surat jalan (bisa "No. SJ", "Surat Jalan", "DO", "Delivery Order"). Kosong "" kalau tidak ada.
- pajak: total PPN/pajak yang tertulis di bon (angka Rupiah), 0 kalau tidak ada. kode_barang per item: kode/SKU/PLU kalau tertulis, kosong kalau tidak.
- items: setiap baris barang. nama_di_bon persis seperti tertulis; qty angka; satuan = satuan dari qty (kg, g, pack, slop, pcs, btl, dll — kalau tidak tertulis isi "pcs"); harga_satuan dan total dalam Rupiah sebagai angka tanpa titik/koma (contoh 45000).
  Barang timbangan (nama berisi "/KG" atau qty desimal seperti 0.550) → satuan="kg".
  Ukuran isi kemasan di nama ("250gr", "1 kg", "500 ML") BUKAN satuan: biarkan di nama_di_bon, satuan="pcs". Contoh 4× "Daging Giling 250gr" → qty=4, satuan="pcs".
- Barang yang sama bisa tercetak beberapa baris (di-scan berkali-kali). Hitung SEMUA baris: gabung jadi satu item dengan qty = jumlah baris dan total = jumlah semua barisnya. Jangan ada baris terlewat; cocokkan dengan "Jumlah barang" kalau tertulis.
- Abaikan baris diskon/pajak/kembalian/tunai sebagai item.
- total_bon = jumlah AKHIR yang dibayar SETELAH pajak & diskon (biasanya "Nilai yang harus dibayar", "Grand total", "Total bayar", "Total").
  BUKAN subtotal sebelum pajak ("Jumlah harga jual", "Subtotal", "DPP", "Nilai sebelum pajak"). 0 kalau tidak ada.
- Jangan menebak angka. tidak_jelas=true hanya kalau nama atau angka di baris itu benar-benar tidak terbaca / ragu; baris yang terbaca jelas → false.`;

export const RECIPE_PROMPT = `Baca resep masakan (dari gambar dan/atau teks). Kembalikan JSON sesuai skema:
- porsi: jumlah porsi yang dihasilkan resep ini kalau disebut (contoh "untuk 20 porsi"), 0 kalau tidak disebut.
- items: setiap bahan dengan nama, qty (angka; pecahan seperti 1/2 jadi 0.5; koma desimal jadi titik), satuan apa adanya (g, kg, ml, l, sdm, sdt, lembar, pcs, butir, siung, dll).
- Kalau takaran ditulis dengan pengali, mis. "400 gr x 3" atau "1 liter x3": qty=400, satuan="gr", pengali=3. Jangan dikalikan sendiri. Tanpa pengali → pengali=1.
- Judul bagian (mis. "Saus Bechamel", "Isian") bukan bahan; abaikan.
- Hanya bahan, bukan langkah memasak. Bahan tanpa takaran (mis. "garam secukupnya") tetap dimasukkan dengan qty 0 dan tidak_jelas=true.
- Tulisan tangan bisa kurang jelas: tebak nama bahan masakan yang paling masuk akal dan tulis dengan ejaan yang benar
  (mis. "Susu UAT" → "Susu UHT", "Mozarela" → "Mozzarella", "Tepung Terigo" → "Tepung terigu"). Set tidak_jelas=true hanya kalau tebakan nama atau angkanya masih ragu.
- Kalau ada bagian "CATATAN PENGGUNA", itu instruksi, BUKAN bahan. Jangan menghitung sendiri: salin aturannya ke aturan_porsi.
  Contoh "1 kg bahan jadi 8 porsi" → ada=true, jumlah=1, satuan="kg", porsi=8, bahan="". "per 500 g macaroni jadi 5 porsi" → jumlah=500, satuan="g", porsi=5, bahan="macaroni".
  Tanpa aturan seperti itu → ada=false, jumlah=0, satuan="", porsi=0, bahan="".
- qty dan satuan bahan tetap seperti tertulis di resep (jangan dikonversi, jangan dibagi per porsi).`;

export const MATCH_PROMPT = `Kamu membantu mencatat stok usaha makanan (pasta). Cocokkan tiap BARANG (dari bon belanja / resep) ke salah satu BAHAN di daftar stok.
- barang: salin nama BARANG baris itu persis (untuk cek urutan).
- nama_bahan: nama umum barang itu dalam bahasa Indonesia tanpa merek & ukuran (mis. "BAWANG P.KATING 500G" → "Bawang putih", "WW OREGANO @200 GRAM" → "Oregano", "BAWANG BOMBAY/KG" → "Bawang bombay", "D/M SPAGHETI PCH 1KG" → "Spaghetti").
- bahan_id: id bahan yang paling cocok. Perhatikan sinonim, jenis, dan bentuk; abaikan merek & ukuran kemasan.
  Contoh: "Pasta Elbows" / "Makaroni" → Macaroni; "Spaghetti" / "Fettuccine" → pasta panjang; "Keju Mozarela" → Mozzarella; "Sendok garpu" / "Sfork" → Sfork; "Kantong kresek" → Plastik.
- Daftar bahan juga berisi KEMASAN (kategori kemasan: tray, cup, sendok, plastik, dll). Barang kemasan → cocokkan ke kemasan itu, bukan diabaikan.
- Cocokkan hanya kalau BAHANNYA sama. Jenis berbeda = bahan berbeda: bawang bombay ≠ bawang putih ≠ bawang merah, lada ≠ garam, oregano ≠ parsley. Ragu → "__baru".
- Bon sering menyingkat: "BAWANG P." / "BWG PTH" = bawang putih, "BWG M." = bawang merah, "D/M" = Del Monte, "KATING" = jenis bawang putih, "PIPA" / "ELBOW" = makaroni.
- "__baru": bahan masakan atau kemasan jualan yang TIDAK ada di daftar (mis. bawang, minyak, bumbu, kotak baru).
- "__abaikan": hanya kalau jelas bukan bahan masakan dan bukan kemasan jualan (mis. bensin, parkir, alat tulis, sabun cuci).
- alasan: singkat (maks 10 kata), bahasa Indonesia.`;

export const ISI_PROMPT = `Untuk tiap baris, perkirakan isi kemasan barang dalam satuan bahan stok. Pakai pengetahuan umum produk di Indonesia.
- gram_per_satuan_bahan: berat SATU satuan bahan dalam gram — bukan berat seluruh kemasan (mis. 1 lembar lasagna kering ±18-20 g, 1 butir telur ±60 g, 1 slice keju ±20 g). 0 kalau tidak relevan / tidak tahu.
- isi_per_satuan_bon: kalau tahu langsung jumlahnya tanpa berat (mis. 1 slop sendok = 10 pcs? 1 tray telur = 30 butir, 1 pack isi 50 pcs kalau tertulis), isi angkanya. 0 kalau tidak tahu.
- alasan: singkat (maks 10 kata). Jangan menghitung pembagian sendiri.`;

export const CEK_HARGA_PROMPT = `Kamu memeriksa data stok usaha pasta di Indonesia. Untuk tiap bahan ada harga per SATU satuan (per g, per ml, per pcs, per lembar, ...).
Tandai HANYA bahan yang harganya jelas tidak wajar untuk harga pasar Indonesia (kira-kira >5× terlalu mahal atau terlalu murah), atau satuannya janggal untuk barang itu.
Patokan kasar: daging giling ±Rp100-180/g, keju ±Rp80-250/g, pasta kering ±Rp20-60/g, lasagna sheet kering ±Rp800-2.000/lembar, susu ±Rp15-30/ml, bumbu kering ±Rp100-600/g, kemasan ±Rp300-5.000/pcs.
- wajar_min / wajar_max: rentang harga wajar per SATU satuan itu dalam Rupiah (angka).
- masalah: singkat (maks 12 kata). Bahan yang wajar jangan dimasukkan. Kalau semua wajar, hasil kosong.`;
