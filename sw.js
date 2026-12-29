'use strict';
const VERSION = '2.0.0';
const PREFIX = 'nummernklar-' + encodeURIComponent(self.registration.scope) + '-';
const CACHE = PREFIX + VERSION;
const ASSETS = [
  './', './index.html', './styles.css', './engine.js', './app.js', './pwa.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png',
  './vendor/tesseract.min.js', './vendor/worker.min.js', './vendor/tesseract-core-lstm.js',
  './vendor/tesseract-core-lstm.wasm', './vendor/eng.traineddata'
];
const allowed = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      await Promise.all(ASSETS.map(async path => {
        const url = new URL(path, self.registration.scope);
        const response = await fetch(new Request(url, { cache: 'reload', credentials: 'same-origin' }));
        if (!response.ok || response.redirected) throw new Error('Offline-Datei konnte nicht gespeichert werden: ' + path);
        if (/\.(?:js|wasm|traineddata|png|webmanifest)$/.test(url.pathname) && /text\/html/i.test(response.headers.get('content-type') || '')) throw new Error('Unerwartete HTML-Antwort: ' + path);
        await cache.put(url.href, response);
      }));
    } catch (error) { await caches.delete(CACHE); throw error; }
    // Updates wait for the user or for all old windows to close. No automatic
    // reload, which would discard unsaved OCR results.
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => { if (event.data?.type === 'ACTIVATE_UPDATE') self.skipWaiting(); });
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Only application resources are cached. Customer pictures, OCR results,
  // arbitrary URLs and non-GET requests are never added to Cache Storage.
  url.search = ''; url.hash = '';
  if (!allowed.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(url.href);
    if (cached) return cached;
    return fetch(request);
  })());
});
