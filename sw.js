// Файли застосунку: спочатку мережа, кеш лише як запас для офлайну.
// Тому після оновлення на GitHub не треба вручну міняти версію кешу.
const CACHE_NAME = 'meow-v26';
const APP_FILES = ['./', './index.html', './theme.js', './app.js', './icons.js', './game.js', './cat.js', './achievements.js', './period.js', './invest-math.js', './recap.js', './pko.js', './capital.js', './jar.js', './invest.js', './styles.css', './fonts/onest-cyrillic.woff2', './fonts/onest-latin.woff2', './fonts/onest-latin-ext.woff2', './manifest.json', './icons/icon-192.png', './icons/icon-512.png', './icons/icon.svg', './icons/apple-touch-icon.png'];
const CDN_HOSTS = ['cdn.jsdelivr.net'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function fetchAndStore(request, options) {
  const response = await fetch(request, options);
  if (response.ok || response.type === 'opaque') {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
  }
  return response;
}

async function networkFirst(request) {
  try {
    return await fetchAndStore(request, { cache: 'no-cache' });
  } catch (error) {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request) {
  return (await caches.match(request)) || fetchAndStore(request);
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin) event.respondWith(networkFirst(event.request));
  else if (CDN_HOSTS.includes(url.hostname)) event.respondWith(cacheFirst(event.request));
});
