// Service worker : application disponible hors ligne, données toujours rechargées en priorité.
const VERSION = 'mos-v1';
const SHELL = ['./', 'index.html', 'app/style.css', 'app/app.js', 'app/engine.js', 'app/config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/favicon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isData = url.pathname.includes('/data/') || url.pathname.includes('/config/');
  if (isData || e.request.mode === 'navigate') {
    // réseau d'abord : on veut les données du jour ; cache en secours hors ligne
    e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(url.pathname, copy)); return r; })
      .catch(() => caches.match(url.pathname).then(r => r || caches.match(e.request))));
    return;
  }
  // fichiers de l'application : cache puis mise à jour en arrière-plan
  e.respondWith(caches.match(e.request).then(hit => {
    const net = fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); } return r; }).catch(() => hit);
    return hit || net;
  }));
});
