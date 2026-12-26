/* ═══════════════════════════════════════════════════════════════════════════
   TOEIC 1000 — Upgraded Native-Like Audio & Sound Engine
   - Tự động chấm điểm và chọn giọng bản xứ chân thật nhất (Azure Neural HD,
     Apple Enhanced/Siri, Google US/UK English).
   - Hỗ trợ chọn giọng Anh-Mỹ / Anh-Anh / tự động & nghe thử ngay trong Cài đặt.
   - Chống lỗi ngắt tiếng trên Chrome/Edge và hỗ trợ iOS Safari mượt mà.
   - Âm thanh phản hồi (SFX) tổng hợp mềm mại chuẩn iOS.
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const NOVELTY_RE = /Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Deranged|Fred|Good News|Hysterical|Jester|Junior|Kathy|Organ|Pipe|Ralph|Superstar|Trinoids|Whisper|Wobble|Zarvox|espeak|eSpeak|compact/i;
  const NEURAL_RE = /Online \(Natural\)|Natural|Neural|Premium|Enhanced|Siri/i;
  const TOP_NAMES_RE = /\b(Ava|Andrew|Aria|Jenny|Guy|Brian|Emma|Sonia|Ryan|Libby|Natasha|William|Samantha|Allison|Zoe|Evan|Nathan|Nicky|Aaron|Serena|Daniel|Arthur|Martha)\b/i;

  let allEnglishVoices = [];
  let stateCallback = null;
  let audioCtx = null;
  let keepAliveTimer = null;
  let activeTag = null;
  let speakSeq = 0;

  function scoreVoice(v, accentPref = 'auto') {
    const name = v.name || '';
    const lang = v.lang || '';
    if (!/^en([-_]|$)/i.test(lang)) return -999;
    if (NOVELTY_RE.test(name)) return -100;

    let score = 0;
    const isNeural = NEURAL_RE.test(name);
    const isOnlineNatural = /Online \(Natural\)/i.test(name);
    const isAppleEnhanced = /(Enhanced|Premium|Siri)/i.test(name);
    const isGoogle = /Google\s+(US|UK)\s+English/i.test(name);
    const isUS = /^en[-_]US/i.test(lang);
    const isGB = /^en[-_]GB/i.test(lang);
    const isAU = /^en[-_]AU/i.test(lang);

    if (isOnlineNatural) score += 120;
    else if (isAppleEnhanced) score += 110;
    else if (isNeural) score += 95;
    else if (isGoogle) score += 82;
    else if (/Microsoft/i.test(name)) score += 52;
    else score += 40;

    if (TOP_NAMES_RE.test(name)) score += 18;
    if (/Female/i.test(name) && isGoogle) score += 4;
    if (v.localService === false && isNeural) score += 12;

    if (accentPref === 'en-US') {
      if (isUS) score += 45;
      else if (isGB) score += 10;
    } else if (accentPref === 'en-GB') {
      if (isGB) score += 45;
      else if (isAU) score += 18;
    } else {
      // Auto prefers US / UK cleanly
      if (isUS) score += 16;
      else if (isGB) score += 14;
      else if (isAU) score += 8;
    }

    return score;
  }

  function qualityTier(v) {
    if (!v) return { label: 'Chuẩn', rank: 1 };
    const n = v.name || '';
    if (/Online \(Natural\)|Enhanced|Premium|Siri|Neural/i.test(n)) {
      return { label: 'Neural HD', rank: 3 };
    }
    if (/Google\s+(US|UK)\s+English/i.test(n) || (NEURAL_RE.test(n))) {
      return { label: 'Tự nhiên', rank: 2 };
    }
    return { label: 'Chuẩn', rank: 1 };
  }

  function refreshVoices() {
    if (!('speechSynthesis' in window)) {
      allEnglishVoices = [];
      return allEnglishVoices;
    }
    const raw = window.speechSynthesis.getVoices() || [];
    allEnglishVoices = raw
      .filter((v) => /^en([-_]|$)/i.test(v.lang || '') && !NOVELTY_RE.test(v.name || ''))
      .map((v) => ({
        voice: v,
        uri: v.voiceURI,
        name: v.name,
        cleanName: v.name
          .replace(/Microsoft\s+/i, '')
          .replace(/\s+Online\s+\(Natural\)\s*-\s*English.*$/i, '')
          .replace(/\s*\(English.*\)$/i, '')
          .trim(),
        lang: v.lang,
        tier: qualityTier(v),
        score: scoreVoice(v, 'auto')
      }))
      .sort((a, b) => b.score - a.score || a.cleanName.localeCompare(b.cleanName));
    return allEnglishVoices;
  }

  function getVoices() {
    if (!allEnglishVoices.length) refreshVoices();
    return allEnglishVoices;
  }

  function pickBestVoice(settings = {}) {
    const voices = getVoices();
    if (!voices.length) return null;

    if (settings.voiceURI && settings.voiceURI !== 'auto') {
      const exact = voices.find((item) => item.uri === settings.voiceURI);
      if (exact) return exact;
    }

    const accent = settings.voiceAccent || 'auto';
    const ranked = [...voices]
      .map((item) => ({ item, s: scoreVoice(item.voice, accent) }))
      .sort((a, b) => b.s - a.s);

    return ranked[0] ? ranked[0].item : voices[0];
  }

  function cleanTextForSpeech(text) {
    return String(text || '')
      .replace(/\{\{(.+?)\}\}/g, '$1')
      .replace(/\s*\(PO\)|\s*\(NDA\)|\s*\(SLA\)|\s*\(FAQ\)|\s*\(ROI\)|\s*\(UI\)|\s*\(QA\)|\s*\(QC\)|\s*\(PR\)|\s*\(HR\)|\s*\(IT\)|\s*\(CV\)|\s*\(B\/L\)|\s*\(CTA\)|\s*\(CTR\)|\s*\(AGM\)|\s*\(MOU\)|\s*\(POD\)/gi, '')
      .replace(/’/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stopKeepAlive() {
    if (keepAliveTimer) {
      clearTimeout(keepAliveTimer);
      keepAliveTimer = null;
    }
  }

  function setSpeaking(isSpeaking, tag = null) {
    activeTag = isSpeaking ? tag : null;
    if (typeof stateCallback === 'function') {
      stateCallback(isSpeaking, activeTag);
    }
  }

  function stop() {
    speakSeq += 1;
    stopKeepAlive();
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    setSpeaking(false, null);
  }

  function speak(text, options = {}) {
    if (!('speechSynthesis' in window)) return false;
    const cleaned = cleanTextForSpeech(text);
    if (!cleaned) return false;

    const seq = ++speakSeq;
    stopKeepAlive();

    try {
      window.speechSynthesis.cancel();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    } catch (_) {}

    const chosen = pickBestVoice(options.settings || {});
    const isSentence = cleaned.split(/\s+/).length >= 5 || /[.?!]/.test(cleaned);
    const slow = !!options.slow;
    const baseRate = slow ? 0.76 : (isSentence ? 0.94 : 0.91);

    const utter = new SpeechSynthesisUtterance(cleaned);
    if (chosen && chosen.voice) {
      utter.voice = chosen.voice;
      utter.lang = chosen.lang || 'en-US';
    } else {
      utter.lang = options.settings?.voiceAccent === 'en-GB' ? 'en-GB' : 'en-US';
    }
    utter.rate = baseRate;
    utter.pitch = 1.0;
    utter.volume = 1.0;

    utter.onstart = () => {
      if (seq !== speakSeq) return;
      setSpeaking(true, options.tag || 'prompt');
      // Chromium keep-alive to prevent premature cutoff on longer sentences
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

    utter.onerror = () => {
      if (seq !== speakSeq) return;
      stopKeepAlive();
      setSpeaking(false, null);
    };

    // Tiny delay after cancel() stabilizes Safari/Chrome playback
    setTimeout(() => {
      if (seq !== speakSeq) return;
      try {
        window.speechSynthesis.speak(utter);
      } catch (_) {
        setSpeaking(false, null);
      }
    }, 35);

    return true;
  }

  function speakPair(phrase, example, settings, tag = 'feedback') {
    if (!phrase) return;
    speak(phrase, {
      settings,
      slow: !!settings?.slowSpeak,
      tag,
      onEnd: () => {
        if (example && settings?.autoSpeakExample) {
          setTimeout(() => {
            speak(example, { settings, slow: !!settings?.slowSpeak, tag: `${tag}-ex` });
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
        // Warm soft harmonic chime (C5 -> E5 -> G5 soft overtone)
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
    if (!('speechSynthesis' in window)) {
      if (cb) cb([]);
      return;
    }
    const load = () => {
      const v = refreshVoices();
      if (cb) cb(v);
    };
    load();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = load;
    }
  }

  window.ToeicAudio = {
    unlock: ensureCtx,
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
