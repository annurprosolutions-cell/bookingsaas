// Service worker Annur Booking (F-13, IPD 6.1)
// - Shell statik (CSS, JS, fon, ikon) dicache; laman HTML guna rangkaian dahulu, cache sebagai sandaran luar talian.
// - TIDAK sekali-kali cache /api/*, /bcl/*, /platform/* atau respons yang bukan 200 / hasil redirect.
const VERSI = '0.10.3';
const SHELL = 'annur-shell-' + VERSI;
const HALAMAN = 'annur-halaman-' + VERSI;
const PRECACHE = [
  '/css/app.css',
  '/css/studio.css',
  '/css/admin.css',
  '/fonts/inter-400.woff2',
  '/fonts/inter-600.woff2',
  '/fonts/inter-700.woff2',
  '/icons/sprite.svg',
  '/icons/icon-192.png',
  '/icons/favicon-32.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(SHELL)
      .then((c) => Promise.all(PRECACHE.map((u) => fetch(u).then((r) => (r.ok && !r.redirected ? c.put(u, r) : null)).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('annur-') && k !== SHELL && k !== HALAMAN).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const bolehCache = (r) => r && r.ok && r.status === 200 && !r.redirected && r.type === 'basic';

function jangan(url) {
  return url.pathname.startsWith('/api/') || url.pathname.startsWith('/bcl/') || url.pathname.startsWith('/platform') || url.pathname === '/sw.js' || url.searchParams.has('demo');
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || jangan(url)) return;

  if (req.mode === 'navigate') {
    // Rangkaian dahulu supaya config studio sentiasa terkini; cache hanya bila tiada rangkaian
    e.respondWith(
      fetch(req)
        .then((r) => {
          if (bolehCache(r)) {
            const salin = r.clone();
            caches.open(HALAMAN).then((c) => c.put(req, salin));
          }
          return r;
        })
        .catch(async () => (await caches.match(req, { cacheName: HALAMAN })) || new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Luar talian</title><p style="font-family:sans-serif;padding:24px">Tiada sambungan internet. Sila cuba lagi bila sambungan pulih.</p>', { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } }))
    );
    return;
  }

  // Aset statik: cache dahulu, kemas kini di latar (stale-while-revalidate)
  if (/\.(css|js|mjs|woff2|svg|png|webmanifest)$/.test(url.pathname)) {
    e.respondWith(
      caches.open(SHELL).then(async (c) => {
        const ada = await c.match(req);
        const baru = fetch(req)
          .then((r) => {
            if (bolehCache(r)) c.put(req, r.clone());
            return r;
          })
          .catch(() => ada);
        return ada || baru;
      })
    );
  }
});
