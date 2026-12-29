/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Virtualized Vocab List, Progress Analytics & Backup Card
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const {
    PHRASES,
    CATEGORIES,
    DB,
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
    getWordBadge,
    getUpcomingPreview
  } = App;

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
      lastH: -1,
      lastY: -1,
      lastId: -1,
      lastLv: -1,
      lastSeen: -1,
      lastDue: -1,
      lastTurn: -1,
      lastShowEn: -1,
      lastIsLast: -1,
      renderedKey: ''
    };
  }

  // Cache kích thước khung cuộn ảo để không đọc layout mỗi frame khi scroll
  let virtualViewH = 0;
  let virtualListTop = 0;

  function syncVirtualMetrics() {
    if (!el.vocabListScroll || !el.vocabListContainer) return;
    virtualViewH = el.vocabListScroll.clientHeight || 560;
    virtualListTop = el.vocabListContainer.offsetTop || 0;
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
    if (virtualViewH === 0) syncVirtualMetrics();
    const viewH = virtualViewH || 560;
    const relativeScrollTop = Math.max(0, scrollEl.scrollTop - virtualListTop);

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
      const isLast = dataIdx === total - 1 ? 1 : 0;
      const showEnBit = showEn ? 1 : 0;
      const y = dataIdx * rowH;

      if (slot.btn.hidden) slot.btn.hidden = false;
      if (slot.lastH !== rowH) {
        slot.lastH = rowH;
        slot.btn.style.height = `${rowH}px`;
      }
      if (slot.lastY !== y) {
        slot.lastY = y;
        slot.btn.style.transform = `translate3d(0, ${y}px, 0)`;
      }

      if (
        slot.renderedKey === '' ||
        slot.lastId !== p.id ||
        slot.lastLv !== w.level ||
        slot.lastSeen !== w.seen ||
        slot.lastDue !== w.nextDueTurn ||
        slot.lastTurn !== App.state.turn ||
        slot.lastShowEn !== showEnBit ||
        slot.lastIsLast !== isLast
      ) {
        slot.lastId = p.id;
        slot.lastLv = w.level;
        slot.lastSeen = w.seen;
        slot.lastDue = w.nextDueTurn;
        slot.lastTurn = App.state.turn;
        slot.lastShowEn = showEnBit;
        slot.lastIsLast = isLast;
        slot.renderedKey = '1';
        const badge = getWordBadge(w);
        slot.btn.dataset.phraseId = String(p.id);
        slot.btn.classList.toggle('is-last-row', isLast === 1);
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
      const stillLoading = Boolean(window.ToeicLoader && !window.ToeicLoader.isAllLoaded());
      el.vocabResultMeta.textContent = stillLoading ? 'Đang tải kho từ...' : '0 kết quả';
      el.btnPracticeFiltered.hidden = true;
      el.vocabVirtualSpacer.style.height = '0px';
      el.vocabListContainer.hidden = true;
      el.vocabEmptyState.hidden = stillLoading;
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

    // Cập nhật cache kích thước 1 lần trước khi paint lại
    syncVirtualMetrics();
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

    el.progressTurnPill.textContent = `Lượt ${App.state.turn}`;
    el.kpiTotalTurns.textContent = App.state.turn;
    el.kpiAccuracy.textContent = accText;
    el.kpiBestStreak.textContent = App.state.bestStreak;
    el.kpiSeenCount.textContent = `${c.seen}/${c.total}`;

    const lv = c.levels;
    const tierTotal = lv[1] + lv[2] + lv[3] + lv[4] + lv[5];
    const denom = Math.max(1, tierTotal);
    for (let i = 1; i <= 5; i++) {
      const ratio = lv[i] > 0 ? Math.max(0.04, lv[i] / denom) : 0;
      el[`segLv${i}`].style.width = tierTotal > 0 ? `${(lv[i] / denom) * 100}%` : '0%';
      el[`progBar${i}`].style.transform = `scale3d(${ratio}, 1, 1)`;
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

    // Weak words list (1-pass Top-5 scan thay vì sort toàn bộ 3.000 từ)
    const weakTop = [];
    for (let i = 0; i < PHRASES.length; i++) {
      const p = PHRASES[i];
      const wa = App.state.words[p.id];
      if (!wa || wa.wrong <= 0 || wa.seen <= 0) continue;
      const score = wa.recentErrors * 3 + (wa.wrong / wa.seen) * 4 - wa.level;
      if (weakTop.length === 5 && score <= weakTop[4].score) continue;
      let pos = weakTop.length;
      if (pos < 5) weakTop.push({ p, score });
      else {
        weakTop[4] = { p, score };
        pos = 4;
      }
      while (pos > 0 && weakTop[pos].score > weakTop[pos - 1].score) {
        const tmp = weakTop[pos];
        weakTop[pos] = weakTop[pos - 1];
        weakTop[pos - 1] = tmp;
        pos -= 1;
      }
    }
    const weakList = weakTop.map((x) => x.p);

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

    // Category Mastery Bars (30 chủ đề phân nhóm thông minh theo 5 trụ cột)
    const tiers = window.TOEIC_TIERS || {};
    const manifestMap = window.TOEIC_MANIFEST_MAP || {};
    el.catProgressList.innerHTML = Object.entries(CATEGORIES)
      .map(([key, meta]) => {
        const group = CATEGORY_GROUPS.get(key) || [];
        const manifestCount = manifestMap[key] ? manifestMap[key].count : 0;
        const total = group.length || manifestCount || 1;
        let mastered = 0;
        let learning = 0;
        for (const p of group) {
          const w = App.state.words[p.id];
          if (!w) continue;
          if (w.level >= 5) mastered += 1;
          else if (w.seen > 0) learning += 1;
        }
        const valText = learning > 0
          ? `${mastered}/${total} · ${learning} học`
          : `${mastered}/${total}`;
        const tierInfo = meta.tier && meta.tier !== 'core' ? tiers[meta.tier] : null;
        const tierBadge = tierInfo
          ? `<span class="tier-pill tier-pill-${escapeHtml(meta.tier)}">${escapeHtml(tierInfo.short)}</span>`
          : '';
        return `
          <button type="button" class="cat-prog-row" data-open-cat="${escapeHtml(key)}">
            <div class="cat-prog-top">
              <span class="cat-prog-name">
                <span class="cat-prog-dot" style="background:${escapeHtml(meta.color)}"></span>
                <span class="cat-prog-title">${escapeHtml(meta.label)}</span>
                ${tierBadge}
              </span>
              <span class="cat-prog-val tabular">${valText}</span>
            </div>
            <div class="cat-prog-track">
              <div class="cat-prog-mastered" style="transform:scale3d(${mastered / total}, 1, 1)"></div>
              <div class="cat-prog-learning" style="transform:scale3d(${(mastered + learning) / total}, 1, 1)"></div>
            </div>
          </button>
        `;
      })
      .join('');

    renderDbCard();
  }


  Object.assign(App, {
    virtualPool,
    syncVirtualMetrics,
    paintVirtualWindow,
    scheduleVirtualPaint,
    renderVocabList,
    renderDbCard,
    renderProgress
  });
})();
