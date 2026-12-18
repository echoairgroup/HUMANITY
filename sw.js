'use strict';

const CACHE_NAME = 'humanity-universe-v52';
const SHELL = [
  './',
  './index.html',
  './atlas-daily.html',
  './globe-rush.html',
  './about.html',
  './status.html',
  './privacy.html',
  './humanity-status.css',
  './status.js',
  './styles.css',
  './humanity-app.css?v=2',
  './humanity-growth.css?v=1',
  './humanity-finish.css?v=1',
  './humanity-experience.css?v=2',
  './app.js',
  './globe-rush-lobby.js?v=1',
  './globe.js?v=4',
  './planet-surface-noise.svg',
  './favicon.svg',
  './manifest.webmanifest',
  './admin.html',
  './admin.css?v=3',
  './humanity-admin-unified.css?v=2',
  './admin.js?v=3'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith('humanity-') && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const navigation = request.mode === 'navigate';
  const shellAsset = navigation || ['script', 'style'].includes(request.destination);

  if (shellAsset) {
    event.respondWith(
      fetch(request).then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(() => caches.match(request).then(cached => cached || caches.match('./index.html')))
    );
    return;
  }

  // Other same-origin static assets are cache-first; API calls are cross-origin
  // and are deliberately never stored by this service worker.
  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }))
  );
});
