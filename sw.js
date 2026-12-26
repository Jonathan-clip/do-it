const C = 'doit-v3';
const FILES = ['./', 'index.html', 'styles.css', 'spatial.css', 'app.js', 'manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || /\.mp3$/.test(new URL(e.request.url).pathname) || new URL(e.request.url).origin !== location.origin) return;
  // always revalidate with the server (GitHub Pages caches for 10 minutes), fall back to the cache when offline
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request)));
});

// Push from the cloud function (FCM data message): show it, and open the app when tapped
self.addEventListener('push', e => {
  let p = {}; try { const j = e.data ? e.data.json() : {}; p = j.data || j.notification || j; } catch (x) { try { p = { body: e.data.text() }; } catch (y) {} }
  e.waitUntil(self.registration.showNotification(p.title || 'Do It', { body: p.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: p.tag || 'doit-morning', data: { url: p.url || './' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => { const c = cs.find(x => 'focus' in x); return c ? c.focus() : self.clients.openWindow((e.notification.data && e.notification.data.url) || './'); }));
});
