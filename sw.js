/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Offline Service Worker (100% relative paths for GH Pages / root)
   - Pre-cache toàn bộ app shell, CSS, JS, icon & đủ 30 chủ đề (3.000 cụm từ).
   - Chiến lược Stale-While-Revalidate: mở tức thì 0ms, tự làm mới ngầm khi có mạng.
   ═══════════════════════════════════════════════════════════════════════════ */

'use strict';

const CACHE_NAME = 'toeic1400-cache-v10';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon-180.png',
  './src/css/base.css',
  './src/css/home.css',
  './src/css/home-chart.css',
  './src/css/vocab.css',
  './src/css/progress.css',
  './src/css/quiz.css',
  './src/css/quiz-feedback.css',
  './src/css/sheets.css',
  './src/css/sheets-detail.css',
  './src/js/db.js',
  './src/js/audio.js',
  './src/js/state.js',
  './src/js/metrics.js',
  './src/js/scheduler.js',
  './src/js/turn-engine.js',
  './src/js/render-lists.js',
  './src/js/render-home.js',
  './src/js/quiz.js',
  './src/js/app.js',
  './src/js/pwa.js',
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
  './data/cat_14_analytics.js',
  './data/cat_15_daily_life.js',
  './data/cat_16_opinions.js',
  './data/cat_17_emotions.js',
  './data/cat_18_phrasal_core.js',
  './data/cat_19_phrasal_work.js',
  './data/cat_20_idioms.js',
  './data/cat_21_discourse.js',
  './data/cat_22_academic.js',
  './data/cat_23_verbs_colloc.js',
  './data/cat_24_adj_noun.js',
  './data/cat_25_writing_pro.js',
  './data/cat_26_tech_ai.js',
  './data/cat_27_health.js',
  './data/cat_28_society.js',
  './data/cat_29_media_culture.js',
  './data/cat_30_fluency_c1.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Chia nhỏ theo lô 6 file để không nghẽn băng thông & CPU lúc người dùng vừa mở app
    const BATCH_SIZE = 6;
    for (let i = 0; i < PRECACHE_ASSETS.length; i += BATCH_SIZE) {
      const batch = PRECACHE_ASSETS.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(
        batch.map((asset) => cache.add(asset).catch(() => {}))
      );
    }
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
