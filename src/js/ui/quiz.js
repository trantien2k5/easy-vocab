/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Quiz Overlay, Feedback, Modal Sheets, Backup & Hydration
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const {
    PHRASE_MAP,
    BIDIR_EXCLUDE,
    DB,
    AudioEngine,
    runtime,
    el,
    createWordState,
    createDefaultProgress,
    createDefaultSettings,
    createEmptyWordsMap,
    getProgressPayload,
    invalidateMetricsCache,
    triggerHaptic,
    escapeHtml,
    formatExampleHighlighted,
    formatExampleBlank,
    stripMarkers,
    getWordCategory,
    getPosLabel,
    getWordBadge,
    showToast,
    pickNextPhrase,
    prefetchNextQuestion,
    maybePrefetchNextCategory,
    applyTurnAnswer,
    buildQuestionOptions,
    resolveDirection,
    launchConfetti,
    refreshAllVisibleViews
  } = App;

  let quizOpening = false;
  let promptSpeakTimer = null;
  let feedbackSpeakTimer = null;
  let prefetchTimer = null;
  let prefetchIdleId = null;
  let paddingTimer = null;
  const sheetCloseTimers = new WeakMap();

  function clearQuizTimers() {
    if (promptSpeakTimer) {
      clearTimeout(promptSpeakTimer);
      promptSpeakTimer = null;
    }
    if (feedbackSpeakTimer) {
      clearTimeout(feedbackSpeakTimer);
      feedbackSpeakTimer = null;
    }
    if (prefetchTimer) {
      clearTimeout(prefetchTimer);
      prefetchTimer = null;
    }
    if (prefetchIdleId && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(prefetchIdleId);
      prefetchIdleId = null;
    }
    if (paddingTimer) {
      clearTimeout(paddingTimer);
      paddingTimer = null;
    }
  }

  async function openQuiz(forcedPhraseId = null, focusOptions = null) {
    if (quizOpening) return;
    quizOpening = true;
    try {
      // Chờ nạp IndexedDB xong trước khi vào học để tránh ghi đè tiến độ cũ
      if (!runtime.dbReady && runtime.readyPromise) {
        await runtime.readyPromise;
      }
      if (forcedPhraseId && window.ToeicLoader && !PHRASE_MAP.has(forcedPhraseId)) {
        await window.ToeicLoader.loadCategoryForId(forcedPhraseId);
        if (!PHRASE_MAP.has(forcedPhraseId)) {
          showToast('Chưa tải được cụm từ này khi ngoại tuyến.');
          return;
        }
      }
      if (AudioEngine) AudioEngine.unlock();
      closeAllSheets();
      clearQuizTimers();

      if (focusOptions && Array.isArray(focusOptions.ids) && focusOptions.ids.length > 0) {
        runtime.practicePoolIds = new Set(focusOptions.ids);
        runtime.practiceLabel = focusOptions.label || 'Luyện tập trung';
        el.quizFocusPill.textContent = runtime.practiceLabel;
        el.quizFocusPill.hidden = false;
      } else {
        runtime.practicePoolIds = null;
        runtime.practiceLabel = '';
        el.quizFocusPill.hidden = true;
      }

      runtime.quizOpen = true;
      runtime.prefetchedQ = null;
      runtime.sessionWordCounts.clear();
      el.quizView.classList.add('open');
      el.quizView.setAttribute('aria-hidden', 'false');
      el.tabBar.classList.add('tab-hidden');
      loadQuestion(forcedPhraseId);
    } finally {
      quizOpening = false;
    }
  }

  function setFeedbackCollapsed(collapsed) {
    const isCollapsed = Boolean(collapsed);
    el.feedbackSheet.classList.toggle('is-collapsed', isCollapsed);
    if (el.btnToggleFeedbackPeek) {
      el.btnToggleFeedbackPeek.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
    }
  }

  function syncQuizFeedbackPadding(selectedBtn = null) {
    if (!runtime.quizOpen || !runtime.answered) return;
    const sheetH = el.feedbackSheet.offsetHeight;
    if (sheetH > 0) {
      el.quizBody.style.paddingBottom = `${Math.max(120, sheetH + 20)}px`;
    }
    if (selectedBtn && !el.feedbackSheet.classList.contains('is-collapsed')) {
      const sheetTop = el.feedbackSheet.getBoundingClientRect().top;
      const btnRect = selectedBtn.getBoundingClientRect();
      if (btnRect.bottom > sheetTop - 8) {
        const reduceMotion = typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const delta = btnRect.bottom - sheetTop + 14;
        el.quizBody.scrollBy({ top: delta, behavior: reduceMotion ? 'auto' : 'smooth' });
      }
    }
  }

  function syncQuizTopbarStreak() {
    if (!el.quizStreakPill) return;
    if (runtime.practicePoolIds) {
      el.quizStreakPill.hidden = true;
      return;
    }
    if (App.state.streak >= 2) {
      el.quizStreakPill.textContent = `Chuỗi ${App.state.streak}`;
      el.quizStreakPill.hidden = false;
    } else {
      el.quizStreakPill.hidden = true;
    }
  }

  function renderFeedbackRelated(phraseId) {
    if (!el.fbRelatedRow) return;
    const exSet = BIDIR_EXCLUDE && BIDIR_EXCLUDE.get(phraseId);
    if (!exSet || exSet.size === 0) {
      el.fbRelatedRow.hidden = true;
      return;
    }
    const items = [];
    for (const exId of exSet) {
      const rp = PHRASE_MAP.get(exId);
      if (rp) items.push(rp);
      if (items.length >= 2) break;
    }
    if (items.length === 0) {
      el.fbRelatedRow.hidden = true;
      return;
    }
    el.fbRelatedRow.innerHTML = `<span class="fb-related-label">Dễ nhầm:</span>${items
      .map((rp) => `<span class="fb-related-chip">${escapeHtml(rp.phrase)}</span>`)
      .join('')}`;
    el.fbRelatedRow.hidden = false;
  }

  function closeQuiz() {
    runtime.quizOpen = false;
    runtime.questionToken += 1;
    clearQuizTimers();
    runtime.practicePoolIds = null;
    runtime.practiceLabel = '';
    runtime.prefetchedQ = null;
    el.quizFocusPill.hidden = true;
    if (el.quizStreakPill) el.quizStreakPill.hidden = true;
    el.feedbackSheet.classList.remove('open', 'is-correct', 'is-wrong', 'is-compact-detail', 'is-collapsed');
    if (el.btnToggleFeedbackPeek) el.btnToggleFeedbackPeek.setAttribute('aria-expanded', 'true');
    if (el.fbRelatedRow) el.fbRelatedRow.hidden = true;
    el.quizView.classList.remove('open', 'is-answered');
    el.quizView.setAttribute('aria-hidden', 'true');
    const isSubView = runtime.activeTab === 'list' || runtime.activeTab === 'progress';
    el.tabBar.classList.toggle('tab-hidden', isSubView);
    if (AudioEngine) AudioEngine.stop();
    refreshAllVisibleViews();
  }

  function loadQuestion(forcedPhraseId = null) {
    let phrase;
    let direction;
    let options;

    if (!forcedPhraseId && runtime.prefetchedQ && runtime.prefetchedQ.turnSnapshot === App.state.turn && !runtime.practicePoolIds) {
      ({ phrase, direction, options } = runtime.prefetchedQ);
      runtime.prefetchedQ = null;
    } else {
      phrase = forcedPhraseId ? PHRASE_MAP.get(forcedPhraseId) : pickNextPhrase();
      if (!phrase) return;
      direction = resolveDirection(App.state.words[phrase.id]);
      options = buildQuestionOptions(phrase);
      runtime.prefetchedQ = null;
    }

    const w = App.state.words[phrase.id];
    const qToken = ++runtime.questionToken;

    runtime.currentQ = { phrase, direction, options };
    runtime.answered = false;
    runtime.hintShown = false;
    clearQuizTimers();

    if (AudioEngine) AudioEngine.stop();

    el.quizView.classList.remove('is-answered');
    el.feedbackSheet.classList.remove('open', 'is-correct', 'is-wrong', 'is-compact-detail', 'is-collapsed');
    if (el.btnToggleFeedbackPeek) el.btnToggleFeedbackPeek.setAttribute('aria-expanded', 'true');
    if (el.fbUserChoice) {
      el.fbUserChoice.hidden = true;
      el.fbUserChoice.classList.remove('is-unknown');
    }
    if (el.fbRelatedRow) el.fbRelatedRow.hidden = true;
    if (el.btnUnknownWord) el.btnUnknownWord.disabled = false;
    el.quizBody.style.paddingBottom = '';
    el.quizBody.scrollTop = 0;

    maybePrefetchNextCategory();
    syncQuizTopbarStreak();

    const badge = getWordBadge(w);
    el.quizWordStatus.textContent = badge.text;
    el.quizWordStatus.className = `word-status-chip ${badge.statusCls}`;
    el.quizCategory.textContent = getWordCategory(phrase).short;
    if (el.quizPosChip) {
      const posTxt = typeof getPosLabel === 'function' ? getPosLabel(phrase.pos) : '';
      el.quizPosChip.textContent = posTxt;
      el.quizPosChip.hidden = !posTxt;
    }

    el.quizMasteryDots.setAttribute('aria-label', `Số lần đúng liên tiếp: ${w.level} trên 5`);
    el.quizMasteryDots.querySelectorAll('span').forEach((dot, i) => {
      dot.className = '';
      if (i < w.level) {
        if (w.level >= 5) dot.classList.add('lit-green');
        else if (w.level === 4) dot.classList.add('lit-teal');
        else if (w.level === 3) dot.classList.add('lit-blue');
        else if (w.level === 2) dot.classList.add('lit-indigo');
        else dot.classList.add('lit-orange');
      }
    });

    if (direction === 'listening') {
      el.quizDirectionLabel.textContent = 'Nghe và chọn nghĩa tiếng Việt';
      el.quizPromptMain.textContent = 'Nhấn Nghe để phát lại';
      el.quizPromptMain.classList.remove('is-cloze');
      el.quizPromptMain.classList.add('is-vi');
      el.quizPromptIpa.textContent = 'Luyện nghe thực chiến';
      el.quizPromptEnDef.hidden = true;
      el.btnSpeakPrompt.hidden = false;
      el.btnSpeakSlow.hidden = false;
      el.btnToggleHint.querySelector('span').textContent = 'Ngữ cảnh';
      el.quizHintText.innerHTML = formatExampleBlank(phrase.example);
    } else if (direction === 'en2vi') {
      el.quizDirectionLabel.textContent = 'Chọn nghĩa tiếng Việt';
      el.quizPromptMain.textContent = phrase.phrase;
      el.quizPromptMain.classList.remove('is-vi', 'is-cloze');
      el.quizPromptIpa.textContent = phrase.ipa;
      el.quizPromptEnDef.hidden = true;
      el.btnSpeakPrompt.hidden = false;
      el.btnSpeakSlow.hidden = false;
      el.btnToggleHint.querySelector('span').textContent = 'Ngữ cảnh';
      el.quizHintText.innerHTML = formatExampleBlank(phrase.example);
    } else if (direction === 'cloze') {
      el.quizDirectionLabel.textContent = 'Điền vào chỗ trống';
      el.quizPromptMain.innerHTML = formatExampleBlank(phrase.example);
      el.quizPromptMain.classList.remove('is-vi');
      el.quizPromptMain.classList.add('is-cloze');
      el.quizPromptIpa.textContent = getWordCategory(phrase).label;
      if (App.state.settings.showEnglishMeaning && phrase.meaningEn) {
        el.quizPromptEnDef.textContent = phrase.meaningEn;
        el.quizPromptEnDef.hidden = false;
      } else {
        el.quizPromptEnDef.hidden = true;
      }
      el.btnSpeakPrompt.hidden = true;
      el.btnSpeakSlow.hidden = true;
      el.btnToggleHint.querySelector('span').textContent = 'Dịch nghĩa';
      el.quizHintText.textContent = phrase.exampleVi;
    } else {
      el.quizDirectionLabel.textContent = 'Chọn cụm tiếng Anh';
      el.quizPromptMain.textContent = phrase.meaning;
      el.quizPromptMain.classList.remove('is-cloze');
      el.quizPromptMain.classList.add('is-vi');
      el.quizPromptIpa.textContent = getWordCategory(phrase).label;
      if (App.state.settings.showEnglishMeaning && phrase.meaningEn) {
        el.quizPromptEnDef.textContent = phrase.meaningEn;
        el.quizPromptEnDef.hidden = false;
      } else {
        el.quizPromptEnDef.hidden = true;
      }
      el.btnSpeakPrompt.hidden = true;
      el.btnSpeakSlow.hidden = true;
      el.btnToggleHint.querySelector('span').textContent = 'Ngữ cảnh';
      el.quizHintText.innerHTML = formatExampleBlank(phrase.example);
    }
    const autoHint = Boolean(App.state.settings.showGuides);
    runtime.hintShown = autoHint;
    el.quizHintBox.hidden = !autoHint;

    // Restart CSS enter animation without forced synchronous reflow (void offsetWidth)
    el.promptCard.classList.remove('card-enter');
    requestAnimationFrame(() => {
      if (runtime.questionToken === qToken) {
        requestAnimationFrame(() => {
          if (runtime.questionToken === qToken) el.promptCard.classList.add('card-enter');
        });
      }
    });

    const keys = ['A', 'B', 'C', 'D'];
    el.quizOptions.innerHTML = options
      .map((opt, idx) => {
        const text = (direction === 'en2vi' || direction === 'listening') ? opt.meaning : opt.phrase;
        return `
          <button class="option-btn" type="button" data-opt-id="${opt.id}">
            <span class="opt-key">${keys[idx]}</span>
            <span class="opt-label">${escapeHtml(text)}</span>
            <span class="opt-shortcut" aria-hidden="true">${idx + 1}</span>
            <svg class="opt-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"></svg>
          </button>
        `;
      })
      .join('');

    if (((direction === 'listening' || direction === 'en2vi') && App.state.settings.autoSpeak) && AudioEngine) {
      promptSpeakTimer = setTimeout(() => {
        promptSpeakTimer = null;
        if (runtime.quizOpen && runtime.questionToken === qToken && !runtime.answered) {
          AudioEngine.speak(phrase.phrase, { phraseId: phrase.id, settings: App.state.settings, slow: !!App.state.settings.slowSpeak, tag: 'prompt' });
        }
      }, 180);
    }
  }

  function handleUnknownWord() {
    if (runtime.answered || !runtime.currentQ) return;
    handleOptionSelect(null, true);
  }

  function handleOptionSelect(selectedId, isUnknown = false) {
    if (runtime.answered || !runtime.currentQ) return;
    runtime.answered = true;
    clearQuizTimers();

    const { phrase, direction } = runtime.currentQ;
    const isCorrect = !isUnknown && selectedId === phrase.id;
    const result = applyTurnAnswer(phrase.id, isCorrect, direction);
    if (typeof App.recordDailyActivity === 'function') App.recordDailyActivity();
    syncQuizTopbarStreak();
    if (el.btnUnknownWord) el.btnUnknownWord.disabled = true;

    let selectedBtn = null;
    el.quizOptions.querySelectorAll('.option-btn').forEach((btn) => {
      const id = Number(btn.dataset.optId);
      const mark = btn.querySelector('.opt-mark');
      btn.disabled = true;

      if (id === phrase.id) {
        btn.classList.add('opt-correct');
        mark.innerHTML = '<polyline points="20 6 9 17 4 12"/>';
        selectedBtn = btn;
      } else if (!isUnknown && id === selectedId && !isCorrect) {
        btn.classList.add('opt-wrong');
        mark.innerHTML = '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>';
        selectedBtn = btn;
      } else {
        btn.classList.add('opt-dimmed');
      }
    });

    el.quizView.classList.add('is-answered');

    if (AudioEngine) {
      if (isCorrect) {
        AudioEngine.playSfx('correct', App.state.settings.sfx);
        if (result.graduated) {
          launchConfetti();
          triggerHaptic('milestone');
        }
      } else if (!isUnknown) {
        AudioEngine.playSfx('wrong', App.state.settings.sfx);
        triggerHaptic('wrong');
      }

      if (App.state.settings.autoSpeak) {
        const answerToken = runtime.questionToken;
        if (direction === 'vi2en' || direction === 'cloze' || isUnknown) {
          feedbackSpeakTimer = setTimeout(() => {
            feedbackSpeakTimer = null;
            if (runtime.quizOpen && runtime.questionToken === answerToken && runtime.answered) {
              AudioEngine.speakPair(phrase.phrase, phrase.example, App.state.settings, 'feedback', phrase.id);
            }
          }, 220);
        } else if (App.state.settings.autoSpeakExample) {
          feedbackSpeakTimer = setTimeout(() => {
            feedbackSpeakTimer = null;
            if (runtime.quizOpen && runtime.questionToken === answerToken && runtime.answered) {
              AudioEngine.speak(stripMarkers(phrase.example), { phraseId: phrase.id, kind: 'example', settings: App.state.settings, slow: !!App.state.settings.slowSpeak, tag: 'feedback-ex' });
            }
          }, 260);
        }
      }
    }

    el.feedbackSheet.classList.remove('is-correct', 'is-wrong', 'is-compact-detail', 'is-collapsed');
    el.feedbackSheet.classList.add(isCorrect ? 'is-correct' : 'is-wrong');
    if (direction === 'en2vi' && !isUnknown) {
      el.feedbackSheet.classList.add('is-compact-detail');
    }
    if (el.btnToggleFeedbackPeek) el.btnToggleFeedbackPeek.setAttribute('aria-expanded', 'true');
    el.feedbackIcon.innerHTML = isCorrect
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

    el.feedbackVerdict.textContent = isCorrect
      ? (result.graduated ? 'Đã thành thạo!' : 'Chính xác!')
      : (isUnknown ? 'Xem lại nghĩa cụm này' : 'Chưa chính xác');

    if (isCorrect && App.state.streak >= 2) {
      el.feedbackStreakPill.hidden = false;
      el.feedbackStreakPill.textContent = `Chuỗi ${App.state.streak}`;
    } else {
      el.feedbackStreakPill.hidden = true;
    }

    if (el.fbUserChoice) {
      el.fbUserChoice.classList.toggle('is-unknown', isUnknown);
      if (isUnknown) {
        el.fbUserChoice.textContent = 'Đã ghi nhận để học lại';
        el.fbUserChoice.hidden = false;
      } else if (!isCorrect && runtime.currentQ.options) {
        const wrongOpt = runtime.currentQ.options.find((o) => o.id === selectedId);
        const wrongText = wrongOpt
          ? ((direction === 'en2vi' || direction === 'listening') ? wrongOpt.meaning : wrongOpt.phrase)
          : '';
        if (wrongText) {
          el.fbUserChoice.innerHTML = `Bạn chọn: <span class="fb-user-choice-val">${escapeHtml(wrongText)}</span>`;
          el.fbUserChoice.hidden = false;
        } else {
          el.fbUserChoice.hidden = true;
        }
      } else {
        el.fbUserChoice.hidden = true;
      }
    }

    el.fbPhrase.textContent = phrase.phrase;
    el.fbIpa.textContent = phrase.ipa;
    el.fbMeaning.textContent = phrase.meaning;
    el.fbMeaningEn.textContent = phrase.meaningEn || '';
    el.fbMeaningEn.hidden = !App.state.settings.showEnglishMeaning || !phrase.meaningEn;
    renderFeedbackRelated(phrase.id);
    el.fbExampleEn.innerHTML = formatExampleHighlighted(phrase.example);
    el.fbExampleVi.textContent = phrase.exampleVi;

    requestAnimationFrame(() => el.feedbackSheet.classList.add('open'));
    // Trì hoãn đo chiều cao sheet, cập nhật paddingBottom & prefetch tới sau khi sheet trượt lên xong (0ms reflow trong animation 120Hz)
    const pfToken = runtime.questionToken;
    paddingTimer = setTimeout(() => {
      paddingTimer = null;
      if (runtime.quizOpen && runtime.questionToken === pfToken && runtime.answered) {
        syncQuizFeedbackPadding(selectedBtn);
      }
    }, 300);
    prefetchTimer = setTimeout(() => {
      prefetchTimer = null;
      if (!runtime.quizOpen || runtime.questionToken !== pfToken || !runtime.answered || runtime.practicePoolIds) return;
      if (typeof requestIdleCallback === 'function') {
        prefetchIdleId = requestIdleCallback(() => {
          prefetchIdleId = null;
          if (runtime.quizOpen && runtime.questionToken === pfToken && runtime.answered && !runtime.practicePoolIds) {
            prefetchNextQuestion();
          }
        }, { timeout: 250 });
      } else {
        prefetchNextQuestion();
      }
    }, 310);
  }

  function handleNextQuestion() {
    if (!runtime.answered) return;
    loadQuestion();
  }

  // ── Sheets ────────────────────────────────────────────────────────────────
  function clearSheetHideTimer(node) {
    const prev = sheetCloseTimers.get(node);
    if (prev) {
      clearTimeout(prev);
      sheetCloseTimers.delete(node);
    }
  }

  function scheduleSheetHide(node, delayMs) {
    clearSheetHideTimer(node);
    const timer = setTimeout(() => {
      sheetCloseTimers.delete(node);
      if (!node.classList.contains('open')) node.hidden = true;
    }, delayMs);
    sheetCloseTimers.set(node, timer);
  }

  function openSheet(sheetEl) {
    closeAllSheets(false);
    clearSheetHideTimer(el.sheetBackdrop);
    clearSheetHideTimer(sheetEl);
    runtime.activeSheet = sheetEl;
    el.sheetBackdrop.hidden = false;
    sheetEl.hidden = false;
    requestAnimationFrame(() => {
      if (runtime.activeSheet === sheetEl) {
        el.sheetBackdrop.classList.add('open');
        sheetEl.classList.add('open');
      }
    });
  }

  function closeAllSheets(hideBackdrop = true) {
    [el.settingsSheet, el.detailSheet, el.resetSheet].forEach((s) => {
      s.classList.remove('open');
      scheduleSheetHide(s, 300);
    });
    if (hideBackdrop) {
      el.sheetBackdrop.classList.remove('open');
      scheduleSheetHide(el.sheetBackdrop, 260);
    }
    runtime.activeSheet = null;
  }

  function openPhraseDetail(phraseId) {
    const p = PHRASE_MAP.get(phraseId);
    if (!p) return;
    const w = App.state.words[p.id];
    const badge = getWordBadge(w);
    runtime.detailPhraseId = p.id;

    el.detailCategory.textContent = getWordCategory(p).label;
    el.detailPhrase.textContent = p.phrase;
    el.detailIpa.textContent = p.ipa;
    el.detailMeaning.textContent = p.meaning;
    el.detailMeaningEn.textContent = `EN: ${p.meaningEn}`;
    el.detailExampleEn.innerHTML = formatExampleHighlighted(p.example);
    el.detailExampleVi.textContent = p.exampleVi;
    el.dsStatus.textContent = badge.text;
    el.dsRecord.textContent = `${w.correct} / ${w.wrong}`;
    el.dsNextTurn.textContent = w.seen === 0 ? 'Chờ học' : (w.nextDueTurn <= App.state.turn + 1 ? 'Lượt tới' : `Lượt ${w.nextDueTurn}`);

    openSheet(el.detailSheet);
  }

  // ── Backup / Restore (IndexedDB JSON) ─────────────────────────────────────
  async function handleExportBackup() {
    if (!DB) return;
    try {
      const payload = await DB.exportBackup(getProgressPayload(), { ...App.state.settings });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `toeic1000-backup-turn-${App.state.turn}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Đã xuất bản sao lưu JSON');
    } catch (_) {
      showToast('Không thể xuất dữ liệu');
    }
  }

  async function handleImportFile(file) {
    if (!file || !DB) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('File sao lưu vượt quá giới hạn 10 MB');
      el.importFileInput.value = '';
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await DB.importBackup(parsed);
      await hydrateFromIndexedDB();
      if (typeof App.applyTheme === 'function') App.applyTheme();
      refreshAllVisibleViews();
      showToast('Đã khôi phục tiến độ thành công');
    } catch (err) {
      showToast(err && err.message ? err.message : 'File sao lưu không hợp lệ');
    } finally {
      el.importFileInput.value = '';
    }
  }

  // ── Hydrate State from IndexedDB ──────────────────────────────────────────
  async function hydrateFromIndexedDB() {
    if (!DB) return;
    await DB.open();
    const [savedProgress, savedSettings, savedWords, savedRecentHistory, savedDailyStreak] = await Promise.all([
      DB.getMeta('progress'),
      DB.getMeta('settings'),
      DB.getAllWords(),
      typeof DB.getRecentHistory === 'function'
        ? DB.getRecentHistory(20)
        : (typeof DB.getAllHistory === 'function' ? DB.getAllHistory() : Promise.resolve([])),
      DB.getMeta('daily_streak')
    ]);

    const next = {
      ...createDefaultProgress(),
      words: createEmptyWordsMap(),
      settings: createDefaultSettings()
    };

    if (savedProgress && typeof savedProgress === 'object') {
      Object.assign(next, {
        turn: Number.isFinite(savedProgress.turn) ? savedProgress.turn : 0,
        totalCorrect: Number.isFinite(savedProgress.totalCorrect) ? savedProgress.totalCorrect : 0,
        totalWrong: Number.isFinite(savedProgress.totalWrong) ? savedProgress.totalWrong : 0,
        streak: Number.isFinite(savedProgress.streak) ? savedProgress.streak : 0,
        bestStreak: Number.isFinite(savedProgress.bestStreak) ? savedProgress.bestStreak : 0,
        lastPhraseId: savedProgress.lastPhraseId ?? null,
        lastCategory: savedProgress.lastCategory ?? null,
        turnsSinceNew: Number.isFinite(savedProgress.turnsSinceNew) ? savedProgress.turnsSinceNew : 0
      });
    }

    if (savedSettings && typeof savedSettings === 'object') {
      next.settings = { ...next.settings, ...savedSettings };
    }

    runtime.activeWordIds.clear();
    runtime.savedWordsById.clear();

    if (Array.isArray(savedWords)) {
      for (const rec of savedWords) {
        if (!rec || !Number.isFinite(rec.id)) continue;
        const merged = { ...createWordState(rec.id), ...rec };
        // Đồng bộ mức độ thuộc đúng theo số lần đúng liên tiếp (0..5)
        merged.level = merged.seen > 0 ? Math.min(5, Math.max(0, merged.streak || 0)) : 0;
        runtime.savedWordsById.set(rec.id, merged);
        if (merged.seen > 0) runtime.activeWordIds.add(rec.id);
        if (PHRASE_MAP.has(rec.id)) {
          next.words[rec.id] = merged;
        }
      }
    }

    if (Array.isArray(savedRecentHistory) && savedRecentHistory.length > 0) {
      const sortedHist = [...savedRecentHistory].sort((a, b) => a.turn - b.turn);
      runtime.recentOutcomes = sortedHist.slice(-20).map((h) => (h.isCorrect ? 1 : 0));
    } else {
      runtime.recentOutcomes = [];
    }

    if (savedDailyStreak && typeof savedDailyStreak === 'object') {
      const dsCount = Number.isFinite(savedDailyStreak.count) ? Math.max(0, savedDailyStreak.count) : 0;
      const dsBest = Number.isFinite(savedDailyStreak.best) ? Math.max(0, savedDailyStreak.best) : 0;
      runtime.dailyStreak = {
        count: dsCount,
        best: Math.max(dsBest, dsCount),
        lastDate: typeof savedDailyStreak.lastDate === 'string' ? savedDailyStreak.lastDate : ''
      };
    } else {
      runtime.dailyStreak = { count: 0, best: 0, lastDate: '' };
    }

    invalidateMetricsCache();
    App.state = next;
    runtime.dbReady = true;
  }


  Object.assign(App, {
    openQuiz,
    closeQuiz,
    loadQuestion,
    handleOptionSelect,
    handleUnknownWord,
    handleNextQuestion,
    setFeedbackCollapsed,
    syncQuizFeedbackPadding,
    openSheet,
    closeAllSheets,
    openPhraseDetail,
    handleExportBackup,
    handleImportFile,
    hydrateFromIndexedDB
  });
})();
