/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Turn-Based 5-Level Adaptive Spaced Repetition Scheduler
   - 100% theo LƯỢT HỌC (không dùng đồng hồ / ngày giờ).
   - Đúng 5 lần liên tiếp = Thành thạo (Cấp 5), trả lời sai đặt lại chuỗi về 0.
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const {
    LEVEL_NAMES,
    PHRASES,
    PHRASE_MAP,
    DB,
    CATEGORY_GROUPS,
    POS_GROUPS,
    PHRASE_WORD_COUNT,
    BIDIR_EXCLUDE,
    runtime,
    invalidateMetricsCache,
    getProgressPayload,
    showToast
  } = App;

  function computeReviewPriority(phrase, w, nextTurn) {
    const overdue = Math.max(0, nextTurn - w.nextDueTurn);
    const errorRate = w.seen > 0 ? w.wrong / w.seen : 0;
    const lowMastery = 5 - w.level;
    const categoryBonus = phrase.category !== App.state.lastCategory ? 1.4 : 0;
    const lapseBonus = (w.lapses || 0) * 1.5;
    // Chỉ phạt nhẹ nếu vừa xuất hiện ngay lượt trước (tránh lặp dày đặc),
    // KHÔNG phạt từ đã nghỉ đủ >= 2 lượt khi đúng hẹn nextDueTurn!
    const tooRecentPenalty = w.lastTurn === App.state.turn ? -1000 : (w.lastTurn === App.state.turn - 1 ? -18 : 0);
    return (
      overdue * 3.0 +
      lowMastery * 3.0 +
      w.recentErrors * 4.2 +
      errorRate * 5.5 +
      lapseBonus +
      categoryBonus +
      tooRecentPenalty
    );
  }

  function getCategorySeenCounts() {
    const counts = {};
    for (const p of PHRASES) {
      if (App.state.words[p.id].seen > 0) {
        counts[p.category] = (counts[p.category] || 0) + 1;
      }
    }
    return counts;
  }

  function rankBalancedUnseen(unseenList, excludeLastCat = true) {
    const diffCat = excludeLastCat
      ? unseenList.filter((p) => p.category !== App.state.lastCategory)
      : unseenList;
    const candidates = diffCat.length ? [...diffCat] : [...unseenList];
    const catSeen = getCategorySeenCounts();
    candidates.sort((a, b) => (catSeen[a.category] || 0) - (catSeen[b.category] || 0) || a.id - b.id);
    return candidates;
  }

  function pickNextPhrase() {
    const nextTurn = App.state.turn + 1;
    // Chế độ luyện tập trung (ví dụ: Hay sai / Chủ đề cụ thể)
    if (runtime.practicePoolIds && runtime.practicePoolIds.size > 0) {
      const scoped = [];
      for (const id of runtime.practicePoolIds) {
        const p = PHRASE_MAP.get(id);
        if (p) scoped.push(p);
      }
      if (scoped.length > 0) {
        const eligibleScoped = scoped.length > 1
          ? scoped.filter((p) => p.id !== App.state.lastPhraseId)
          : scoped;
        eligibleScoped.sort((a, b) => {
          const wa = App.state.words[a.id];
          const wb = App.state.words[b.id];
          const sa = computeReviewPriority(a, wa, nextTurn);
          const sb = computeReviewPriority(b, wb, nextTurn);
          return sb - sa || wa.lastTurn - wb.lastTurn || a.id - b.id;
        });
        return eligibleScoped[0];
      }
    }

    const seenIds = runtime.activeWordIds;
    const eligible = [];
    const dueUrgent = [];
    const dueNormal = [];
    const unseen = [];
    let activeLearningCount = 0;

    // 1. Quét nhanh O(active) chỉ các từ đã học để phân loại cần ôn
    for (const id of seenIds) {
      const p = PHRASE_MAP.get(id);
      if (!p || id === App.state.lastPhraseId) continue;
      const w = App.state.words[id];
      if (!w || w.seen === 0) continue;
      if (w.level <= 3) activeLearningCount += 1;
      if (w.nextDueTurn <= nextTurn) {
        if (w.level <= 1) dueUrgent.push(p);
        else dueNormal.push(p);
      }
    }

    // 2. Gom cuốn chiếu tối đa 24 từ mới chưa học (không cần duyệt hết 1.400)
    for (const p of PHRASES) {
      if (p.id === App.state.lastPhraseId) continue;
      const w = App.state.words[p.id];
      if (w && w.seen === 0) {
        unseen.push(p);
        if (unseen.length >= 24) break;
      }
    }

    // Tự động tải trước chủ đề kế tiếp khi kho từ mới đang nạp sắp cạn
    if (unseen.length <= 8 && window.ToeicLoader && !window.ToeicLoader.isAllLoaded()) {
      window.ToeicLoader.loadNextCategory();
    }

    const pool = PHRASES.filter((p) => p.id !== App.state.lastPhraseId);
    if (pool.length === 0 && PHRASES.length > 0) eligible.push(PHRASES[0]);

    const sortByPriority = (arr) =>
      arr
        .map((p) => ({ p, score: computeReviewPriority(p, App.state.words[p.id], nextTurn) }))
        .sort((a, b) => b.score - a.score || a.p.id - b.p.id);

    // 0. Đảm bảo nhịp mở từ mới (tránh kẹt vĩnh viễn ở vài từ khó khi còn từ mới)
    if (unseen.length > 0 && App.state.turnsSinceNew >= 3 && activeLearningCount < 28) {
      return rankBalancedUnseen(unseen, true)[0];
    }

    // Chống bỏ đói: nếu có từ ôn thường quá hạn >= 10 lượt, cứ mỗi 3 lượt xen 1 lượt ôn thường
    if (dueNormal.length > 0 && App.state.turn % 3 === 0) {
      const rankedNormal = sortByPriority(dueNormal);
      const topNormalOverdue = nextTurn - App.state.words[rankedNormal[0].p.id].nextDueTurn;
      if (topNormalOverdue >= 10) {
        return rankedNormal[0].p;
      }
    }

    // 1. Ưu tiên cao nhất cho cụm từ cần ôn gấp đã đến hạn
    if (dueUrgent.length > 0) {
      return sortByPriority(dueUrgent)[0].p;
    }

    // 2. Cân bằng ôn tập vs mở khóa từ mới (giữ tối đa ~24 từ đang học dở)
    if (dueNormal.length > 0) {
      const ranked = sortByPriority(dueNormal);
      const top = ranked[0];
      const topOverdue = nextTurn - App.state.words[top.p.id].nextDueTurn;
      const shouldReview =
        unseen.length === 0 ||
        topOverdue >= 5 ||
        activeLearningCount >= 24 ||
        App.state.turnsSinceNew < 2;

      if (shouldReview) return top.p;
    }

    // 3. Mở từ mới xen kẽ đều các chủ đề
    if (unseen.length > 0) {
      return rankBalancedUnseen(unseen, true)[0];
    }

    // 4. Fallback: đã học hết từ đã tải -> chọn cụm gần đến hạn nhất
    const fallbackPool = eligible.length ? eligible : pool;
    const sortedAll = [...fallbackPool].sort((a, b) => {
      const wa = App.state.words[a.id];
      const wb = App.state.words[b.id];
      if (wa.nextDueTurn !== wb.nextDueTurn) return wa.nextDueTurn - wb.nextDueTurn;
      if (wa.level !== wb.level) return wa.level - wb.level;
      return wa.lastTurn - wb.lastTurn;
    });
    return sortedAll[0] || PHRASES[0];
  }

  function maybePrefetchNextCategory() {
    if (!window.ToeicLoader || window.ToeicLoader.isAllLoaded()) return;
    let unseenCount = 0;
    for (const p of PHRASES) {
      const w = App.state.words[p.id];
      if (w && w.seen === 0) {
        unseenCount += 1;
        if (unseenCount > 8) return;
      }
    }
    window.ToeicLoader.loadNextCategory();
  }

  function prefetchNextQuestion() {
    const phrase = pickNextPhrase();
    if (!phrase) {
      runtime.prefetchedQ = null;
      return null;
    }
    const w = App.state.words[phrase.id];
    const direction = resolveDirection(w);
    const options = buildQuestionOptions(phrase);
    runtime.prefetchedQ = { phrase, direction, options, turnSnapshot: App.state.turn };
    maybePrefetchNextCategory();
    return runtime.prefetchedQ;
  }

  function getUpcomingPreview(limit = 5) {
    const nextTurn = App.state.turn + 1;
    const picked = [];
    const usedIds = new Set();
    if (App.state.lastPhraseId !== null) usedIds.add(App.state.lastPhraseId);

    const dueList = PHRASES
      .filter((p) => !usedIds.has(p.id) && App.state.words[p.id].seen > 0 && App.state.words[p.id].nextDueTurn <= nextTurn)
      .map((p) => ({ p, score: computeReviewPriority(p, App.state.words[p.id], nextTurn), kind: 'due' }))
      .sort((a, b) => b.score - a.score);

    dueList.slice(0, limit).forEach((item) => {
      picked.push(item);
      usedIds.add(item.p.id);
    });

    if (picked.length < limit) {
      const unseenRaw = PHRASES.filter((p) => !usedIds.has(p.id) && App.state.words[p.id].seen === 0);
      const unseen = rankBalancedUnseen(unseenRaw, false);

      for (const p of unseen) {
        if (picked.length >= limit) break;
        picked.push({ p, kind: 'new' });
        usedIds.add(p.id);
      }
    }

    if (picked.length < limit) {
      const soonest = PHRASES
        .filter((p) => !usedIds.has(p.id))
        .sort((a, b) => App.state.words[a.id].nextDueTurn - App.state.words[b.id].nextDueTurn);

      for (const p of soonest) {
        if (picked.length >= limit) break;
        picked.push({ p, kind: 'soon' });
        usedIds.add(p.id);
      }
    }

    return picked;
  }

  function applyTurnAnswer(phraseId, isCorrect, direction) {
    App.state.turn += 1;
    invalidateMetricsCache();
    const w = App.state.words[phraseId];
    const wasNew = w.seen === 0;
    const prevLevel = w.level;

    App.state.lastPhraseId = phraseId;
    const phraseObj = PHRASE_MAP.get(phraseId);
    if (phraseObj) App.state.lastCategory = phraseObj.category;
    App.state.turnsSinceNew = wasNew ? 0 : App.state.turnsSinceNew + 1;

    w.seen += 1;
    w.lastTurn = App.state.turn;
    w.history = [...w.history.slice(-5), isCorrect ? 1 : 0];
    runtime.activeWordIds.add(phraseId);
    runtime.savedWordsById.set(phraseId, w);
    runtime.recentOutcomes = [...runtime.recentOutcomes.slice(-19), isCorrect ? 1 : 0];
    runtime.prefetchedQ = null;

    let interval;
    let label;
    let graduated = false;

    if (isCorrect) {
      App.state.totalCorrect += 1;
      App.state.streak += 1;
      App.state.bestStreak = Math.max(App.state.bestStreak, App.state.streak);

      w.correct += 1;
      w.streak += 1;
      w.recentErrors = Math.max(0, Number((w.recentErrors - 0.45).toFixed(2)));
      w.ease = Math.min(3.0, Number((w.ease + (prevLevel >= 2 ? 0.1 : 0.05)).toFixed(2)));

      // Mức độ thuộc = đúng liên tiếp (1 -> 2 -> 3 -> 4 -> 5 Thành thạo)
      const nextLevel = Math.min(5, w.streak);
      w.level = nextLevel;

      if (nextLevel === 1) {
        interval = 5;
        label = `Cấp 1/5 · ${LEVEL_NAMES[1]} · Ôn lại sau ${interval} lượt`;
      } else if (nextLevel === 2) {
        interval = Math.max(8, Math.round(10 * (w.ease / 2)));
        label = `Cấp 2/5 · ${LEVEL_NAMES[2]} · Ôn lại sau ${interval} lượt`;
      } else if (nextLevel === 3) {
        interval = Math.max(14, Math.round(18 * (w.ease / 2)));
        label = `Cấp 3/5 · ${LEVEL_NAMES[3]} · Ôn lại sau ${interval} lượt`;
      } else if (nextLevel === 4) {
        interval = Math.max(24, Math.round(32 * (w.ease / 2)));
        label = `Cấp 4/5 · ${LEVEL_NAMES[4]} · Ôn lại sau ${interval} lượt`;
      } else if (prevLevel < 5 && nextLevel === 5) {
        graduated = true;
        interval = Math.max(48, Math.round(60 * (w.ease / 2)));
        label = `Thành thạo · Cấp 5/5 · Ôn lại sau ${interval} lượt`;
      } else {
        const streakScale = Math.min(2.5, 1 + Math.max(0, w.streak - 5) * 0.25);
        interval = Math.min(200, Math.max(60, Math.round(64 * (w.ease / 2) * streakScale)));
        label = `Thành thạo (${w.streak} lượt liên tiếp) · Ôn lại sau ${interval} lượt`;
      }
      w.nextDueTurn = App.state.turn + interval;
    } else {
      App.state.totalWrong += 1;
      App.state.streak = 0;

      w.wrong += 1;
      if (prevLevel >= 2) {
        w.lapses = (w.lapses || 0) + 1;
      }
      // Sai -> reset mức độ thuộc & số lần đúng liên tiếp về 0!
      w.streak = 0;
      w.level = 0;
      w.recentErrors = Math.min(5, Number((w.recentErrors + 1).toFixed(2)));
      w.ease = Math.max(1.3, Number((w.ease - (prevLevel >= 3 ? 0.22 : 0.2)).toFixed(2)));

      // Giãn nhẹ cho cụm từ sai lặp lại (leech backoff) để giữ nhịp phiên học
      const isLeech = w.recentErrors >= 3;
      if (w.recentErrors <= 1) interval = 2;
      else if (w.recentErrors <= 2) interval = 4;
      else if (w.recentErrors <= 3) interval = 6;
      else if (w.recentErrors <= 4) interval = 8;
      else interval = 10;

      w.nextDueTurn = App.state.turn + interval;
      label = isLeech
        ? `Cần lưu ý · 0/5 · Ôn lại sau ${interval} lượt`
        : `Cần củng cố · 0/5 · Ôn lại sau ${interval} lượt`;
    }

    // Ghi NGUYÊN TỬ vào IndexedDB (1 transaction cho cả meta + words + history)
    if (DB) {
      const historyEntry = {
        turn: App.state.turn,
        phraseId,
        isCorrect,
        direction,
        newLevel: w.level,
        nextDueTurn: w.nextDueTurn
      };
      const savePromise = typeof DB.commitTurn === 'function'
        ? DB.commitTurn(getProgressPayload(), { ...w, id: phraseId }, historyEntry)
        : Promise.all([
            DB.setMeta('progress', getProgressPayload()),
            DB.putWord({ ...w, id: phraseId }),
            DB.appendHistory(historyEntry)
          ]);
      Promise.resolve(savePromise).then((ok) => {
        if (ok === false) {
          showToast('Không thể ghi IndexedDB lúc này — hãy xuất bản sao lưu');
        }
      });
    }

    return { interval, label, graduated };
  }

  function buildQuestionOptions(target) {
    const excluded = BIDIR_EXCLUDE.get(target.id);
    const targetLen = PHRASE_WORD_COUNT.get(target.id) || 1;
    const samePosPool = POS_GROUPS.get(target.pos);
    const scanPool = samePosPool && samePosPool.length >= 24 ? samePosPool : PHRASES;

    const candidates = [];
    for (const p of scanPool) {
      if (p.id === target.id) continue;
      if (excluded && excluded.has(p.id)) continue;
      if (p.meaning === target.meaning) continue;

      let score = Math.random() * 2.8;
      if (p.pos === target.pos) score += 10;
      if (p.category === target.category) score += 4.2;
      if (Math.abs((PHRASE_WORD_COUNT.get(p.id) || 1) - targetLen) <= 1) score += 2.6;
      candidates.push({ p, score });
    }

    // Dự phòng nếu nhóm từ loại quá nhỏ (< 3 phương án nhiễu hợp lệ)
    if (candidates.length < 3 && scanPool !== PHRASES) {
      for (const p of PHRASES) {
        if (p.id === target.id || p.pos === target.pos) continue;
        if (excluded && excluded.has(p.id)) continue;
        if (p.meaning === target.meaning) continue;
        candidates.push({ p, score: Math.random() * 2.8 });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const distractors = candidates.slice(0, 3).map((x) => x.p);
    const options = [target, ...distractors];

    for (let i = options.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [options[i], options[j]] = [options[j], options[i]];
    }
    return options;
  }

  function resolveDirection(wordState) {
    const pref = App.state.settings.direction;
    if (pref === 'en2vi' || pref === 'vi2en' || pref === 'cloze') return pref;
    // 0-1/5: Anh -> Việt; 2-3/5: xen kẽ Điền khuyết Part 5/6 & A->V;
    // 4/5 (bước cuối lên 5/5 Thành thạo): bắt buộc Việt -> Anh chủ động!
    if (wordState.level <= 1) return 'en2vi';
    if (wordState.level <= 3) return (App.state.turn + wordState.seen) % 2 === 0 ? 'cloze' : 'en2vi';
    if (wordState.level === 4) return 'vi2en';
    const mod = (App.state.turn + wordState.seen) % 3;
    return mod === 0 ? 'cloze' : (mod === 1 ? 'vi2en' : 'en2vi');
  }

  Object.assign(App, {
    computeReviewPriority,
    getCategorySeenCounts,
    rankBalancedUnseen,
    pickNextPhrase,
    maybePrefetchNextCategory,
    prefetchNextQuestion,
    getUpcomingPreview,
    applyTurnAnswer,
    buildQuestionOptions,
    resolveDirection
  });
})();
