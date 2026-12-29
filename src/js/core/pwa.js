/* ═══════════════════════════════════════════════════════════════════════════
   English 3000 — PWA Registration, Smart Update Banner & Pull-to-Refresh
   - Chỉ kích hoạt Service Worker trên http/https (không báo lỗi khi mở file://).
   - Hiện banner cố định có nút "Cập nhật" rõ ràng (không tự biến mất sau 2s).
   - Hỗ trợ kéo xuống để cập nhật (Pull-to-Refresh) mượt 120fps trong PWA standalone.
   - Hiển thị đúng phiên bản SW đang chạy & nút "Kiểm tra / Cập nhật" trong Cài đặt.
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const showToast = App && typeof App.showToast === 'function' ? App.showToast : () => {};

  const installCard = document.getElementById('pwaInstallCard');
  const installTitle = document.getElementById('pwaInstallTitle');
  const installSub = document.getElementById('pwaInstallSub');
  const installBtn = document.getElementById('btnInstallPwa');

  const updateBanner = document.getElementById('pwaUpdateBanner');
  const updateText = document.getElementById('pwaUpdateText');
  const applyUpdateBtn = document.getElementById('btnApplyUpdate');
  const dismissUpdateBtn = document.getElementById('btnDismissUpdate');

  const versionCard = document.getElementById('pwaVersionCard');
  const versionSub = document.getElementById('pwaVersionSub');
  const checkUpdateBtn = document.getElementById('btnCheckUpdate');

  const ptrPill = document.getElementById('pullRefreshPill');
  const ptrIcon = document.getElementById('pullRefreshIcon');
  const ptrText = document.getElementById('pullRefreshText');
  const appShell = document.getElementById('appShell');

  let deferredPrompt = null;
  let swReg = null;
  let waitingWorker = null;
  let currentVersion = '';
  let bannerDismissed = false;
  let isChecking = false;
  let isApplying = false;
  let lastAutoCheckAt = 0;

  function formatShortVersion(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const match = /(v\d+)$/i.exec(raw.trim());
    return match ? match[1].toLowerCase() : raw.trim();
  }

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

  function setVersionUI() {
    const hasUpdate = Boolean(waitingWorker);
    const shortVer = formatShortVersion(currentVersion);

    if (versionCard) {
      versionCard.classList.toggle('has-update', hasUpdate);
    }

    if (versionSub) {
      if (isApplying) {
        versionSub.textContent = 'Đang tải phiên bản mới...';
      } else if (hasUpdate) {
        versionSub.textContent = shortVer
          ? `Có bản mới (đang dùng ${shortVer})`
          : 'Có bản mới — bấm để cập nhật';
      } else if (isChecking) {
        versionSub.textContent = 'Đang kiểm tra bản mới...';
      } else if (!('serviceWorker' in navigator) || !navigator.serviceWorker || (window.location.protocol !== 'https:' && window.location.protocol !== 'http:')) {
        versionSub.textContent = 'Chế độ mở file cục bộ';
      } else if (shortVer) {
        versionSub.textContent = `Đang dùng ${shortVer} · Mới nhất`;
      } else {
        versionSub.textContent = 'Sẵn sàng kiểm tra cập nhật';
      }
    }

    if (checkUpdateBtn) {
      if (isApplying) {
        checkUpdateBtn.textContent = 'Đang tải...';
        checkUpdateBtn.disabled = true;
      } else if (hasUpdate) {
        checkUpdateBtn.textContent = 'Cập nhật';
        checkUpdateBtn.disabled = false;
      } else if (isChecking) {
        checkUpdateBtn.textContent = 'Đang kiểm...';
        checkUpdateBtn.disabled = true;
      } else {
        checkUpdateBtn.textContent = 'Kiểm tra';
        checkUpdateBtn.disabled = false;
      }
    }

    if (updateBanner) {
      const shouldShow = hasUpdate && !bannerDismissed;
      updateBanner.classList.toggle('show', shouldShow);
      updateBanner.setAttribute('aria-hidden', shouldShow ? 'false' : 'true');
    }

    if (updateText) {
      updateText.textContent = isApplying ? 'Đang tải phiên bản mới...' : 'Đã có phiên bản mới';
    }

    if (applyUpdateBtn) {
      applyUpdateBtn.textContent = isApplying ? 'Đang tải...' : 'Cập nhật';
      applyUpdateBtn.disabled = isApplying;
    }
  }

  function queryActiveVersion(worker) {
    if (!worker || typeof MessageChannel === 'undefined') return Promise.resolve('');
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      const timer = setTimeout(() => resolve(''), 1200);
      ch.port1.onmessage = (event) => {
        clearTimeout(timer);
        const ver = event.data && event.data.type === 'SW_VERSION' ? event.data.version : '';
        resolve(typeof ver === 'string' ? ver : '');
      };
      try {
        worker.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
      } catch (_) {
        clearTimeout(timer);
        resolve('');
      }
    });
  }

  async function syncActiveVersion(showUpdatedNotice) {
    const active = (swReg && swReg.active) || navigator.serviceWorker.controller;
    if (!active) return;
    const ver = await queryActiveVersion(active);
    if (!ver) return;
    currentVersion = ver;
    setVersionUI();

    if (App && App.DB) {
      try {
        const prev = await App.DB.getMeta('sw_version');
        if (prev !== ver) {
          await App.DB.setMeta('sw_version', ver);
          if (showUpdatedNotice && typeof prev === 'string' && prev.length > 0) {
            const shortVer = formatShortVersion(ver);
            showToast(shortVer ? `Đã cập nhật lên bản mới (${shortVer})` : 'Đã cập nhật lên bản mới');
          }
        }
      } catch (_) {}
    }
  }

  function markUpdateReady(worker) {
    if (!worker) return;
    waitingWorker = worker;
    bannerDismissed = false;
    setVersionUI();
  }

  function trackInstallingWorker(worker) {
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        markUpdateReady(worker);
      }
    });
  }

  function waitForWorkerInstalled(worker, timeoutMs = 4500) {
    if (!worker) return Promise.resolve(false);
    if (worker.state === 'installed') return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        worker.removeEventListener('statechange', onChange);
        resolve(false);
      }, timeoutMs);
      function onChange() {
        if (worker.state === 'installed') {
          clearTimeout(timer);
          worker.removeEventListener('statechange', onChange);
          resolve(true);
        } else if (worker.state === 'redundant') {
          clearTimeout(timer);
          worker.removeEventListener('statechange', onChange);
          resolve(false);
        }
      }
      worker.addEventListener('statechange', onChange);
    });
  }

  function applyUpdate() {
    if (isApplying) return;
    const target = waitingWorker || (swReg && swReg.waiting);
    isApplying = true;
    bannerDismissed = false;
    setVersionUI();

    if (!target) {
      window.location.reload();
      return;
    }

    try {
      target.postMessage({ type: 'SKIP_WAITING' });
    } catch (_) {
      window.location.reload();
      return;
    }

    // Dự phòng nếu controllerchange không kích hoạt kịp trên 1 số trình duyệt iOS/WebView
    setTimeout(() => {
      if (isApplying) window.location.reload();
    }, 2500);
  }

  async function checkForUpdates(opts = {}) {
    const manual = Boolean(opts.manual);
    const autoApply = Boolean(opts.autoApply);
    if (isApplying) return;
    if (isChecking) {
      if (manual) showToast('Đang kiểm tra bản mới...');
      return;
    }

    if (!swReg && 'serviceWorker' in navigator && navigator.serviceWorker && typeof navigator.serviceWorker.getRegistration === 'function') {
      try {
        swReg = (await navigator.serviceWorker.getRegistration()) || null;
      } catch (_) {}
    }

    if (!swReg) {
      if (manual) {
        showToast('Đang ở chế độ không dùng Service Worker');
      }
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (manual) showToast('Đang ngoại tuyến — dùng bản đã lưu');
      return;
    }

    // Nếu đã có sẵn bản mới đang chờ
    if (waitingWorker || swReg.waiting) {
      markUpdateReady(waitingWorker || swReg.waiting);
      if (autoApply) {
        showToast('Đang cập nhật bản mới...');
        applyUpdate();
      } else if (manual) {
        showToast('Đã có bản mới — bấm Cập nhật ở trên');
      }
      return;
    }

    isChecking = true;
    lastAutoCheckAt = Date.now();
    setVersionUI();

    try {
      await swReg.update();
      if (swReg.waiting) {
        markUpdateReady(swReg.waiting);
        if (autoApply) {
          showToast('Đang cập nhật bản mới...');
          applyUpdate();
        }
        return;
      }

      if (swReg.installing) {
        trackInstallingWorker(swReg.installing);
        const installed = await waitForWorkerInstalled(swReg.installing, 5000);
        if (installed && (waitingWorker || swReg.waiting)) {
          markUpdateReady(waitingWorker || swReg.waiting);
          if (autoApply) {
            showToast('Đang cập nhật bản mới...');
            applyUpdate();
          }
          return;
        }
      }

      if (manual) {
        if (!currentVersion) await syncActiveVersion(false);
        const shortVer = formatShortVersion(currentVersion);
        showToast(shortVer ? `Đang ở bản mới nhất (${shortVer})` : 'Đang ở bản mới nhất');
      }
    } catch (_) {
      if (manual) showToast('Chưa kiểm tra được — thử lại khi có mạng');
    } finally {
      isChecking = false;
      setVersionUI();
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker || typeof navigator.serviceWorker.register !== 'function') {
      setVersionUI();
      return;
    }
    const proto = window.location.protocol;
    if (proto !== 'https:' && proto !== 'http:') {
      setVersionUI();
      return;
    }

    // Tự động reload duy nhất 1 lần ngay khi SW mới tiếp quản trang
    if (typeof navigator.serviceWorker.addEventListener === 'function') {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (isApplying) {
          window.location.reload();
        }
      });
    }

    const bootRegister = async () => {
      try {
        swReg = await navigator.serviceWorker.register('./sw.js', {
          scope: './',
          updateViaCache: 'none'
        });

        if (swReg.waiting && navigator.serviceWorker.controller) {
          markUpdateReady(swReg.waiting);
        }

        swReg.addEventListener('updatefound', () => {
          const worker = swReg.installing;
          if (!worker) return;
          trackInstallingWorker(worker);
        });

        if (!swReg.active && navigator.serviceWorker.ready) {
          const readyReg = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((resolve) => setTimeout(() => resolve(null), 2500))
          ]);
          if (readyReg) swReg = readyReg;
        }

        await syncActiveVersion(true);
        lastAutoCheckAt = Date.now();
      } catch (_) {
        setVersionUI();
      }
    };

    if (document.readyState === 'complete') bootRegister();
    else window.addEventListener('load', bootRegister, { once: true });

    // Khi mở lại PWA từ nền hoặc vừa có mạng lại -> tự kiểm tra bản mới (giới hạn mỗi 30s)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !swReg) return;
      if (Date.now() - lastAutoCheckAt < 30000) return;
      checkForUpdates({ manual: false });
    });

    window.addEventListener('online', () => {
      if (!swReg) return;
      checkForUpdates({ manual: false });
    });
  }

  // ── Pull-to-Refresh 120fps (GPU transform/opacity, passive listeners) ────
  function initPullToRefresh() {
    if (!ptrPill || !appShell) return;
    const MAX_PULL = 86;
    const TRIGGER_PULL = 54;
    let startX = 0;
    let startY = 0;
    let pullDist = 0;
    let tracking = false;
    let activeScroll = null;
    let ptrBusy = false;

    function resetPtrVisual() {
      ptrPill.classList.remove('is-dragging', 'is-ready', 'is-loading');
      ptrPill.style.transform = 'translate3d(-50%, -72px, 0)';
      ptrPill.style.opacity = '0';
      if (ptrIcon) ptrIcon.style.transform = 'rotate(0deg)';
      if (ptrText) ptrText.textContent = 'Kéo để cập nhật';
    }

    function canStartPull(target) {
      if (ptrBusy || isApplying) return null;
      const runtime = App && App.runtime;
      if (runtime && (runtime.quizOpen || runtime.activeSheet)) return null;
      const examOverlay = document.getElementById('view-exam-quiz');
      if (examOverlay && examOverlay.classList.contains('open')) return null;

      const activeView = document.querySelector('#view-home.view-active, #view-exam.view-active, #view-progress.view-active');
      if (!activeView) return null;
      const scrollEl = activeView.querySelector('.view-scroll');
      if (!scrollEl || scrollEl.scrollTop > 0) return null;
      if (!activeView.contains(target)) return null;
      return scrollEl;
    }

    appShell.addEventListener('touchstart', (e) => {
      const t = e.touches && e.touches[0];
      if (!t || e.touches.length > 1) { tracking = false; return; }
      const scrollEl = canStartPull(e.target);
      if (!scrollEl) { tracking = false; return; }
      activeScroll = scrollEl;
      startX = t.clientX;
      startY = t.clientY;
      pullDist = 0;
      tracking = true;
    }, { passive: true });

    appShell.addEventListener('touchmove', (e) => {
      if (!tracking || !activeScroll) return;
      if (activeScroll.scrollTop > 0) {
        tracking = false;
        if (pullDist > 0) resetPtrVisual();
        return;
      }
      const t = e.touches && e.touches[0];
      if (!t) return;
      const dy = t.clientY - startY;
      const dx = Math.abs(t.clientX - startX);
      if (dy <= 0 || dx > dy * 0.85) {
        if (pullDist > 0) {
          pullDist = 0;
          resetPtrVisual();
        }
        return;
      }

      pullDist = Math.min(MAX_PULL, dy * 0.55);
      const progress = Math.min(1, pullDist / TRIGGER_PULL);
      const ready = pullDist >= TRIGGER_PULL;
      const y = -64 + pullDist;

      ptrPill.classList.add('is-dragging');
      ptrPill.classList.toggle('is-ready', ready);
      ptrPill.style.transform = `translate3d(-50%, ${y.toFixed(1)}px, 0)`;
      ptrPill.style.opacity = String(Math.min(1, progress * 1.15).toFixed(2));
      if (ptrIcon) ptrIcon.style.transform = `rotate(${Math.round(progress * 270)}deg)`;
      if (ptrText) ptrText.textContent = ready ? 'Thả để cập nhật' : 'Kéo để cập nhật';
    }, { passive: true });

    async function finishPull() {
      if (!tracking) return;
      tracking = false;
      activeScroll = null;
      const didTrigger = pullDist >= TRIGGER_PULL;
      pullDist = 0;
      ptrPill.classList.remove('is-dragging');

      if (!didTrigger) {
        resetPtrVisual();
        return;
      }

      ptrBusy = true;
      ptrPill.classList.remove('is-ready');
      ptrPill.classList.add('is-loading');
      ptrPill.style.transform = 'translate3d(-50%, 6px, 0)';
      ptrPill.style.opacity = '1';
      if (ptrIcon) ptrIcon.style.transform = '';
      if (ptrText) ptrText.textContent = 'Đang kiểm tra...';

      await checkForUpdates({ manual: true, autoApply: true });

      setTimeout(() => {
        ptrBusy = false;
        if (!isApplying) resetPtrVisual();
      }, 420);
    }

    appShell.addEventListener('touchend', finishPull, { passive: true });
    appShell.addEventListener('touchcancel', () => {
      tracking = false;
      activeScroll = null;
      pullDist = 0;
      if (!ptrBusy) resetPtrVisual();
    }, { passive: true });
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

  if (applyUpdateBtn) {
    applyUpdateBtn.addEventListener('click', applyUpdate);
  }
  if (dismissUpdateBtn) {
    dismissUpdateBtn.addEventListener('click', () => {
      bannerDismissed = true;
      setVersionUI();
    });
  }
  if (checkUpdateBtn) {
    checkUpdateBtn.addEventListener('click', () => {
      if (waitingWorker || (swReg && swReg.waiting)) {
        applyUpdate();
      } else {
        checkForUpdates({ manual: true, autoApply: false });
      }
    });
  }

  updateInstallUI();
  setVersionUI();
  initPullToRefresh();
  registerServiceWorker();
})();
