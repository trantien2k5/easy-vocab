/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Event Binding, Error Guards & App Bootstrap
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const {
    PHRASE_MAP,
    CATEGORIES,
    DB,
    AudioEngine,
    runtime,
    el,
    virtualPool,
    stripMarkers,
    registerPhrases,
    createDefaultProgress,
    createDefaultSettings,
    createEmptyWordsMap,
    getProgressPayload,
    invalidateMetricsCache,
    showToast,
    applyTheme,
    setActiveChip,
    openCategoryInList,
    populateVoiceDropdown,
    buildCategoryFilterChips,
    scheduleVirtualPaint,
    renderHome,
    renderVocabList,
    syncSettingsUI,
    saveSettings,
    refreshAllVisibleViews,
    switchTab,
    openQuiz,
    closeQuiz,
    loadQuestion,
    handleOptionSelect,
    handleNextQuestion,
    openSheet,
    closeAllSheets,
    openPhraseDetail,
    handleExportBackup,
    handleImportFile,
    hydrateFromIndexedDB
  } = App;

  function bindEvents() {
    // Tabs
    el.tabBar.querySelectorAll('.tab-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Home stat quick-jump
    document.querySelectorAll('[data-jump-filter]').forEach((card) => {
      card.addEventListener('click', () => {
        runtime.vocabFilter = card.dataset.jumpFilter;
        setActiveChip(el.vocabFilterStrip, '.chip', 'filter', runtime.vocabFilter);
        switchTab('list');
      });
    });

    el.btnStartQuiz.addEventListener('click', () => openQuiz());
    el.btnGoProgress.addEventListener('click', () => switchTab('progress'));
    if (el.homeStreakPill) {
      el.homeStreakPill.addEventListener('click', () => {
        if (typeof App.getEffectiveDailyStreak !== 'function') return;
        const ds = App.getEffectiveDailyStreak();
        if (ds.doneToday) {
          showToast(ds.best > ds.count
            ? `Chuỗi ${ds.count} ngày · Kỷ lục ${ds.best} ngày`
            : `Chuỗi ${ds.count} ngày liên tiếp — giữ vững nhé!`);
        } else if (ds.count > 0) {
          showToast(`Học 1 câu hôm nay để giữ chuỗi ${ds.count} ngày!`);
        } else {
          showToast(ds.best > 0
            ? `Học 1 câu để bắt đầu lại (kỷ lục ${ds.best} ngày)`
            : 'Học 1 câu để bắt đầu chuỗi ngày!');
        }
      });
    }

    el.btnOpenSettings.addEventListener('click', () => {
      syncSettingsUI();
      openSheet(el.settingsSheet);
    });

    // Settings sub-view navigation (Kho từ & Tiến độ tucked inside Cài đặt)
    if (el.btnSettingOpenList) {
      el.btnSettingOpenList.addEventListener('click', () => {
        clearTimeout(runtime.searchTimer);
        runtime.vocabFilter = 'all';
        runtime.vocabCatFilter = 'all';
        runtime.searchQuery = '';
        el.vocabSearch.value = '';
        el.btnClearSearch.hidden = true;
        setActiveChip(el.vocabFilterStrip, '.chip', 'filter', 'all');
        setActiveChip(el.vocabCatStrip, '.chip-cat', 'cat', 'all');
        runtime.dirtyTabs.list = true;
        closeAllSheets();
        switchTab('list');
      });
    }
    if (el.btnSettingOpenProgress) {
      el.btnSettingOpenProgress.addEventListener('click', () => {
        closeAllSheets();
        switchTab('progress');
      });
    }
    if (el.btnListBack) {
      el.btnListBack.addEventListener('click', () => switchTab(runtime.lastMainTab || 'home'));
    }
    if (el.btnProgressBack) {
      el.btnProgressBack.addEventListener('click', () => switchTab(runtime.lastMainTab || 'home'));
    }

    // Search & Filters (debounce nhẹ 70ms + cuộn ảo 60fps)
    el.vocabSearch.addEventListener('input', (e) => {
      runtime.searchQuery = e.target.value;
      el.btnClearSearch.hidden = !runtime.searchQuery;
      clearTimeout(runtime.searchTimer);
      runtime.searchTimer = setTimeout(() => renderVocabList(true), 70);
    });
    el.btnClearSearch.addEventListener('click', () => {
      clearTimeout(runtime.searchTimer);
      runtime.searchQuery = '';
      el.vocabSearch.value = '';
      el.btnClearSearch.hidden = true;
      renderVocabList(true);
      el.vocabSearch.focus();
    });
    el.vocabFilterStrip.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      runtime.vocabFilter = chip.dataset.filter;
      setActiveChip(el.vocabFilterStrip, '.chip', 'filter', runtime.vocabFilter);
      renderVocabList(true);
    });
    el.vocabCatStrip.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip-cat');
      if (!chip) return;
      runtime.vocabCatFilter = chip.dataset.cat;
      setActiveChip(el.vocabCatStrip, '.chip-cat', 'cat', runtime.vocabCatFilter);
      renderVocabList(true);
    });
    el.btnPracticeFiltered.addEventListener('click', () => {
      const ids = runtime.vocabFiltered.map((p) => p.id);
      if (!ids.length) return;
      const statusNames = {
        all: '',
        due: 'Cần ôn',
        weak: 'Hay sai',
        learning: 'Đang học',
        mastered: 'Đã thuộc',
        new: 'Chưa học'
      };
      const parts = [];
      if (runtime.vocabFilter !== 'all' && statusNames[runtime.vocabFilter]) {
        parts.push(statusNames[runtime.vocabFilter]);
      }
      if (runtime.vocabCatFilter !== 'all' && CATEGORIES[runtime.vocabCatFilter]) {
        parts.push(CATEGORIES[runtime.vocabCatFilter].short);
      }
      if (parts.length === 0 && runtime.searchQuery.trim()) {
        parts.push(`"${runtime.searchQuery.trim()}"`);
      }
      const label = parts.length ? parts.join(' · ') : 'Tập đã lọc';
      openQuiz(null, { ids, label });
    });

    if (el.vocabListScroll) {
      el.vocabListScroll.addEventListener('scroll', scheduleVirtualPaint, { passive: true });
    }
    if (typeof ResizeObserver === 'function' && el.vocabListScroll) {
      const ro = new ResizeObserver(() => {
        if (typeof App.syncVirtualMetrics === 'function') App.syncVirtualMetrics();
        if (runtime.activeTab === 'list') scheduleVirtualPaint();
      });
      ro.observe(el.vocabListScroll);
    }

    // Phrase click delegation
    const onPhraseClick = (e) => {
      const row = e.target.closest('[data-phrase-id]');
      if (!row) return;
      openPhraseDetail(Number(row.dataset.phraseId));
    };
    el.vocabListContainer.addEventListener('click', onPhraseClick);
    el.upcomingQueueList.addEventListener('click', onPhraseClick);
    el.weakWordsList.addEventListener('click', onPhraseClick);
    el.catProgressList.addEventListener('click', (e) => {
      const toggleBtn = e.target.closest('[data-toggle-tier]');
      if (toggleBtn) {
        const tierKey = toggleBtn.dataset.toggleTier;
        const card = toggleBtn.closest('.cat-tier-card');
        const body = card && card.querySelector('.cat-tier-body');
        const willExpand = !runtime.expandedTiers.has(tierKey);
        if (willExpand) runtime.expandedTiers.add(tierKey);
        else runtime.expandedTiers.delete(tierKey);
        if (card) card.classList.toggle('is-expanded', willExpand);
        if (body) body.hidden = !willExpand;
        toggleBtn.setAttribute('aria-expanded', willExpand ? 'true' : 'false');
        return;
      }
      const row = e.target.closest('[data-open-cat]');
      if (!row) return;
      openCategoryInList(row.dataset.openCat);
    });
    if (el.btnKpiOpenList) {
      el.btnKpiOpenList.addEventListener('click', () => {
        const c = typeof App.getSummaryCounts === 'function' ? App.getSummaryCounts() : null;
        const targetFilter = c && c.learning > 0
          ? 'learning'
          : (c && c.mastered > 0 ? 'mastered' : 'all');
        runtime.vocabFilter = targetFilter;
        setActiveChip(el.vocabFilterStrip, '.chip', 'filter', targetFilter);
        switchTab('list');
      });
    }
    if (el.btnPracticeWeak) {
      el.btnPracticeWeak.addEventListener('click', () => {
        const ids = Array.isArray(runtime.weakIdsCache) ? runtime.weakIdsCache : [];
        if (!ids.length) return;
        openQuiz(null, { ids, label: 'Hay sai' });
      });
    }
    if (el.catModeToggle) {
      el.catModeToggle.addEventListener('click', (e) => {
        const btn = e.target.closest('.cat-mode-btn');
        if (!btn) return;
        const nextMode = btn.dataset.catMode === 'active' ? 'active' : 'all';
        if (runtime.progressCatMode === nextMode) return;
        runtime.progressCatMode = nextMode;
        if (typeof App.renderProgressCategories === 'function') App.renderProgressCategories();
      });
    }

    // Quiz controls
    el.btnExitQuiz.addEventListener('click', closeQuiz);
    el.btnQuizAudioToggle.addEventListener('click', () => {
      const isCurrentlyOn = Boolean(App.state.settings.sfx || App.state.settings.autoSpeak);
      const nextOn = !isCurrentlyOn;
      App.state.settings.sfx = nextOn;
      App.state.settings.autoSpeak = nextOn;
      if (AudioEngine) {
        if (nextOn) {
          AudioEngine.unlock();
          AudioEngine.playSfx('tap', true);
        } else {
          AudioEngine.stop();
        }
      }
      saveSettings();
      syncSettingsUI();
      showToast(nextOn ? 'Đã bật âm thanh & tự đọc' : 'Đã tắt âm thanh & tự đọc');
    });
    el.btnSpeakPrompt.addEventListener('click', () => {
      if (runtime.currentQ && AudioEngine) {
        AudioEngine.speak(runtime.currentQ.phrase.phrase, { phraseId: runtime.currentQ.phrase.id, settings: App.state.settings, slow: !!App.state.settings.slowSpeak, tag: 'prompt' });
      }
    });
    el.btnSpeakSlow.addEventListener('click', () => {
      if (runtime.currentQ && AudioEngine) {
        AudioEngine.speak(runtime.currentQ.phrase.phrase, { phraseId: runtime.currentQ.phrase.id, settings: App.state.settings, slow: true, tag: 'prompt-slow' });
      }
    });
    el.btnSpeakFeedback.addEventListener('click', () => {
      if (runtime.currentQ && AudioEngine) {
        AudioEngine.speak(runtime.currentQ.phrase.phrase, { phraseId: runtime.currentQ.phrase.id, settings: App.state.settings, slow: !!App.state.settings.slowSpeak, tag: 'feedback' });
      }
    });
    el.btnSpeakFbExample.addEventListener('click', () => {
      if (runtime.currentQ && AudioEngine) {
        AudioEngine.speak(stripMarkers(runtime.currentQ.phrase.example), { phraseId: runtime.currentQ.phrase.id, kind: 'example', settings: App.state.settings, slow: !!App.state.settings.slowSpeak, tag: 'feedback-ex' });
      }
    });
    el.btnToggleHint.addEventListener('click', () => {
      runtime.hintShown = !runtime.hintShown;
      el.quizHintBox.hidden = !runtime.hintShown;
    });
    el.quizOptions.addEventListener('click', (e) => {
      const btn = e.target.closest('.option-btn');
      if (!btn || btn.disabled) return;
      handleOptionSelect(Number(btn.dataset.optId));
    });
    if (el.btnUnknownWord) {
      el.btnUnknownWord.addEventListener('click', () => {
        if (typeof App.handleUnknownWord === 'function') App.handleUnknownWord();
      });
    }
    el.btnNextQuestion.addEventListener('click', handleNextQuestion);

    // Thu gọn / mở rộng Feedback Sheet bằng chạm thanh kéo, tiêu đề (khi đang thu gọn) hoặc vuốt dọc
    if (el.btnToggleFeedbackPeek) {
      el.btnToggleFeedbackPeek.addEventListener('click', () => {
        if (!runtime.answered) return;
        const nextCollapsed = !el.feedbackSheet.classList.contains('is-collapsed');
        if (typeof App.setFeedbackCollapsed === 'function') App.setFeedbackCollapsed(nextCollapsed);
      });
    }
    const fbHeader = el.feedbackSheet.querySelector('.feedback-header');
    if (fbHeader) {
      fbHeader.addEventListener('click', () => {
        if (!runtime.answered || !el.feedbackSheet.classList.contains('is-collapsed')) return;
        if (typeof App.setFeedbackCollapsed === 'function') App.setFeedbackCollapsed(false);
      });
    }
    let fbTouchStart = null;
    el.feedbackSheet.addEventListener('touchstart', (e) => {
      const t = e.touches && e.touches[0];
      if (!t || !runtime.answered) { fbTouchStart = null; return; }
      const isCollapsed = el.feedbackSheet.classList.contains('is-collapsed');
      if (!isCollapsed && el.feedbackSheet.scrollTop > 0 && !e.target.closest('.feedback-handle-btn, .feedback-header')) {
        fbTouchStart = null;
        return;
      }
      fbTouchStart = { y: t.clientY, isCollapsed };
    }, { passive: true });
    el.feedbackSheet.addEventListener('touchend', (e) => {
      if (!fbTouchStart) return;
      const t = e.changedTouches && e.changedTouches[0];
      const start = fbTouchStart;
      fbTouchStart = null;
      if (!t) return;
      const dy = t.clientY - start.y;
      if (!start.isCollapsed && dy > 44) {
        if (typeof App.setFeedbackCollapsed === 'function') App.setFeedbackCollapsed(true);
      } else if (start.isCollapsed && dy < -32) {
        if (typeof App.setFeedbackCollapsed === 'function') App.setFeedbackCollapsed(false);
      }
    }, { passive: true });

    // Đồng bộ lại padding đáy của vùng câu hỏi khi xoay màn hình / đổi kích thước cửa sổ
    let resizePaddingTimer = null;
    const onQuizResize = () => {
      if (!runtime.quizOpen || !runtime.answered) return;
      clearTimeout(resizePaddingTimer);
      resizePaddingTimer = setTimeout(() => {
        if (typeof App.syncQuizFeedbackPadding === 'function') App.syncQuizFeedbackPadding();
      }, 120);
    };
    window.addEventListener('resize', onQuizResize, { passive: true });
    window.addEventListener('orientationchange', onQuizResize, { passive: true });

    // Settings
    if (el.segScope) {
      el.segScope.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        App.state.settings.studyScope = btn.dataset.val === 'toeic' ? 'toeic' : 'all';
        runtime.prefetchedQ = null;
        saveSettings();
        syncSettingsUI();
        showToast(App.state.settings.studyScope === 'toeic'
          ? 'Ưu tiên cụm TOEIC cốt lõi & 750+'
          : 'Học đầy đủ 3.000 cụm từ');
      });
    }
    el.segDirection.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      App.state.settings.direction = btn.dataset.val;
      runtime.prefetchedQ = null;
      saveSettings();
      syncSettingsUI();
      renderHome();
    });
    el.segAccent.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      App.state.settings.voiceAccent = btn.dataset.val;
      App.state.settings.voiceURI = 'auto';
      saveSettings();
      syncSettingsUI();
    });
    el.voiceSelect.addEventListener('change', (e) => {
      App.state.settings.voiceURI = e.target.value;
      saveSettings();
      populateVoiceDropdown();
    });
    el.btnTestVoice.addEventListener('click', () => {
      if (!AudioEngine) return;
      AudioEngine.speak('Welcome aboard. The renovation was finished ahead of schedule.', {
        settings: App.state.settings,
        slow: !!App.state.settings.slowSpeak,
        tag: 'test'
      });
    });
    el.segTheme.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      App.state.settings.theme = btn.dataset.val;
      saveSettings();
      applyTheme();
      syncSettingsUI();
    });
    el.chkSfx.addEventListener('change', (e) => {
      App.state.settings.sfx = e.target.checked;
      saveSettings();
      syncSettingsUI();
    });
    el.chkAutoSpeak.addEventListener('change', (e) => {
      App.state.settings.autoSpeak = e.target.checked;
      saveSettings();
    });
    el.chkAutoSpeakExample.addEventListener('change', (e) => {
      App.state.settings.autoSpeakExample = e.target.checked;
      saveSettings();
    });
    el.chkShowEnMeaning.addEventListener('change', (e) => {
      App.state.settings.showEnglishMeaning = e.target.checked;
      saveSettings();
      runtime.dirtyTabs.list = true;
      if (runtime.activeTab === 'list') { renderVocabList(); runtime.dirtyTabs.list = false; }
    });
    el.chkSlowSpeak.addEventListener('change', (e) => {
      App.state.settings.slowSpeak = e.target.checked;
      saveSettings();
    });
    if (el.chkShowGuides) {
      el.chkShowGuides.addEventListener('change', (e) => {
        App.state.settings.showGuides = e.target.checked;
        saveSettings();
        showToast(e.target.checked
          ? 'Đã bật gợi ý & hướng dẫn'
          : 'Đã tắt gợi ý — chế độ thực tế');
      });
    }

    // Detail sheet
    el.btnDetailSpeak.addEventListener('click', () => {
      const p = PHRASE_MAP.get(runtime.detailPhraseId);
      if (p && AudioEngine) AudioEngine.speak(p.phrase, { phraseId: p.id, settings: App.state.settings, slow: !!App.state.settings.slowSpeak, tag: 'detail-phrase' });
    });
    el.btnDetailSpeakExample.addEventListener('click', () => {
      const p = PHRASE_MAP.get(runtime.detailPhraseId);
      if (p && AudioEngine) AudioEngine.speak(stripMarkers(p.example), { phraseId: p.id, kind: 'example', settings: App.state.settings, slow: !!App.state.settings.slowSpeak, tag: 'detail-ex' });
    });
    el.btnPracticeThisWord.addEventListener('click', () => {
      const id = runtime.detailPhraseId;
      if (id) openQuiz(id);
    });

    // Backup & Restore
    el.btnExportBackup.addEventListener('click', handleExportBackup);
    el.btnImportBackup.addEventListener('click', () => el.importFileInput.click());
    el.importFileInput.addEventListener('change', (e) => handleImportFile(e.target.files[0]));

    // iOS Swipe Gestures (vuốt phải mép trái thoát Quiz, vuốt xuống đóng Sheet)
    let quizTouchStart = null;
    el.quizView.addEventListener('touchstart', (e) => {
      const t = e.touches && e.touches[0];
      if (!t || !runtime.quizOpen || runtime.activeSheet) { quizTouchStart = null; return; }
      quizTouchStart = t.clientX < 38 ? { x: t.clientX, y: t.clientY } : null;
    }, { passive: true });
    el.quizView.addEventListener('touchend', (e) => {
      if (!quizTouchStart) return;
      const t = e.changedTouches && e.changedTouches[0];
      const start = quizTouchStart;
      quizTouchStart = null;
      if (t && t.clientX - start.x > 72 && Math.abs(t.clientY - start.y) < 55) {
        closeQuiz();
      }
    }, { passive: true });

    [el.settingsSheet, el.detailSheet, el.resetSheet].forEach((sheet) => {
      let startY = null;
      sheet.addEventListener('touchstart', (e) => {
        const t = e.touches && e.touches[0];
        if (!t || !e.target.closest('.sheet-grabber, .sheet-header')) { startY = null; return; }
        startY = t.clientY;
      }, { passive: true });
      sheet.addEventListener('touchend', (e) => {
        if (startY === null) return;
        const t = e.changedTouches && e.changedTouches[0];
        const dy = t ? t.clientY - startY : 0;
        startY = null;
        if (dy > 68) closeAllSheets();
      }, { passive: true });
    });

    // Reset
    el.btnResetConfirm.addEventListener('click', () => openSheet(el.resetSheet));
    el.btnConfirmResetYes.addEventListener('click', async () => {
      const keepTheme = App.state.settings.theme;
      const keepVoiceAccent = App.state.settings.voiceAccent;
      const keepVoiceURI = App.state.settings.voiceURI;
      const keepExamBank = DB ? await DB.getMeta('exam_bank') : null;
      if (DB) await DB.clearAll();
      App.state = {
        ...createDefaultProgress(),
        words: createEmptyWordsMap(),
        settings: { ...createDefaultSettings(), theme: keepTheme, voiceAccent: keepVoiceAccent, voiceURI: keepVoiceURI }
      };
      if (DB) {
        await DB.setMeta('progress', getProgressPayload());
        await DB.setMeta('settings', { ...App.state.settings });
        if (keepExamBank && Array.isArray(keepExamBank.questions) && keepExamBank.questions.length > 0) {
          await DB.setMeta('exam_bank', keepExamBank);
        }
      }
      runtime.recentOutcomes = [];
      runtime.weakestCatKey = null;
      runtime.dailyStreak = { count: 0, best: 0, lastDate: '' };
      if (typeof App.resetExamState === 'function') App.resetExamState(true);
      runtime.activeWordIds.clear();
      runtime.savedWordsById.clear();
      runtime.sessionWordCounts.clear();
      runtime.weakIdsCache = [];
      runtime.expandedTiers.clear();
      runtime.expandedTiersInitialized = false;
      runtime.progressCatMode = 'all';
      runtime.prefetchedQ = null;
      invalidateMetricsCache();
      for (const slot of virtualPool) slot.renderedKey = '';
      if (typeof App.resetHomeBarsImmediate === 'function') App.resetHomeBarsImmediate();
      closeAllSheets();
      refreshAllVisibleViews();
      showToast('Đã đặt lại tiến độ học');
    });

    // Sheet backdrop & close
    el.sheetBackdrop.addEventListener('click', () => closeAllSheets());
    document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
      btn.addEventListener('click', () => closeAllSheets());
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (runtime.activeSheet) closeAllSheets();
        else if (runtime.quizOpen) closeQuiz();
        else if (runtime.activeTab === 'list' || runtime.activeTab === 'progress') {
          switchTab(runtime.lastMainTab || 'home');
        }
        return;
      }
      if (!runtime.quizOpen || runtime.activeSheet) return;
      if (!runtime.answered && ['1', '2', '3', '4'].includes(e.key)) {
        const opt = runtime.currentQ && runtime.currentQ.options[Number(e.key) - 1];
        if (opt) {
          e.preventDefault();
          handleOptionSelect(opt.id);
        }
      } else if (runtime.answered && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        handleNextQuestion();
      } else if (e.key.toLowerCase() === 'r' && runtime.currentQ && AudioEngine) {
        e.preventDefault();
        AudioEngine.speak(runtime.currentQ.phrase.phrase, { phraseId: runtime.currentQ.phrase.id, settings: App.state.settings, slow: !!App.state.settings.slowSpeak, tag: 'prompt' });
      }
    });
  }

  // Xử lý lỗi tập trung — tránh lỗi âm thầm làm gián đoạn trải nghiệm
  window.addEventListener('error', (event) => {
    if (event && event.message) {
      showToast('Đã có lỗi nhỏ xảy ra, vui lòng tải lại nếu cần.');
    }
  });
  window.addEventListener('unhandledrejection', () => {
    showToast('Không thể hoàn tất thao tác dữ liệu lúc này.');
  });

  // ── Bootstrap ─────────────────────────────────────────────────────────────
  async function init() {
    if (window.ToeicLoader) {
      window.ToeicLoader.onCategoryReady((_key, newlyAdded) => {
        registerPhrases(newlyAdded);
      });
    }
    buildCategoryFilterChips();
    applyTheme();
    bindEvents();
    if (typeof App.bindExamEvents === 'function') App.bindExamEvents();

    if (AudioEngine) {
      AudioEngine.onVoicesReady(() => {
        populateVoiceDropdown();
      });
    }

    // Cập nhật lại trạng thái ngọn lửa khi mở lại PWA từ nền (tránh kẹt ngày cũ qua 00:00)
    const syncStreakOnResume = () => {
      if (runtime.activeTab === 'home') renderHome();
      else runtime.dirtyTabs.home = true;
    };
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) syncStreakOnResume();
    });
    window.addEventListener('focus', syncStreakOnResume);

    // Render nhanh ngay lần đầu với chỉ 1 file dữ liệu (~27 KB), tải cuốn chiếu phần còn lại khi cần
    refreshAllVisibleViews();
    if (typeof App.hydrateExam === 'function') App.hydrateExam();
    runtime.readyPromise = hydrateFromIndexedDB();
    await runtime.readyPromise;
    applyTheme();
    refreshAllVisibleViews();
  }

  init();
})();
