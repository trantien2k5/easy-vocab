/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Turn-Based 9-Factor Weighted Random Spaced Repetition Scheduler
   - 100% theo LƯỢT HỌC (không dùng đồng hồ / ngày giờ).
   - 9 yếu tố ưu tiên:
     1. Số lượt trả lời sai        6. Mức độ thành thạo (Cấp 0..5)
     2. Số lượt trả lời đúng       7. Số lần xuất hiện trong phiên
     3. Số lượt từ lần gặp cuối    8. Khả năng nhận diện (en2vi / cloze)
     4. Số lần học lại (lapses)    9. Khả năng nhớ chủ động (vi2en)
     5. Độ khó của từ (ease)
   - Bốc ngẫu nhiên có trọng số (Top-K Softmax) để vừa tối ưu vừa tự nhiên.
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const {
    LEVEL_NAMES,
    PHRASES,
    PHRASE_MAP,
    DB,
    POS_GROUPS,
    PHRASE_WORD_COUNT,
    BIDIR_EXCLUDE,
    runtime,
    invalidateMetricsCache,
    getProgressPayload,
    showToast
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

    // 2. Gom cuốn chiếu tối đa 24 từ mới chưa học (không duyệt hết 1.400)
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

    const sortByPriority = (arr) =>
      arr
        .map((p) => ({ p, score: computeReviewPriority(p, App.state.words[p.id], nextTurn) }))
        .sort((a, b) => b.score - a.score || a.p.id - b.p.id);

    // 0. Đảm bảo nhịp mở từ mới đều (chống kẹt ở vài từ khó khi vẫn còn từ mới)
    if (unseen.length > 0 && App.state.turnsSinceNew >= 3 && activeLearningCount < 28 && dueNormal.length < 24) {
      return pickWeightedUnseen(unseen, true);
    }

    // Chống bỏ đói: có từ ôn thường quá hạn >= 8 lượt thì xen kẽ mỗi 3 lượt
    if (dueNormal.length > 0 && App.state.turn % 3 === 0) {
      const rankedNormal = sortByPriority(dueNormal);
      const topNormalOverdue = nextTurn - App.state.words[rankedNormal[0].p.id].nextDueTurn;
      if (topNormalOverdue >= 8 || dueNormal.length >= 16) {
        return weightedRandomPick(rankedNormal, 5, 5.0);
      }
    }

    // 1. Ưu tiên cao cho cụm từ cần ôn gấp (Cấp 0..1 đã đến hạn) — bốc ngẫu nhiên có trọng số
    if (dueUrgent.length > 0) {
      return weightedRandomPick(sortByPriority(dueUrgent), 6, 5.5);
    }

    // 2. Cân bằng ôn tập vs mở từ mới (giữ tối đa ~24 từ đang học dở)
    if (dueNormal.length > 0) {
      const ranked = sortByPriority(dueNormal);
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
    const eligible = PHRASES.filter((p) => p.id !== App.state.lastPhraseId);
    const fallbackPool = eligible.length ? eligible : PHRASES;
    const scoredAll = sortByPriority(fallbackPool);
    return weightedRandomPick(scoredAll, 8, 6.0) || PHRASES[0];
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

    const dueList = [];
    for (const id of runtime.activeWordIds) {
      if (usedIds.has(id)) continue;
      const p = PHRASE_MAP.get(id);
      const w = App.state.words[id];
      if (p && w && w.seen > 0 && w.nextDueTurn <= nextTurn) {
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
        if (!usedIds.has(p.id) && App.state.words[p.id].seen === 0) {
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
    // Cập nhật số lần xuất hiện trong phiên (yếu tố #7)
    runtime.sessionWordCounts.set(phraseId, (runtime.sessionWordCounts.get(phraseId) || 0) + 1);
    runtime.activeWordIds.add(phraseId);
    runtime.savedWordsById.set(phraseId, w);
    runtime.recentOutcomes = [...runtime.recentOutcomes.slice(-19), isCorrect ? 1 : 0];
    runtime.prefetchedQ = null;

    // Cập nhật riêng Nhận diện (#8: en2vi/cloze) & Nhớ chủ động (#9: vi2en)
    const isActiveRecall = direction === 'vi2en';
    if (isActiveRecall) {
      if (isCorrect) w.actCorrect = (w.actCorrect || 0) + 1;
      else w.actWrong = (w.actWrong || 0) + 1;
    } else {
      if (isCorrect) w.recCorrect = (w.recCorrect || 0) + 1;
      else w.recWrong = (w.recWrong || 0) + 1;
    }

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
      // Học lại (lapse): sai sau khi đã từng nhớ ít nhất 1 lần đúng
      if (prevLevel >= 1) {
        w.lapses = (w.lapses || 0) + 1;
      }
      // Sai -> đặt lại mức độ thuộc & chuỗi đúng liên tiếp về 0
      w.streak = 0;
      w.level = 0;
      w.recentErrors = Math.min(5, Number((w.recentErrors + 1).toFixed(2)));
      w.ease = Math.max(1.3, Number((w.ease - (prevLevel >= 3 ? 0.22 : 0.2)).toFixed(2)));

      // Giãn nhẹ cho cụm từ sai lặp lại (leech backoff) để giữ nhịp học mượt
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

    // Chế độ Mặc định: tự chọn chiều hỏi theo cấp độ & kỹ năng yếu hơn (#8 vs #9)
    if (wordState.level === 0) return 'en2vi';
    if (wordState.level === 4) return 'vi2en'; // Bắt buộc nhớ chủ động trước khi lên Cấp 5

    const { recWeak, actWeak, recSeen, actSeen } = getSkillWeakness(wordState);
    if (wordState.level <= 3) {
      if (actSeen > 0 && actWeak > recWeak + 0.12) return 'vi2en';
      if (recSeen > 0 && recWeak > actWeak + 0.12) {
        return (App.state.turn + wordState.seen) % 2 === 0 ? 'cloze' : 'en2vi';
      }
      if (wordState.level === 1) return 'en2vi';
      return (App.state.turn + wordState.seen) % 2 === 0 ? 'cloze' : 'en2vi';
    }

    // Cấp 5 (ôn duy trì): ưu tiên kỹ năng yếu hơn, xoay vòng cả 3 dạng
    if (actWeak > recWeak + 0.12) return 'vi2en';
    const mod = (App.state.turn + wordState.seen) % 3;
    return mod === 0 ? 'cloze' : (mod === 1 ? 'vi2en' : 'en2vi');
  }

  Object.assign(App, {
    getSkillWeakness,
    computeReviewPriority,
    weightedRandomPick,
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
