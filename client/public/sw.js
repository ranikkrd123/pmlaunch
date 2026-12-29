// Keeps the app's own files on the device, so it starts fast and shows a friendly screen without internet.
// Requests to /api (lessons, answers, videos, sign-in) are never handled or stored here.
const CACHE = 'training-app-v1';
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const isHtml = (r) => (r.headers.get('content-type') ?? '').includes('text/html');
async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = await fetch(request);
    if (fresh.ok && !fresh.redirected && isHtml(fresh)) await cache.put('/', fresh.clone());
    return fresh;
  } catch (e) { return (await cache.match('/')) ?? Promise.reject(e); }
}
async function asset(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const fresh = await fetch(request);
  if (fresh.ok && !isHtml(fresh)) {
    await cache.put(request, fresh.clone());
    const old = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith('/assets/'));
    await Promise.all(old.slice(0, Math.max(0, old.length - 150)).map((r) => cache.delete(r))); // files of earlier versions
  }
  return fresh;
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api')) return;
  if (e.request.mode === 'navigate') e.respondWith(page(e.request));
  else if (url.pathname.startsWith('/assets/')) e.respondWith(asset(e.request)); // names change with the content
  else if (SHELL.includes(url.pathname)) e.respondWith(fetch(e.request).catch(async () => (await caches.match(e.request)) ?? Response.error()));
});
