/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Offline Service Worker (100% relative paths for GH Pages / root)
   - Pre-cache toàn bộ app shell, CSS, JS, icon & đủ 14 chủ đề (1.400 cụm từ).
   - Chiến lược Stale-While-Revalidate: mở tức thì 0ms, tự làm mới ngầm khi có mạng.
   ═══════════════════════════════════════════════════════════════════════════ */

'use strict';

const CACHE_NAME = 'toeic1400-cache-v1';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon-180.png',
  './css/base.css',
  './css/home.css',
  './css/vocab.css',
  './css/progress.css',
  './css/quiz.css',
  './css/sheets.css',
  './js/db.js',
  './js/audio.js',
  './js/state.js',
  './js/scheduler.js',
  './js/render.js',
  './js/quiz.js',
  './js/app.js',
  './js/pwa.js',
  './data/registry.js',
  './data/cat_01_meeting.js',
  './data/cat_02_contract.js',
  './data/cat_03_finance.js',
  './data/cat_04_hr.js',
  './data/cat_05_office.js',
  './data/cat_06_customer.js',
  './data/cat_07_shipping.js',
  './data/cat_08_marketing.js',
  './data/cat_09_travel.js',
  './data/cat_10_grammar.js',
  './data/cat_11_advanced.js',
  './data/cat_12_traps.js',
  './data/cat_13_notices.js',
  './data/cat_14_analytics.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Nạp an toàn từng file để tránh lỗi 1 tài nguyên làm hỏng toàn bộ offline cache
    await Promise.allSettled(
      PRECACHE_ASSETS.map((asset) =>
        cache.add(new Request(asset, { cache: 'reload' })).catch(() => {})
      )
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('toeic1400-cache-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Font Google (cache-first, mất mạng bỏ qua êm ái)
  if (url.origin !== self.location.origin) {
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
      event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const fresh = await fetch(req);
          if (fresh && fresh.ok) cache.put(req, fresh.clone());
          return fresh;
        } catch (_) {
          return new Response('', { status: 204 });
        }
      })());
    }
    return;
  }

  // Điều hướng trang (SPA / standalone launch)
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = (await cache.match('./index.html')) || (await cache.match('./'));
      const networkPromise = fetch(req)
        .then((res) => {
          if (res && res.ok) cache.put('./index.html', res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }
      return (await networkPromise) || new Response('Offline', { status: 503 });
    })());
    return;
  }

  // Tài nguyên nội bộ: Stale-While-Revalidate (nhanh tức thì + tự cập nhật ngầm)
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: false });
    const networkPromise = fetch(req)
      .then((res) => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      })
      .catch(() => null);

    if (cached) {
      event.waitUntil(networkPromise);
      return cached;
    }
    return (await networkPromise) || new Response('', { status: 503 });
  })());
});
