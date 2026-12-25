/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — UI Rendering (Home, Virtualized Vocab List, Progress, Voice)
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const {
    PHRASES,
    CATEGORIES,
    DB,
    AudioEngine,
    RING_CIRCUMFERENCE,
    VIRTUAL_OVERSCAN,
    ROW_HEIGHT_WITH_EN,
    ROW_HEIGHT_COMPACT,
    CATEGORY_GROUPS,
    SEARCH_INDEX,
    foldSearchText,
    runtime,
    el,
    escapeHtml,
    getWordCategory,
    isWeakWord,
    getSummaryCounts,
    getWeakestCategory,
    getWordBadge,
    getUpcomingPreview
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

    // Biểu đồ cột dọc 5 cấp độ thành thạo (Cấp 1 -> 5)
    const lv = c.levels;
    const tierTotal = lv[1] + lv[2] + lv[3] + lv[4] + lv[5];
    const maxCount = Math.max(1, lv[1], lv[2], lv[3], lv[4], lv[5]);
    for (let i = 1; i <= 5; i++) {
      const cnt = lv[i];
      const pct = cnt > 0 && tierTotal > 0 ? Math.max(10, (cnt / maxCount) * 100) : 0;
      el[`hmBar${i}`].style.height = `${pct}%`;
      el[`hmCnt${i}`].textContent = cnt;
    }

    runtime.dirtyTabs.home = false;
  }

  // ── Virtualized Vocab List (chỉ giữ ~16-20 node DOM, mượt 60fps với 10.000+ từ) ──
  const virtualPool = [];

  function createVirtualRowNode() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vocab-row virtual-row';

    const left = document.createElement('div');
    left.className = 'vr-left';
    const phraseEl = document.createElement('div');
    phraseEl.className = 'vr-phrase';
    const meaningEl = document.createElement('div');
    meaningEl.className = 'vr-meaning';
    const meaningEnEl = document.createElement('div');
    meaningEnEl.className = 'vr-meaning-en';
    left.appendChild(phraseEl);
    left.appendChild(meaningEl);
    left.appendChild(meaningEnEl);

    const right = document.createElement('div');
    right.className = 'vr-right';
    const badgeEl = document.createElement('span');
    badgeEl.className = 'vr-badge badge-new';
    const turnEl = document.createElement('span');
    turnEl.className = 'vr-turn tabular';
    right.appendChild(badgeEl);
    right.appendChild(turnEl);

    btn.appendChild(left);
    btn.appendChild(right);

    return {
      btn,
      phraseEl,
      meaningEl,
      meaningEnEl,
      badgeEl,
      turnEl,
      renderedKey: ''
    };
  }

  function paintVirtualWindow() {
    runtime.virtualRaf = 0;
    const list = runtime.vocabFiltered;
    const total = list.length;
    if (total === 0) {
      for (const slot of virtualPool) slot.btn.hidden = true;
      return;
    }

    const rowH = runtime.vocabRowHeight;
    const scrollEl = el.vocabListScroll;
    const viewH = scrollEl.clientHeight || 560;
    const listOffsetTop = el.vocabListContainer.offsetTop || 0;
    const relativeScrollTop = Math.max(0, scrollEl.scrollTop - listOffsetTop);

    const startIdx = Math.max(0, Math.floor(relativeScrollTop / rowH) - VIRTUAL_OVERSCAN);
    const visibleCount = Math.ceil(viewH / rowH) + VIRTUAL_OVERSCAN * 2 + 1;
    const endIdx = Math.min(total, startIdx + visibleCount);
    const needSlots = endIdx - startIdx;
    const showEn = !!App.state.settings.showEnglishMeaning;

    // Đảm bảo pool đủ số dòng đang hiển thị (tái sử dụng trọn đời)
    while (virtualPool.length < needSlots) {
      const slot = createVirtualRowNode();
      virtualPool.push(slot);
      el.vocabVirtualSpacer.appendChild(slot.btn);
    }

    for (let i = 0; i < virtualPool.length; i++) {
      const slot = virtualPool[i];
      if (i >= needSlots) {
        slot.btn.hidden = true;
        slot.renderedKey = '';
        continue;
      }

      const dataIdx = startIdx + i;
      const p = list[dataIdx];
      const w = App.state.words[p.id];
      const isLast = dataIdx === total - 1;
      const key = `${p.id}|${w.level}|${w.seen}|${w.nextDueTurn}|${App.state.turn}|${showEn ? 1 : 0}|${rowH}|${isLast ? 1 : 0}`;

      slot.btn.hidden = false;
      slot.btn.style.height = `${rowH}px`;
      slot.btn.style.transform = `translate3d(0, ${dataIdx * rowH}px, 0)`;

      if (slot.renderedKey !== key) {
        slot.renderedKey = key;
        const badge = getWordBadge(w);
        slot.btn.dataset.phraseId = String(p.id);
        slot.btn.classList.toggle('is-last-row', isLast);
        slot.phraseEl.textContent = p.phrase;
        slot.meaningEl.textContent = p.meaning;
        slot.meaningEnEl.hidden = !showEn;
        if (showEn) slot.meaningEnEl.textContent = p.meaningEn;
        slot.badgeEl.textContent = badge.text;
        slot.badgeEl.className = `vr-badge ${badge.cls}`;
        slot.turnEl.textContent = badge.turnText;
      }
    }
  }

  function scheduleVirtualPaint() {
    if (runtime.virtualRaf) return;
    runtime.virtualRaf = requestAnimationFrame(paintVirtualWindow);
  }

  function renderVocabList(resetScroll = false) {
    const c = getSummaryCounts();
    el.fCountAll.textContent = c.total;
    el.fCountDue.textContent = c.due;
    el.fCountWeak.textContent = c.weakAlert;
    el.fCountLearning.textContent = c.learning;
    el.fCountMastered.textContent = c.mastered;
    el.fCountNew.textContent = c.unseen;

    const foldedQ = foldSearchText(runtime.searchQuery.trim());
    const nextTurn = App.state.turn + 1;
    const statusFilter = runtime.vocabFilter;
    const catFilter = runtime.vocabCatFilter;

    const filtered = [];
    for (let i = 0; i < PHRASES.length; i++) {
      const p = PHRASES[i];
      if (catFilter !== 'all' && p.category !== catFilter) continue;

      const w = App.state.words[p.id];
      if (statusFilter === 'due' && !(w.seen > 0 && w.nextDueTurn <= nextTurn && w.level < 5)) continue;
      if (statusFilter === 'weak' && !isWeakWord(w)) continue;
      if (statusFilter === 'learning' && !(w.seen > 0 && w.level < 5)) continue;
      if (statusFilter === 'mastered' && !(w.level >= 5)) continue;
      if (statusFilter === 'new' && w.seen !== 0) continue;

      if (foldedQ && !SEARCH_INDEX[i].includes(foldedQ)) continue;
      filtered.push(p);
    }

    runtime.vocabFiltered = filtered;
    runtime.vocabRowHeight = App.state.settings.showEnglishMeaning ? ROW_HEIGHT_WITH_EN : ROW_HEIGHT_COMPACT;

    if (resetScroll && el.vocabListScroll) {
      el.vocabListScroll.scrollTop = 0;
    }

    if (filtered.length === 0) {
      el.vocabResultMeta.textContent = '0 kết quả';
      el.btnPracticeFiltered.hidden = true;
      el.vocabVirtualSpacer.style.height = '0px';
      el.vocabListContainer.hidden = true;
      el.vocabEmptyState.hidden = false;
      for (const slot of virtualPool) {
        slot.btn.hidden = true;
        slot.renderedKey = '';
      }
      return;
    }

    el.vocabResultMeta.textContent = `${filtered.length.toLocaleString('vi-VN')} cụm từ`;
    const isNarrowed = statusFilter !== 'all' || catFilter !== 'all' || Boolean(foldedQ);
    if (isNarrowed && filtered.length >= 1) {
      el.btnPracticeFiltered.hidden = false;
      el.btnPracticeFiltered.textContent = `Luyện ${filtered.length} cụm này`;
    } else {
      el.btnPracticeFiltered.hidden = true;
    }
    el.vocabListContainer.hidden = false;
    el.vocabEmptyState.hidden = true;
    el.vocabVirtualSpacer.style.height = `${filtered.length * runtime.vocabRowHeight}px`;

    // Buộc paint lại nếu đang mở tab Kho từ
    paintVirtualWindow();
  }

  async function renderDbCard() {
    if (!DB) return;
    const stats = await DB.getStats();
    el.dbStatusDot.className = `status-dot ${stats.isFallback ? 'dot-orange' : 'dot-green'}`;
    el.dbEngineTitle.textContent = stats.isFallback ? 'Bộ nhớ tạm' : 'Dữ liệu đã lưu';
    el.dbStatsSub.textContent = `${stats.wordCount} cụm · ${stats.historyCount} lượt`;
  }

  function renderProgress() {
    const c = getSummaryCounts();
    const totalAns = App.state.totalCorrect + App.state.totalWrong;
    const accText = totalAns > 0 ? `${Math.round((App.state.totalCorrect / totalAns) * 100)}%` : '—';

    el.progressTurnPill.textContent = `Lượt #${App.state.turn}`;
    el.kpiTotalTurns.textContent = App.state.turn;
    el.kpiAccuracy.textContent = accText;
    el.kpiBestStreak.textContent = App.state.bestStreak;
    el.kpiSeenCount.textContent = `${c.seen}/${c.total}`;

    const lv = c.levels;
    const tierTotal = lv[1] + lv[2] + lv[3] + lv[4] + lv[5];
    const denom = Math.max(1, tierTotal);
    for (let i = 1; i <= 5; i++) {
      const pct = lv[i] > 0 ? Math.max(4, (lv[i] / denom) * 100) : 0;
      el[`segLv${i}`].style.width = tierTotal > 0 ? `${(lv[i] / denom) * 100}%` : '0%';
      el[`progBar${i}`].style.width = `${pct}%`;
      el[`legLv${i}`].textContent = lv[i];
    }

    // Upcoming Queue Preview
    const upcoming = getUpcomingPreview(5);
    el.upcomingQueueList.innerHTML = upcoming
      .map(({ p, kind }) => {
        const w = App.state.words[p.id];
        let badgeCls = 'badge-new';
        let badgeTxt = 'Mới';
        let subTxt = getWordCategory(p).short;
        if (kind === 'due') {
          badgeCls = 'badge-due';
          badgeTxt = w.level === 0 ? 'Cần củng cố' : `Cần ôn · Cấp ${w.level}`;
          subTxt = `Sai ${w.wrong} · Đúng ${w.correct}`;
        } else if (kind === 'soon') {
          const gap = Math.max(1, w.nextDueTurn - App.state.turn);
          badgeCls = w.level >= 5 ? 'badge-mastered' : 'badge-learning';
          badgeTxt = `Còn ${gap} lượt`;
          subTxt = getWordCategory(p).short;
        }
        return `
          <button class="q-row" data-phrase-id="${p.id}" type="button">
            <div class="vr-left">
              <div class="vr-phrase">${escapeHtml(p.phrase)}</div>
              <div class="vr-meaning">${escapeHtml(subTxt)}</div>
            </div>
            <span class="vr-badge ${badgeCls}">${badgeTxt}</span>
          </button>
        `;
      })
      .join('');

    // Weak words list
    const weakList = PHRASES
      .filter((p) => App.state.words[p.id].wrong > 0)
      .sort((a, b) => {
        const wa = App.state.words[a.id];
        const wb = App.state.words[b.id];
        const scoreA = wa.recentErrors * 3 + (wa.wrong / wa.seen) * 4 - wa.level;
        const scoreB = wb.recentErrors * 3 + (wb.wrong / wb.seen) * 4 - wb.level;
        return scoreB - scoreA;
      })
      .slice(0, 5);

    if (weakList.length === 0) {
      el.weakWordsList.innerHTML = `<div class="q-empty">Chưa có cụm từ hay sai. Cứ bấm <strong>Học ngay</strong> để bắt đầu!</div>`;
    } else {
      el.weakWordsList.innerHTML = weakList
        .map((p) => {
          const w = App.state.words[p.id];
          const acc = Math.round((w.correct / w.seen) * 100);
          return `
            <button class="q-row" data-phrase-id="${p.id}" type="button">
              <div class="vr-left">
                <div class="vr-phrase">${escapeHtml(p.phrase)}</div>
                <div class="vr-meaning">${escapeHtml(p.meaning)}</div>
              </div>
              <div class="vr-right">
                <span class="vr-badge badge-due tabular">Sai ${w.wrong} lần</span>
                <span class="vr-turn tabular">${acc}% đúng</span>
              </div>
            </button>
          `;
        })
        .join('');
    }

    // Category Mastery Bars
    el.catProgressList.innerHTML = Object.entries(CATEGORIES)
      .map(([key, meta]) => {
        const group = CATEGORY_GROUPS.get(key) || [];
        const total = group.length || 1;
        let mastered = 0;
        let learning = 0;
        for (const p of group) {
          const w = App.state.words[p.id];
          if (w.level >= 5) mastered += 1;
          else if (w.seen > 0) learning += 1;
        }
        const valText = learning > 0
          ? `${mastered}/${total} · ${learning} học`
          : `${mastered}/${total}`;
        return `
          <button type="button" class="cat-prog-row" data-open-cat="${escapeHtml(key)}">
            <div class="cat-prog-top">
              <span class="cat-prog-name">
                <span class="cat-prog-dot" style="background:${escapeHtml(meta.color)}"></span>
                <span class="cat-prog-title">${escapeHtml(meta.label)}</span>
                ${meta.tier === 'high' ? '<span class="tier-pill">750+</span>' : ''}
              </span>
              <span class="cat-prog-val tabular">${valText}</span>
            </div>
            <div class="cat-prog-track">
              <div class="cat-prog-mastered" style="width:${(mastered / total) * 100}%"></div>
              <div class="cat-prog-learning" style="width:${(learning / total) * 100}%"></div>
            </div>
          </button>
        `;
      })
      .join('');

    renderDbCard();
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
    else if (runtime.activeTab === 'list') { renderVocabList(); runtime.dirtyTabs.list = false; }
    else if (runtime.activeTab === 'progress') { renderProgress(); runtime.dirtyTabs.progress = false; }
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
          if (runtime.activeTab === 'list') { renderVocabList(); runtime.dirtyTabs.list = false; }
        });
      } else if (runtime.dirtyTabs.list) {
        renderVocabList();
        runtime.dirtyTabs.list = false;
      }
    }
    if (tabName === 'progress') {
      if (window.ToeicLoader && !window.ToeicLoader.isAllLoaded()) {
        App.ensureAllCategories().then(() => {
          if (runtime.activeTab === 'progress') { renderProgress(); runtime.dirtyTabs.progress = false; }
        });
      } else if (runtime.dirtyTabs.progress) {
        renderProgress();
        runtime.dirtyTabs.progress = false;
      }
    }
  }


  Object.assign(App, {
    virtualPool,
    setActiveChip,
    openCategoryInList,
    populateVoiceDropdown,
    launchConfetti,
    buildCategoryFilterChips,
    renderHome,
    paintVirtualWindow,
    scheduleVirtualPaint,
    renderVocabList,
    renderDbCard,
    renderProgress,
    syncSettingsUI,
    saveSettings,
    refreshAllVisibleViews,
    switchTab
  });
})();
