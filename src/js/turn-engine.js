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
    POS_GROUPS,
    PHRASE_WORD_COUNT,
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

  function buildQuestionOptions(target) {
    const excluded = BIDIR_EXCLUDE.get(target.id);
    const targetLen = PHRASE_WORD_COUNT.get(target.id) || 1;
    const samePosPool = POS_GROUPS.get(target.pos);
    const scanPool = samePosPool && samePosPool.length >= 24 ? samePosPool : PHRASES;

    const targetMeaningNorm = String(target.meaning || '').toLowerCase().trim();
    const candidates = [];
    for (const p of scanPool) {
      if (p.id === target.id) continue;
      if (excluded && excluded.has(p.id)) continue;
      if (String(p.meaning || '').toLowerCase().trim() === targetMeaningNorm) continue;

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
        if (String(p.meaning || '').toLowerCase().trim() === targetMeaningNorm) continue;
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
      if (wordState.level === 3) {
        return (App.state.turn + wordState.seen) % 2 === 0 ? 'vi2en' : 'cloze';
      }
      return (App.state.turn + wordState.seen) % 2 === 0 ? 'cloze' : 'en2vi';
    }

    // Cấp 5 (ôn duy trì): ưu tiên kỹ năng yếu hơn, xoay vòng cả 3 dạng
    if (actWeak > recWeak + 0.12) return 'vi2en';
    const mod = (App.state.turn + wordState.seen) % 3;
    return mod === 0 ? 'cloze' : (mod === 1 ? 'vi2en' : 'en2vi');
  }


  Object.assign(App, {
    applyTurnAnswer,
    buildQuestionOptions,
    resolveDirection
  });
})();
