'use strict';

const CACHE_NAME = 'humanity-universe-v46';
const SHELL = [
  './',
  './index.html',
  './atlas-daily.html',
  './globe-rush.html',
  './about.html',
  './styles.css',
  './humanity-unified-ui.css?v=2',
  './humanity-finish.css?v=1',\n  './humanity-experience.css?v=1',
  './upgrades.css',
  './globe-rush-space.css?v=2',
  './globe-rush-3d.css?v=1',
  './globe-rush-experience.css?v=1',
  './globe-rush-party.css?v=2',
  './humanity-motion-polish.css?v=1',
  './humanity-layout-guard.css?v=2',
  './humanity-atlas-polish.css?v=2',
  './humanity-layout-fixes.css?v=3',
  './app.js',
  './globe-rush-lobby.js?v=1',
  './globe.js?v=3',
  './globe-rush-3d-runtime.js?v=5',
  './humanity-3d-depth.css?v=3',
  './globe-rush-lobby.css?v=2',
  './planet-surface-noise.svg',
  './world-countries.geojson',
  './favicon.svg',
  './manifest.webmanifest',
  './admin.html',
  './admin.css?v=3',
  './humanity-admin-unified.css?v=2',
  './growth-pages.css?v=3',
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
