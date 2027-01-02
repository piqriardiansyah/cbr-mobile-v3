/* CBR-Mobile Service Worker - Offline Support */
const CACHE_NAME = 'cbr-mobile-v1.6.1';
const ASSETS = [
  './',
  './index.html',
  './app.js?v=1.6.1',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './logo-bukit-asam.png',
  './logo-ppa.png',
  './logo-ppa-panjang.webp',
  './fonts/open-sauce-sans-latin-400-normal.woff2',
  './fonts/open-sauce-sans-latin-500-normal.woff2',
  './fonts/open-sauce-sans-latin-600-normal.woff2',
  './fonts/open-sauce-sans-latin-700-normal.woff2',
  './fonts/open-sauce-sans-latin-800-normal.woff2',
  './fonts/open-sauce-sans-extra-400-normal.woff2',
  './fonts/open-sauce-sans-extra-500-normal.woff2',
  './fonts/open-sauce-sans-extra-600-normal.woff2',
  './fonts/open-sauce-sans-extra-700-normal.woff2',
  './fonts/open-sauce-sans-extra-800-normal.woff2',
  // CDN libraries (cached after first load)
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js'
];

// Leaflet is lazy-loaded when Tab Peta is first opened
// These URLs are cached runtime in fetch handler, not during install
const LEAFLET_URLS = [
  'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css',
  'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // Cache local assets first; CDN may fail, that's OK
      // cache: 'reload' supaya isinya diambil dari server, bukan dari cache browser yang mungkin lama
      return cache.addAll(ASSETS.slice(0, 20).map((url) => new Request(url, { cache: 'reload' }))).then(() => {
        // Try to cache CDN assets but don't fail install if they error
        return Promise.allSettled(
          ASSETS.slice(20).map((url) => cache.add(url).catch(() => {}))
        );
      });
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Network-first for navigation; cache-first for static
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Map tile requests: cache-first, don't pollute cache aggressively
  const url = req.url;
  const isTile = url.includes('server.arcgisonline.com') || url.includes('tile.openstreetmap.org');

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        // Cache successful GET responses (best effort, skip opaque/error)
        if (res && res.status === 200 && (res.type === 'basic' || res.type === 'cors')) {
          // Tiles: only cache if explicitly visited (runtime cache grows otherwise)
          // Leaflet lib + other CDN: always cache
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        } else if (res && res.status === 200 && isTile) {
          // Opaque tiles — cache as-is for offline viewing of previously visited tiles
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
    })
  );
});
