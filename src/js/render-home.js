/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Home Renderer, Voice Dropdown, Confetti, Settings & Tabs
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const {
    CATEGORIES,
    DB,
    AudioEngine,
    RING_CIRCUMFERENCE,
    runtime,
    el,
    escapeHtml,
    getSummaryCounts,
    getWeakestCategory
  } = App;

function setActiveChip(container, selector, dataKey, value) {
    container.querySelectorAll(selector).forEach((ch) => {
      ch.classList.toggle('chip-active', ch.dataset[dataKey] === value);
    });
  }

  function openCategoryInList(catKey) {
    runtime.vocabFilter = 'all';
    runtime.vocabCatFilter = catKey;
    setActiveChip(el.vocabFilterStrip, '.chip', 'filter', 'all');
    setActiveChip(el.vocabCatStrip, '.chip-cat', 'cat', catKey);
    switchTab('list');
  }


  function populateVoiceDropdown() {
    if (!AudioEngine || !el.voiceSelect) return;
    const voices = AudioEngine.getVoices();
    const best = AudioEngine.pickBestVoice({ ...App.state.settings, voiceURI: 'auto' });

    const autoLabel = best
      ? `Tự động · ${best.cleanName.replace(/\s+English\s*/i, ' ').trim()}`
      : 'Tự động';

    const opts = [`<option value="auto">${escapeHtml(autoLabel)}</option>`];
    for (const v of voices) {
      const shortName = v.cleanName.replace(/\s+English\s*/i, ' ').trim();
      opts.push(
        `<option value="${escapeHtml(v.uri)}">${escapeHtml(shortName)} (${escapeHtml(v.lang)})</option>`
      );
    }
    el.voiceSelect.innerHTML = opts.join('');
    el.voiceSelect.value = App.state.settings.voiceURI || 'auto';
    if (el.voiceSelect.value !== (App.state.settings.voiceURI || 'auto')) {
      el.voiceSelect.value = 'auto';
    }

    const activeVoice = AudioEngine.pickBestVoice(App.state.settings);
    if (activeVoice) {
      el.voiceTip.hidden = true;
    } else {
      el.voiceTip.textContent = 'Trình duyệt chưa hỗ trợ giọng tiếng Anh.';
      el.voiceTip.hidden = false;
    }
  }

  // ── Confetti ──────────────────────────────────────────────────────────────
  function launchConfetti() {
    const canvas = el.confettiCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const rect = el.appShell.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;

    const colors = ['#007AFF', '#34C759', '#FF9500', '#AF52DE', '#FF2D55', '#FFD60A'];
    const particles = Array.from({ length: 42 }, () => ({
      x: canvas.width / 2 + (Math.random() - 0.5) * 60,
      y: canvas.height * 0.42,
      vx: (Math.random() - 0.5) * 11,
      vy: -Math.random() * 10 - 3,
      size: Math.random() * 6 + 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.25,
      alpha: 1
    }));

    let frame = 0;
    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = 0;
      particles.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.28;
        p.rot += p.vrot;
        p.alpha -= 0.015;
        if (p.alpha > 0) {
          alive += 1;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size * 0.55);
          ctx.restore();
        }
      });
      frame += 1;
      if (alive > 0 && frame < 95) requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    requestAnimationFrame(tick);
  }

  function buildCategoryFilterChips() {
    const chips = [`<button class="chip chip-cat chip-active" data-cat="all">Mọi chủ đề</button>`];
    Object.entries(CATEGORIES).forEach(([key, meta]) => {
      chips.push(
        `<button class="chip chip-cat" data-cat="${escapeHtml(key)}">${escapeHtml(meta.short)}</button>`
      );
    });
    el.vocabCatStrip.innerHTML = chips.join('');
  }

  function renderHome() {
    const c = getSummaryCounts();
    const masteryPct = Math.round((c.mastered / c.total) * 100);

    const masteredLen = (c.mastered / c.total) * RING_CIRCUMFERENCE;
    const activeTotalLen = ((c.mastered + c.learning) / c.total) * RING_CIRCUMFERENCE;
    el.ringMastered.style.strokeDashoffset = `${RING_CIRCUMFERENCE - masteredLen}`;
    el.ringLearning.style.strokeDashoffset = `${RING_CIRCUMFERENCE - activeTotalLen}`;

    el.homeMasteryPct.textContent = `${masteryPct}%`;
    el.homeSeenCount.textContent = `${c.seen}/${c.total}`;
    el.homeStreakCount.textContent = App.state.streak;
    el.statDue.textContent = c.due;
    el.statWeak.textContent = c.weakAlert;

    // Chỉ hiện gợi ý ngắn gọn khi có chủ đề yếu rõ rệt
    const weakest = getWeakestCategory();
    if (weakest && weakest.meta && weakest.pct < 85) {
      runtime.weakestCatKey = weakest.key;
      el.homeQueueText.textContent = `${weakest.meta.label} · ${weakest.pct}%`;
      el.homeQueueHint.hidden = false;
    } else {
      runtime.weakestCatKey = null;
      el.homeQueueHint.hidden = true;
    }

    // Biểu đồ cột dọc 5 cấp độ thành thạo (Cấp 1 -> 5, GPU scaleY 60fps)
    const lv = c.levels;
    const tierTotal = lv[1] + lv[2] + lv[3] + lv[4] + lv[5];
    const maxCount = Math.max(1, lv[1], lv[2], lv[3], lv[4], lv[5]);
    for (let i = 1; i <= 5; i++) {
      const cnt = lv[i];
      const scale = cnt > 0 && tierTotal > 0 ? Math.max(0.1, cnt / maxCount) : 0;
      el[`hmBar${i}`].style.transform = `scaleY(${scale})`;
      el[`hmCnt${i}`].textContent = cnt;
    }

    runtime.dirtyTabs.home = false;
  }


function syncSettingsUI() {
    el.segDirection.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('seg-active', btn.dataset.val === App.state.settings.direction);
    });
    el.segAccent.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('seg-active', btn.dataset.val === App.state.settings.voiceAccent);
    });
    el.segTheme.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('seg-active', btn.dataset.val === App.state.settings.theme);
    });
    el.chkSfx.checked = !!App.state.settings.sfx;
    el.chkAutoSpeak.checked = !!App.state.settings.autoSpeak;
    el.chkAutoSpeakExample.checked = !!App.state.settings.autoSpeakExample;
    el.chkShowEnMeaning.checked = !!App.state.settings.showEnglishMeaning;
    el.chkSlowSpeak.checked = !!App.state.settings.slowSpeak;
    el.btnQuizAudioToggle.classList.toggle('sound-muted', !App.state.settings.sfx);
    populateVoiceDropdown();
  }

  function saveSettings() {
    if (DB) DB.setMeta('settings', { ...App.state.settings });
  }

  function refreshAllVisibleViews() {
    runtime.dirtyTabs.home = true;
    runtime.dirtyTabs.list = true;
    runtime.dirtyTabs.progress = true;
    if (runtime.activeTab === 'home') renderHome();
    else if (runtime.activeTab === 'list') { App.renderVocabList(); runtime.dirtyTabs.list = false; }
    else if (runtime.activeTab === 'progress') { App.renderProgress(); runtime.dirtyTabs.progress = false; }
    syncSettingsUI();
  }

  // ── Tabs (chỉ render lại khi dữ liệu thực sự thay đổi -> chuyển tab 0ms) ──
  function switchTab(tabName) {
    if (!el.views[tabName]) return;
    runtime.activeTab = tabName;
    Object.entries(el.views).forEach(([name, node]) => {
      node.classList.toggle('view-active', name === tabName);
    });
    el.tabBar.querySelectorAll('.tab-item').forEach((btn) => {
      const isAct = btn.dataset.tab === tabName;
      btn.classList.toggle('tab-active', isAct);
      if (isAct) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    if (tabName === 'home' && runtime.dirtyTabs.home) renderHome();
    if (tabName === 'list') {
      if (window.ToeicLoader && !window.ToeicLoader.isAllLoaded()) {
        el.vocabResultMeta.textContent = 'Đang tải kho từ...';
        App.ensureAllCategories().then(() => {
          if (runtime.activeTab === 'list') { App.renderVocabList(); runtime.dirtyTabs.list = false; }
        });
      } else if (runtime.dirtyTabs.list) {
        App.renderVocabList();
        runtime.dirtyTabs.list = false;
      }
    }
    if (tabName === 'progress') {
      if (window.ToeicLoader && !window.ToeicLoader.isAllLoaded()) {
        App.ensureAllCategories().then(() => {
          if (runtime.activeTab === 'progress') { App.renderProgress(); runtime.dirtyTabs.progress = false; }
        });
      } else if (runtime.dirtyTabs.progress) {
        App.renderProgress();
        runtime.dirtyTabs.progress = false;
      }
    }
  }


  Object.assign(App, {
    setActiveChip,
    openCategoryInList,
    populateVoiceDropdown,
    launchConfetti,
    buildCategoryFilterChips,
    renderHome,
    syncSettingsUI,
    saveSettings,
    refreshAllVisibleViews,
    switchTab
  });
})();
