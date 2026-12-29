/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Turn Answer Updater, Distractors & Adaptive Direction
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
    PHRASE_CORE_TOKENS,
    MEANING_NORM,
    MEANING_LEN,
    BIDIR_EXCLUDE,
    runtime,
    invalidateMetricsCache,
    getProgressPayload,
    showToast,
    getSkillWeakness
  } = App;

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

  function insertTop3(top, p, score) {
    if (top.length === 3 && score <= top[2].score) return;
    let pos = top.length;
    if (pos < 3) top.push({ p, score });
    else {
      top[2].p = p;
      top[2].score = score;
      pos = 2;
    }
    while (pos > 0 && top[pos].score > top[pos - 1].score) {
      const tmpP = top[pos].p;
      const tmpS = top[pos].score;
      top[pos].p = top[pos - 1].p;
      top[pos].score = top[pos - 1].score;
      top[pos - 1].p = tmpP;
      top[pos - 1].score = tmpS;
      pos -= 1;
    }
  }

  function buildQuestionOptions(target) {
    const excluded = BIDIR_EXCLUDE.get(target.id);
    const targetLen = PHRASE_WORD_COUNT.get(target.id) || 1;
    const targetTokens = PHRASE_CORE_TOKENS ? PHRASE_CORE_TOKENS.get(target.id) : null;
    const targetMeaningLen = MEANING_LEN ? (MEANING_LEN.get(target.id) || 0) : 0;
    const samePosPool = POS_GROUPS.get(target.pos);
    const sameCatPool = CATEGORY_GROUPS ? CATEGORY_GROUPS.get(target.category) : null;
    const targetMeaningNorm = MEANING_NORM.get(target.id) || '';
    const targetPos = target.pos;
    const targetCat = target.category;
    const top = [];
    let seen0 = -1;
    let seen1 = -1;
    let seen2 = -1;

    const consider = (p, baseScore) => {
      const pid = p.id;
      if (pid === target.id || pid === seen0 || pid === seen1 || pid === seen2) return;
      if (excluded && excluded.has(pid)) return;
      if (MEANING_NORM.get(pid) === targetMeaningNorm) return;
      const wc = PHRASE_WORD_COUNT.get(pid) || 1;
      let score = baseScore + (Math.abs(wc - targetLen) <= 1 ? 2.0 : 0);
      // Cân bằng độ dài nghĩa tiếng Việt để tránh lộ đáp án do quá dài / quá ngắn
      if (MEANING_LEN && targetMeaningLen > 0) {
        const lenDiff = Math.abs((MEANING_LEN.get(pid) || 0) - targetMeaningLen);
        if (lenDiff <= 10) score += 2.0;
        else if (lenDiff <= 18) score += 1.0;
      }
      // Ưu tiên phương án nhiễu chung từ cốt lõi (vd: cùng chứa "product") để buộc học cả cụm
      if (targetTokens && targetTokens.length > 0 && PHRASE_CORE_TOKENS) {
        const candTokens = PHRASE_CORE_TOKENS.get(pid);
        if (candTokens && candTokens.length > 0) {
          let shared = 0;
          for (let t = 0; t < targetTokens.length; t++) {
            if (candTokens.includes(targetTokens[t])) shared += 1;
          }
          if (shared > 0) score += Math.min(7, shared * 3.5);
        }
      }
      score += Math.random() * 2.4;
      if (top.length < 3 || score > top[2].score) {
        insertTop3(top, p, score);
        if (top.length > 0) seen0 = top[0].p.id;
        if (top.length > 1) seen1 = top[1].p.id;
        if (top.length > 2) seen2 = top[2].p.id;
      }
    };

    // 1. Quét đủ cùng chủ đề (tối đa ~100 phần tử) để luôn giữ chất lượng câu nhiễu cao nhất
    if (sameCatPool) {
      for (let i = 0; i < sameCatPool.length; i++) {
        const p = sameCatPool[i];
        if (p.pos === targetPos) consider(p, 14.2);
      }
    }

    // 2. Lấy mẫu nhanh cùng từ loại để tạo độ đa dạng & dự phòng (tối đa 48 mẫu, O(1))
    if (samePosPool && samePosPool.length > 0) {
      const n = samePosPool.length;
      if (n <= 64) {
        for (let i = 0; i < n; i++) {
          const p = samePosPool[i];
          if (p.category !== targetCat) consider(p, 10);
        }
      } else {
        const start = Math.floor(Math.random() * n);
        const step = Math.max(1, Math.floor(n / 48));
        for (let k = 0, idx = start; k < 48; k++, idx = (idx + step) % n) {
          const p = samePosPool[idx];
          if (p.category !== targetCat) consider(p, 10);
        }
      }
    }

    // 3. Fallback đầy đủ nếu vẫn thiếu 3 phương án nhiễu (hiếm gặp)
    if (top.length < 3) {
      const pool = samePosPool && samePosPool.length >= 24 ? samePosPool : PHRASES;
      for (let i = 0; i < pool.length; i++) {
        if (top.length === 3) break;
        const p = pool[i];
        if (p.id === target.id) continue;
        if (top.some((x) => x.p.id === p.id)) continue;
        if (excluded && excluded.has(p.id)) continue;
        if (MEANING_NORM.get(p.id) === targetMeaningNorm) continue;
        insertTop3(top, p, (p.pos === targetPos ? 10 : 0) + (p.category === targetCat ? 4.2 : 0) + Math.random() * 2.8);
      }
      if (top.length < 3 && pool !== PHRASES) {
        for (let i = 0; i < PHRASES.length; i++) {
          if (top.length === 3) break;
          const p = PHRASES[i];
          if (p.id === target.id) continue;
          if (top.some((x) => x.p.id === p.id)) continue;
          if (excluded && excluded.has(p.id)) continue;
          if (MEANING_NORM.get(p.id) === targetMeaningNorm) continue;
          insertTop3(top, p, Math.random() * 2.8);
        }
      }
    }

    const options = [target];
    for (let i = 0; i < top.length; i++) options.push(top[i].p);

    for (let i = options.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = options[i];
      options[i] = options[j];
      options[j] = tmp;
    }
    return options;
  }

  function resolveDirection(wordState) {
    const pref = App.state.settings.direction;
    if (pref === 'en2vi' || pref === 'vi2en' || pref === 'cloze' || pref === 'listening') return pref;

    // Chế độ Mặc định: tự chọn chiều hỏi theo cấp độ & kỹ năng yếu hơn (#8 vs #9), xen cả Nghe từ Cấp 2+
    if (wordState.level === 0) return 'en2vi';
    if (wordState.level === 4) return 'vi2en'; // Bắt buộc nhớ chủ động trước khi lên Cấp 5

    const { recWeak, actWeak, recSeen, actSeen } = getSkillWeakness(wordState);
    const mixSeed = App.state.turn + wordState.seen;
    if (wordState.level <= 3) {
      if (actSeen > 0 && actWeak > recWeak + 0.12) return 'vi2en';
      if (recSeen > 0 && recWeak > actWeak + 0.12) {
        const m = mixSeed % 4;
        if (m === 0 && wordState.level >= 2) return 'listening';
        return m % 2 === 0 ? 'cloze' : 'en2vi';
      }
      if (wordState.level === 1) return 'en2vi';
      if (wordState.level === 2) {
        const m = mixSeed % 4;
        return m === 0 ? 'listening' : (m === 1 ? 'cloze' : 'en2vi');
      }
      // Level 3: xoay vòng đủ 4 kỹ năng (Nghe / Điền từ / V→A)
      const m = mixSeed % 4;
      return m === 0 ? 'listening' : (m === 1 ? 'cloze' : 'vi2en');
    }

    // Cấp 5 (ôn duy trì): ưu tiên kỹ năng yếu hơn, xoay vòng cả 4 dạng (gồm Nghe)
    if (actWeak > recWeak + 0.12) return 'vi2en';
    const mod = mixSeed % 4;
    return mod === 0 ? 'cloze' : (mod === 1 ? 'vi2en' : (mod === 2 ? 'listening' : 'en2vi'));
  }


  Object.assign(App, {
    applyTurnAnswer,
    buildQuestionOptions,
    resolveDirection
  });
})();
