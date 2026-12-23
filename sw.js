/* 포천초 씽씽체육 — 간단한 오프라인 캐시 (network-first) */
const CACHE_NAME = 'pocheon-singsing-pe-v19';
const ASSETS = ['./', './index.html', './style.css?v=19', './app.js?v=19', './manifest.json?v=19', './logo.png', './school-logo.png?v=19', './teacher.jpg?v=19', './icon-192.png?v=19', './icon-512.png?v=19', './icon-180.png?v=19', './og-preview.png?v=19'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(event.request).then((hit) => hit || caches.match('./index.html'))
      )
  );
});
