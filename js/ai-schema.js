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
- tanggal: tanggal transaksi format YYYY-MM-DD (kosong "" kalau tidak ada).
- toko: nama toko/penjual (kosong "" kalau tidak ada). kontak_supplier: telepon/alamat/email toko kalau tertulis.
- no_po: nomor PO (bisa tertulis "Customer PO", "PO No", "No. PO"). no_surat_jalan: nomor surat jalan (bisa "No. SJ", "Surat Jalan", "DO", "Delivery Order"). Kosong "" kalau tidak ada.
- pajak: total PPN/pajak yang tertulis di bon (angka Rupiah), 0 kalau tidak ada. kode_barang per item: kode/SKU/PLU kalau tertulis, kosong kalau tidak.
- items: setiap baris barang. nama_di_bon persis seperti tertulis; qty angka; satuan apa adanya (kg, g, pack, slop, pcs, btl, dll — kalau tidak tertulis isi "pcs"); harga_satuan dan total dalam Rupiah sebagai angka tanpa titik/koma (contoh 45000).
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
