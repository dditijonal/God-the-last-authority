/*
 * GOD: THE LAST AUTHORITY — Service Worker (PWA 오프라인 캐시)
 * 버전: gtla-v2.0.0 · 외부 CDN 없이 같은 출처 파일만 캐시합니다 (Three.js는 로컬 벤더).
 * 코드를 수정해 배포할 때는 CACHE_VERSION 문자열을 올려 주세요.
 */
const CACHE_VERSION = 'gtla-v2.0.0';
const RUNTIME_CACHE = 'gtla-runtime-v2.0.0';

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './js/main.js',
  './js/vendor/three.js',
  './js/config/constants.js',
  './js/data/names.js',
  './js/data/earthLocations.js',
  './js/sim/rng.js',
  './js/sim/time.js',
  './js/sim/geo.js',
  './js/sim/history.js',
  './js/sim/climate.js',
  './js/sim/science.js',
  './js/sim/religion.js',
  './js/sim/humans.js',
  './js/sim/diplomacy.js',
  './js/sim/civilization.js',
  './js/sim/powers.js',
  './js/sim/worldState.js',
  './js/sim/engine.js',
  './js/sim/humanActions.js',
  './js/sim/commandParser.js',
  './js/engine/vfx.js',
  './js/engine/sound.js',
  './js/data/powers100.js',
  './js/data/lifeEvents240.js',
  './js/ui/guideModal.js',
  './js/engine/disposal.js',
  './js/engine/lod.js',
  './js/engine/adaptive.js',
  './js/engine/rendererState.js',
  './js/engine/proceduralMath.js',
  './js/engine/earthTexture.js',
  './js/engine/postfx.js',
  './js/engine/earthScene.js',
  './js/engine/humanView.js',
  './js/storage/worldStore.js',
  './js/ui/dom.js',
  './js/ui/labels.js',
  './js/ui/globeControls.js',
  './js/ui/leftPanel.js',
  './js/ui/rightPanel.js',
  './js/ui/hud.js',
  './js/ui/humanViewUI.js',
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
