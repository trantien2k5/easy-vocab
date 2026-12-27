/* ═══════════════════════════════════════════════════════════════════════════
   English 3000 — TOEIC Exam Practice Module (Turn-Based, Offline, IndexedDB)
   Supports Part 1..7 questions from sample pack or user-imported JSON.
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const App = window.ToeicApp;
  const { DB, AudioEngine, runtime, el, escapeHtml, showToast, triggerHaptic } = App;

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
    bankLabel: '',
    questions: [],
    answeredIds: {}, // id -> 1 (correct) | 0 (wrong)
    lastQId: null,
    queue: [],
    cursor: 0,
    current: null,
    currentAnalysis: null,
    hintOpen: false,
    open: false,
    answered: false
  };

  // Bộ từ khóa nhận diện dạng câu ngữ pháp dễ học, tần suất cao & dễ ăn điểm trong TOEIC
  const PREP_CONJ_WORDS = new Set([
    'in', 'on', 'at', 'by', 'to', 'of', 'for', 'with', 'from', 'into', 'onto',
    'within', 'during', 'through', 'across', 'among', 'between', 'beside',
    'despite', 'although', 'though', 'while', 'whereas', 'unless', 'until',
    'since', 'before', 'after', 'because', 'however', 'therefore', 'moreover',
    'instead', 'otherwise', 'nonetheless', 'nevertheless', 'besides', 'except',
    'regarding', 'concerning', 'following', 'without', 'against', 'toward'
  ]);
  const PRONOUN_WORDS = new Set([
    'i', 'me', 'my', 'mine', 'myself', 'you', 'your', 'yours', 'yourself',
    'he', 'him', 'his', 'himself', 'she', 'her', 'hers', 'herself',
    'it', 'its', 'itself', 'we', 'us', 'our', 'ours', 'ourselves',
    'they', 'them', 'their', 'theirs', 'themselves',
    'who', 'whom', 'whose', 'which', 'that', 'whoever', 'whatever',
    'this', 'these', 'those', 'each', 'every', 'both', 'neither', 'either', 'anybody', 'everyone'
  ]);

  function commonPrefixLen(a, b) {
    const n = Math.min(a.length, b.length);
    let i = 0;
    while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i += 1;
    return i;
  }

  // Phân tích chi tiết câu hỏi để vừa chấm điểm ưu tiên, vừa sinh hướng dẫn thực chiến khi người dùng bật Gợi ý
  function analyzeExamQuestion(q) {
    const opts = (q.options || []).map((o) => o.toLowerCase().trim());
    const qText = (q.question || '').toLowerCase();
    const audioLower = (q.audioText || '').toLowerCase().trim();

    if (q.part === 2) {
      let label = 'Nghe hỏi–đáp';
      const tips = [
        'Nghe thật kỹ 2–3 từ đầu câu để xác định mục đích câu hỏi.',
        'Cảnh giác bẫy lặp lại từ giống âm trong câu hỏi nhưng sai nghĩa.',
        'Trong công việc thực tế, đáp án đúng thường trả lời tự nhiên hoặc gián tiếp (ví dụ: hẹn kiểm tra lại).'
      ];
      if (/\bor\b/.test(audioLower)) {
        label = 'Câu lựa chọn';
        tips[0] = 'Câu hỏi có "or" hiếm khi trả lời Yes/No — chú ý câu chọn 1 phương án hoặc đề xuất phương án thứ 3.';
      } else if (/^who\b/.test(audioLower)) {
        label = 'Hỏi người (Who)';
        tips[0] = 'Nghe tên người, chức danh, phòng ban hoặc "nobody / chưa quyết định".';
      } else if (/^where\b/.test(audioLower)) {
        label = 'Hỏi nơi chốn (Where)';
        tips[0] = 'Bắt giới từ chỉ vị trí (in, on, at, next to) hoặc hướng dẫn đường đi.';
      } else if (/^when\b/.test(audioLower)) {
        label = 'Hỏi thời điểm (When)';
        tips[0] = 'Chú ý mốc thời gian (by Friday, next week, right after...) hoặc tín hiệu "chưa chốt lịch".';
      } else if (/^why\b/.test(audioLower)) {
        label = 'Hỏi lý do (Why)';
        tips[0] = 'Đáp án hay bắt đầu bằng Because / To + V / For + N hoặc giải thích trực tiếp nguyên nhân.';
      } else if (/^how\b/.test(audioLower)) {
        label = 'Hỏi cách / mức độ (How)';
        tips[0] = 'Nghe kèm từ sau "How" (how long, how many, how much, how often) để bắt đúng đơn vị trả lời.';
      } else if (/(?:isn't|aren't|don't|doesn't|didn't|won't|haven't|hasn't|can't|couldn't)\s+[a-z]+\??$/.test(audioLower)) {
        label = 'Câu hỏi đuôi';
        tips[0] = 'Xác nhận ý chính câu đầu trước đuôi hỏi — đừng bị đánh lừa bởi dạng phủ định.';
      } else if (!audioLower.endsWith('?')) {
        label = 'Câu trần thuật';
        tips[0] = 'Câu nhận định/phàn nàn trong văn phòng — đáp án tự nhiên là đồng cảm, đề xuất hỗ trợ hoặc phản hồi liên quan.';
      }
      return { bonus: 0, label, title: `Hướng dẫn · ${label}`, tips };
    }

    if (q.part === 5 || q.part === 6) {
      // 1. Word Family (từ loại — dạng xuất hiện nhiều nhất & dễ nắm mẹo nhất!)
      let sharedPairs = 0;
      for (let i = 0; i < opts.length; i++) {
        if (opts[i].includes(' ') || opts[i].length < 4) continue;
        for (let j = i + 1; j < opts.length; j++) {
          if (opts[j].includes(' ') || opts[j].length < 4) continue;
          if (commonPrefixLen(opts[i], opts[j]) >= 4) sharedPairs += 1;
        }
      }
      if (sharedPairs >= 3) {
        return {
          bonus: 22,
          label: 'Từ loại',
          title: 'Hướng dẫn · Từ loại (Word Family)',
          tips: [
            'Nhìn sát ngay trước và sau chỗ trống trước khi dịch cả câu để tiết kiệm thời gian.',
            'Sau a/an/the/tính từ sở hữu/giới từ thường cần Danh từ; sau be/become hoặc trước danh từ cần Tính từ.',
            'Bổ nghĩa cho động từ, tính từ hoặc cả câu thường dùng Trạng từ (-ly).',
            'Áp dụng đi làm: soát đúng đuôi từ giúp email, hợp đồng và báo cáo chuẩn xác, chuyên nghiệp hơn.'
          ]
        };
      }

      // 2. Đại từ / sở hữu
      let pronHits = 0;
      for (const o of opts) if (PRONOUN_WORDS.has(o)) pronHits += 1;
      if (pronHits >= 3) {
        return {
          bonus: 16,
          label: 'Đại từ',
          title: 'Hướng dẫn · Đại từ & sở hữu',
          tips: [
            'Xác định vai trò chỗ trống: làm chủ ngữ (I/he/they), tân ngữ (me/him/them), hay đứng trước danh từ (my/his/their).',
            'Kiểm tra danh từ đứng trước để khớp số ít/số nhiều và người/vật.',
            'Đại từ phản thân (-self/-selves) dùng khi chủ ngữ và tân ngữ là cùng một đối tượng hoặc để nhấn mạnh "tự mình làm".'
          ]
        };
      }

      // 3. Giới từ & Liên từ
      let prepHits = 0;
      for (const o of opts) {
        const first = o.split(/\s+/)[0];
        if (PREP_CONJ_WORDS.has(o) || PREP_CONJ_WORDS.has(first)) prepHits += 1;
      }
      if (prepHits >= 2) {
        return {
          bonus: 15,
          label: 'Giới/Liên từ',
          title: 'Hướng dẫn · Giới từ & Liên từ',
          tips: [
            'Kiểm tra sau chỗ trống là Cụm danh từ/V-ing (chọn Giới từ: during, despite, because of) hay Mệnh đề S + V (chọn Liên từ: while, although, because).',
            'Loại nhanh đáp án sai ngữ pháp trước rồi mới so nghĩa (nhượng bộ, nguyên nhân, thời gian, điều kiện).',
            'Áp dụng đi làm: dùng đúng despite/although và while/during giúp câu giải trình, thương lượng rõ ý hơn hẳn.'
          ]
        };
      }

      // 4. Dạng / thì động từ
      let verbHits = 0;
      for (const o of opts) {
        if (/(?:ing|ed)$/.test(o) || /^(?:to|will|have|has|had|is|are|was|were|be|being|been)\s+/.test(o)) {
          verbHits += 1;
        }
      }
      if (verbHits >= 2) {
        return {
          bonus: 12,
          label: 'Động từ',
          title: 'Hướng dẫn · Thì & Dạng động từ',
          tips: [
            'Xác định câu đã có động từ chính chia thì chưa; kiểm tra chủ ngữ số ít hay số nhiều.',
            'Xét chủ động (có tân ngữ đi sau) hay bị động (be + V3/ed, thường không có tân ngữ).',
            'Quét nhanh dấu hiệu thời gian (by, next, since, yesterday, currently) để chốt thì chính xác.'
          ]
        };
      }

      if (q.part === 6) {
        return {
          bonus: 0,
          label: 'Điền đoạn văn',
          title: 'Hướng dẫn · Part 6 (Email / Thông báo)',
          tips: [
            'Đọc liền câu trước và câu sau chỗ trống để nắm mạch thông tin và đại từ thay thế.',
            'Chú ý liên từ chuyển ý (however, therefore, in addition) và giọng văn lịch sự công sở.'
          ]
        };
      }

      return {
        bonus: 0,
        label: 'Từ vựng ngữ cảnh',
        title: 'Hướng dẫn · Từ vựng & Collocation',
        tips: [
          'Bốn đáp án khác gốc từ — đừng dịch rời từng từ, hãy đọc cụm từ đi liền với chỗ trống (tân ngữ, giới từ phía sau).',
          'Chú ý ngữ cảnh công việc (họp hành, giao hàng, tài chính, nhân sự) để chọn từ đúng sắc thái trang trọng.'
        ]
      };
    }

    // Part 7: đọc hiểu tài liệu công việc thực tế
    if (/\bnot\b|\bexcept\b/.test(qText)) {
      return {
        bonus: 0,
        label: 'Loại trừ (NOT)',
        title: 'Hướng dẫn · Câu hỏi loại trừ (NOT / EXCEPT)',
        tips: [
          'Đọc 4 lựa chọn trước, đánh dấu từ khóa từng câu rồi quét đối chiếu trong văn bản.',
          'Gạch bỏ 3 ý đúng có thật trong bài — ý còn lại không có hoặc mâu thuẫn chính là đáp án.'
        ]
      };
    }
    if (/\b(?:infer|suggest|imply|indicate|likely|most likely)\b/.test(qText)) {
      return {
        bonus: 0,
        label: 'Suy luận',
        title: 'Hướng dẫn · Đọc hiểu suy luận',
        tips: [
          'Đáp án đúng là cách diễn đạt lại (paraphrase) dữ kiện có thật trong bài, không suy diễn ngoài văn bản.',
          'Tìm tên riêng, vai trò người gửi/người nhận hoặc câu kết để chốt ngữ cảnh công việc.'
        ]
      };
    }
    if (/\b(?:purpose|why\s+(?:did|was|is)|main\s+idea|about)\b/.test(qText)) {
      return {
        bonus: 0,
        label: 'Ý chính / Mục đích',
        title: 'Hướng dẫn · Tìm mục đích văn bản',
        tips: [
          'Quét nhanh dòng tiêu đề (Subject), người gửi/nhận và 2 câu đầu tiên — 80% mục đích email nằm ở đây.',
          'Cẩn thận các lựa chọn quá hẹp chỉ nhắc tới 1 chi tiết phụ ở giữa đoạn.'
        ]
      };
    }
    if (/\bclosest in meaning\b|\bword\b/.test(qText)) {
      return {
        bonus: 0,
        label: 'Từ đồng nghĩa',
        title: 'Hướng dẫn · Từ đồng nghĩa theo ngữ cảnh',
        tips: [
          'Thay thử từng phương án trực tiếp vào câu gốc và kiểm tra độ tự nhiên về nghĩa lẫn ngữ pháp.',
          'Đừng chọn nghĩa quen thuộc nhất nếu không khớp ngữ cảnh công sở của đoạn văn.'
        ]
      };
    }
    return {
      bonus: 0,
      label: 'Đọc quét chi tiết',
      title: 'Hướng dẫn · Đọc hiểu tài liệu thực tế',
      tips: [
        'Đọc câu hỏi trước để khoanh vùng từ khóa (ngày tháng, giá tiền, địa điểm, tên người), sau đó mới quét bài.',
        'Với văn bản kép/ba (email + hóa đơn/lịch trình), chú ý thông tin cập nhật mới nhất nằm ở đoạn sau.'
      ]
    };
  }

  function detectEasyHighYieldSkill(q) {
    return analyzeExamQuestion(q);
  }

  // Điểm tối ưu: vừa dễ học + dễ lấy điểm + xuất hiện nhiều + cá nhân hóa theo kết quả đã làm
  function computeOptimalExamScore(q) {
    // 1. Tỷ trọng & tần suất xuất hiện thực tế trong đề TOEIC
    let score = q.part === 5 ? 30 : (q.part === 2 ? 26 : (q.part === 6 ? 18 : 10));

    // 2. Độ dễ đọc & tốc độ học (ưu tiên câu ngắn, đoạn đơn ngắn trước đoạn kép/ba dài)
    const pLen = q.passage ? q.passage.length : 0;
    const qLen = q.question ? q.question.length : 0;
    if (pLen === 0 && qLen <= 115) score += 16;
    else if (pLen === 0) score += 10;
    else if (pLen <= 600) score += 10;
    else if (pLen <= 1050) score += 4;
    else score -= 6;

    // 3. Dạng câu dễ lấy điểm & lặp lại nhiều (từ loại, đại từ, giới/liên từ, động từ)
    if (q.part === 5 || q.part === 6) {
      score += detectEasyHighYieldSkill(q).bonus;
    }

    // 4. Cá nhân hóa theo tiến độ học của người dùng (turn-based)
    const mark = examState.answeredIds[q.id];
    if (mark === 0) score += 32;            // Từng làm sai -> ưu tiên ôn lấy chắc điểm
    else if (mark === undefined) score += 24; // Chưa làm -> quét kiến thức mới ROI cao
    else score -= 28;                       // Đã làm đúng -> lùi xuống để học câu khác

    // Tránh lặp ngay câu vừa làm
    if (examState.lastQId && q.id === examState.lastQId) score -= 50;

    // Nhiễu nhẹ để mỗi phiên đa dạng, không đóng khung 1 thứ tự cứng
    return score + Math.random() * 6;
  }

  function buildOptimalQueue(pool) {
    const scored = pool.map((q) => ({ q, score: computeOptimalExamScore(q) }));
    scored.sort((a, b) => b.score - a.score);
    return scored.map((x) => x.q);
  }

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
    examState.answeredIds = {};
    examState.lastQId = null;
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

  function persistExamProgress() {
    if (!DB) return;
    DB.setMeta(EXAM_META_KEY, {
      done: examState.done,
      correct: examState.correct,
      wrong: examState.wrong,
      lastQId: examState.lastQId,
      answeredIds: examState.answeredIds
    });
  }

  function renderExamHome() {
    if (!el.examDoneCount) return;
    const total = examState.questions.length;
    const acc = examState.done > 0 ? `${Math.round((examState.correct / examState.done) * 100)}%` : '—';
    el.examDoneCount.textContent = String(examState.done);
    el.examAccText.textContent = acc;
    el.examBankCount.textContent = String(total);
    if (el.examSourceNote) el.examSourceNote.textContent = examState.bankLabel;
    if (el.btnStartExam) el.btnStartExam.disabled = total === 0;
  }

  async function openExam() {
    if (examOpening) return;
    examOpening = true;
    try {
      // Chờ nạp IndexedDB chính xong để tránh recordDailyActivity() ghi đè mất chuỗi ngày cũ
      if (runtime && !runtime.dbReady && runtime.readyPromise) {
        await runtime.readyPromise;
      }
      if (!examReady && examReadyPromise) {
        await examReadyPromise;
      }
      if (!examState.questions.length) {
        showToast('Chưa có câu hỏi luyện thi.');
        return;
      }
      examState.queue = buildOptimalQueue(examState.questions);
      examState.cursor = 0;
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

  function syncExamGuideUI() {
    const q = examState.current;
    if (!q) return;
    const partLabel = PART_LABELS[q.part] || `Part ${q.part}`;
    const info = examState.currentAnalysis || analyzeExamQuestion(q);
    const show = Boolean(examState.hintOpen);

    // Chế độ thực tế (gợi ý TẮT): chỉ hiện "Part X", không lộ dạng câu hay mẹo làm bài!
    if (el.examPartPill) {
      el.examPartPill.textContent = show && info.label ? `${partLabel} · ${info.label}` : partLabel;
    }
    if (el.btnExamHint) {
      el.btnExamHint.classList.toggle('is-active', show);
      el.btnExamHint.setAttribute('aria-expanded', show ? 'true' : 'false');
    }
    if (el.examGuideBox) {
      el.examGuideBox.hidden = !show;
      if (show) {
        if (el.examGuideTitle) el.examGuideTitle.textContent = info.title || 'Hướng dẫn thực chiến';
        if (el.examGuideList) {
          el.examGuideList.innerHTML = (info.tips || [])
            .map((t) => `<li>${escapeHtml(t)}</li>`)
            .join('');
        }
      }
    }
  }

  function loadExamQuestion() {
    if (!examState.queue.length) return;
    const q = examState.queue[examState.cursor % examState.queue.length];
    examState.current = q;
    examState.currentAnalysis = analyzeExamQuestion(q);
    examState.hintOpen = Boolean(App.state.settings.showGuides);
    examState.answered = false;
    clearExamTimers();
    if (AudioEngine) AudioEngine.stop();

    el.examFeedbackSheet.classList.remove('open', 'is-correct', 'is-wrong');
    el.examBody.style.paddingBottom = '24px';
    el.examBody.scrollTop = 0;

    const partLabel = PART_LABELS[q.part] || `Part ${q.part}`;
    el.examCounter.textContent = `${(examState.cursor % examState.queue.length) + 1} / ${examState.queue.length}`;
    syncExamGuideUI();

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
    examState.lastQId = q.id;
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
    const info = examState.currentAnalysis || analyzeExamQuestion(q);
    if (q.explanation) {
      el.examExplanation.textContent = q.explanation;
    } else if (info && info.tips && info.tips.length) {
      el.examExplanation.textContent = `${info.label}: ${info.tips[0]}`;
    } else {
      el.examExplanation.textContent = 'Theo bảng đáp án chuẩn ETS.';
    }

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
      examState.queue = buildOptimalQueue(examState.questions);
      showToast('Đã tối ưu lại vòng luyện mới!');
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
        examState.lastQId = typeof savedProgress.lastQId === 'string' ? savedProgress.lastQId : null;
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
    if (el.btnExamHint) {
      el.btnExamHint.addEventListener('click', () => {
        if (!examState.current) return;
        examState.hintOpen = !examState.hintOpen;
        syncExamGuideUI();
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
