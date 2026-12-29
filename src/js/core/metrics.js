/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Text Helpers, Summary Metrics, Badges, Theme & Toast
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const {
    LEVEL_NAMES,
    PHRASES,
    CATEGORIES,
    PHRASE_MAP,
    CATEGORY_GROUPS,
    POS_GROUPS,
    PHRASE_WORD_COUNT,
    PHRASE_CORE_TOKENS,
    extractCoreTokens,
    MEANING_NORM,
    MEANING_LEN,
    BIDIR_EXCLUDE,
    SEARCH_INDEX,
    AudioEngine,
    foldSearchText,
    createWordState,
    runtime,
    metricsCache,
    invalidateMetricsCache,
    el
  } = App;

// ── Utilities ─────────────────────────────────────────────────────────────
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatExampleHighlighted(example) {
    return escapeHtml(example).replace(/\{\{(.+?)\}\}/g, '<mark>$1</mark>');
  }

  function formatExampleBlank(example) {
    return escapeHtml(example).replace(/\{\{(.+?)\}\}/g, '<span class="hint-blank">______</span>');
  }

  function stripMarkers(example) {
    return String(example || '').replace(/\{\{(.+?)\}\}/g, '$1');
  }

  const POS_LABELS = {
    verb: 'Động từ',
    noun: 'Danh từ',
    adj: 'Tính từ',
    adv: 'Trạng từ',
    prep: 'Cụm giới từ',
    conj: 'Liên từ',
    idiom: 'Thành ngữ'
  };

  function getPosLabel(pos) {
    return POS_LABELS[pos] || '';
  }

  function getWordCategory(phrase) {
    return CATEGORIES[phrase.category] || { label: 'TOEIC', short: 'TOEIC', color: '#007AFF' };
  }

  function isWeakWord(w) {
    return w.seen > 0 && w.wrong > 0 && (w.level === 0 || w.recentErrors >= 1.5);
  }

  function getSummaryCounts() {
    if (metricsCache.turn === App.state.turn && metricsCache.summary) {
      return metricsCache.summary;
    }
    const nextTurn = App.state.turn + 1;
    const total = Number(window.TOEIC_TOTAL_PHRASES) || PHRASES.length;
    const levels = [0, 0, 0, 0, 0, 0]; // index 0..5 (chỉ đếm từ đã học: seen > 0)
    let weakAlert = 0;
    let seen = 0;
    let due = 0;

    // Duyệt O(activeWords) thay vì quét toàn bộ 1.400 từ mỗi lượt!
    const sourceMap = runtime.savedWordsById.size > 0 ? runtime.savedWordsById : null;
    for (const id of runtime.activeWordIds) {
      const w = App.state.words[id] || (sourceMap && sourceMap.get(id));
      if (!w || w.seen === 0) continue;
      seen += 1;
      const lv = Math.max(0, Math.min(5, w.level));
      levels[lv] += 1;
      if (w.nextDueTurn <= nextTurn && lv < 5) due += 1;
      if (isWeakWord(w)) weakAlert += 1;
    }

    const mastered = levels[5];
    const learning = levels[0] + levels[1] + levels[2] + levels[3] + levels[4];
    const unseen = Math.max(0, total - seen);
    const result = {
      total,
      levels,
      mastered,
      learning,
      unseen,
      seen,
      weakAlert,
      due
    };
    metricsCache.turn = App.state.turn;
    metricsCache.summary = result;
    return result;
  }

  function registerPhrases(newList) {
    if (!Array.isArray(newList) || newList.length === 0) return 0;
    let added = 0;
    for (const p of newList) {
      if (PHRASE_MAP.has(p.id)) continue;
      PHRASES.push(p);
      PHRASE_MAP.set(p.id, p);
      if (!CATEGORY_GROUPS.has(p.category)) CATEGORY_GROUPS.set(p.category, []);
      CATEGORY_GROUPS.get(p.category).push(p);
      if (!POS_GROUPS.has(p.pos)) POS_GROUPS.set(p.pos, []);
      POS_GROUPS.get(p.pos).push(p);
      PHRASE_WORD_COUNT.set(p.id, p.phrase.split(/\s+/).length);
      if (PHRASE_CORE_TOKENS && typeof extractCoreTokens === 'function') {
        PHRASE_CORE_TOKENS.set(p.id, extractCoreTokens(p.phrase));
      }
      const mNorm = String(p.meaning || '').toLowerCase().trim();
      MEANING_NORM.set(p.id, mNorm);
      if (MEANING_LEN) MEANING_LEN.set(p.id, mNorm.length);
      if (Array.isArray(p.exclude) && p.exclude.length > 0) {
        if (!BIDIR_EXCLUDE.has(p.id)) BIDIR_EXCLUDE.set(p.id, new Set());
        for (const exId of p.exclude) {
          BIDIR_EXCLUDE.get(p.id).add(exId);
          if (!BIDIR_EXCLUDE.has(exId)) BIDIR_EXCLUDE.set(exId, new Set());
          BIDIR_EXCLUDE.get(exId).add(p.id);
        }
      }
      const cat = CATEGORIES[p.category] || {};
      SEARCH_INDEX.push(foldSearchText(`${p.phrase} ${p.meaning} ${p.meaningEn || ''} ${cat.label || ''} ${cat.short || ''}`));
      const saved = runtime.savedWordsById.get(p.id);
      if (saved) {
        App.state.words[p.id] = saved;
        if (saved.seen > 0) runtime.activeWordIds.add(p.id);
      } else if (!App.state.words[p.id]) {
        App.state.words[p.id] = createWordState(p.id);
      }
      added += 1;
    }
    if (added > 0) {
      invalidateMetricsCache();
      runtime.prefetchedQ = null;
    }
    return added;
  }

  function ensureAllCategories() {
    const loader = window.ToeicLoader;
    if (!loader || loader.isAllLoaded()) return Promise.resolve(true);
    return loader.loadAll();
  }

  function getWeakestCategory() {
    if (metricsCache.turn === App.state.turn && metricsCache.weakest !== undefined) {
      return metricsCache.weakest;
    }
    const stats = {};
    for (const p of PHRASES) {
      const w = App.state.words[p.id];
      if (w.seen === 0) continue;
      if (!stats[p.category]) stats[p.category] = { correct: 0, total: 0, seen: 0 };
      stats[p.category].correct += w.correct;
      stats[p.category].total += w.correct + w.wrong;
      stats[p.category].seen += 1;
    }

    let worst = null;
    for (const [key, s] of Object.entries(stats)) {
      if (s.total < 3) continue;
      const acc = s.correct / s.total;
      if (!worst || acc < worst.acc) {
        worst = { key, acc, pct: Math.round(acc * 100), meta: CATEGORIES[key] };
      }
    }
    metricsCache.turn = App.state.turn;
    metricsCache.weakest = worst;
    return worst;
  }

  function getWordBadge(w) {
    const nextTurn = App.state.turn + 1;
    if (w.seen === 0) {
      return { text: 'Chưa học', cls: 'badge-new', statusCls: '', turnText: '0/5' };
    }
    if (w.level >= 5) {
      const gap = w.nextDueTurn - App.state.turn;
      return {
        text: 'Thành thạo · 5/5',
        cls: 'badge-mastered',
        statusCls: 'st-mastered',
        turnText: gap <= 0 ? 'Ôn duy trì' : `Ôn lại sau ${gap} lượt`
      };
    }
    if (w.nextDueTurn <= nextTurn) {
      return {
        text: w.level === 0 ? 'Cần củng cố' : `Cần ôn · Cấp ${w.level}`,
        cls: 'badge-due',
        statusCls: 'st-due',
        turnText: 'Đến hạn ngay'
      };
    }
    const gap = Math.max(1, w.nextDueTurn - App.state.turn);
    return {
      text: w.level === 0 ? 'Đang củng cố' : `Cấp ${w.level} · ${LEVEL_NAMES[w.level]}`,
      cls: w.level === 0 ? 'badge-due' : 'badge-learning',
      statusCls: w.level === 0 ? 'st-due' : 'st-learning',
      turnText: `Ôn lại sau ${gap} lượt`
    };
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2300);
  }

  // ── Daily Study Streak (UI badge only; SRS scheduler stays 100% turn-based) ──
  function getLocalDateKey(offsetDays = 0) {
    const d = new Date();
    // Khóa giờ trưa trước khi cộng/trừ ngày để miễn nhiễm hoàn toàn với lệch DST
    d.setHours(12, 0, 0, 0);
    if (offsetDays) d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getEffectiveDailyStreak() {
    const ds = runtime.dailyStreak || { count: 0, best: 0, lastDate: '' };
    const today = getLocalDateKey(0);
    const yesterday = getLocalDateKey(-1);
    const rawCount = Number.isFinite(ds.count) ? Math.max(0, ds.count) : 0;
    const rawBest = Number.isFinite(ds.best) ? Math.max(0, ds.best) : 0;
    if (ds.lastDate === today) {
      return { count: rawCount, best: Math.max(rawBest, rawCount), doneToday: rawCount > 0 };
    }
    if (ds.lastDate === yesterday) {
      return { count: rawCount, best: Math.max(rawBest, rawCount), doneToday: false };
    }
    return { count: 0, best: rawBest, doneToday: false };
  }

  function recordDailyActivity() {
    // Chặn ghi đè trước khi IndexedDB nạp xong để không bao giờ xóa mất chuỗi ngày cũ
    if (!runtime.dbReady) return false;
    const today = getLocalDateKey(0);
    const yesterday = getLocalDateKey(-1);
    const cur = runtime.dailyStreak || { count: 0, best: 0, lastDate: '' };
    const curCount = Number.isFinite(cur.count) ? Math.max(0, cur.count) : 0;
    const curBest = Number.isFinite(cur.best) ? Math.max(0, cur.best) : 0;
    if (cur.lastDate === today && curCount > 0) return false;

    const nextCount = cur.lastDate === yesterday ? curCount + 1 : 1;
    const nextBest = Math.max(curBest, nextCount);
    runtime.dailyStreak = { count: nextCount, best: nextBest, lastDate: today };
    runtime.dirtyTabs.home = true;
    if (App.DB) {
      App.DB.setMeta('daily_streak', { ...runtime.dailyStreak });
    }
    return true;
  }

  // ── Theme ─────────────────────────────────────────────────────────────────
  const darkMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function applyTheme() {
    const mode = App.state.settings.theme || 'auto';
    const isDark = mode === 'dark' || (mode === 'auto' && darkMedia && darkMedia.matches);
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    if (el.metaThemeColor) {
      el.metaThemeColor.setAttribute('content', isDark ? '#000000' : '#F2F2F7');
    }
  }

  if (darkMedia && darkMedia.addEventListener) {
    darkMedia.addEventListener('change', () => {
      if (App.state.settings.theme === 'auto') applyTheme();
    });
  }

  // ── Audio UI Wiring ───────────────────────────────────────────────────────
  const speakBtnByTag = {
    prompt: el.btnSpeakPrompt,
    'prompt-slow': el.btnSpeakSlow,
    feedback: el.btnSpeakFeedback,
    'feedback-ex': el.btnSpeakFbExample,
    'detail-phrase': el.btnDetailSpeak,
    'detail-ex': el.btnDetailSpeakExample,
    exam: el.btnExamSpeak,
    'exam-slow': el.btnExamSpeakSlow,
    'exam-top': el.btnExamSpeakTop,
    test: el.btnTestVoice
  };

  if (AudioEngine) {
    AudioEngine.onStateChange((isSpeaking, tag) => {
      Object.values(speakBtnByTag).forEach((b) => b && b.classList.remove('is-speaking'));
      if (isSpeaking && tag && speakBtnByTag[tag]) {
        speakBtnByTag[tag].classList.add('is-speaking');
      }
    });
  }


  Object.assign(App, {
    escapeHtml,
    formatExampleHighlighted,
    formatExampleBlank,
    stripMarkers,
    getWordCategory,
    getPosLabel,
    isWeakWord,
    getSummaryCounts,
    getWeakestCategory,
    getWordBadge,
    showToast,
    getEffectiveDailyStreak,
    recordDailyActivity,
    applyTheme,
    registerPhrases,
    ensureAllCategories
  });
})();
