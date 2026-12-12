// Saathi service worker: the app shell opens offline, so a student on a patchy
// connection still sees their saved profile, plan and progress.
// Network first, cache as fallback: a new deploy is never hidden behind stale files.
// API calls are never cached (they carry personal data and must be fresh).
const CACHE = 'saathi-shell-v6';
const SHELL = [
  '/', '/app.css', '/app.js', '/recorder.js', '/graph.js', '/coach.js', '/aptitude-bank.js', '/practice-bank.js', '/readiness.js', '/favicon.svg', '/manifest.webmanifest',
  '/icon-192.png', '/fonts/BricolageGrotesque-latin.woff2', '/fonts/PublicSans-latin.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request);
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    } catch {
      const hit = await caches.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      if (e.request.mode === 'navigate') return caches.match('/');
      throw new Error('offline');
    }
  })());
});
