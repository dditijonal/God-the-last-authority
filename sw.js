/*
 * GOD: THE LAST AUTHORITY — Service Worker (PWA 오프라인 캐시)
 * 버전: gtla-v3.1.0 · 외부 CDN 없이 같은 출처 파일만 캐시합니다.
 * 코드를 수정해 배포할 때는 CACHE_VERSION 문자열을 올려 주세요.
 */
const CACHE_VERSION = 'gtla-v3.1.0';
const RUNTIME_CACHE = 'gtla-runtime-v3.1.0';

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './js/main.js',
  './js/config/constants.js',
  './js/data/names.js',
  './js/data/powers100.js',
  './js/data/lifeEvents240.js',
  './js/sim/rng.js',
  './js/sim/history.js',
  './js/sim/events.js',
  './js/sim/terrain.js',
  './js/sim/creatures.js',
  './js/sim/kingdoms.js',
  './js/sim/disasters.js',
  './js/sim/playerMode.js',
  './js/sim/brushes.js',
  './js/sim/commands.js',
  './js/sim/storage.js',
  './js/sim/world.js',
  './js/sim/divine.js',
  './js/compat/v2core.js',
  './js/compat/realm.js',
  './js/compat/helpers.js',
  './js/compat/powers.js',
  './js/compat/run.js',
  './js/engine/camera.js',
  './js/engine/audio.js',
  './js/engine/input.js',
  './js/engine/renderer.js',
  './js/ui/toolbar.js',
  './js/ui/inspector.js',
  './js/ui/chatBar.js',
  './js/ui/guideModal.js',
  './js/ui/hud.js',
  './js/ui/codexModal.js',
  './js/ui/diplomacyModal.js',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
      .catch((err) => console.warn('[SW] precache 일부 실패:', err))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k !== CACHE_VERSION && k !== RUNTIME_CACHE)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(RUNTIME_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(RUNTIME_CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
    })
  );
});
