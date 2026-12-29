/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Shared Namespace, Precomputed Indexes, State & DOM Refs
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
  const PHRASE_CORE_TOKENS = new Map();
  const MEANING_NORM = new Map();
  const MEANING_LEN = new Map();
  const BIDIR_EXCLUDE = new Map();

  const TOKEN_STOPWORDS = new Set([
    'with', 'from', 'into', 'onto', 'over', 'under', 'about', 'after', 'before',
    'have', 'make', 'take', 'give', 'keep', 'get', 'come', 'that', 'this', 'your',
    'more', 'very', 'some', 'than', 'then', 'when', 'will', 'been', 'being'
  ]);

  function extractCoreTokens(phrase) {
    const out = [];
    const parts = String(phrase || '').toLowerCase().split(/[^a-z0-9]+/);
    for (let i = 0; i < parts.length; i++) {
      const tok = parts[i];
      if (tok.length >= 4 && !TOKEN_STOPWORDS.has(tok) && !out.includes(tok)) {
        out.push(tok);
      }
    }
    return out;
  }

  for (const p of PHRASES) {
    if (!CATEGORY_GROUPS.has(p.category)) CATEGORY_GROUPS.set(p.category, []);
    CATEGORY_GROUPS.get(p.category).push(p);
    if (!POS_GROUPS.has(p.pos)) POS_GROUPS.set(p.pos, []);
    POS_GROUPS.get(p.pos).push(p);
    PHRASE_WORD_COUNT.set(p.id, p.phrase.split(/\s+/).length);
    PHRASE_CORE_TOKENS.set(p.id, extractCoreTokens(p.phrase));
    const mNorm = String(p.meaning || '').toLowerCase().trim();
    MEANING_NORM.set(p.id, mNorm);
    MEANING_LEN.set(p.id, mNorm.length);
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
      direction: 'mixed',      // 'mixed' | 'en2vi' | 'vi2en' | 'cloze' | 'listening'
      studyScope: 'all',       // 'all' | 'toeic' (cốt lõi & 750+)
      voiceAccent: 'auto',     // 'auto' | 'en-US' | 'en-GB'
      voiceURI: 'auto',        // 'auto' | specific voice URI
      sfx: true,
      autoSpeak: true,
      autoSpeakExample: false,
      showEnglishMeaning: true,
      slowSpeak: false,
      showGuides: false,       // Mặc định tắt gợi ý để luyện sát công việc/thi thực tế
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
    lastMainTab: 'home',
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
    dailyStreak: { count: 0, best: 0, lastDate: '' },
    detailPhraseId: null,
    activeSheet: null,
    practicePoolIds: null, // null = học thích ứng toàn bộ 1.000 cụm; Set = luyện tập trung
    practiceLabel: '',
    progressCatMode: 'all', // 'all' | 'active'
    expandedTiers: new Set(),
    expandedTiersInitialized: false,
    weakIdsCache: [],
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
    examImportInput: $('examImportInput'),
    tabBar: $('tabBar'),
    views: {
      home: $('view-home'),
      exam: $('view-exam'),
      list: $('view-list'),
      progress: $('view-progress')
    },

    // Subview Back & Settings Nav
    btnListBack: $('btnListBack'),
    btnProgressBack: $('btnProgressBack'),
    btnSettingOpenList: $('btnSettingOpenList'),
    btnSettingOpenProgress: $('btnSettingOpenProgress'),
    settingProgressMeta: $('settingProgressMeta'),

    // Exam Tab & Runner
    btnExamSettings: $('btnExamSettings'),
    examDoneCount: $('examDoneCount'),
    examAccText: $('examAccText'),
    examBankCount: $('examBankCount'),
    btnStartExam: $('btnStartExam'),
    examSourceNote: $('examSourceNote'),
    btnImportExamJson: $('btnImportExamJson'),
    examView: $('view-exam-quiz'),
    btnExitExam: $('btnExitExam'),
    examCounter: $('examCounter'),
    btnExamSpeakTop: $('btnExamSpeakTop'),
    examBody: $('examBody'),
    examPassageCard: $('examPassageCard'),
    examPassageTitle: $('examPassageTitle'),
    examPassageText: $('examPassageText'),
    examPartPill: $('examPartPill'),
    btnExamHint: $('btnExamHint'),
    examGuideBox: $('examGuideBox'),
    examGuideTitle: $('examGuideTitle'),
    examGuideList: $('examGuideList'),
    examQuestionText: $('examQuestionText'),
    examAudioRow: $('examAudioRow'),
    btnExamSpeak: $('btnExamSpeak'),
    btnExamSpeakSlow: $('btnExamSpeakSlow'),
    examOptions: $('examOptions'),
    examFeedbackSheet: $('examFeedbackSheet'),
    examFeedbackIcon: $('examFeedbackIcon'),
    examFeedbackVerdict: $('examFeedbackVerdict'),
    examAnswerLine: $('examAnswerLine'),
    examExplanation: $('examExplanation'),
    btnExamNext: $('btnExamNext'),

    // Home
    homeStreakPill: $('homeStreakPill'),
    homeStreakCount: $('homeStreakCount'),
    btnOpenSettings: $('btnOpenSettings'),
    btnStartQuiz: $('btnStartQuiz'),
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
    kpiAccRing: $('kpiAccRing'),
    kpiTotalTurns: $('kpiTotalTurns'),
    kpiAccuracy: $('kpiAccuracy'),
    kpiBestStreak: $('kpiBestStreak'),
    kpiDueCount: $('kpiDueCount'),
    kpiSeenCount: $('kpiSeenCount'),
    kpiSeenPct: $('kpiSeenPct'),
    kpiSeenBar: $('kpiSeenBar'),
    kpiCorrectPill: $('kpiCorrectPill'),
    kpiWrongPill: $('kpiWrongPill'),
    btnKpiOpenList: $('btnKpiOpenList'),
    progLevelsTotal: $('progLevelsTotal'),
    segLv5: $('segLv5'),
    segLv4: $('segLv4'),
    segLv3: $('segLv3'),
    segLv2: $('segLv2'),
    segLv1: $('segLv1'),
    segLv0: $('segLv0'),
    legLv5: $('legLv5'),
    legLv4: $('legLv4'),
    legLv3: $('legLv3'),
    legLv2: $('legLv2'),
    legLv1: $('legLv1'),
    legLv0: $('legLv0'),
    progBar5: $('progBar5'),
    progBar4: $('progBar4'),
    progBar3: $('progBar3'),
    progBar2: $('progBar2'),
    progBar1: $('progBar1'),
    progBar0: $('progBar0'),
    upcomingQueueList: $('upcomingQueueList'),
    weakWordsList: $('weakWordsList'),
    btnPracticeWeak: $('btnPracticeWeak'),
    catModeToggle: $('catModeToggle'),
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
    quizStreakPill: $('quizStreakPill'),
    quizBody: $('quizBody'),
    promptCard: $('promptCard'),
    quizWordStatus: $('quizWordStatus'),
    quizCategory: $('quizCategory'),
    quizPosChip: $('quizPosChip'),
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
    btnUnknownWord: $('btnUnknownWord'),

    // Feedback
    feedbackSheet: $('feedbackSheet'),
    btnToggleFeedbackPeek: $('btnToggleFeedbackPeek'),
    feedbackIcon: $('feedbackIcon'),
    feedbackVerdict: $('feedbackVerdict'),
    feedbackStreakPill: $('feedbackStreakPill'),
    fbUserChoice: $('fbUserChoice'),
    fbPhraseRow: $('fbPhraseRow'),
    fbPhrase: $('fbPhrase'),
    fbIpa: $('fbIpa'),
    fbMeaning: $('fbMeaning'),
    fbMeaningEn: $('fbMeaningEn'),
    fbRelatedRow: $('fbRelatedRow'),
    fbExampleEn: $('fbExampleEn'),
    fbExampleVi: $('fbExampleVi'),
    btnSpeakFeedback: $('btnSpeakFeedback'),
    btnSpeakFbExample: $('btnSpeakFbExample'),
    btnNextQuestion: $('btnNextQuestion'),

    // Settings
    sheetBackdrop: $('sheetBackdrop'),
    settingsSheet: $('settingsSheet'),
    segDirection: $('segDirection'),
    segScope: $('segScope'),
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
    chkShowGuides: $('chkShowGuides'),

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
    btnConfirmResetYes: $('btnConfirmResetYes'),

    // PWA Update & Pull-to-refresh
    pullRefreshPill: $('pullRefreshPill'),
    pullRefreshIcon: $('pullRefreshIcon'),
    pullRefreshText: $('pullRefreshText'),
    pwaUpdateBanner: $('pwaUpdateBanner'),
    pwaUpdateText: $('pwaUpdateText'),
    btnApplyUpdate: $('btnApplyUpdate'),
    btnDismissUpdate: $('btnDismissUpdate'),
    pwaVersionCard: $('pwaVersionCard'),
    pwaVersionSub: $('pwaVersionSub'),
    btnCheckUpdate: $('btnCheckUpdate')
  };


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
    PHRASE_CORE_TOKENS,
    extractCoreTokens,
    MEANING_NORM,
    MEANING_LEN,
    BIDIR_EXCLUDE,
    SEARCH_INDEX,
    foldSearchText,
    createWordState,
    createDefaultSettings,
    createDefaultProgress,
    createEmptyWordsMap,
    getProgressPayload,
    runtime,
    metricsCache,
    invalidateMetricsCache,
    triggerHaptic,
    el
  });
})();
