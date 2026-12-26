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
    runtime,
    el,
    escapeHtml,
    getSummaryCounts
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

  // ── Confetti (delta-time physics, uncapped VSync 60/90/120/144/240Hz+) ───
  let confettiRaf = 0;
  function launchConfetti() {
    const canvas = el.confettiCanvas;
    if (!canvas) return;
    if (confettiRaf) {
      cancelAnimationFrame(confettiRaf);
      confettiRaf = 0;
    }
    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true }) || canvas.getContext('2d');
    if (!ctx) return;
    const rect = el.appShell.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const colors = ['#007AFF', '#34C759', '#FF9500', '#AF52DE', '#FF2D55', '#FFD60A'];
    const particles = new Array(42);
    for (let i = 0; i < 42; i++) {
      particles[i] = {
        x: w * 0.5 + (Math.random() - 0.5) * 60,
        y: h * 0.42,
        vx: (Math.random() - 0.5) * 660, // px/giây (độc lập FPS)
        vy: -(Math.random() * 600 + 180),
        size: Math.random() * 6 + 4,
        color: colors[Math.floor(Math.random() * colors.length)],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 15, // rad/giây
        alpha: 1
      };
    }

    const GRAVITY = 1008; // px/s^2 (tương đương 0.28 * 60^2)
    const ALPHA_DECAY = 0.9; // mỗi giây (~0.015 * 60)
    const MAX_DURATION = 1.6; // giây thực trên mọi tần số quét
    let startTs = 0;
    let lastTs = 0;

    function tick(ts) {
      if (!startTs) {
        startTs = ts;
        lastTs = ts;
      }
      const dt = Math.min(0.05, Math.max(0.0005, (ts - lastTs) / 1000));
      const elapsed = (ts - startTs) / 1000;
      lastTs = ts;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, targetW, targetH);
      let alive = 0;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += GRAVITY * dt;
        p.rot += p.vrot * dt;
        p.alpha -= ALPHA_DECAY * dt;
        if (p.alpha > 0) {
          alive += 1;
          const cos = Math.cos(p.rot) * dpr;
          const sin = Math.sin(p.rot) * dpr;
          ctx.globalAlpha = p.alpha;
          ctx.setTransform(cos, sin, -sin, cos, p.x * dpr, p.y * dpr);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size * 0.5, -p.size * 0.25, p.size, p.size * 0.55);
        }
      }
      ctx.globalAlpha = 1;
      if (alive > 0 && elapsed < MAX_DURATION) {
        confettiRaf = requestAnimationFrame(tick);
      } else {
        confettiRaf = 0;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, targetW, targetH);
      }
    }
    confettiRaf = requestAnimationFrame(tick);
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

  const lastHomeScales = [-1, -1, -1, -1, -1, -1];
  const lastHomeCounts = [-1, -1, -1, -1, -1, -1];
  let lastHomeStreak = -1;

  function renderHome() {
    const c = getSummaryCounts();

    // Biểu đồ cột dọc 5 cấp độ thành thạo (GPU scale3d 120fps+, bỏ qua DOM write trùng)
    const lv = c.levels;
    const tierTotal = lv[1] + lv[2] + lv[3] + lv[4] + lv[5];
    const maxCount = Math.max(1, lv[1], lv[2], lv[3], lv[4], lv[5]);
    for (let i = 1; i <= 5; i++) {
      const cnt = lv[i];
      const scale = cnt > 0 && tierTotal > 0 ? Math.max(0.1, cnt / maxCount) : 0;
      if (lastHomeScales[i] !== scale) {
        lastHomeScales[i] = scale;
        el[`hmBar${i}`].style.transform = `scale3d(1, ${scale}, 1)`;
      }
      if (lastHomeCounts[i] !== cnt) {
        lastHomeCounts[i] = cnt;
        el[`hmCnt${i}`].textContent = cnt;
      }
    }

    // Chuỗi streak trên header Home (0 = trung tính, 1..4 = cam ấm, >=5 = gradient lửa rực)
    const streak = App.state.streak || 0;
    if (el.homeStreakPill && el.homeStreakCount && lastHomeStreak !== streak) {
      const grew = lastHomeStreak >= 0 && streak > lastHomeStreak;
      lastHomeStreak = streak;
      el.homeStreakCount.textContent = streak;
      el.homeStreakPill.classList.toggle('is-lit', streak >= 1 && streak < 5);
      el.homeStreakPill.classList.toggle('is-hot', streak >= 5);
      const best = Math.max(streak, App.state.bestStreak || 0);
      el.homeStreakPill.setAttribute('aria-label', `Chuỗi đúng liên tiếp: ${streak}, kỷ lục: ${best}`);
      el.homeStreakPill.title = best > 0 ? `Chuỗi đúng: ${streak} · Kỷ lục: ${best}` : 'Chuỗi đúng liên tiếp';
      if (grew) {
        el.homeStreakPill.classList.remove('streak-pop');
        requestAnimationFrame(() => {
          if (el.homeStreakPill) el.homeStreakPill.classList.add('streak-pop');
        });
      }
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
        if (runtime.dirtyTabs.list) {
          App.renderVocabList();
          runtime.dirtyTabs.list = false;
        }
        App.ensureAllCategories().finally(() => {
          if (runtime.activeTab === 'list') {
            App.renderVocabList();
            runtime.dirtyTabs.list = false;
          } else {
            runtime.dirtyTabs.list = true;
          }
        });
      } else if (runtime.dirtyTabs.list) {
        App.renderVocabList();
        runtime.dirtyTabs.list = false;
      }
    }
    if (tabName === 'progress') {
      if (window.ToeicLoader && !window.ToeicLoader.isAllLoaded()) {
        if (runtime.dirtyTabs.progress) {
          App.renderProgress();
          runtime.dirtyTabs.progress = false;
        }
        App.ensureAllCategories().finally(() => {
          if (runtime.activeTab === 'progress') {
            App.renderProgress();
            runtime.dirtyTabs.progress = false;
          } else {
            runtime.dirtyTabs.progress = true;
          }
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
