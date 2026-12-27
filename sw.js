/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Offline Service Worker (100% relative paths for GH Pages / root)
   - Pre-cache toàn bộ app shell, CSS, JS, icon & đủ 30 chủ đề (3.000 cụm từ).
   - Chiến lược Stale-While-Revalidate: mở tức thì 0ms, tự làm mới ngầm khi có mạng.
   ═══════════════════════════════════════════════════════════════════════════ */

'use strict';

const CACHE_NAME = 'toeic1400-cache-v31';
const AUDIO_CACHE_NAME = 'toeic-audio-v1';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon-180.png',
  './src/css/core/base.css',
  './src/css/views/home.css',
  './src/css/views/home-chart.css',
  './src/css/views/vocab.css',
  './src/css/views/progress.css',
  './src/css/views/exam.css',
  './src/css/overlays/quiz.css',
  './src/css/overlays/quiz-feedback.css',
  './src/css/overlays/sheets.css',
  './src/css/overlays/sheets-detail.css',
  './src/js/core/db.js',
  './src/js/core/audio.js',
  './src/js/core/state.js',
  './src/js/core/metrics.js',
  './src/js/core/pwa.js',
  './src/js/srs/scheduler.js',
  './src/js/srs/turn-engine.js',
  './src/js/ui/render-lists.js',
  './src/js/ui/render-home.js',
  './src/js/ui/quiz.js',
  './src/js/exam/exam.js',
  './src/js/app.js',
  './data/registry.js',
  './data/exam/sample.js',
  './data/vocab/core/cat_01_meeting.js',
  './data/vocab/core/cat_02_contract.js',
  './data/vocab/core/cat_03_finance.js',
  './data/vocab/core/cat_04_hr.js',
  './data/vocab/core/cat_05_office.js',
  './data/vocab/core/cat_06_customer.js',
  './data/vocab/core/cat_07_shipping.js',
  './data/vocab/core/cat_08_marketing.js',
  './data/vocab/core/cat_09_travel.js',
  './data/vocab/core/cat_10_grammar.js',
  './data/vocab/high/cat_11_advanced.js',
  './data/vocab/high/cat_12_traps.js',
  './data/vocab/high/cat_13_notices.js',
  './data/vocab/high/cat_14_analytics.js',
  './data/vocab/speaking/cat_15_daily_life.js',
  './data/vocab/speaking/cat_16_opinions.js',
  './data/vocab/speaking/cat_17_emotions.js',
  './data/vocab/speaking/cat_18_phrasal_core.js',
  './data/vocab/speaking/cat_19_phrasal_work.js',
  './data/vocab/speaking/cat_20_idioms.js',
  './data/vocab/writing/cat_21_discourse.js',
  './data/vocab/writing/cat_22_academic.js',
  './data/vocab/writing/cat_23_verbs_colloc.js',
  './data/vocab/writing/cat_24_adj_noun.js',
  './data/vocab/writing/cat_25_writing_pro.js',
  './data/vocab/realworld/cat_26_tech_ai.js',
  './data/vocab/realworld/cat_27_health.js',
  './data/vocab/realworld/cat_28_society.js',
  './data/vocab/realworld/cat_29_media_culture.js',
  './data/vocab/realworld/cat_30_fluency_c1.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Chia nhỏ theo lô 6 file để không nghẽn băng thông & CPU lúc người dùng vừa mở app
    const BATCH_SIZE = 6;
    for (let i = 0; i < PRECACHE_ASSETS.length; i += BATCH_SIZE) {
      const batch = PRECACHE_ASSETS.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(
        batch.map((asset) => cache.add(new Request(asset, { cache: 'no-cache' })).catch(() => {}))
      );
    }
    // Lần cài đầu tiên kích hoạt ngay; khi cập nhật sẽ chờ người dùng bấm "Cập nhật"
    // để tránh trộn JS/CSS cũ trong bộ nhớ với cache mới.
    if (!self.registration.active) {
      await self.skipWaiting();
    }
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'GET_VERSION') {
    const reply = { type: 'SW_VERSION', version: CACHE_NAME };
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage(reply);
    } else if (event.source && typeof event.source.postMessage === 'function') {
      event.source.postMessage(reply);
    }
  }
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

  // Audio Neural MP3: cache-first + hỗ trợ Range 206 cho iOS Safari PWA offline
  if (url.pathname.includes('/assets/audio/')) {
    event.respondWith((async () => {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      const cacheKey = new Request(url.href, { method: 'GET' });
      const rangeHeader = req.headers.get('range');
      let fullRes = await cache.match(cacheKey);
      if (!fullRes) {
        try {
          const fresh = await fetch(cacheKey);
          if (fresh && fresh.status === 200) {
            cache.put(cacheKey, fresh.clone());
            fullRes = fresh;
          } else if (fresh) {
            return fresh;
          }
        } catch (_) {
          return new Response('', { status: 404 });
        }
      }
      if (!fullRes) return new Response('', { status: 404 });
      if (!rangeHeader) return fullRes;

      const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
      if (!match) return fullRes;
      const buf = await fullRes.arrayBuffer();
      const total = buf.byteLength;
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : total - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
        return new Response('', {
          status: 416,
          headers: { 'Content-Range': `bytes */${total}` }
        });
      }
      return new Response(buf.slice(start, end + 1), {
        status: 206,
        headers: {
          'Content-Type': fullRes.headers.get('Content-Type') || 'audio/mpeg',
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Content-Length': String(end - start + 1)
        }
      });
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
