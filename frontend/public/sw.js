// Attendly service worker.
//
// Caching rules (API requests are never cached, so attendance and financial data are always live):
// - Page navigations: answered from the cached app shell (index.html) immediately, so the PWA opens
//   instantly and works offline; the shell is refreshed from the network in the background, so the next
//   launch uses the latest deployment. If a deployment removed a page file the old shell still refers to,
//   the app's chunk-error recovery reloads once and picks up the refreshed shell.
// - /assets/*: fingerprinted (content-hashed) files never change, so cache-first.
// - Other same-origin static files (icons, manifest): stale-while-revalidate.
//
// Bump CACHE_NAME to discard every previously cached response (old caches are deleted on activate).
const CACHE_NAME = 'attendly-v5';
const SHELL_URL = '/index.html';

const PRECACHE_URLS = [
  SHELL_URL,
  '/manifest.json',
  '/favicon.ico',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

const isCacheable = (response) => response && response.ok && response.type === 'basic';

const refreshShell = () =>
  fetch(SHELL_URL, { cache: 'no-store' })
    .then(async (response) => {
      if (isCacheable(response)) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(SHELL_URL, response.clone());
      }
      return response;
    });

const handleNavigation = async (event) => {
  const cached = await caches.match(SHELL_URL);
  const refresh = refreshShell();
  if (cached) {
    event.waitUntil(refresh.catch(() => {}));
    return cached;
  }
  try {
    return await refresh;
  } catch {
    return new Response('Attendly is offline and has not been opened on this device yet.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
};

const handleAsset = async (request) => {
  const cached = await caches.match(request);
  if (cached) return cached;
  let response = await fetch(request);
  if (!response.ok) {
    // Fingerprinted files are served with a one-year immutable Cache-Control, so a transient error response
    // could otherwise be reused from the browser's HTTP cache. Retry once straight from the network.
    response = await fetch(request, { cache: 'reload' });
  }
  if (isCacheable(response)) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
  }
  return response;
};

const handleStatic = async (event) => {
  const cached = await caches.match(event.request);
  const network = fetch(event.request).then(async (response) => {
    if (isCacheable(response)) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(event.request, response.clone());
    }
    return response;
  });
  if (cached) {
    event.waitUntil(network.catch(() => {}));
    return cached;
  }
  return network;
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(handleAsset(request));
  } else {
    event.respondWith(handleStatic(event));
  }
});
