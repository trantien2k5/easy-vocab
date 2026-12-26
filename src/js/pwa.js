/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — PWA Registration & Native Install Prompt Helper
   - Chỉ kích hoạt Service Worker trên http/https (không báo lỗi khi mở file://).
   - Hỗ trợ nút "Cài đặt ứng dụng" trên Android/Desktop và hướng dẫn iOS Safari.
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const showToast = App && typeof App.showToast === 'function' ? App.showToast : () => {};

  const installCard = document.getElementById('pwaInstallCard');
  const installTitle = document.getElementById('pwaInstallTitle');
  const installSub = document.getElementById('pwaInstallSub');
  const installBtn = document.getElementById('btnInstallPwa');

  let deferredPrompt = null;

  function isStandalone() {
    return (
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true
    );
  }

  function isIosSafari() {
    const ua = window.navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/.test(ua) || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
    return isIos && isSafari;
  }

  function updateInstallUI() {
    if (!installCard) return;

    if (isStandalone()) {
      installCard.hidden = true;
      return;
    }

    if (deferredPrompt) {
      installTitle.textContent = 'Cài đặt ứng dụng';
      installSub.textContent = 'Học toàn màn hình & offline 100%';
      installBtn.hidden = false;
      installCard.hidden = false;
      return;
    }

    if (isIosSafari()) {
      installTitle.textContent = 'Thêm vào màn hình chính';
      installSub.textContent = 'Bấm Chia sẻ (↑) → Thêm vào MH chính';
      installBtn.hidden = true;
      installCard.hidden = false;
      return;
    }

    installCard.hidden = true;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    updateInstallUI();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    updateInstallUI();
    showToast('Đã cài đặt English 3000 lên thiết bị');
  });

  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      try {
        const choice = await deferredPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          showToast('Đang cài đặt ứng dụng...');
        }
      } catch (_) {}
      deferredPrompt = null;
      updateInstallUI();
    });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const proto = window.location.protocol;
    if (proto !== 'https:' && proto !== 'http:') return;

    window.addEventListener('load', async () => {
      try {
        const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              showToast('Đã sẵn sàng phiên bản mới — tải lại để cập nhật');
            }
          });
        });
      } catch (_) {
        // Bỏ qua êm ái nếu trình duyệt chặn SW (ví dụ chế độ ẩn danh đặc biệt)
      }
    });
  }

  updateInstallUI();
  registerServiceWorker();
})();
