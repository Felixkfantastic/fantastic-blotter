/* Keeps the app opening with no signal. Serves the saved copy at once, then refreshes it quietly,
   so a new deployment shows up the second time you open the app. */
const CACHE = 'blotter-v2';
const SHELL = ['/', '/styles.css', '/core.js', '/store.js', '/app.js', '/manifest.webmanifest',
  '/fonts/besley.woff2', '/fonts/libre-franklin.woff2', '/icons/icon-192.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  // Your journal itself is never cached here: only the app's own files.
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const saved = await cache.match(event.request);
    const fresh = fetch(event.request).then(response => {
      if (response.ok) cache.put(event.request, response.clone());
      return response;
    });
    if (saved) { fresh.catch(() => {}); return saved; }
    return fresh;
  }));
});
