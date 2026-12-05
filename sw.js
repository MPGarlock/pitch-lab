// Pitch Lab offline cache. Bump VERSION when you change any file.
const VERSION = 'pitchlab-v8';
const CORE = [
  './', 'index.html', 'game.js?v=8', 'coach.js?v=8', 'team.js?v=8', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'mp/pose.js', 'mp/pose_solution_packed_assets_loader.js', 'mp/pose_solution_simd_wasm_bin.js', 'mp/pose_solution_wasm_bin.js',
  'mp/pose_web.binarypb.gz.txt', 'mp/pose_solution_packed_assets.data.gz.txt', 'mp/pose_landmark_lite.tflite.gz.txt',
  'mp/pose_solution_simd_wasm_bin.wasm.gz.txt'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || req.url.startsWith('blob:')) return;
  const url = new URL(req.url);
  // Big model files and fonts rarely change: serve from cache first.
  if (/\/mp\//.test(url.pathname) || /fonts\.(googleapis|gstatic)\.com/.test(url.host)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(VERSION).then(x => x.put(req, c)); } return r; })));
    return;
  }
  // The app itself: always try the network first so updates show up right away; use the cache only when offline.
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(r => {
    if (r.ok && url.origin === location.origin) { const c = r.clone(); caches.open(VERSION).then(x => x.put(req.mode === 'navigate' ? 'index.html' : req, c)); }
    return r;
  }).catch(() => caches.match(req).then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined))));
});

// Coach calls arrive as push messages from the relay; show them as notifications (mirrored to a paired Apple Watch).
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'Pitch Lab', body: e.data ? e.data.text() : '' }; }
  const title = d.title || 'Coach call';
  e.waitUntil(
    self.registration.showNotification(title, {
      body: d.body || '', tag: 'pl-call', renotify: true, icon: 'icon-192.png', badge: 'icon-192.png',
      timestamp: d.ts || Date.now(), data: d
    }).then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
      .then(cs => cs.forEach(c => c.postMessage({ type: 'pl-call', d: { title, body: d.body || '' } })))
  );
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow('./#coach')));
});
