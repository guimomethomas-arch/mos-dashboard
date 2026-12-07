// Service worker : application disponible hors ligne, données toujours rechargées en priorité.
// VERSION est remplacée au déploiement par une empreinte des fichiers de l'appli (voir .github/workflows/update.yml) :
// toute modification du code installe automatiquement la nouvelle version sur les téléphones.
const VERSION = 'mos-v2';
const SHELL = ['./', 'index.html', 'app/style.css', 'app/app.js', 'app/engine.js', 'app/config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/favicon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(async ks => {
    await Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
    // La toute première version (mos-v1) ne se rechargeait pas d'elle-même : on recharge une fois les pages ouvertes.
    if (ks.includes('mos-v1')) for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
  }));
});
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
