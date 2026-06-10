const CACHE = 'pwa-notes-v1';
const PRECACHE = ['/', '/app.js', '/style.css', '/manifest.json'];

// ─── Install: pre-cache shell ─────────────────────────────────────────────────
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

// ─── Activate: clean old caches ───────────────────────────────────────────────
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// ─── Fetch: network-first for API, cache-first for assets ────────────────────
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith('/api/') || url.protocol === 'ws:') return;

  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const clone = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, clone));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});

// ─── Push notification received ───────────────────────────────────────────────
self.addEventListener('push', (e) => {
  const { title, body } = e.data?.json() ?? { title: 'PWA Notes', body: 'Nova atualização' };
  e.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      vibrate: [100, 50, 100],
      data: { url: '/' },
      actions: [{ action: 'open', title: 'Abrir' }],
    })
  );
});

// ─── Notification click ───────────────────────────────────────────────────────
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: 'window' }).then((wins) => {
      const match = wins.find((w) => w.url.includes(self.location.origin));
      return match ? match.focus() : clients.openWindow('/');
    })
  );
});

// ─── Background sync (offline queue) ─────────────────────────────────────────
self.addEventListener('sync', (e) => {
  if (e.tag === 'sync-notes') {
    e.waitUntil(flushOfflineQueue());
  }
});

async function flushOfflineQueue() {
  const db = await openDB();
  const tx = db.transaction('queue', 'readwrite');
  const store = tx.objectStore('queue');
  const items = await promisify(store.getAll());
  for (const item of items) {
    try {
      await fetch(item.url, { method: item.method, headers: { 'Content-Type': 'application/json' }, body: item.body });
      await promisify(store.delete(item.id));
    } catch (_) { /* retry next sync */ }
  }
}

function openDB() {
  return new Promise((res, rej) => {
    const req = indexedDB.open('pwa-notes-sync', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

function promisify(req) {
  return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
}
