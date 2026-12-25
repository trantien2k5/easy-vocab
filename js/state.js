/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Shared State, Precomputed Indexes, DOM Refs & Utilities
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = (window.ToeicApp = window.ToeicApp || {});
  const LEVEL_NAMES = [
    'Cần củng cố',
    'Mới nhớ',
    'Đang nhớ',
    'Quen thuộc',
    'Vững vàng',
    'Thành thạo'
  ];
  App.LEVEL_NAMES = LEVEL_NAMES;

  const PHRASES = [...(typeof window.finalizeToeicDataset === 'function'
    ? window.finalizeToeicDataset()
    : (window.TOEIC_PHRASES || []))];
  const CATEGORIES = window.TOEIC_CATEGORIES || {};
  const PHRASE_MAP = new Map(PHRASES.map((p) => [p.id, p]));
  const DB = window.ToeicDB;
  const AudioEngine = window.ToeicAudio;

  const RING_CIRCUMFERENCE = 2 * Math.PI * 50; // r = 50 -> ~314.16
  const VIRTUAL_OVERSCAN = 4;
  const ROW_HEIGHT_WITH_EN = 78;
  const ROW_HEIGHT_COMPACT = 64;

  // Chuẩn hóa không dấu để tìm kiếm nhanh (cả "tien do" lẫn "tiến độ")
  function foldSearchText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd');
  }

  // Chỉ mục dựng sẵn một lần khi khởi động (tối ưu O(1) cho lọc chủ đề, câu nhiễu, tìm kiếm)
  const CATEGORY_GROUPS = new Map();
  const POS_GROUPS = new Map();
  const PHRASE_WORD_COUNT = new Map();
  const BIDIR_EXCLUDE = new Map();

  for (const p of PHRASES) {
    if (!CATEGORY_GROUPS.has(p.category)) CATEGORY_GROUPS.set(p.category, []);
    CATEGORY_GROUPS.get(p.category).push(p);
    if (!POS_GROUPS.has(p.pos)) POS_GROUPS.set(p.pos, []);
    POS_GROUPS.get(p.pos).push(p);
    PHRASE_WORD_COUNT.set(p.id, p.phrase.split(/\s+/).length);
    if (Array.isArray(p.exclude) && p.exclude.length > 0) {
      if (!BIDIR_EXCLUDE.has(p.id)) BIDIR_EXCLUDE.set(p.id, new Set());
      for (const exId of p.exclude) {
        BIDIR_EXCLUDE.get(p.id).add(exId);
        if (!BIDIR_EXCLUDE.has(exId)) BIDIR_EXCLUDE.set(exId, new Set());
        BIDIR_EXCLUDE.get(exId).add(p.id);
      }
    }
  }

  // Chỉ mục tìm kiếm không dấu dựng sẵn (O(N) siêu nhẹ khi gõ)
  const SEARCH_INDEX = PHRASES.map((p) => {
    const cat = CATEGORIES[p.category] || {};
    return foldSearchText(`${p.phrase} ${p.meaning} ${p.meaningEn || ''} ${cat.label || ''} ${cat.short || ''}`);
  });

  // ── State Factory ─────────────────────────────────────────────────────────
  function createWordState(id) {
    return {
      id,
      seen: 0,
      correct: 0,
      wrong: 0,
      lapses: 0,       // Số lần quên lại sau khi đã đạt Lv.2+
      streak: 0,       // Số lần đúng liên tiếp của cụm từ này
      level: 0,        // Mức thuộc = số lần đúng liên tiếp (0..5; 5 = Thành thạo, sai đặt lại về 0)
      recCorrect: 0,   // Số lần đúng dạng Nhận diện (en2vi / cloze)
      recWrong: 0,     // Số lần sai dạng Nhận diện
      actCorrect: 0,   // Số lần đúng dạng Nhớ chủ động (vi2en)
      actWrong: 0,     // Số lần sai dạng Nhớ chủ động
      lastTurn: -1,
      nextDueTurn: 0,
      ease: 2.0,       // Hệ số dễ cá nhân (1.3 .. 3.0)
      recentErrors: 0, // Áp lực lỗi gần đây
      history: []      // 6 kết quả gần nhất (1 đúng, 0 sai)
    };
  }

  function createDefaultSettings() {
    return {
      direction: 'mixed',      // 'mixed' | 'en2vi' | 'vi2en' | 'cloze'
      voiceAccent: 'auto',     // 'auto' | 'en-US' | 'en-GB'
      voiceURI: 'auto',        // 'auto' | specific voice URI
      sfx: true,
      autoSpeak: true,
      autoSpeakExample: false,
      showEnglishMeaning: true,
      slowSpeak: false,
      theme: 'auto'            // 'auto' | 'light' | 'dark'
    };
  }

  function createDefaultProgress() {
    return {
      turn: 0,
      totalCorrect: 0,
      totalWrong: 0,
      streak: 0,
      bestStreak: 0,
      lastPhraseId: null,
      lastCategory: null,
      turnsSinceNew: 0
    };
  }

  function createEmptyWordsMap() {
    const words = {};
    for (const p of PHRASES) {
      words[p.id] = createWordState(p.id);
    }
    return words;
  }

  let state = {
    ...createDefaultProgress(),
    words: createEmptyWordsMap(),
    settings: createDefaultSettings()
  };

  function getProgressPayload() {
    return {
      turn: state.turn,
      totalCorrect: state.totalCorrect,
      totalWrong: state.totalWrong,
      streak: state.streak,
      bestStreak: state.bestStreak,
      lastPhraseId: state.lastPhraseId,
      lastCategory: state.lastCategory,
      turnsSinceNew: state.turnsSinceNew
    };
  }

  // Runtime UI state
  const runtime = {
    activeTab: 'home',
    vocabFilter: 'all',
    vocabCatFilter: 'all',
    vocabFiltered: [],
    vocabRowHeight: ROW_HEIGHT_WITH_EN,
    searchQuery: '',
    searchTimer: null,
    virtualRaf: 0,
    quizOpen: false,
    questionToken: 0,
    currentQ: null,
    prefetchedQ: null,
    answered: false,
    hintShown: false,
    activeWordIds: new Set(),
    savedWordsById: new Map(),
    sessionWordCounts: new Map(), // Số lần xuất hiện trong phiên hiện tại (yếu tố #7)
    allLoading: false,
    dirtyTabs: { home: true, list: true, progress: true },
    recentOutcomes: [],
    weakestCatKey: null,
    detailPhraseId: null,
    activeSheet: null,
    practicePoolIds: null, // null = học thích ứng toàn bộ 1.000 cụm; Set = luyện tập trung
    practiceLabel: '',
    dbReady: false,
    readyPromise: null
  };

  // Cache chỉ số tổng hợp theo state.turn để chuyển tab luôn O(1)
  let metricsCache = { turn: -1, summary: null, weakest: undefined };
  function invalidateMetricsCache() {
    metricsCache.turn = -1;
    metricsCache.summary = null;
    metricsCache.weakest = undefined;
    runtime.dirtyTabs.home = true;
    runtime.dirtyTabs.list = true;
    runtime.dirtyTabs.progress = true;
  }

  function triggerHaptic(kind) {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    try {
      if (kind === 'wrong') navigator.vibrate(24);
      else if (kind === 'milestone') navigator.vibrate([16, 36, 20]);
    } catch (_) {}
  }

  // ── DOM References ────────────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);

  const el = {
    metaThemeColor: $('metaThemeColor'),
    appShell: $('appShell'),
    toast: $('toast'),
    confettiCanvas: $('confettiCanvas'),
    importFileInput: $('importFileInput'),
    tabBar: $('tabBar'),
    views: {
      home: $('view-home'),
      list: $('view-list'),
      progress: $('view-progress')
    },

    // Home
    btnOpenSettings: $('btnOpenSettings'),
    ringLearning: $('ringLearning'),
    ringMastered: $('ringMastered'),
    homeMasteryPct: $('homeMasteryPct'),
    homeSeenCount: $('homeSeenCount'),
    homeStreakCount: $('homeStreakCount'),
    statDue: $('statDue'),
    statWeak: $('statWeak'),
    btnStartQuiz: $('btnStartQuiz'),
    homeQueueHint: $('homeQueueHint'),
    homeQueueText: $('homeQueueText'),
    btnGoProgress: $('btnGoProgress'),
    hmBar5: $('hmBar5'),
    hmBar4: $('hmBar4'),
    hmBar3: $('hmBar3'),
    hmBar2: $('hmBar2'),
    hmBar1: $('hmBar1'),
    hmCnt5: $('hmCnt5'),
    hmCnt4: $('hmCnt4'),
    hmCnt3: $('hmCnt3'),
    hmCnt2: $('hmCnt2'),
    hmCnt1: $('hmCnt1'),

    // List
    vocabSearch: $('vocabSearch'),
    btnClearSearch: $('btnClearSearch'),
    vocabFilterStrip: $('vocabFilterStrip'),
    vocabCatStrip: $('vocabCatStrip'),
    vocabListScroll: $('vocabListScroll'),
    vocabResultMeta: $('vocabResultMeta'),
    btnPracticeFiltered: $('btnPracticeFiltered'),
    vocabListContainer: $('vocabListContainer'),
    vocabVirtualSpacer: $('vocabVirtualSpacer'),
    vocabEmptyState: $('vocabEmptyState'),
    fCountAll: $('fCountAll'),
    fCountDue: $('fCountDue'),
    fCountWeak: $('fCountWeak'),
    fCountLearning: $('fCountLearning'),
    fCountMastered: $('fCountMastered'),
    fCountNew: $('fCountNew'),

    // Progress
    progressTurnPill: $('progressTurnPill'),
    kpiTotalTurns: $('kpiTotalTurns'),
    kpiAccuracy: $('kpiAccuracy'),
    kpiBestStreak: $('kpiBestStreak'),
    kpiSeenCount: $('kpiSeenCount'),
    segLv5: $('segLv5'),
    segLv4: $('segLv4'),
    segLv3: $('segLv3'),
    segLv2: $('segLv2'),
    segLv1: $('segLv1'),
    legLv5: $('legLv5'),
    legLv4: $('legLv4'),
    legLv3: $('legLv3'),
    legLv2: $('legLv2'),
    legLv1: $('legLv1'),
    progBar5: $('progBar5'),
    progBar4: $('progBar4'),
    progBar3: $('progBar3'),
    progBar2: $('progBar2'),
    progBar1: $('progBar1'),
    upcomingQueueList: $('upcomingQueueList'),
    weakWordsList: $('weakWordsList'),
    catProgressList: $('catProgressList'),
    dbStatusDot: $('dbStatusDot'),
    dbEngineTitle: $('dbEngineTitle'),
    dbStatsSub: $('dbStatsSub'),
    btnExportBackup: $('btnExportBackup'),
    btnImportBackup: $('btnImportBackup'),
    btnResetConfirm: $('btnResetConfirm'),

    // Quiz
    quizView: $('view-quiz'),
    btnExitQuiz: $('btnExitQuiz'),
    btnQuizAudioToggle: $('btnQuizAudioToggle'),
    quizFocusPill: $('quizFocusPill'),
    quizTurnBadge: $('quizTurnBadge'),
    quizBody: $('quizBody'),
    promptCard: $('promptCard'),
    quizWordStatus: $('quizWordStatus'),
    quizCategory: $('quizCategory'),
    quizMasteryDots: $('quizMasteryDots'),
    quizDirectionLabel: $('quizDirectionLabel'),
    quizPromptMain: $('quizPromptMain'),
    quizPromptIpa: $('quizPromptIpa'),
    quizPromptEnDef: $('quizPromptEnDef'),
    btnSpeakPrompt: $('btnSpeakPrompt'),
    btnSpeakSlow: $('btnSpeakSlow'),
    btnToggleHint: $('btnToggleHint'),
    quizHintBox: $('quizHintBox'),
    quizHintText: $('quizHintText'),
    quizOptions: $('quizOptions'),

    // Feedback
    feedbackSheet: $('feedbackSheet'),
    feedbackIcon: $('feedbackIcon'),
    feedbackVerdict: $('feedbackVerdict'),
    feedbackSchedule: $('feedbackSchedule'),
    feedbackStreakPill: $('feedbackStreakPill'),
    fbPhrase: $('fbPhrase'),
    fbIpa: $('fbIpa'),
    fbMeaning: $('fbMeaning'),
    fbMeaningEn: $('fbMeaningEn'),
    fbExampleEn: $('fbExampleEn'),
    fbExampleVi: $('fbExampleVi'),
    btnSpeakFeedback: $('btnSpeakFeedback'),
    btnSpeakFbExample: $('btnSpeakFbExample'),
    btnNextQuestion: $('btnNextQuestion'),

    // Settings
    sheetBackdrop: $('sheetBackdrop'),
    settingsSheet: $('settingsSheet'),
    segDirection: $('segDirection'),
    segAccent: $('segAccent'),
    voiceSelect: $('voiceSelect'),
    btnTestVoice: $('btnTestVoice'),
    voiceTip: $('voiceTip'),
    segTheme: $('segTheme'),
    chkSfx: $('chkSfx'),
    chkAutoSpeak: $('chkAutoSpeak'),
    chkAutoSpeakExample: $('chkAutoSpeakExample'),
    chkShowEnMeaning: $('chkShowEnMeaning'),
    chkSlowSpeak: $('chkSlowSpeak'),

    // Detail
    detailSheet: $('detailSheet'),
    detailCategory: $('detailCategory'),
    detailPhrase: $('detailPhrase'),
    detailIpa: $('detailIpa'),
    detailMeaning: $('detailMeaning'),
    detailMeaningEn: $('detailMeaningEn'),
    detailExampleEn: $('detailExampleEn'),
    detailExampleVi: $('detailExampleVi'),
    btnDetailSpeak: $('btnDetailSpeak'),
    btnDetailSpeakExample: $('btnDetailSpeakExample'),
    dsStatus: $('dsStatus'),
    dsRecord: $('dsRecord'),
    dsNextTurn: $('dsNextTurn'),
    btnPracticeThisWord: $('btnPracticeThisWord'),

    resetSheet: $('resetSheet'),
    btnConfirmResetYes: $('btnConfirmResetYes')
  };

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

  function getWordCategory(phrase) {
    return CATEGORIES[phrase.category] || { label: 'TOEIC', short: 'TOEIC', color: '#007AFF' };
  }

  function isWeakWord(w) {
    return w.seen > 0 && w.wrong > 0 && (w.level === 0 || w.recentErrors >= 1.5);
  }

  function getSummaryCounts() {
    if (metricsCache.turn === state.turn && metricsCache.summary) {
      return metricsCache.summary;
    }
    const nextTurn = state.turn + 1;
    const total = Number(window.TOEIC_TOTAL_PHRASES) || PHRASES.length;
    const levels = [0, 0, 0, 0, 0, 0]; // index 0..5 (chỉ đếm từ đã học: seen > 0)
    let weakAlert = 0;
    let seen = 0;
    let due = 0;

    // Duyệt O(activeWords) thay vì quét toàn bộ 1.400 từ mỗi lượt!
    const sourceMap = runtime.savedWordsById.size > 0 ? runtime.savedWordsById : null;
    for (const id of runtime.activeWordIds) {
      const w = state.words[id] || (sourceMap && sourceMap.get(id));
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
    metricsCache.turn = state.turn;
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
        state.words[p.id] = saved;
        if (saved.seen > 0) runtime.activeWordIds.add(p.id);
      } else if (!state.words[p.id]) {
        state.words[p.id] = createWordState(p.id);
      }
      added += 1;
    }
    if (added > 0) {
      for (const p of PHRASES) {
        if (Array.isArray(p.exclude) && p.exclude.length > 0) {
          if (!BIDIR_EXCLUDE.has(p.id)) BIDIR_EXCLUDE.set(p.id, new Set());
          for (const exId of p.exclude) {
            BIDIR_EXCLUDE.get(p.id).add(exId);
            if (!BIDIR_EXCLUDE.has(exId)) BIDIR_EXCLUDE.set(exId, new Set());
            BIDIR_EXCLUDE.get(exId).add(p.id);
          }
        }
      }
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
    if (metricsCache.turn === state.turn && metricsCache.weakest !== undefined) {
      return metricsCache.weakest;
    }
    const stats = {};
    for (const p of PHRASES) {
      const w = state.words[p.id];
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
    metricsCache.turn = state.turn;
    metricsCache.weakest = worst;
    return worst;
  }

  function getWordBadge(w) {
    const nextTurn = state.turn + 1;
    if (w.seen === 0) {
      return { text: 'Chưa học', cls: 'badge-new', statusCls: '', turnText: '0/5' };
    }
    if (w.level >= 5) {
      const gap = w.nextDueTurn - state.turn;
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
    const gap = Math.max(1, w.nextDueTurn - state.turn);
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

  // ── Theme ─────────────────────────────────────────────────────────────────
  const darkMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function applyTheme() {
    const mode = state.settings.theme || 'auto';
    const isDark = mode === 'dark' || (mode === 'auto' && darkMedia && darkMedia.matches);
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    if (el.metaThemeColor) {
      el.metaThemeColor.setAttribute('content', isDark ? '#000000' : '#F2F2F7');
    }
  }

  if (darkMedia && darkMedia.addEventListener) {
    darkMedia.addEventListener('change', () => {
      if (state.settings.theme === 'auto') applyTheme();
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

  Object.defineProperty(App, 'state', {
    get() { return state; },
    set(v) { state = v; },
    enumerable: true
  });

  Object.assign(App, {
    PHRASES,
    CATEGORIES,
    PHRASE_MAP,
    DB,
    AudioEngine,
    RING_CIRCUMFERENCE,
    VIRTUAL_OVERSCAN,
    ROW_HEIGHT_WITH_EN,
    ROW_HEIGHT_COMPACT,
    CATEGORY_GROUPS,
    POS_GROUPS,
    PHRASE_WORD_COUNT,
    BIDIR_EXCLUDE,
    SEARCH_INDEX,
    foldSearchText,
    createWordState,
    createDefaultSettings,
    createDefaultProgress,
    createEmptyWordsMap,
    getProgressPayload,
    runtime,
    invalidateMetricsCache,
    triggerHaptic,
    el,
    escapeHtml,
    formatExampleHighlighted,
    formatExampleBlank,
    stripMarkers,
    getWordCategory,
    isWeakWord,
    getSummaryCounts,
    getWeakestCategory,
    getWordBadge,
    showToast,
    applyTheme,
    registerPhrases,
    ensureAllCategories
  });
})();
