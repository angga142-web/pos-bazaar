// Service worker: precache semua file → jalan offline. Naikkan VERSION tiap deploy.
const VERSION = 'pos-bazaar-v24';
const FILES = ['./', './index.html', './css/app.css', './js/app.js', './js/core.js', './js/db.js', './js/export.js', './js/printer.js', './js/ai.js', './js/ai-schema.js',
  './vendor/exceljs-4.4.0.min.js', './manifest.webmanifest', './icons/icon-192.png', './img/lasagna.svg', './img/pasta.svg', './img/mac.svg', './img/menu.svg', './icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => req.mode === 'navigate' ? caches.match('./index.html') : Response.error())));
});
