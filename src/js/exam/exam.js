/* ═══════════════════════════════════════════════════════════════════════════
   English 3000 — TOEIC Exam Practice Module (Turn-Based, Offline, IndexedDB)
   Supports Part 1..7 questions from sample pack or user-imported JSON.
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const { DB, AudioEngine, el, escapeHtml, showToast, triggerHaptic } = App;

  const EXAM_META_KEY = 'exam_progress';
  const EXAM_BANK_KEY = 'exam_bank';
  const LOCAL_BANK_URL = './docs/toeic-reading-1000.local.json';
  const PART_LABELS = {
    1: 'Part 1',
    2: 'Part 2',
    3: 'Part 3',
    4: 'Part 4',
    5: 'Part 5',
    6: 'Part 6',
    7: 'Part 7'
  };

  let examState = {
    done: 0,
    correct: 0,
    wrong: 0,
    partFilter: 'all', // 'all' | '2' | '5' | '6' | '7' | ...
    testFilter: 'all', // 'all' | '1' .. '10'
    bankLabel: '',
    questions: [],
    answeredIds: {}, // id -> 1 (correct) | 0 (wrong)
    queue: [],
    cursor: 0,
    current: null,
    open: false,
    answered: false
  };

  let paddingTimer = null;
  let examSpeakTimer = null;
  let examReady = false;
  let examReadyPromise = null;
  let examOpening = false;

  function clearExamTimers() {
    if (paddingTimer) {
      clearTimeout(paddingTimer);
      paddingTimer = null;
    }
    if (examSpeakTimer) {
      clearTimeout(examSpeakTimer);
      examSpeakTimer = null;
    }
  }

  function resetExamState(keepBank = false) {
    clearExamTimers();
    examState.done = 0;
    examState.correct = 0;
    examState.wrong = 0;
    examState.partFilter = 'all';
    examState.testFilter = 'all';
    examState.answeredIds = {};
    examState.queue = [];
    examState.cursor = 0;
    examState.current = null;
    examState.answered = false;
    if (!keepBank) {
      loadDefaultSample();
    }
    renderExamHome();
  }

  function normalizeQuestion(raw, fallbackIdx) {
    if (!raw || typeof raw !== 'object') return null;
    const options = Array.isArray(raw.options)
      ? raw.options.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 4)
      : [];
    if (options.length < 3) return null;

    const partNum = Math.min(7, Math.max(1, Number(raw.part) || 5));
    const answer = Number.isInteger(raw.answer)
      ? raw.answer
      : Math.max(0, options.findIndex((_, i) => ['A', 'B', 'C', 'D'][i] === String(raw.answer || '').toUpperCase()));
    if (answer < 0 || answer >= options.length) return null;

    const question = String(raw.question || '').trim();
    if (!question) return null;

    return {
      id: String(raw.id || `q-${fallbackIdx + 1}`),
      test: Number.isInteger(raw.test) && raw.test > 0 ? raw.test : 0,
      number: Number.isInteger(raw.number) && raw.number > 0 ? raw.number : 0,
      part: partNum,
      topic: String(raw.topic || '').trim(),
      audioText: String(raw.audioText || '').trim(),
      passageTitle: String(raw.passageTitle || '').trim(),
      passage: String(raw.passage || '').trim(),
      question,
      options,
      answer,
      explanation: String(raw.explanation || '').trim()
    };
  }

  function loadDefaultSample() {
    const sample = window.TOEIC_EXAM_SAMPLE;
    if (!sample || !Array.isArray(sample.questions)) {
      examState.questions = [];
      examState.bankLabel = 'Chưa có bộ đề';
      return;
    }
    examState.questions = sample.questions.map(normalizeQuestion).filter(Boolean);
    examState.bankLabel = sample.sourceLabel || 'Mẫu minh họa chuẩn ETS';
  }

  function getFilteredQuestions() {
    const pFilter = examState.partFilter;
    const tFilter = examState.testFilter;
    if (pFilter === 'all' && tFilter === 'all') return examState.questions;
    const pNum = pFilter === 'all' ? 0 : Number(pFilter);
    const tNum = tFilter === 'all' ? 0 : Number(tFilter);
    return examState.questions.filter((q) => (!pNum || q.part === pNum) && (!tNum || q.test === tNum));
  }

  function persistExamProgress() {
    if (!DB) return;
    DB.setMeta(EXAM_META_KEY, {
      done: examState.done,
      correct: examState.correct,
      wrong: examState.wrong,
      partFilter: examState.partFilter,
      testFilter: examState.testFilter,
      answeredIds: examState.answeredIds
    });
  }

  function renderExamHome() {
    if (!el.examDoneCount) return;
    const total = examState.questions.length;
    const filteredCount = getFilteredQuestions().length;
    const acc = examState.done > 0 ? `${Math.round((examState.correct / examState.done) * 100)}%` : '—';
    el.examDoneCount.textContent = String(examState.done);
    el.examAccText.textContent = acc;
    el.examBankCount.textContent = String(total);
    if (el.examSourceNote) el.examSourceNote.textContent = examState.bankLabel;

    // Build Part filter chips based on available questions (scoped by selected Test if any)
    if (el.examPartsStrip) {
      const tNum = examState.testFilter === 'all' ? 0 : Number(examState.testFilter);
      const testCounts = new Set();
      const counts = new Map();
      let scopedTotal = 0;
      for (let i = 0; i < examState.questions.length; i++) {
        const q = examState.questions[i];
        if (q.test > 0) testCounts.add(q.test);
        if (!tNum || q.test === tNum) {
          scopedTotal += 1;
          counts.set(q.part, (counts.get(q.part) || 0) + 1);
        }
      }
      if (examState.testFilter !== 'all' && !testCounts.has(tNum)) {
        examState.testFilter = 'all';
        scopedTotal = 0;
        counts.clear();
        for (let i = 0; i < examState.questions.length; i++) {
          const pt = examState.questions[i].part;
          scopedTotal += 1;
          counts.set(pt, (counts.get(pt) || 0) + 1);
        }
      }
      if (examState.partFilter !== 'all' && !counts.has(Number(examState.partFilter))) {
        examState.partFilter = 'all';
      }
      const chips = [
        `<button type="button" class="exam-part-chip ${examState.partFilter === 'all' ? 'chip-active' : ''}" data-exam-part="all">Tất cả <span>${scopedTotal}</span></button>`
      ];
      const sortedParts = Array.from(counts.keys()).sort((a, b) => a - b);
      for (const pt of sortedParts) {
        const key = String(pt);
        const label = PART_LABELS[pt] || `Part ${pt}`;
        chips.push(
          `<button type="button" class="exam-part-chip ${examState.partFilter === key ? 'chip-active' : ''}" data-exam-part="${key}">${label} <span>${counts.get(pt)}</span></button>`
        );
      }
      el.examPartsStrip.innerHTML = chips.join('');

      if (el.examTestsStrip) {
        if (testCounts.size > 1) {
          el.examTestsStrip.hidden = false;
          const tChips = [
            `<button type="button" class="exam-test-chip ${examState.testFilter === 'all' ? 'chip-active' : ''}" data-exam-test="all">Mọi đề</button>`
          ];
          const sortedTests = Array.from(testCounts).sort((a, b) => a - b);
          for (const t of sortedTests) {
            const key = String(t);
            tChips.push(
              `<button type="button" class="exam-test-chip ${examState.testFilter === key ? 'chip-active' : ''}" data-exam-test="${key}">Test ${t}</button>`
            );
          }
          el.examTestsStrip.innerHTML = tChips.join('');
        } else {
          el.examTestsStrip.hidden = true;
          el.examTestsStrip.innerHTML = '';
        }
      }
    }
    if (el.btnStartExam) {
      el.btnStartExam.disabled = filteredCount === 0;
      const titleEl = el.btnStartExam.querySelector('.btn-hero-title');
      if (titleEl) {
        titleEl.textContent = examState.testFilter !== 'all'
          ? `Làm Test ${examState.testFilter}`
          : 'Làm đề';
      }
    }
  }

  function shuffleCopy(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  async function openExam() {
    if (examOpening) return;
    examOpening = true;
    try {
      if (!examReady && examReadyPromise) {
        await examReadyPromise;
      }
      const pool = getFilteredQuestions();
      if (!pool.length) {
        showToast('Chưa có câu hỏi ở phần này.');
        return;
      }
      // Chọn 1 Test cụ thể -> làm đúng thứ tự đề thi thật (101 -> 200); chọn Tất cả -> ưu tiên câu chưa làm / hay sai
      if (examState.testFilter !== 'all') {
        const ordered = pool.slice().sort((a, b) => (a.number || 0) - (b.number || 0));
        const firstUnseen = ordered.findIndex((q) => examState.answeredIds[q.id] === undefined);
        examState.queue = ordered;
        examState.cursor = firstUnseen >= 0 ? firstUnseen : 0;
      } else {
        const unseen = [];
        const wrong = [];
        const mastered = [];
        for (let i = 0; i < pool.length; i++) {
          const q = pool[i];
          const mark = examState.answeredIds[q.id];
          if (mark === undefined) unseen.push(q);
          else if (mark === 0) wrong.push(q);
          else mastered.push(q);
        }
        examState.queue = [...shuffleCopy(unseen), ...shuffleCopy(wrong), ...shuffleCopy(mastered)];
        examState.cursor = 0;
      }
      examState.open = true;
      if (AudioEngine) AudioEngine.unlock();
      el.examView.classList.add('open');
      el.examView.setAttribute('aria-hidden', 'false');
      el.tabBar.classList.add('tab-hidden');
      loadExamQuestion();
    } finally {
      examOpening = false;
    }
  }

  function closeExam() {
    examState.open = false;
    clearExamTimers();
    el.examFeedbackSheet.classList.remove('open', 'is-correct', 'is-wrong');
    el.examView.classList.remove('open');
    el.examView.setAttribute('aria-hidden', 'true');
    el.tabBar.classList.remove('tab-hidden');
    if (AudioEngine) AudioEngine.stop();
    renderExamHome();
  }

  function loadExamQuestion() {
    if (!examState.queue.length) return;
    const q = examState.queue[examState.cursor % examState.queue.length];
    examState.current = q;
    examState.answered = false;
    clearExamTimers();
    if (AudioEngine) AudioEngine.stop();

    el.examFeedbackSheet.classList.remove('open', 'is-correct', 'is-wrong');
    el.examBody.style.paddingBottom = '24px';
    el.examBody.scrollTop = 0;

    const partLabel = PART_LABELS[q.part] || `Part ${q.part}`;
    el.examPartPill.textContent = q.topic ? `${partLabel} · ${q.topic}` : partLabel;
    el.examCounter.textContent = q.number > 0 && examState.testFilter !== 'all'
      ? `Câu ${q.number}`
      : `${(examState.cursor % examState.queue.length) + 1} / ${examState.queue.length}`;

    if (q.passage) {
      el.examPassageCard.hidden = false;
      const cleanTitle = (q.passageTitle || '').replace(/^refer\s+to\s+the\s+following\s+/i, '').trim();
      el.examPassageTitle.textContent = cleanTitle
        ? cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1)
        : `Đoạn văn · ${partLabel}`;
      const safePassage = escapeHtml(q.passage)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
        .replace(/_{3,}|-{4,}/g, '<span class="hint-blank">______</span>');
      el.examPassageText.innerHTML = safePassage;
    } else {
      el.examPassageCard.hidden = true;
    }

    el.examQuestionText.innerHTML = escapeHtml(q.question).replace(/_{3,}|-{4,}/g, '<span class="hint-blank">______</span>');
    const hasAudio = Boolean(q.audioText);
    el.examAudioRow.hidden = !hasAudio;
    el.btnExamSpeakTop.hidden = !hasAudio;

    const keys = ['A', 'B', 'C', 'D'];
    el.examOptions.innerHTML = q.options
      .map((opt, idx) => `
        <button class="option-btn" type="button" data-exam-opt="${idx}">
          <span class="opt-key">${keys[idx]}</span>
          <span class="opt-label">${escapeHtml(opt)}</span>
          <svg class="opt-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"></svg>
        </button>
      `)
      .join('');

    if (hasAudio && App.state.settings.autoSpeak && AudioEngine) {
      examSpeakTimer = setTimeout(() => {
        examSpeakTimer = null;
        if (examState.open && !examState.answered && examState.current === q) {
          AudioEngine.speak(q.audioText, { phraseId: q.id, kind: 'exam', settings: App.state.settings, slow: !!App.state.settings.slowSpeak, tag: 'exam' });
        }
      }, 220);
    }
  }

  function handleExamOption(selectedIdx) {
    if (examState.answered || !examState.current) return;
    examState.answered = true;
    const q = examState.current;
    const isCorrect = selectedIdx === q.answer;
    examState.done += 1;
    if (isCorrect) examState.correct += 1;
    else examState.wrong += 1;
    examState.answeredIds[q.id] = isCorrect ? 1 : 0;
    persistExamProgress();
    if (typeof App.recordDailyActivity === 'function') App.recordDailyActivity();

    el.examOptions.querySelectorAll('.option-btn').forEach((btn) => {
      const idx = Number(btn.dataset.examOpt);
      const mark = btn.querySelector('.opt-mark');
      btn.disabled = true;
      if (idx === q.answer) {
        btn.classList.add('opt-correct');
        mark.innerHTML = '<polyline points="20 6 9 17 4 12"/>';
      } else if (idx === selectedIdx && !isCorrect) {
        btn.classList.add('opt-wrong');
        mark.innerHTML = '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>';
      } else {
        btn.classList.add('opt-dimmed');
      }
    });

    if (AudioEngine) {
      if (isCorrect) AudioEngine.playSfx('correct', App.state.settings.sfx);
      else {
        AudioEngine.playSfx('wrong', App.state.settings.sfx);
        triggerHaptic('wrong');
      }
    }

    el.examFeedbackSheet.classList.remove('is-correct', 'is-wrong');
    el.examFeedbackSheet.classList.add(isCorrect ? 'is-correct' : 'is-wrong');
    el.examFeedbackIcon.innerHTML = isCorrect
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    el.examFeedbackVerdict.textContent = isCorrect ? 'Chính xác!' : 'Chưa chính xác';

    const keys = ['A', 'B', 'C', 'D'];
    el.examAnswerLine.textContent = `Đáp án ${keys[q.answer]}: ${q.options[q.answer]}`;
    el.examExplanation.textContent = q.explanation || 'Theo bảng đáp án chuẩn ETS.';

    requestAnimationFrame(() => el.examFeedbackSheet.classList.add('open'));
    paddingTimer = setTimeout(() => {
      paddingTimer = null;
      if (examState.open && examState.answered) {
        el.examBody.style.paddingBottom = '290px';
      }
    }, 300);
  }

  function nextExamQuestion() {
    if (!examState.answered) return;
    examState.cursor += 1;
    if (examState.cursor >= examState.queue.length) {
      examState.cursor = 0;
      examState.queue = shuffleCopy(examState.queue);
      showToast('Đã hoàn thành 1 vòng — bắt đầu trộn lại!');
    }
    loadExamQuestion();
  }

  async function importExamJson(file) {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      showToast('File bộ đề vượt quá giới hạn 15 MB');
      el.examImportInput.value = '';
      return;
    }
    try {
      const parsed = JSON.parse(await file.text());
      const rawList = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.questions) ? parsed.questions : null);
      if (!rawList || rawList.length === 0) {
        showToast('File JSON chưa có mảng questions hợp lệ');
        return;
      }
      const seen = new Set();
      const cleaned = [];
      for (let i = 0; i < rawList.length; i++) {
        const q = normalizeQuestion(rawList[i], i);
        if (!q || seen.has(q.id)) continue;
        seen.add(q.id);
        cleaned.push(q);
      }
      if (!cleaned.length) {
        showToast('Không có câu hỏi hợp lệ trong file JSON');
        return;
      }
      examState.questions = cleaned;
      examState.bankLabel = (parsed && typeof parsed.sourceLabel === 'string' && parsed.sourceLabel.trim())
        ? parsed.sourceLabel.trim()
        : `Bộ đề đã nhập (${cleaned.length} câu)`;
      resetExamState(true);
      if (DB) {
        await DB.setMeta(EXAM_BANK_KEY, { sourceLabel: examState.bankLabel, questions: cleaned });
        persistExamProgress();
      }
      showToast(`Đã nạp ${cleaned.length} câu luyện thi`);
    } catch (_) {
      showToast('File JSON không hợp lệ');
    } finally {
      el.examImportInput.value = '';
    }
  }

  async function tryAutoLoadLocalBank() {
    if (typeof window === 'undefined' || !window.location) return false;
    const host = window.location.hostname;
    if (host !== 'localhost' && host !== '127.0.0.1') return false;
    if (typeof fetch !== 'function') return false;
    try {
      const res = await fetch(LOCAL_BANK_URL, { cache: 'no-store' });
      if (!res.ok) return false;
      const parsed = await res.json();
      const rawList = parsed && Array.isArray(parsed.questions) ? parsed.questions : null;
      if (!rawList || rawList.length === 0) return false;
      const cleaned = rawList.map(normalizeQuestion).filter(Boolean);
      if (!cleaned.length) return false;
      examState.questions = cleaned;
      examState.bankLabel = parsed.sourceLabel || `Bộ đề cục bộ (${cleaned.length} câu)`;
      if (DB) await DB.setMeta(EXAM_BANK_KEY, { sourceLabel: examState.bankLabel, questions: cleaned });
      return true;
    } catch (_) {
      return false;
    }
  }

  function hydrateExam() {
    if (examReadyPromise) return examReadyPromise;
    examReadyPromise = (async () => {
      loadDefaultSample();
      if (!DB) {
        await tryAutoLoadLocalBank();
        examReady = true;
        renderExamHome();
        return;
      }
      const [savedProgress, savedBank] = await Promise.all([
        DB.getMeta(EXAM_META_KEY),
        DB.getMeta(EXAM_BANK_KEY)
      ]);
      if (savedBank && Array.isArray(savedBank.questions) && savedBank.questions.length > 0) {
        examState.questions = savedBank.questions.map(normalizeQuestion).filter(Boolean);
        examState.bankLabel = savedBank.sourceLabel || `Bộ đề đã lưu (${examState.questions.length} câu)`;
      } else {
        await tryAutoLoadLocalBank();
      }
      if (savedProgress && typeof savedProgress === 'object') {
        examState.done = Number.isFinite(savedProgress.done) ? savedProgress.done : 0;
        examState.correct = Number.isFinite(savedProgress.correct) ? savedProgress.correct : 0;
        examState.wrong = Number.isFinite(savedProgress.wrong) ? savedProgress.wrong : 0;
        examState.partFilter = typeof savedProgress.partFilter === 'string' ? savedProgress.partFilter : 'all';
        examState.testFilter = typeof savedProgress.testFilter === 'string' ? savedProgress.testFilter : 'all';
        examState.answeredIds = savedProgress.answeredIds && typeof savedProgress.answeredIds === 'object'
          ? savedProgress.answeredIds
          : {};
      }
      examReady = true;
      renderExamHome();
    })();
    return examReadyPromise;
  }

  function bindExamEvents() {
    if (!el.btnStartExam) return;
    el.btnStartExam.addEventListener('click', openExam);
    el.btnExitExam.addEventListener('click', closeExam);
    if (el.btnExamSettings) {
      el.btnExamSettings.addEventListener('click', () => {
        App.syncSettingsUI();
        App.openSheet(el.settingsSheet);
      });
    }
    el.examPartsStrip.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-exam-part]');
      if (!chip) return;
      examState.partFilter = chip.dataset.examPart;
      persistExamProgress();
      renderExamHome();
    });
    if (el.examTestsStrip) {
      el.examTestsStrip.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-exam-test]');
        if (!chip) return;
        examState.testFilter = chip.dataset.examTest;
        persistExamProgress();
        renderExamHome();
      });
    }
    el.examOptions.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-exam-opt]');
      if (!btn || btn.disabled) return;
      handleExamOption(Number(btn.dataset.examOpt));
    });
    el.btnExamNext.addEventListener('click', nextExamQuestion);
    const speakExam = (slow, tag = 'exam') => {
      if (examState.current && examState.current.audioText && AudioEngine) {
        AudioEngine.speak(examState.current.audioText, { phraseId: examState.current.id, kind: 'exam', settings: App.state.settings, slow: !!slow, tag });
      }
    };
    el.btnExamSpeak.addEventListener('click', () => speakExam(!!App.state.settings.slowSpeak, 'exam'));
    el.btnExamSpeakSlow.addEventListener('click', () => speakExam(true, 'exam-slow'));
    el.btnExamSpeakTop.addEventListener('click', () => speakExam(!!App.state.settings.slowSpeak, 'exam-top'));
    el.btnImportExamJson.addEventListener('click', () => el.examImportInput.click());
    el.examImportInput.addEventListener('change', (e) => importExamJson(e.target.files[0]));

    // Vuốt phải mép trái để thoát màn Luyện thi (đồng bộ với #view-quiz trên iOS)
    let examTouchStart = null;
    el.examView.addEventListener('touchstart', (e) => {
      const t = e.touches && e.touches[0];
      if (!t || !examState.open || App.runtime.activeSheet) { examTouchStart = null; return; }
      examTouchStart = t.clientX < 38 ? { x: t.clientX, y: t.clientY } : null;
    }, { passive: true });
    el.examView.addEventListener('touchend', (e) => {
      if (!examTouchStart) return;
      const t = e.changedTouches && e.changedTouches[0];
      const start = examTouchStart;
      examTouchStart = null;
      if (t && t.clientX - start.x > 72 && Math.abs(t.clientY - start.y) < 55) {
        closeExam();
      }
    }, { passive: true });

    window.addEventListener('keydown', (e) => {
      if (!examState.open || App.runtime.activeSheet) return;
      if (e.key === 'Escape') {
        closeExam();
        return;
      }
      if (!examState.answered && ['1', '2', '3', '4'].includes(e.key)) {
        const idx = Number(e.key) - 1;
        if (examState.current && idx < examState.current.options.length) {
          e.preventDefault();
          handleExamOption(idx);
        }
      } else if (examState.answered && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        nextExamQuestion();
      } else if (e.key.toLowerCase() === 'r' && examState.current && examState.current.audioText) {
        e.preventDefault();
        speakExam(!!App.state.settings.slowSpeak);
      }
    });
  }

  Object.assign(App, {
    renderExamHome,
    openExam,
    closeExam,
    resetExamState,
    hydrateExam,
    bindExamEvents
  });
})();
