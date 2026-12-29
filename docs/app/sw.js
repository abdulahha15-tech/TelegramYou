/* Telegram You — service worker для PWA (iOS/Android/браузер): кэширует оболочку приложения. */
var CACHE = 'tyou-2.15';
var SHELL = [
  './',
  './index.html',
  './index.css',
  './app.js',
  './manifest.webmanifest',
  './assets/icon.png',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
  './assets/logo.svg',
  './assets/logo-dark.svg',
  './assets/plant.svg',
  './assets/avatar-anya.svg',
  './assets/fonts/fonts.css',
  './assets/fonts/onest-0.woff2',
  './assets/fonts/onest-1.woff2',
  './assets/fonts/onest-2.woff2',
  './assets/fonts/onest-3.woff2',
  './assets/fonts/onest-4.woff2',
  './assets/fonts/onest-5.woff2',
  './assets/fonts/onest-6.woff2',
  './assets/fonts/ProductSans-Regular.ttf',
  './assets/fonts/TwemojiMozilla.ttf',
  './assets/vendor/mqtt.min.js'
];
self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL).catch(function () {}); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) { if (k !== CACHE) return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
/* Сначала сеть (свежий app.js/index.html), при отсутствии сети — кэш. Так iOS-PWA получает
   обновления при каждом открытии без ручного обновления сайта. */
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  e.respondWith(fetch(req).then(function (res) {
    if (res && res.ok && res.type === 'basic') {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
    }
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) {
      return hit || caches.match('./index.html');
    });
  }));
});
