// Skema JSON + prompt untuk baca foto. Dipakai app (Ollama) dan Cloudflare Worker (Claude).

const item = (props) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });

export const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    tanggal: { type: 'string', description: 'Tanggal di bon format YYYY-MM-DD, kosong kalau tidak ada' },
    toko: { type: 'string', description: 'Nama toko/penjual, kosong kalau tidak ada' },
    items: {
      type: 'array',
      items: item({
        nama_di_bon: { type: 'string' },
        qty: { type: 'number' },
        satuan: { type: 'string', description: 'apa adanya: kg, g, pack, slop, pcs, btl, ...' },
        harga_satuan: { type: 'number', description: 'Rupiah tanpa titik/koma' },
        total: { type: 'number', description: 'Rupiah tanpa titik/koma' },
        tidak_jelas: { type: 'boolean' },
      }),
    },
    total_bon: { type: 'number', description: 'Total akhir di bon, 0 kalau tidak ada' },
  },
  required: ['tanggal', 'toko', 'items', 'total_bon'],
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
- toko: nama toko/penjual (kosong "" kalau tidak ada).
- items: setiap baris barang. nama_di_bon persis seperti tertulis; qty angka; satuan apa adanya (kg, g, pack, slop, pcs, btl, dll — kalau tidak tertulis isi "pcs"); harga_satuan dan total dalam Rupiah sebagai angka tanpa titik/koma (contoh 45000).
- Abaikan baris diskon/pajak/kembalian/tunai sebagai item, tapi total_bon = total akhir yang dibayar (0 kalau tidak ada).
- Jangan menebak. Kalau angka atau nama tidak terbaca jelas, isi sebisanya dan set tidak_jelas=true.`;

export const RECIPE_PROMPT = `Baca resep masakan (dari gambar dan/atau teks). Kembalikan JSON sesuai skema:
- porsi: jumlah porsi yang dihasilkan resep ini kalau disebut (contoh "untuk 20 porsi"), 0 kalau tidak disebut.
- items: setiap bahan dengan nama, qty (angka; pecahan seperti 1/2 jadi 0.5; koma desimal jadi titik), satuan apa adanya (g, kg, ml, l, sdm, sdt, lembar, pcs, butir, siung, dll).
- Hanya bahan, bukan langkah memasak. Bahan tanpa takaran (mis. "garam secukupnya") tetap dimasukkan dengan qty 0 dan tidak_jelas=true.
- Jangan menebak. Kalau tidak terbaca jelas, set tidak_jelas=true.
- Kalau ada bagian "CATATAN PENGGUNA", itu instruksi, BUKAN bahan. Jangan menghitung sendiri: salin aturannya ke aturan_porsi.
  Contoh "1 kg bahan jadi 8 porsi" → ada=true, jumlah=1, satuan="kg", porsi=8, bahan="". "per 500 g macaroni jadi 5 porsi" → jumlah=500, satuan="g", porsi=5, bahan="macaroni".
  Tanpa aturan seperti itu → ada=false, jumlah=0, satuan="", porsi=0, bahan="".
- qty dan satuan bahan tetap seperti tertulis di resep (jangan dikonversi, jangan dibagi per porsi).`;
