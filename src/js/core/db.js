/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1000 — IndexedDB Persistence Layer (NO localStorage)
   Stores personal turn-based state, settings, and turn history in IndexedDB.
   Object stores:
     - meta:    { key: 'progress' | 'settings', value: ... }
     - words:   { id, seen, correct, wrong, streak, level, lastTurn, nextDueTurn, ease, recentErrors, history }
     - history: { turn, phraseId, isCorrect, direction, newLevel, nextDueTurn }
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const DB_NAME = 'toeic1000_db';
  const DB_VERSION = 1;

  let dbPromise = null;
  let fallbackMode = false;
  const memMeta = new Map();
  const memWords = new Map();
  const memHistory = new Map();

  function hasIndexedDB() {
    return typeof window !== 'undefined' && 'indexedDB' in window && window.indexedDB !== null;
  }

  function open() {
    if (dbPromise) return dbPromise;

    if (!hasIndexedDB()) {
      fallbackMode = true;
      dbPromise = Promise.resolve(null);
      return dbPromise;
    }

    dbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = (event) => {
          const db = event.target.result;
          if (!db.objectStoreNames.contains('meta')) {
            db.createObjectStore('meta', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('words')) {
            const ws = db.createObjectStore('words', { keyPath: 'id' });
            ws.createIndex('by_level', 'level', { unique: false });
            ws.createIndex('by_nextDueTurn', 'nextDueTurn', { unique: false });
            ws.createIndex('by_seen', 'seen', { unique: false });
          }
          if (!db.objectStoreNames.contains('history')) {
            db.createObjectStore('history', { keyPath: 'turn' });
          }
        };

        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          db.onclose = () => {
            dbPromise = null;
          };
          fallbackMode = false;
          resolve(db);
        };

        req.onerror = () => {
          fallbackMode = true;
          resolve(null);
        };

        req.onblocked = () => {
          fallbackMode = true;
          resolve(null);
        };
      } catch (_) {
        fallbackMode = true;
        resolve(null);
      }
    });

    return dbPromise;
  }

  async function getMeta(key) {
    const db = await open();
    if (!db) return memMeta.get(key) ?? null;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('meta', 'readonly');
        const store = tx.objectStore('meta');
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result ? req.result.value : null);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function setMeta(key, value) {
    memMeta.set(key, value);
    const db = await open();
    if (!db) return true;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put({ key, value });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function getAllWords() {
    const db = await open();
    if (!db) return Array.from(memWords.values());

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('words', 'readonly');
        const req = tx.objectStore('words').getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      } catch (_) {
        resolve([]);
      }
    });
  }

  async function putWord(record) {
    if (!record || !Number.isFinite(record.id)) return false;
    memWords.set(record.id, record);
    const db = await open();
    if (!db) return true;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('words', 'readwrite');
        tx.objectStore('words').put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function putWordsBatch(records) {
    if (!Array.isArray(records) || records.length === 0) return true;
    records.forEach((r) => {
      if (r && Number.isFinite(r.id)) memWords.set(r.id, r);
    });
    const db = await open();
    if (!db) return true;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('words', 'readwrite');
        const store = tx.objectStore('words');
        for (const r of records) {
          if (r && Number.isFinite(r.id)) store.put(r);
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function appendHistory(entry) {
    if (!entry || !Number.isFinite(entry.turn)) return false;
    memHistory.set(entry.turn, entry);
    const db = await open();
    if (!db) return true;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('history', 'readwrite');
        tx.objectStore('history').put(entry);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function getAllHistory() {
    const db = await open();
    if (!db) return Array.from(memHistory.values()).sort((a, b) => a.turn - b.turn);

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('history', 'readonly');
        const req = tx.objectStore('history').getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      } catch (_) {
        resolve([]);
      }
    });
  }

  /**
   * Đọc nhanh N lượt gần nhất bằng reverse cursor (O(limit), không quét cả bảng history).
   * Trả về theo thứ tự tăng dần (cũ -> mới).
   */
  async function getRecentHistory(limit = 20) {
    const maxItems = Math.max(1, Math.min(200, Number(limit) || 20));
    const db = await open();
    if (!db) {
      return Array.from(memHistory.values())
        .sort((a, b) => a.turn - b.turn)
        .slice(-maxItems);
    }

    return new Promise((resolve) => {
      const results = [];
      try {
        const tx = db.transaction('history', 'readonly');
        const req = tx.objectStore('history').openCursor(null, 'prev');
        req.onsuccess = (event) => {
          const cursor = event.target.result;
          if (cursor && results.length < maxItems) {
            results.push(cursor.value);
            cursor.continue();
          } else {
            results.reverse();
            resolve(results);
          }
        };
        req.onerror = () => resolve(results.reverse());
      } catch (_) {
        resolve([]);
      }
    });
  }

  async function countStore(storeName) {
    const db = await open();
    if (!db) {
      if (storeName === 'words') return memWords.size;
      if (storeName === 'history') return memHistory.size;
      return memMeta.size;
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).count();
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => resolve(0);
      } catch (_) {
        resolve(0);
      }
    });
  }

  async function getStats() {
    await open();
    const [wordCount, historyCount] = await Promise.all([
      countStore('words'),
      countStore('history')
    ]);
    return {
      engine: fallbackMode ? 'Bộ nhớ tạm' : 'IndexedDB',
      isFallback: fallbackMode,
      dbName: DB_NAME,
      version: DB_VERSION,
      wordCount,
      historyCount
    };
  }

  async function clearAll() {
    memMeta.clear();
    memWords.clear();
    memHistory.clear();
    const db = await open();
    if (!db) return true;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(['meta', 'words', 'history'], 'readwrite');
        tx.objectStore('meta').clear();
        tx.objectStore('words').clear();
        tx.objectStore('history').clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function exportBackup(progress, settings) {
    const [words, history] = await Promise.all([getAllWords(), getAllHistory()]);
    return {
      app: 'TOEIC 1000',
      schema: 'toeic1000-indexeddb-v1',
      progress,
      settings,
      words,
      history
    };
  }

  /**
   * Ghi NGUYÊN TỬ (1 transaction duy nhất) cho mỗi lượt trả lời:
   * cập nhật đồng thời progress (meta), word record (words), và history (history).
   * Tránh tuyệt đối lệch dữ liệu nếu người dùng đóng tab đột ngột.
   */
  async function commitTurn(progress, wordRecord, historyEntry) {
    if (progress) memMeta.set('progress', progress);
    if (wordRecord && Number.isFinite(wordRecord.id)) memWords.set(wordRecord.id, wordRecord);
    if (historyEntry && Number.isFinite(historyEntry.turn)) memHistory.set(historyEntry.turn, historyEntry);

    const db = await open();
    if (!db) return true;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(['meta', 'words', 'history'], 'readwrite');
        if (progress) tx.objectStore('meta').put({ key: 'progress', value: progress });
        if (wordRecord && Number.isFinite(wordRecord.id)) tx.objectStore('words').put(wordRecord);
        if (historyEntry && Number.isFinite(historyEntry.turn)) tx.objectStore('history').put(historyEntry);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  function clampNum(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function sanitizeProgress(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const turn = Math.floor(clampNum(raw.turn, 0, 10000000, 0));
    return {
      turn,
      totalCorrect: Math.floor(clampNum(raw.totalCorrect, 0, 10000000, 0)),
      totalWrong: Math.floor(clampNum(raw.totalWrong, 0, 10000000, 0)),
      streak: Math.floor(clampNum(raw.streak, 0, 10000000, 0)),
      bestStreak: Math.floor(clampNum(raw.bestStreak, 0, 10000000, 0)),
      lastPhraseId: Number.isInteger(raw.lastPhraseId) && raw.lastPhraseId > 0 ? raw.lastPhraseId : null,
      lastCategory: typeof raw.lastCategory === 'string' && raw.lastCategory.length <= 40 ? raw.lastCategory : null,
      turnsSinceNew: Math.floor(clampNum(raw.turnsSinceNew, 0, 1000000, 0))
    };
  }

  function sanitizeWordRecord(w) {
    if (!w || typeof w !== 'object' || !Number.isInteger(w.id) || w.id < 1 || w.id > 100000) return null;
    const seen = Math.floor(clampNum(w.seen, 0, 1000000, 0));
    const correct = Math.floor(clampNum(w.correct, 0, 1000000, 0));
    const wrong = Math.floor(clampNum(w.wrong, 0, 1000000, 0));
    return {
      id: w.id,
      seen,
      correct,
      wrong,
      lapses: Math.floor(clampNum(w.lapses, 0, 100000, 0)),
      streak: Math.floor(clampNum(w.streak, 0, 100000, 0)),
      level: Math.floor(clampNum(w.level, 0, 5, 0)),
      recCorrect: Math.floor(clampNum(w.recCorrect, 0, 1000000, 0)),
      recWrong: Math.floor(clampNum(w.recWrong, 0, 1000000, 0)),
      actCorrect: Math.floor(clampNum(w.actCorrect, 0, 1000000, 0)),
      actWrong: Math.floor(clampNum(w.actWrong, 0, 1000000, 0)),
      lastTurn: Math.floor(clampNum(w.lastTurn, -1, 10000000, -1)),
      nextDueTurn: Math.floor(clampNum(w.nextDueTurn, 0, 10000000, 0)),
      ease: Number(clampNum(w.ease, 1.3, 3.0, 2.0).toFixed(2)),
      recentErrors: Number(clampNum(w.recentErrors, 0, 5, 0).toFixed(2)),
      history: Array.isArray(w.history)
        ? w.history.slice(-6).map((v) => (v ? 1 : 0))
        : []
    };
  }

  const ALLOWED_HISTORY_DIRS = new Set(['en2vi', 'vi2en', 'cloze', 'listening']);
  const ALLOWED_SETTING_DIRS = new Set(['mixed', 'en2vi', 'vi2en', 'cloze', 'listening']);
  const ALLOWED_ACCENTS = new Set(['auto', 'en-US', 'en-GB']);
  const ALLOWED_THEMES = new Set(['auto', 'light', 'dark']);

  function sanitizeHistoryRecord(h) {
    if (!h || typeof h !== 'object' || !Number.isInteger(h.turn) || h.turn < 1 || h.turn > 10000000) return null;
    if (!Number.isInteger(h.phraseId) || h.phraseId < 1 || h.phraseId > 100000) return null;
    const dir = ALLOWED_HISTORY_DIRS.has(h.direction) ? h.direction : 'en2vi';
    return {
      turn: h.turn,
      phraseId: h.phraseId,
      isCorrect: Boolean(h.isCorrect),
      direction: dir,
      newLevel: Math.floor(clampNum(h.newLevel, 0, 5, 0)),
      nextDueTurn: Math.floor(clampNum(h.nextDueTurn, 0, 10000000, 0))
    };
  }

  function sanitizeSettings(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const dir = ALLOWED_SETTING_DIRS.has(raw.direction) ? raw.direction : 'mixed';
    const studyScope = raw.studyScope === 'toeic' ? 'toeic' : 'all';
    const accent = ALLOWED_ACCENTS.has(raw.voiceAccent) ? raw.voiceAccent : 'auto';
    const theme = ALLOWED_THEMES.has(raw.theme) ? raw.theme : 'auto';
    return {
      direction: dir,
      studyScope,
      voiceAccent: accent,
      voiceURI: typeof raw.voiceURI === 'string' && raw.voiceURI.length <= 200 ? raw.voiceURI : 'auto',
      sfx: raw.sfx !== false,
      autoSpeak: raw.autoSpeak !== false,
      autoSpeakExample: Boolean(raw.autoSpeakExample),
      showEnglishMeaning: raw.showEnglishMeaning !== false,
      slowSpeak: Boolean(raw.slowSpeak),
      showGuides: Boolean(raw.showGuides),
      theme
    };
  }

  async function importBackup(payload) {
    if (!payload || payload.schema !== 'toeic1000-indexeddb-v1') {
      throw new Error('File sao lưu không đúng định dạng TOEIC.');
    }
    if (payload.progress && typeof payload.progress !== 'object') {
      throw new Error('Dữ liệu tiến độ trong file sao lưu bị lỗi.');
    }
    const cleanProgress = sanitizeProgress(payload.progress);
    const cleanSettings = sanitizeSettings(payload.settings);
    const validWords = Array.isArray(payload.words)
      ? payload.words.map(sanitizeWordRecord).filter(Boolean)
      : [];
    const validHistory = Array.isArray(payload.history)
      ? payload.history.map(sanitizeHistoryRecord).filter(Boolean)
      : [];

    const db = await open();
    if (!db) {
      const keepKeys = ['daily_streak', 'exam_bank', 'exam_progress'];
      const kept = keepKeys.map((k) => [k, memMeta.get(k)]).filter(([, v]) => v !== undefined);
      memMeta.clear();
      memWords.clear();
      memHistory.clear();
      for (const [k, v] of kept) memMeta.set(k, v);
      if (cleanProgress) memMeta.set('progress', cleanProgress);
      if (cleanSettings) memMeta.set('settings', cleanSettings);
      for (const w of validWords) memWords.set(w.id, w);
      for (const h of validHistory) memHistory.set(h.turn, h);
      return true;
    }

    // Ghi NGUYÊN TỬ trong 1 transaction: lỗi thì rollback toàn bộ, giữ lại daily_streak & exam_bank/exam_progress!
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(['meta', 'words', 'history'], 'readwrite');
        const metaStore = tx.objectStore('meta');
        const wordStore = tx.objectStore('words');
        const histStore = tx.objectStore('history');

        wordStore.clear();
        histStore.clear();

        if (cleanProgress) metaStore.put({ key: 'progress', value: cleanProgress });
        else metaStore.delete('progress');
        if (cleanSettings) metaStore.put({ key: 'settings', value: cleanSettings });
        else metaStore.delete('settings');
        for (const w of validWords) wordStore.put(w);
        for (const h of validHistory) histStore.put(h);

        tx.oncomplete = () => {
          const keepKeys = ['daily_streak', 'exam_bank', 'exam_progress'];
          const kept = keepKeys.map((k) => [k, memMeta.get(k)]).filter(([, v]) => v !== undefined);
          memMeta.clear();
          memWords.clear();
          memHistory.clear();
          for (const [k, v] of kept) memMeta.set(k, v);
          if (cleanProgress) memMeta.set('progress', cleanProgress);
          if (cleanSettings) memMeta.set('settings', cleanSettings);
          for (const w of validWords) memWords.set(w.id, w);
          for (const h of validHistory) memHistory.set(h.turn, h);
          resolve(true);
        };
        tx.onerror = () => reject(new Error('Không thể ghi dữ liệu vào IndexedDB.'));
        tx.onabort = () => reject(new Error('Giao dịch khôi phục bị hủy.'));
      } catch (_) {
        reject(new Error('Lỗi khi khôi phục IndexedDB.'));
      }
    });
  }

  window.ToeicDB = {
    open,
    getMeta,
    setMeta,
    getAllWords,
    putWord,
    putWordsBatch,
    appendHistory,
    commitTurn,
    getAllHistory,
    getRecentHistory,
    getStats,
    clearAll,
    exportBackup,
    importBackup
  };
})();
