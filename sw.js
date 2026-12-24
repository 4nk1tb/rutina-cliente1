const CACHE_NAME = 'repite-v3.1.0';
const ASSETS = [
  './', './index.html', './app.css', './motion.css', './onboarding.css',
  './app.js', './ui.js', './plan.js', './data.js', './exercises.js', './dock.js', './chart.js', './motion.js', './alarm.js', './push.js', './share.js', './onboarding.js', './onboarding-state.js', './default-routine.js', './routine-templates.js',
  './fonts/plus-jakarta-sans-latin.woff2', './fonts/playfair-display-latin-italic.woff2',
  './manifest.webmanifest', './favicon.svg', './repite-icon-180.png', './repite-icon-192.png', './repite-icon-512.png', './repite-icon-maskable-512.png',
];
self.addEventListener('install', event => {
  // Straight from the server: the browser may still hold files of the version published ten minutes ago.
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS.map(path => new Request(path, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME && (key.startsWith('repite-') || key.startsWith('rutina-elegante-'))).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  if (['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname)) {
    event.respondWith(fetch(event.request).catch(() => caches.open(CACHE_NAME).then(cache => cache.match(event.request))));
    return;
  }
  // Keep HTML, styles and modules in one installed version. A new worker only
  // takes over after the complete next shell has been cached successfully.
  event.respondWith(caches.open(CACHE_NAME).then(async cache => {
    const cached = await cache.match(event.request.mode === 'navigate' ? './index.html' : event.request);
    if (cached) return cached;
    return fetch(event.request);
  }));
});
// The end of a rest with the phone locked. From iOS 18.4 on, the iPhone shows it without waking this file.
self.addEventListener('push', event => {
  const { title, navigate, ...options } = event.data.json().notification;
  event.waitUntil(self.registration.showNotification(title, { ...options, renotify: true, icon: './repite-icon-192.png', data: navigate }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(([open]) => open ? open.focus() : self.clients.openWindow(event.notification.data)));
});
