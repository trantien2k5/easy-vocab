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

  const ACC_RING_CIRCUMFERENCE = 2 * Math.PI * 46; // r = 46 -> ~289.03
  const Q_CHEVRON_SVG = '<svg class="q-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';
  const TIER_CHEVRON_SVG = '<svg class="cat-tier-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';

  function renderProgressCategories() {
    const tiers = window.TOEIC_TIERS || {};
    const manifestMap = window.TOEIC_MANIFEST_MAP || {};
    const mode = runtime.progressCatMode === 'active' ? 'active' : 'all';

    // Đồng bộ trạng thái nút chuyển Tất cả / Đang học
    if (el.catModeToggle) {
      el.catModeToggle.querySelectorAll('.cat-mode-btn').forEach((btn) => {
        const active = btn.dataset.catMode === mode;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }

    const tierGroups = new Map();
    const tierOrder = Object.keys(tiers);
    for (const tk of tierOrder) {
      tierGroups.set(tk, {
        key: tk,
        meta: tiers[tk],
        cats: [],
        mastered: 0,
        learning: 0,
        total: 0
      });
    }

    for (const [key, meta] of Object.entries(CATEGORIES)) {
      const tierKey = meta.tier && tierGroups.has(meta.tier) ? meta.tier : (tierOrder[0] || 'core');
      if (!tierGroups.has(tierKey)) {
        tierGroups.set(tierKey, {
          key: tierKey,
          meta: { label: 'Chủ đề', short: 'Chủ đề', color: '#007AFF' },
          cats: [],
          mastered: 0,
          learning: 0,
          total: 0
        });
      }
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

      const bucket = tierGroups.get(tierKey);
      bucket.mastered += mastered;
      bucket.learning += learning;
      bucket.total += total;
      if (mode === 'all' || mastered > 0 || learning > 0) {
        bucket.cats.push({ key, meta, mastered, learning, total });
      }
    }

    if (!runtime.expandedTiersInitialized) {
      runtime.expandedTiers.clear();
      let anyActive = false;
      for (const bucket of tierGroups.values()) {
        if (bucket.mastered > 0 || bucket.learning > 0) {
          runtime.expandedTiers.add(bucket.key);
          anyActive = true;
        }
      }
      if (!anyActive && tierGroups.size > 0) {
        runtime.expandedTiers.add(tierOrder[0] || 'core');
      }
      runtime.expandedTiersInitialized = true;
    }

    const visibleBuckets = [];
    for (const bucket of tierGroups.values()) {
      if (bucket.cats.length > 0) visibleBuckets.push(bucket);
    }

    if (visibleBuckets.length === 0) {
      el.catProgressList.innerHTML = '<div class="cat-empty-card">Chưa có chủ đề nào đang học. Bấm <strong>Học ngay</strong> ở trang chủ để bắt đầu!</div>';
      return;
    }

    el.catProgressList.innerHTML = visibleBuckets
      .map((bucket) => {
        const isExpanded = mode === 'active' || runtime.expandedTiers.has(bucket.key);
        const safeTotal = Math.max(1, bucket.total);
        const subParts = [`${bucket.cats.length} chủ đề`];
        if (bucket.learning > 0) subParts.push(`${bucket.learning} đang học`);
        if (bucket.mastered > 0) subParts.push(`${bucket.mastered} đã thạo`);

        const rowsHtml = bucket.cats
          .map(({ key, meta, mastered, learning, total }) => {
            const valText = learning > 0
              ? `${mastered}/${total} · ${learning} học`
              : `${mastered}/${total}`;
            return `
              <button type="button" class="cat-prog-row" data-open-cat="${escapeHtml(key)}">
                <div class="cat-prog-top">
                  <span class="cat-prog-name">
                    <span class="cat-prog-dot" style="background:${escapeHtml(meta.color)}"></span>
                    <span class="cat-prog-title">${escapeHtml(meta.label)}</span>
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

        const tierBadge = bucket.key !== 'core' && bucket.meta.short
          ? `<span class="tier-pill tier-pill-${escapeHtml(bucket.key)}">${escapeHtml(bucket.meta.short)}</span>`
          : '';
        return `
          <div class="cat-tier-card${isExpanded ? ' is-expanded' : ''}" data-tier-card="${escapeHtml(bucket.key)}">
            <button type="button" class="cat-tier-header" data-toggle-tier="${escapeHtml(bucket.key)}" aria-expanded="${isExpanded ? 'true' : 'false'}">
              <div class="cat-tier-top">
                <span class="cat-tier-left">
                  <span class="cat-tier-swatch" style="background:${escapeHtml(bucket.meta.color)}"></span>
                  <span class="cat-tier-title-wrap">
                    <span class="cat-tier-title">${escapeHtml(bucket.meta.label)}${tierBadge}</span>
                    <span class="cat-tier-sub tabular" style="display:block">${escapeHtml(subParts.join(' · '))}</span>
                  </span>
                </span>
                <span class="cat-tier-right">
                  <span class="cat-tier-count tabular">${bucket.mastered.toLocaleString('vi-VN')}/${bucket.total.toLocaleString('vi-VN')}</span>
                  ${TIER_CHEVRON_SVG}
                </span>
              </div>
              <div class="cat-prog-track is-tier-track">
                <div class="cat-prog-mastered" style="transform:scale3d(${bucket.mastered / safeTotal}, 1, 1)"></div>
                <div class="cat-prog-learning" style="transform:scale3d(${(bucket.mastered + bucket.learning) / safeTotal}, 1, 1)"></div>
              </div>
            </button>
            <div class="cat-tier-body"${isExpanded ? '' : ' hidden'}>
              ${rowsHtml}
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderProgress() {
    const c = getSummaryCounts();
    const totalAns = App.state.totalCorrect + App.state.totalWrong;
    const accPct = totalAns > 0 ? Math.round((App.state.totalCorrect / totalAns) * 100) : null;
    const accText = accPct !== null ? `${accPct}%` : '—';

    el.progressTurnPill.textContent = `Lượt ${App.state.turn}`;
    el.kpiTotalTurns.textContent = App.state.turn.toLocaleString('vi-VN');
    el.kpiAccuracy.textContent = accText;
    el.kpiBestStreak.textContent = App.state.bestStreak;
    if (el.kpiDueCount) el.kpiDueCount.textContent = c.due;
    el.kpiSeenCount.textContent = `${c.seen.toLocaleString('vi-VN')} / ${c.total.toLocaleString('vi-VN')}`;

    if (el.kpiAccRing) {
      const offset = accPct !== null ? ACC_RING_CIRCUMFERENCE * (1 - accPct / 100) : ACC_RING_CIRCUMFERENCE;
      el.kpiAccRing.setAttribute('stroke-dashoffset', offset.toFixed(2));
      el.kpiAccRing.classList.remove('is-high', 'is-mid', 'is-low');
      if (accPct !== null) {
        if (accPct >= 80) el.kpiAccRing.classList.add('is-high');
        else if (accPct >= 50) el.kpiAccRing.classList.add('is-mid');
        else el.kpiAccRing.classList.add('is-low');
      }
    }

    if (el.kpiSeenPct) {
      const rawPct = c.total > 0 ? (c.seen / c.total) * 100 : 0;
      el.kpiSeenPct.textContent = c.seen === 0
        ? '0%'
        : (rawPct < 1 ? `${rawPct.toFixed(1).replace('.', ',')}%` : `${Math.round(rawPct)}%`);
    }
    if (el.kpiSeenBar) {
      const ratio = c.total > 0 ? Math.min(1, c.seen / c.total) : 0;
      el.kpiSeenBar.style.transform = `scale3d(${ratio}, 1, 1)`;
    }
    if (el.kpiCorrectPill) el.kpiCorrectPill.textContent = `${App.state.totalCorrect.toLocaleString('vi-VN')} đúng`;
    if (el.kpiWrongPill) el.kpiWrongPill.textContent = `${App.state.totalWrong.toLocaleString('vi-VN')} sai`;
    if (el.progLevelsTotal) el.progLevelsTotal.textContent = `${c.seen.toLocaleString('vi-VN')} đã học`;

    // 6 cấp (0..5) — tổng luôn khớp tuyệt đối với "Đã tiếp xúc"
    const lv = c.levels;
    const denom = Math.max(1, c.seen);
    for (let i = 0; i <= 5; i++) {
      const ratio = lv[i] > 0 ? Math.max(0.04, lv[i] / denom) : 0;
      const seg = el[`segLv${i}`];
      if (seg) {
        seg.style.flexGrow = String(lv[i]);
        seg.hidden = lv[i] === 0;
      }
      if (el[`progBar${i}`]) el[`progBar${i}`].style.transform = `scale3d(${ratio}, 1, 1)`;
      if (el[`legLv${i}`]) el[`legLv${i}`].textContent = lv[i];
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
            <span class="q-row-right">
              <span class="vr-badge ${badgeCls}">${badgeTxt}</span>
              ${Q_CHEVRON_SVG}
            </span>
          </button>
        `;
      })
      .join('');

    // Weak words list (1-pass Top-5 display + collect full weakIdsCache for "Luyện ngay")
    const weakTop = [];
    const weakIdsAll = [];
    for (let i = 0; i < PHRASES.length; i++) {
      const p = PHRASES[i];
      const wa = App.state.words[p.id];
      if (!wa || wa.wrong <= 0 || wa.seen <= 0) continue;
      if (isWeakWord(wa)) weakIdsAll.push(p.id);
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
    runtime.weakIdsCache = weakIdsAll.length > 0 ? weakIdsAll : weakList.map((p) => p.id);
    if (el.btnPracticeWeak) {
      el.btnPracticeWeak.hidden = runtime.weakIdsCache.length === 0;
    }

    if (weakList.length === 0) {
      el.weakWordsList.innerHTML = `<div class="q-empty">Chưa có cụm từ hay sai. Cứ bấm <strong>Học ngay</strong> ở trang chủ để bắt đầu!</div>`;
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
              <span class="q-row-right">
                <div class="vr-right">
                  <span class="vr-badge badge-due tabular">Sai ${w.wrong} lần</span>
                  <span class="vr-turn tabular">${acc}% đúng</span>
                </div>
                ${Q_CHEVRON_SVG}
              </span>
            </button>
          `;
        })
        .join('');
    }

    renderProgressCategories();
    renderDbCard();
  }


  Object.assign(App, {
    virtualPool,
    syncVirtualMetrics,
    paintVirtualWindow,
    scheduleVirtualPaint,
    renderVocabList,
    renderDbCard,
    renderProgressCategories,
    renderProgress
  });
})();
