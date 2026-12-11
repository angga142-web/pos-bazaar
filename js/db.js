// IndexedDB sederhana: store 'kv' (pengaturan), 'tx' (transaksi), 'purchases' (stok masuk), 'bons' (riwayat foto bon)
const DB_NAME = 'pos-bazaar', VER = 2;
let dbp;

function open() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      if (!d.objectStoreNames.contains('tx')) d.createObjectStore('tx', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('purchases')) d.createObjectStore('purchases', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('bons')) d.createObjectStore('bons', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

async function run(store, mode, fn) {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export const getKV = (k) => run('kv', 'readonly', s => s.get(k));
export const setKV = (k, v) => run('kv', 'readwrite', s => s.put(v, k));
export const all = (store) => run(store, 'readonly', s => s.getAll());
export const put = (store, v) => run(store, 'readwrite', s => s.put(v));
export const del = (store, key) => run(store, 'readwrite', s => s.delete(key));
export const clear = (store) => run(store, 'readwrite', s => s.clear());
export async function replaceAll(store, rows) {
  return run(store, 'readwrite', s => { s.clear(); for (const r of rows) s.put(r); });
}
export async function persist() {
  try { return await navigator.storage?.persist?.(); } catch { return false; }
}
