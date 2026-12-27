/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — 9-Factor Priority Scorer, Softmax Random Picker & Prefetch
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const {
    PHRASES,
    PHRASE_MAP,
    runtime
  } = App;

// Khả năng nhận diện / nhớ chủ động đã làm mượt Laplace tránh nhiễu khi ít mẫu
  function getSkillWeakness(w) {
    const recC = w.recCorrect || 0;
    const recW = w.recWrong || 0;
    const actC = w.actCorrect || 0;
    const actW = w.actWrong || 0;
    const recWeak = recC + recW > 0 ? 1 - (recC + 1) / (recC + recW + 2) : 0.5;
    const actWeak = actC + actW > 0 ? 1 - (actC + 1) / (actC + actW + 2) : 0.55;
    return { recWeak, actWeak, recSeen: recC + recW, actSeen: actC + actW };
  }

  function computeReviewPriority(phrase, w, nextTurn) {
    if (!w) return -10000;
    // Chặn lặp liền kề cùng 1 cụm từ
    if (w.lastTurn === App.state.turn && App.state.turn > 0) return -10000;

    // 1. Số lượt trả lời sai (sai nhiều -> tăng ưu tiên, có trần chống tắc nghẽn)
    const wrongScore = Math.min(18, w.wrong * 2.2) + (w.recentErrors || 0) * 3.4;

    // 2. Số lượt trả lời đúng (đúng ổn định -> giảm ưu tiên)
    const accuracy = w.seen > 0 ? w.correct / w.seen : 0;
    const stableCorrectPenalty = Math.min(14, Math.log1p(w.correct) * 3.0) + accuracy * 5.0;

    // 3. Số lượt kể từ lần gặp cuối (lâu chưa gặp -> tăng ưu tiên mượt)
    const turnsSinceLast = w.lastTurn >= 0 ? Math.max(0, nextTurn - w.lastTurn) : 0;
    const overdue = Math.max(0, nextTurn - w.nextDueTurn);
    const recencyScore = Math.min(20, Math.log1p(turnsSinceLast) * 4.2) + Math.min(24, overdue * 2.2);

    // 4. Số lần học lại (lapses -> tăng ưu tiên)
    const lapseScore = Math.min(14, (w.lapses || 0) * 2.6);

    // 5. Độ khó của từ (ease thấp 1.3..3.0 -> khó nhớ -> tăng ưu tiên)
    const ease = Number.isFinite(w.ease) ? w.ease : 2.0;
    const difficulty = Math.max(0, Math.min(1, (3.0 - ease) / 1.7));
    const difficultyScore = difficulty * 10.0;

    // 6. Mức độ thành thạo (Cấp 0..5 -> chưa thành thạo tăng ưu tiên mạnh)
    const lv = Math.max(0, Math.min(5, w.level || 0));
    const masteryScore = ((5 - lv) / 5) * 16.0;

    // 7. Số lần xuất hiện trong phiên (chỉ giảm nhẹ khi lặp >= 3 lần để vẫn cho từ Cấp 1..4 lên Cấp 5 mượt)
    const sessionSeen = runtime.sessionWordCounts ? (runtime.sessionWordCounts.get(w.id) || 0) : 0;
    const sessionPenalty = Math.min(10, Math.max(0, sessionSeen - 2) * 2.2);

    // 8 & 9. Khả năng nhận diện (en2vi/cloze) & Nhớ chủ động (vi2en)
    const { recWeak, actWeak } = getSkillWeakness(w);
    const recognitionScore = recWeak * 8.0;
    const activeRecallScore = actWeak * 9.5;

    // Đẩy nhẹ từ đã đạt Cấp 4 đến hạn để hoàn tất bài kiểm tra tốt nghiệp lên Cấp 5
    const graduationBonus = lv === 4 && overdue >= 0 ? 5.5 : 0;

    // Cộng nhẹ đa dạng chủ đề & phạt nhẹ nếu vừa gặp cách 1 lượt
    const categoryBonus = phrase && phrase.category !== App.state.lastCategory ? 1.8 : 0;
    const nearRepeatPenalty = w.lastTurn === App.state.turn - 1 ? -14 : 0;

    return (
      wrongScore +
      recencyScore +
      lapseScore +
      difficultyScore +
      masteryScore +
      recognitionScore +
      activeRecallScore +
      graduationBonus +
      categoryBonus -
      stableCorrectPenalty -
      sessionPenalty +
      nearRepeatPenalty
    );
  }

  // Bốc ngẫu nhiên có trọng số Softmax trên nhóm Top-K ứng viên điểm cao nhất
  function weightedRandomPick(scoredList, topK = 6, temperature = 5.5) {
    if (!scoredList || scoredList.length === 0) return null;
    if (scoredList.length === 1) return scoredList[0].p;

    const k = Math.min(topK, scoredList.length);
    const top = scoredList.slice(0, k);
    const maxScore = top[0].score;
    const invT = 1 / Math.max(0.5, temperature);

    let totalWeight = 0;
    const weights = new Array(k);
    for (let i = 0; i < k; i++) {
      const w = Math.exp(Math.max(-20, (top[i].score - maxScore) * invT));
      weights[i] = w;
      totalWeight += w;
    }

    let r = Math.random() * totalWeight;
    for (let i = 0; i < k; i++) {
      r -= weights[i];
      if (r <= 0) return top[i].p;
    }
    return top[0].p;
  }

  function getCategorySeenCounts() {
    const counts = {};
    for (const id of runtime.activeWordIds) {
      const p = PHRASE_MAP.get(id);
      if (p) counts[p.category] = (counts[p.category] || 0) + 1;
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

  function pickWeightedUnseen(unseenList, excludeLastCat = true) {
    const ranked = rankBalancedUnseen(unseenList, excludeLastCat);
    if (ranked.length <= 1) return ranked[0] || null;
    const scored = ranked.slice(0, 8).map((p, idx) => ({ p, score: -idx * 0.45 }));
    return weightedRandomPick(scored, 8, 2.2);
  }

  const TOEIC_TIERS_FOCUS = new Set(['core', 'high']);

  function isPhraseInScope(p, toeicOnly) {
    if (!toeicOnly) return true;
    const cat = p && App.CATEGORIES && App.CATEGORIES[p.category];
    return Boolean(cat && TOEIC_TIERS_FOCUS.has(cat.tier));
  }

  function hasUnloadedScopedCategory() {
    const loader = window.ToeicLoader;
    if (!loader || loader.isAllLoaded()) return false;
    if (App.state.settings.studyScope !== 'toeic') return true;
    const cats = window.TOEIC_CATEGORIES || {};
    return loader.manifest.some((m) => {
      const meta = cats[m.key];
      return meta && TOEIC_TIERS_FOCUS.has(meta.tier) && !loader.loadedKeys.has(m.key);
    });
  }

  function loadNextScopedCategory() {
    const loader = window.ToeicLoader;
    if (!loader || loader.isAllLoaded()) return;
    if (App.state.settings.studyScope === 'toeic') {
      const cats = window.TOEIC_CATEGORIES || {};
      const next = loader.manifest.find((m) => {
        const meta = cats[m.key];
        return meta && TOEIC_TIERS_FOCUS.has(meta.tier) && !loader.loadedKeys.has(m.key);
      });
      if (next) loader.loadCategory(next.key);
      return;
    }
    loader.loadNextCategory();
  }

  function pickNextPhrase() {
    const nextTurn = App.state.turn + 1;
    const toeicOnly = App.state.settings.studyScope === 'toeic';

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
        const scoredScoped = eligibleScoped
          .map((p) => ({ p, score: computeReviewPriority(p, App.state.words[p.id], nextTurn) }))
          .sort((a, b) => b.score - a.score || a.p.id - b.p.id);
        return weightedRandomPick(scoredScoped, 5, 5.0) || eligibleScoped[0];
      }
    }

    const dueUrgent = [];
    const dueNormal = [];
    const unseen = [];
    let activeLearningCount = 0;

    // 1. Quét nhanh O(active) chỉ các từ đã học để phân loại cần ôn
    for (const id of runtime.activeWordIds) {
      if (id === App.state.lastPhraseId) continue;
      const p = PHRASE_MAP.get(id);
      if (!p || !isPhraseInScope(p, toeicOnly)) continue;
      const w = App.state.words[id];
      if (!w || w.seen === 0) continue;
      if (w.level <= 3) activeLearningCount += 1;
      if (w.nextDueTurn <= nextTurn) {
        if (w.level <= 1) dueUrgent.push(p);
        else dueNormal.push(p);
      }
    }

    // 2. Gom cuốn chiếu đa dạng tối đa 24 từ mới chưa học trải đều các chủ đề đã tải
    const catEntries = App.CATEGORY_GROUPS
      ? Array.from(App.CATEGORY_GROUPS.entries()).filter(([, group]) => !toeicOnly || (group[0] && isPhraseInScope(group[0], toeicOnly)))
      : [];
    const catSeenCounts = catEntries.length > 1 ? getCategorySeenCounts() : null;
    if (catEntries.length > 1 && catSeenCounts) {
      catEntries.sort((a, b) => (catSeenCounts[a[0]] || 0) - (catSeenCounts[b[0]] || 0));
      let round = 0;
      const perCatCursors = catEntries.map(() => 0);
      while (unseen.length < 24 && round < 4) {
        let addedInRound = 0;
        for (let ci = 0; ci < catEntries.length && unseen.length < 24; ci++) {
          const group = catEntries[ci][1];
          while (perCatCursors[ci] < group.length) {
            const p = group[perCatCursors[ci]++];
            if (p.id === App.state.lastPhraseId || !isPhraseInScope(p, toeicOnly)) continue;
            const w = App.state.words[p.id];
            if (w && w.seen === 0) {
              unseen.push(p);
              addedInRound += 1;
              break;
            }
          }
        }
        if (addedInRound === 0) break;
        round += 1;
      }
    } else {
      for (const p of PHRASES) {
        if (p.id === App.state.lastPhraseId || !isPhraseInScope(p, toeicOnly)) continue;
        const w = App.state.words[p.id];
        if (w && w.seen === 0) {
          unseen.push(p);
          if (unseen.length >= 24) break;
        }
      }
    }

    // Tự động tải trước chủ đề kế tiếp khi kho từ mới đang nạp sắp cạn
    if (unseen.length <= 8) {
      loadNextScopedCategory();
    }

    const topKByPriority = (arr, k) => {
      const top = [];
      for (let i = 0; i < arr.length; i++) {
        const p = arr[i];
        const score = computeReviewPriority(p, App.state.words[p.id], nextTurn);
        if (top.length === k && (score < top[k - 1].score || (score === top[k - 1].score && p.id > top[k - 1].p.id))) {
          continue;
        }
        let pos = top.length;
        if (pos < k) top.push({ p, score });
        else {
          top[k - 1] = { p, score };
          pos = k - 1;
        }
        while (pos > 0 && (top[pos].score > top[pos - 1].score || (top[pos].score === top[pos - 1].score && top[pos].p.id < top[pos - 1].p.id))) {
          const tmp = top[pos];
          top[pos] = top[pos - 1];
          top[pos - 1] = tmp;
          pos -= 1;
        }
      }
      return top;
    };

    // 0. Đảm bảo nhịp mở từ mới đều (không bị kẹt mãi ở một nhóm từ khó dù còn hàng nghìn từ mới)
    if (unseen.length > 0 && App.state.turnsSinceNew >= 3) {
      return pickWeightedUnseen(unseen, true);
    }

    // Chống bỏ đói: có từ ôn thường quá hạn >= 8 lượt thì xen kẽ mỗi 3 lượt
    if (dueNormal.length > 0 && App.state.turn % 3 === 0) {
      const rankedNormal = topKByPriority(dueNormal, 5);
      const topNormalOverdue = nextTurn - App.state.words[rankedNormal[0].p.id].nextDueTurn;
      if (topNormalOverdue >= 8 || dueNormal.length >= 16) {
        return weightedRandomPick(rankedNormal, 5, 5.0);
      }
    }

    // 1. Ưu tiên cao cho cụm từ cần ôn gấp (Cấp 0..1 đã đến hạn) — bốc ngẫu nhiên có trọng số
    if (dueUrgent.length > 0) {
      return weightedRandomPick(topKByPriority(dueUrgent, 6), 6, 5.5);
    }

    // 2. Cân bằng ôn tập vs mở từ mới
    if (dueNormal.length > 0) {
      const ranked = topKByPriority(dueNormal, 6);
      const topOverdue = nextTurn - App.state.words[ranked[0].p.id].nextDueTurn;
      const shouldReview =
        unseen.length === 0 ||
        topOverdue >= 5 ||
        activeLearningCount >= 24 ||
        App.state.turnsSinceNew < 2;

      if (shouldReview) return weightedRandomPick(ranked, 6, 5.5);
    }

    // 3. Mở từ mới đa dạng, cân bằng chủ đề
    if (unseen.length > 0) {
      return pickWeightedUnseen(unseen, true);
    }

    // 4. Fallback: đã học hết từ đã tải -> bốc có trọng số từ nhóm gần đến hạn / điểm cao nhất
    const scopedAll = [];
    const eligible = [];
    for (let i = 0; i < PHRASES.length; i++) {
      const p = PHRASES[i];
      if (!isPhraseInScope(p, toeicOnly)) continue;
      scopedAll.push(p);
      if (p.id !== App.state.lastPhraseId) eligible.push(p);
    }
    const fallbackPool = eligible.length ? eligible : (scopedAll.length ? scopedAll : PHRASES);
    const scoredAll = topKByPriority(fallbackPool, 8);
    return weightedRandomPick(scoredAll, 8, 6.0) || PHRASES[0];
  }

  function maybePrefetchNextCategory() {
    if (!hasUnloadedScopedCategory()) return;
    const toeicOnly = App.state.settings.studyScope === 'toeic';
    let unseenCount = 0;
    for (const p of PHRASES) {
      if (!isPhraseInScope(p, toeicOnly)) continue;
      const w = App.state.words[p.id];
      if (w && w.seen === 0) {
        unseenCount += 1;
        if (unseenCount > 8) return;
      }
    }
    loadNextScopedCategory();
  }

  function prefetchNextQuestion() {
    const phrase = pickNextPhrase();
    if (!phrase) {
      runtime.prefetchedQ = null;
      return null;
    }
    const w = App.state.words[phrase.id];
    const direction = App.resolveDirection(w);
    const options = App.buildQuestionOptions(phrase);
    runtime.prefetchedQ = { phrase, direction, options, turnSnapshot: App.state.turn };
    maybePrefetchNextCategory();
    return runtime.prefetchedQ;
  }

  function getUpcomingPreview(limit = 5) {
    const nextTurn = App.state.turn + 1;
    const picked = [];
    const usedIds = new Set();
    if (App.state.lastPhraseId !== null) usedIds.add(App.state.lastPhraseId);

    const toeicOnly = App.state.settings.studyScope === 'toeic';
    const dueList = [];
    for (const id of runtime.activeWordIds) {
      if (usedIds.has(id)) continue;
      const p = PHRASE_MAP.get(id);
      if (!p || !isPhraseInScope(p, toeicOnly)) continue;
      const w = App.state.words[id];
      if (w && w.seen > 0 && w.nextDueTurn <= nextTurn) {
        dueList.push({ p, score: computeReviewPriority(p, w, nextTurn), kind: 'due' });
      }
    }
    dueList.sort((a, b) => b.score - a.score);

    dueList.slice(0, limit).forEach((item) => {
      picked.push(item);
      usedIds.add(item.p.id);
    });

    if (picked.length < limit) {
      const unseenRaw = [];
      for (const p of PHRASES) {
        if (!usedIds.has(p.id) && isPhraseInScope(p, toeicOnly) && App.state.words[p.id].seen === 0) {
          unseenRaw.push(p);
          if (unseenRaw.length >= 24) break;
        }
      }
      const unseen = rankBalancedUnseen(unseenRaw, false);
      for (const p of unseen) {
        if (picked.length >= limit) break;
        picked.push({ p, kind: 'new' });
        usedIds.add(p.id);
      }
    }

    if (picked.length < limit) {
      const soonest = PHRASES
        .filter((p) => !usedIds.has(p.id) && App.state.words[p.id])
        .sort((a, b) => App.state.words[a.id].nextDueTurn - App.state.words[b.id].nextDueTurn);

      for (const p of soonest) {
        if (picked.length >= limit) break;
        picked.push({ p, kind: 'soon' });
        usedIds.add(p.id);
      }
    }

    return picked;
  }


  Object.assign(App, {
    getSkillWeakness,
    computeReviewPriority,
    weightedRandomPick,
    getCategorySeenCounts,
    rankBalancedUnseen,
    pickWeightedUnseen,
    pickNextPhrase,
    maybePrefetchNextCategory,
    prefetchNextQuestion,
    getUpcomingPreview
  });
})();
