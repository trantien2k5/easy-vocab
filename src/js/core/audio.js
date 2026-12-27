/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1400 — Upgraded Native-Like Audio & Sound Engine
   - Tự động chấm điểm & ưu tiên giọng bản xứ chân thật nhất trên mọi thiết bị:
     Microsoft Multilingual / Online (Natural), Apple Enhanced / Premium / Siri,
     Google US/UK Network / WaveNet / Studio.
   - Tự động làm mới khi trình duyệt tải giọng bất đồng bộ (Chrome/Safari iOS).
   - Tự điều chỉnh tốc độ nói (prosody) phù hợp từng thế hệ giọng (Neural vs Chuẩn).
   - Tự động fallback sang giọng Offline tốt nhất nếu mất mạng hoặc giọng cloud lỗi.
   - Âm thanh phản hồi (SFX) tổng hợp mềm mại chuẩn iOS.
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const NOVELTY_RE = /Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Deranged|Fred|Good News|Hysterical|Jester|Junior|Kathy|Organ|Pipe|Ralph|Superstar|Trinoids|Whisper|Wobble|Zarvox|espeak|eSpeak|compact|Eloquence|Reed|Rocko|Sandy|Shelley|Eddy|Flo|Grandma|Grandpa/i;
  const MULTILINGUAL_RE = /Multilingual/i;
  const ONLINE_NATURAL_RE = /Online\s*\(Natural\)/i;
  const APPLE_BEST_RE = /\b(Enhanced|Premium|Siri|Personal Voice)\b/i;
  const CLOUD_HQ_RE = /\b(Neural|WaveNet|Wavenet|Studio|Journey|Chirp|HD|Network)\b|-network$/i;
  const GOOGLE_HQ_RE = /Google\s+(US|UK|AU)\s+English|Google\s+English|en-(?:us|gb)-x-[a-z0-9]+-network/i;
  const TOP_NATIVE_NAMES_RE = /\b(Ava|Andrew|Brian|Emma|Aria|Jenny|Guy|Christopher|Eric|Steffan|Michelle|Roger|Ana|Sonia|Ryan|Libby|Maisie|Thomas|Oliver|Olivia|Freya|Hollie|Mia|Clara|Liam|Connor|Emily|Natasha|William|Samantha|Allison|Zoe|Evan|Nathan|Nicky|Aaron|Serena|Daniel|Arthur|Martha|Matilda|Stephanie|Kate|Moira|Karen|Tessa|Rishi|Fiona)(?:Multilingual|\b)/i;

  const NATIVE_AUDIO_MAX_ID = 3000;
  const NATIVE_EXAMPLE_MAX_ID = 3000;
  const NATIVE_EXAM_CLIPS = new Set(['p2-1', 'p2-2', 'p2-3']);
  let allEnglishVoices = [];
  let lastRawVoiceCount = -1;
  let stateCallback = null;
  let audioCtx = null;
  let keepAliveTimer = null;
  let activeTag = null;
  let speakSeq = 0;
  let pairTimer = null;
  let speakStartTimer = null;
  let sharedClip = null;
  let activeClip = null;
  let clipUnlocked = false;

  function ensureSharedClip() {
    if (!sharedClip && typeof Audio === 'function') {
      sharedClip = new Audio();
      sharedClip.preload = 'auto';
      sharedClip.preservesPitch = true;
      sharedClip.mozPreservesPitch = true;
      sharedClip.webkitPreservesPitch = true;
    }
    return sharedClip;
  }

  function unlockAll() {
    ensureCtx();
    // Khởi tạo sẵn 1 HTMLAudioElement dùng lại trọn đời để iOS Safari PWA không chặn autoSpeak
    const clip = ensureSharedClip();
    if (clip && !clipUnlocked) {
      try {
        clip.muted = true;
        const p = clip.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            clipUnlocked = true;
            if (activeClip !== clip) {
              clip.pause();
              clip.muted = false;
            }
          }).catch(() => {
            clip.muted = false;
          });
        } else {
          clipUnlocked = true;
          clip.muted = false;
        }
      } catch (_) {
        clip.muted = false;
      }
    }
  }

  function hasNativeClip(phraseId, kind = 'phrase') {
    if (kind === 'exam') return typeof phraseId === 'string' && NATIVE_EXAM_CLIPS.has(phraseId);
    const maxId = kind === 'example' ? NATIVE_EXAMPLE_MAX_ID : NATIVE_AUDIO_MAX_ID;
    return Number.isInteger(phraseId) && phraseId >= 1 && phraseId <= maxId;
  }

  function isOffline() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  function scoreVoice(v, accentPref = 'auto', options = {}) {
    const name = v.name || '';
    const uri = v.voiceURI || '';
    const combined = `${name} ${uri}`;
    const lang = v.lang || '';
    if (!/^en([-_]|$)/i.test(lang)) return -999;
    if (NOVELTY_RE.test(name)) return -100;

    // Nếu mất mạng hoặc đang fallback offline, ưu tiên tuyệt đối giọng local
    const preferLocalOnly = !!options.preferLocal || isOffline();
    if (preferLocalOnly && v.localService === false) return -50;

    let score = 0;
    const isMultilingual = MULTILINGUAL_RE.test(combined);
    const isOnlineNatural = ONLINE_NATURAL_RE.test(combined);
    const isAppleBest = APPLE_BEST_RE.test(combined);
    const isCloudHq = CLOUD_HQ_RE.test(combined);
    const isGoogle = GOOGLE_HQ_RE.test(combined);
    const isUS = /^en[-_]US/i.test(lang);
    const isGB = /^en[-_]GB/i.test(lang);
    const isAU = /^en[-_]AU/i.test(lang);
    const isCA = /^en[-_]CA/i.test(lang);

    // Xếp hạng độ chân thật của công nghệ tổng hợp giọng
    if (isMultilingual && (isOnlineNatural || isCloudHq)) score += 165;
    else if (isOnlineNatural) score += 145;
    else if (isAppleBest) score += 135;
    else if (isCloudHq) score += 118;
    else if (isGoogle) score += 98;
    else if (/Microsoft/i.test(name)) score += 62;
    else if (/Samsung|Apple/i.test(name)) score += 58;
    else score += 45;

    // Ưu tiên tên giọng đọc tự nhiên đã kiểm chứng
    if (TOP_NATIVE_NAMES_RE.test(name)) score += 22;
    if (/Female/i.test(name) && isGoogle) score += 5;
    if (!preferLocalOnly && v.localService === false && (isOnlineNatural || isCloudHq || isGoogle)) score += 12;
    if (preferLocalOnly && v.localService === true) score += 30;
    if (v.default) score += 3;

    // Ưu tiên ngữ điệu theo cài đặt
    if (accentPref === 'en-US') {
      if (isUS) score += 55;
      else if (isCA) score += 22;
      else if (isGB) score += 12;
    } else if (accentPref === 'en-GB') {
      if (isGB) score += 55;
      else if (isAU) score += 24;
      else if (isUS) score += 10;
    } else {
      if (isUS) score += 18;
      else if (isGB) score += 16;
      else if (isAU || isCA) score += 10;
    }

    return score;
  }

  function qualityTier(v) {
    if (!v) return { label: 'Chuẩn', rank: 1 };
    const combined = `${v.name || ''} ${v.voiceURI || ''}`;
    if (MULTILINGUAL_RE.test(combined) || ONLINE_NATURAL_RE.test(combined) || APPLE_BEST_RE.test(combined) || CLOUD_HQ_RE.test(combined)) {
      return { label: 'Neural HD', rank: 3 };
    }
    if (GOOGLE_HQ_RE.test(combined)) {
      return { label: 'Tự nhiên', rank: 2 };
    }
    if (v.localService === true) {
      return { label: 'Offline', rank: 1 };
    }
    return { label: 'Chuẩn', rank: 1 };
  }

  function formatCleanName(rawName) {
    return String(rawName || '')
      .replace(/Microsoft\s+/i, '')
      .replace(/\s+Online\s*\(Natural\)\s*-\s*English.*$/i, '')
      .replace(/\s+Multilingual/i, '')
      .replace(/\s*\(English[^)]*\)/i, '')
      .replace(/\s*-\s*English.*$/i, '')
      .trim() || String(rawName || 'English');
  }

  function refreshVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      allEnglishVoices = [];
      return allEnglishVoices;
    }
    const raw = window.speechSynthesis.getVoices() || [];
    lastRawVoiceCount = raw.length;
    allEnglishVoices = raw
      .filter((v) => /^en([-_]|$)/i.test(v.lang || '') && !NOVELTY_RE.test(v.name || ''))
      .map((v) => ({
        voice: v,
        uri: v.voiceURI,
        name: v.name,
        cleanName: formatCleanName(v.name),
        lang: v.lang,
        localService: !!v.localService,
        tier: qualityTier(v),
        score: scoreVoice(v, 'auto')
      }))
      .sort((a, b) => b.score - a.score || a.cleanName.localeCompare(b.cleanName));
    return allEnglishVoices;
  }

  function getVoices() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const rawLen = (window.speechSynthesis.getVoices() || []).length;
      if (!allEnglishVoices.length || rawLen !== lastRawVoiceCount) refreshVoices();
    } else if (!allEnglishVoices.length) {
      refreshVoices();
    }
    return allEnglishVoices;
  }

  function pickBestVoice(settings = {}, options = {}) {
    const voices = getVoices();
    if (!voices.length) return null;

    if (!options.preferLocal && settings.voiceURI && settings.voiceURI !== 'auto') {
      const exact = voices.find((item) => item.uri === settings.voiceURI);
      if (exact && !(isOffline() && !exact.localService)) return exact;
    }

    const accent = settings.voiceAccent || 'auto';
    const ranked = voices
      .map((item) => ({ item, s: scoreVoice(item.voice, accent, options) }))
      .sort((a, b) => b.s - a.s);

    return ranked[0] && ranked[0].s > -100 ? ranked[0].item : voices[0];
  }

  function cleanTextForSpeech(text) {
    return String(text || '')
      .replace(/\{\{(.+?)\}\}/g, '$1')
      .replace(/\s*\((?:PO|NDA|SLA|FAQ|ROI|UI|QA|QC|PR|HR|IT|CV|B\/L|CTA|CTR|AGM|MOU|POD)\)/gi, '')
      .replace(/\be\.g\./gi, 'for example')
      .replace(/\bi\.e\./gi, 'that is')
      .replace(/\betc\./gi, 'etcetera')
      .replace(/\bw\//gi, 'with ')
      .replace(/and\/or/gi, 'and or')
      .replace(/’/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Tinh chỉnh nhịp đọc (prosody) tự nhiên theo từng thế hệ giọng
  function computeNaturalRate(chosen, cleaned, slow) {
    const wordCount = cleaned.split(/\s+/).length;
    const isSentence = wordCount >= 5 || /[.?!]/.test(cleaned);
    if (slow) return 0.76;
    const rank = chosen && chosen.tier ? chosen.tier.rank : 1;
    if (rank >= 3) return isSentence ? 0.98 : 0.95; // Neural HD nghe tự nhiên nhất gần 1.0
    if (rank === 2) return isSentence ? 0.95 : 0.92; // Google English rõ & mượt
    return isSentence ? 0.92 : 0.89;                 // Local chuẩn chậm nhẹ cho dễ nghe
  }

  function stopKeepAlive() {
    if (keepAliveTimer) {
      clearTimeout(keepAliveTimer);
      keepAliveTimer = null;
    }
    if (pairTimer) {
      clearTimeout(pairTimer);
      pairTimer = null;
    }
    if (speakStartTimer) {
      clearTimeout(speakStartTimer);
      speakStartTimer = null;
    }
  }

  function setSpeaking(isSpeaking, tag = null) {
    activeTag = isSpeaking ? tag : null;
    if (typeof stateCallback === 'function') {
      stateCallback(isSpeaking, activeTag);
    }
  }

  function stopActiveClip() {
    if (activeClip) {
      try {
        activeClip.onplay = null;
        activeClip.onended = null;
        activeClip.onerror = null;
        activeClip.pause();
        if (activeClip.currentTime > 0) activeClip.currentTime = 0;
      } catch (_) {}
      activeClip = null;
    }
  }

  function stop() {
    speakSeq += 1;
    stopKeepAlive();
    stopActiveClip();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    setSpeaking(false, null);
  }

  function playNativeClip(phraseId, cleaned, options, seq) {
    const audio = ensureSharedClip();
    if (!audio) return false;
    try {
      const folder = options.kind === 'example' ? 'e' : (options.kind === 'exam' ? 'exam' : 'p');
      const targetSrc = `./assets/audio/${folder}/${phraseId}.mp3`;
      const targetRate = options.slow ? 0.78 : 1.0;
      audio.muted = false;
      audio.preservesPitch = true;
      audio.mozPreservesPitch = true;
      audio.webkitPreservesPitch = true;
      if (audio.getAttribute('src') !== targetSrc) {
        audio.setAttribute('src', targetSrc);
      } else {
        audio.currentTime = 0;
      }
      // HTMLMediaElement resets playbackRate to defaultPlaybackRate when src changes
      audio.defaultPlaybackRate = targetRate;
      audio.playbackRate = targetRate;
      activeClip = audio;

      audio.onplay = () => {
        if (seq !== speakSeq) return;
        audio.playbackRate = targetRate;
        setSpeaking(true, options.tag || 'prompt');
      };
      audio.onended = () => {
        if (seq !== speakSeq) return;
        activeClip = null;
        setSpeaking(false, null);
        if (typeof options.onEnd === 'function') options.onEnd();
      };
      audio.onerror = () => {
        if (seq !== speakSeq) return;
        activeClip = null;
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          speakInternal(cleaned, options, seq, false);
        } else {
          setSpeaking(false, null);
        }
      };

      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (seq !== speakSeq) return;
          activeClip = null;
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            speakInternal(cleaned, options, seq, false);
          } else {
            setSpeaking(false, null);
          }
        });
      }
      return true;
    } catch (_) {
      activeClip = null;
      return false;
    }
  }

  function speakInternal(cleaned, options, seq, triedLocalFallback) {
    const chosen = pickBestVoice(options.settings || {}, { preferLocal: triedLocalFallback });
    const utter = new SpeechSynthesisUtterance(cleaned);
    if (chosen && chosen.voice) {
      utter.voice = chosen.voice;
      utter.lang = chosen.lang || 'en-US';
    } else {
      utter.lang = options.settings?.voiceAccent === 'en-GB' ? 'en-GB' : 'en-US';
    }
    utter.rate = computeNaturalRate(chosen, cleaned, !!options.slow);
    utter.pitch = 1.0;
    utter.volume = 1.0;

    utter.onstart = () => {
      if (seq !== speakSeq) return;
      setSpeaking(true, options.tag || 'prompt');
      // Chromium keep-alive tránh tự ngắt giữa câu dài
      const pump = () => {
        if (seq !== speakSeq) return;
        try {
          if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
          }
        } catch (_) {}
        keepAliveTimer = setTimeout(pump, 9000);
      };
      keepAliveTimer = setTimeout(pump, 9000);
    };

    utter.onend = () => {
      if (seq !== speakSeq) return;
      stopKeepAlive();
      setSpeaking(false, null);
      if (typeof options.onEnd === 'function') options.onEnd();
    };

    utter.onerror = (evt) => {
      if (seq !== speakSeq) return;
      stopKeepAlive();
      // Nếu giọng cloud lỗi (mất mạng/chập chờn), tự chuyển ngay sang giọng offline tốt nhất
      const reason = evt && evt.error;
      if (!triedLocalFallback && reason !== 'canceled' && reason !== 'interrupted') {
        const localFallback = pickBestVoice(options.settings || {}, { preferLocal: true });
        if (localFallback && (!chosen || localFallback.uri !== chosen.uri)) {
          try { window.speechSynthesis.cancel(); } catch (_) {}
          setTimeout(() => {
            if (seq === speakSeq) speakInternal(cleaned, options, seq, true);
          }, 40);
          return;
        }
      }
      setSpeaking(false, null);
    };

    speakStartTimer = setTimeout(() => {
      speakStartTimer = null;
      if (seq !== speakSeq) return;
      try {
        window.speechSynthesis.speak(utter);
      } catch (_) {
        setSpeaking(false, null);
      }
    }, 30);
  }

  function speak(text, options = {}) {
    const cleaned = cleanTextForSpeech(text);
    if (!cleaned) return false;

    const seq = ++speakSeq;
    stopKeepAlive();
    stopActiveClip();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      } catch (_) {}
    }

    // Ưu tiên phát file audio Neural bản xứ (offline 100%, chuẩn trên mọi thiết bị)
    const clipKind = options.kind === 'example' ? 'example' : (options.kind === 'exam' ? 'exam' : 'phrase');
    if (hasNativeClip(options.phraseId, clipKind) && playNativeClip(options.phraseId, cleaned, options, seq)) {
      return true;
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    speakInternal(cleaned, options, seq, false);
    return true;
  }

  function speakPair(phrase, example, settings, tag = 'feedback', phraseId = null) {
    if (!phrase) return;
    const pairSeq = speakSeq + 1;
    speak(phrase, {
      phraseId,
      kind: 'phrase',
      settings,
      slow: !!settings?.slowSpeak,
      tag,
      onEnd: () => {
        if (pairSeq !== speakSeq) return;
        if (example && settings?.autoSpeakExample) {
          pairTimer = setTimeout(() => {
            pairTimer = null;
            if (pairSeq !== speakSeq) return;
            speak(example, { phraseId, kind: 'example', settings, slow: !!settings?.slowSpeak, tag: `${tag}-ex` });
          }, 260);
        }
      }
    });
  }

  // ── Subtle Apple-Style Harmonic Web Audio SFX ─────────────────────────────
  function ensureCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playNote(ctx, freq, start, duration, peak, type = 'sine') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  function playSfx(kind, enabled = true) {
    if (!enabled) return;
    try {
      const ctx = ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;

      if (kind === 'tap') {
        playNote(ctx, 740, now, 0.045, 0.025, 'sine');
      } else if (kind === 'correct') {
        playNote(ctx, 523.25, now, 0.22, 0.075, 'sine');
        playNote(ctx, 659.25, now + 0.055, 0.28, 0.075, 'sine');
        playNote(ctx, 1046.5, now + 0.055, 0.18, 0.02, 'triangle');
      } else if (kind === 'wrong') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(215, now);
        osc.frequency.exponentialRampToValueAtTime(158, now + 0.17);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.07, now + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.26);
      } else if (kind === 'milestone') {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          playNote(ctx, f, now + i * 0.07, 0.34, 0.068, 'sine');
        });
      }
    } catch (_) {}
  }

  function onVoicesReady(cb) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      if (cb) cb([]);
      return;
    }
    const load = () => {
      const v = refreshVoices();
      if (cb) cb(v);
    };
    load();
    // Chrome/Safari/PWA thường nạp giọng Neural/Google bất đồng bộ sau 150–1500ms
    setTimeout(load, 180);
    setTimeout(load, 650);
    setTimeout(load, 1500);
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = load;
    }
  }

  window.ToeicAudio = {
    unlock: unlockAll,
    hasNativeClip,
    getVoices,
    refreshVoices,
    pickBestVoice,
    onVoicesReady,
    onStateChange: (fn) => { stateCallback = fn; },
    speak,
    speakPair,
    stop,
    playSfx
  };
})();
