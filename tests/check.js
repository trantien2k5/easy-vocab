#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   English 3000 — All-in-One Fast Health & Regression Check (< 1s)
   Usage: node tests/check.js
   Zero dependencies. Exit code 0 = PASS, 1 = FAIL.
   ═══════════════════════════════════════════════════════════════════════════ */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { performance } = require('perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const t0 = performance.now();

let passed = 0;
const failures = [];
const warnings = [];

function check(group, label, cond, detail = '') {
  if (cond) {
    passed += 1;
  } else {
    failures.push(`[${group}] ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const _fileCache = new Map();
function readRel(rel) {
  if (!_fileCache.has(rel)) _fileCache.set(rel, fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  return _fileCache.get(rel);
}

function existsRel(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

function stripJsComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function runSection(name, fn) {
  try {
    fn();
  } catch (err) {
    failures.push(`[${name}] UNCAUGHT EXCEPTION — ${err && err.stack ? err.stack.split('\n')[0] : err}`);
  }
}

// ── 1. Files, HTML, Manifest & Service Worker ──────────────────────────────
const cssFiles = fs.readdirSync(path.join(ROOT, 'src/css')).filter((f) => f.endsWith('.css')).sort();
const jsFiles = fs.readdirSync(path.join(ROOT, 'src/js')).filter((f) => f.endsWith('.js')).sort();
const dataFiles = fs.readdirSync(path.join(ROOT, 'data')).filter((f) => f.endsWith('.js')).sort();
const iconFiles = fs.readdirSync(path.join(ROOT, 'assets/icons')).filter((f) => /\.(png|svg)$/i.test(f)).sort();
const html = readRel('index.html');
const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const scriptSrcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);

runSection('Static', () => {
  // Syntax checks
  for (const f of jsFiles) new vm.Script(readRel(`src/js/${f}`), { filename: `src/js/${f}` });
  for (const f of dataFiles) new vm.Script(readRel(`data/${f}`), { filename: `data/${f}` });
  new vm.Script(readRel('sw.js'), { filename: 'sw.js' });
  check('Static', 'JS syntax valid (src/js, data, sw.js)', true);

  // CSS brace balance & undefined custom properties
  const definedVars = new Set();
  const usedVars = [];
  const cssErrors = [];
  for (const f of cssFiles) {
    const clean = readRel(`src/css/${f}`).replace(/\/\*[\s\S]*?\*\//g, '');
    let bal = 0;
    for (const ch of clean) {
      if (ch === '{') bal++;
      else if (ch === '}') bal--;
      if (bal < 0) break;
    }
    if (bal !== 0) cssErrors.push(`${f}(${bal})`);
    for (const m of clean.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) definedVars.add(m[1]);
    for (const m of clean.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)) usedVars.push(`${f}:${m[1]}`);
  }
  check('Static', 'CSS braces balanced', cssErrors.length === 0, cssErrors.join(', '));
  const undefVars = [...new Set(usedVars.filter((x) => !definedVars.has(x.split(':')[1])))];
  check('Static', 'All CSS var(--*) defined', undefVars.length === 0, undefVars.join(', '));

  // HTML references & CSP hygiene
  const inlineHandlers = html.match(/\son[a-z]+\s*=/gi) || [];
  check('Static', 'Zero inline event handlers in index.html', inlineHandlers.length === 0, inlineHandlers.join(', '));
  const missingScripts = scriptSrcs.filter((s) => !existsRel(s));
  check('Static', 'All <script src> exist', missingScripts.length === 0, missingScripts.join(', '));
  const localLinks = [...html.matchAll(/<link[^>]+href="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((u) => !/^https?:|^data:/i.test(u));
  const missingLinks = localLinks.filter((l) => !existsRel(l));
  check('Static', 'All local <link href> exist', missingLinks.length === 0, missingLinks.join(', '));

  // DOM IDs referenced by state.js & pwa.js
  const stateJs = readRel('src/js/state.js');
  const pwaJs = readRel('src/js/pwa.js');
  const missingIds = [
    ...[...stateJs.matchAll(/\$\('([^']+)'\)/g)].map((m) => `state.js:#${m[1]}`),
    ...[...pwaJs.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => `pwa.js:#${m[1]}`)
  ].filter((x) => !htmlIds.has(x.split('#')[1]));
  check('Static', 'All JS DOM IDs exist in index.html', missingIds.length === 0, missingIds.join(', '));

  const hintBtn = html.match(/id="btnToggleHint"[\s\S]*?<\/button>/);
  check('Static', '#btnToggleHint has inner <span>', Boolean(hintBtn && hintBtn[0].includes('<span')));

  // No localStorage/sessionStorage code in src/js
  const badStorage = jsFiles.filter((f) => /\b(localStorage|sessionStorage)\b/.test(stripJsComments(readRel(`src/js/${f}`))));
  check('Static', 'Zero localStorage/sessionStorage usage', badStorage.length === 0, badStorage.join(', '));

  // Manifest valid JSON + icons exist
  const manifest = JSON.parse(readRel('manifest.webmanifest'));
  const missingIcons = (manifest.icons || []).map((i) => i.src).filter((s) => !existsRel(s));
  check('Static', 'manifest.webmanifest valid & icons exist', missingIcons.length === 0, missingIcons.join(', '));

  // Service worker precache covers 100% of app assets
  const swCtx = {
    self: { addEventListener: () => {}, skipWaiting: () => {}, clients: { claim: () => {} } },
    caches: {}, fetch: () => {}, URL
  };
  vm.createContext(swCtx);
  vm.runInContext(readRel('sw.js') + '\n;globalThis.__ASSETS = PRECACHE_ASSETS; globalThis.__CACHE = CACHE_NAME;', swCtx);
  const precache = (swCtx.__ASSETS || []).map((a) => a.replace(/^\.\//, ''));
  const missingCached = precache.filter((p) => p && !existsRel(p));
  check('SW', 'All precached assets exist', missingCached.length === 0, missingCached.join(', '));
  const precacheSet = new Set(precache);
  const mustCache = [
    'index.html', 'manifest.webmanifest',
    ...cssFiles.map((f) => `src/css/${f}`),
    ...jsFiles.map((f) => `src/js/${f}`),
    ...dataFiles.map((f) => `data/${f}`),
    ...iconFiles.map((f) => `assets/icons/${f}`)
  ];
  const uncached = mustCache.filter((f) => !precacheSet.has(f));
  check('SW', 'Precache covers 100% of app files', uncached.length === 0, uncached.join(', '));

  // Stale 1400 / 14 chủ đề UI strings check
  const stale = [];
  for (const rel of ['index.html', 'manifest.webmanifest', 'README.md', ...jsFiles.map((f) => `src/js/${f}`)]) {
    readRel(rel).split(/\r?\n/).forEach((line, idx) => {
      const t = line.trim();
      if (/^(\/\/|\*|\/\*|TOEIC 1400 —)/.test(t)) return;
      if (/(1\.400|\b1400\b|14 chủ đề|14 danh mục)/.test(t) && !/toeic1400-cache/.test(t)) {
        stale.push(`${rel}:${idx + 1}`);
      }
    });
  }
  check('Static', 'Zero stale 1400/14 UI strings', stale.length === 0, stale.join(', '));
});

// ── 2. Dataset Integrity (3,000 Phrases × 30 Categories × 5 Tiers) ────────
runSection('Data', () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(readRel('data/registry.js'), ctx, { filename: 'data/registry.js' });
  const manifest = ctx.window.TOEIC_MANIFEST || [];
  const cats = ctx.window.TOEIC_CATEGORIES || {};
  const tiers = ctx.window.TOEIC_TIERS || {};
  check('Data', '5 tiers & 30 categories registered', Object.keys(tiers).length === 5 && manifest.length === 30, `tiers=${Object.keys(tiers).length}, cats=${manifest.length}`);

  let expectedId = 1;
  for (const m of manifest) {
    if (!existsRel(m.file)) { failures.push(`[Data] Missing ${m.file}`); continue; }
    const before = ctx.window.TOEIC_PHRASES.length;
    vm.runInContext(readRel(m.file), ctx, { filename: m.file });
    const added = ctx.window.TOEIC_PHRASES.length - before;
    if (added !== m.count) failures.push(`[Data] ${m.file} count=${added}, expected=${m.count}`);
    if (m.startId !== expectedId) failures.push(`[Data] ${m.file} startId=${m.startId}, expected=${expectedId}`);
    if (!cats[m.key]) failures.push(`[Data] Missing category meta for ${m.key}`);
    expectedId += m.count;
  }

  const all = ctx.window.TOEIC_PHRASES || [];
  check('Data', 'Total phrases === 3000', all.length === 3000, all.length);

  const seenPhrase = new Set();
  const seenVi = new Map();
  const seenEn = new Map();
  const fmtErr = [];
  const dupPhrase = [];
  const unresolvedEx = [];

  for (const p of all) {
    for (const k of ['phrase', 'ipa', 'meaning', 'meaningEn', 'pos', 'example', 'exampleVi']) {
      const v = String(p[k] || '');
      if (!v.trim()) fmtErr.push(`${p.id}:empty_${k}`);
      if (v !== v.trim()) fmtErr.push(`${p.id}:ws_${k}`);
      if (/[<>]/.test(v)) fmtErr.push(`${p.id}:html_${k}`);
    }
    if (!p.ipa.startsWith('/') || !p.ipa.endsWith('/')) fmtErr.push(`${p.id}:ipa`);
    if (!['verb', 'noun', 'adj', 'prep'].includes(p.pos)) fmtErr.push(`${p.id}:pos(${p.pos})`);
    const o = (p.example.match(/\{\{/g) || []).length;
    const c = (p.example.match(/\}\}/g) || []).length;
    if (o === 0 || o !== c) fmtErr.push(`${p.id}:cloze_braces`);

    const pk = p.phrase.toLowerCase().trim();
    if (seenPhrase.has(pk)) dupPhrase.push(p.phrase);
    seenPhrase.add(pk);

    const vk = p.meaning.toLowerCase().trim();
    seenVi.set(vk, [...(seenVi.get(vk) || []), p.phrase]);
    const ek = p.meaningEn.toLowerCase().trim();
    seenEn.set(ek, [...(seenEn.get(ek) || []), p.phrase]);

    if (p._excludePhrases && p._excludePhrases.length) unresolvedEx.push(`${p.id}:${p.phrase}`);
  }

  const dupVi = [...seenVi.entries()].filter(([, arr]) => arr.length > 1);
  const dupEn = [...seenEn.entries()].filter(([, arr]) => arr.length > 1);

  check('Data', 'Zero format/HTML/whitespace/cloze errors', fmtErr.length === 0, fmtErr.slice(0, 5).join(', '));
  check('Data', 'Zero duplicate phrases (3000 unique)', dupPhrase.length === 0, dupPhrase.slice(0, 5).join(', '));
  check('Data', 'Zero duplicate Vietnamese meanings', dupVi.length === 0, dupVi.slice(0, 3).map(([k, a]) => `"${k}"=[${a.join(',')}]`).join(' | '));
  check('Data', 'Zero duplicate English meanings', dupEn.length === 0, dupEn.slice(0, 3).map(([k, a]) => `"${k}"=[${a.join(',')}]`).join(' | '));
  if (unresolvedEx.length) warnings.push(`Unresolved excludePhrases: ${unresolvedEx.length}`);
});

// ── 3. Audio Regression Tests ─────────────────────────────────────────────
runSection('Audio', () => {
  const timers = new Map();
  let tid = 1;
  let clearedCount = 0;
  const spoken = [];
  const voices = [
    { name: 'Microsoft David Desktop - English (United States)', lang: 'en-US', voiceURI: 'david', localService: true },
    { name: 'Microsoft AvaMultilingual Online (Natural) - English (United States)', lang: 'en-US', voiceURI: 'ava', localService: false },
    { name: 'Google US English', lang: 'en-US', voiceURI: 'gus', localService: false }
  ];
  const win = {
    document: { documentElement: { setAttribute() {}, style: {} }, head: { appendChild() {} }, body: {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({}), addEventListener() {} },
    navigator: { onLine: true },
    speechSynthesis: {
      getVoices: () => voices,
      speak: (u) => { spoken.push(u.text); if (u.onend) u.onend(); },
      cancel: () => {}, paused: false, resume: () => {}
    },
    SpeechSynthesisUtterance: function (t) { this.text = t; },
    setTimeout: (cb) => { const id = tid++; timers.set(id, cb); return id; },
    clearTimeout: (id) => { if (timers.delete(id)) clearedCount++; },
    console
  };
  win.window = win;
  win.self = win;
  const ctx = vm.createContext(win);
  vm.runInContext(readRel('src/js/audio.js'), ctx, { filename: 'src/js/audio.js' });
  const Audio = ctx.window.ToeicAudio;

  // Voice ranking: AvaMultilingual online beats David when online
  const bestOnline = Audio.pickBestVoice({ voiceAccent: 'auto', voiceURI: 'auto' });
  check('Audio', 'Prefers Multilingual Online Natural voice', bestOnline && /Ava/i.test(bestOnline.name), bestOnline && bestOnline.name);

  // Offline fallback: picks local voice when offline
  win.navigator.onLine = false;
  const bestOffline = Audio.pickBestVoice({ voiceAccent: 'auto', voiceURI: 'auto' });
  check('Audio', 'Falls back to local voice when offline', bestOffline && bestOffline.localService === true, bestOffline && bestOffline.name);
  win.navigator.onLine = true;

  // speakPair cancellation: stop() must cancel delayed example timer
  Audio.speakPair('hello', 'hello world', { autoSpeakExample: true });
  for (const [id, cb] of [...timers.entries()]) { timers.delete(id); cb(); }
  Audio.stop();
  for (const [id, cb] of [...timers.entries()]) { timers.delete(id); cb(); }
  check('Audio', 'stop() cancels pending speakPair example timer', spoken.length === 1 && clearedCount >= 1, `spoken=${spoken.length}, cleared=${clearedCount}`);
});

// ── 4. Full App Boot, UI, 5-Level Mastery & 500-Turn Stress Test ──────────
async function runAppTests() {
  function makeEl(tag = 'div') {
    return {
      tagName: tag.toUpperCase(),
      id: '', className: '', textContent: '', innerHTML: '', value: '', checked: false, hidden: false, disabled: false,
      scrollTop: 0, clientHeight: 560, offsetTop: 0,
      style: { setProperty() {}, transform: '', opacity: '', display: '', width: '', height: '', paddingBottom: '' },
      dataset: {}, attributes: {}, children: [],
      classList: {
        _s: new Set(),
        add(...a) { a.forEach((x) => this._s.add(x)); },
        remove(...a) { a.forEach((x) => this._s.delete(x)); },
        toggle(x, f) { if (f === undefined) { if (this._s.has(x)) this._s.delete(x); else this._s.add(x); } else if (f) this._s.add(x); else this._s.delete(x); },
        contains(x) { return this._s.has(x); }
      },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k] || null; },
      removeAttribute(k) { delete this.attributes[k]; },
      addEventListener() {}, removeEventListener() {},
      appendChild(c) { this.children.push(c); return c; },
      replaceChildren(...a) { this.children = [...a]; },
      querySelector() { return makeEl(); },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { top: 0, left: 0, width: 390, height: 844 }; },
      focus() {}, closest() { return null; }
    };
  }

  const domIds = new Map();
  for (const id of htmlIds) { const e = makeEl(); e.id = id; domIds.set(id, e); }
  const mockDoc = {
    documentElement: makeEl('html'), head: makeEl('head'), body: makeEl('body'), hidden: false,
    getElementById: (id) => domIds.get(id) || null,
    querySelector: () => makeEl(), querySelectorAll: () => [],
    createElement: (t) => makeEl(t), addEventListener() {}
  };

  let vmCtx = null;
  mockDoc.head.appendChild = (el) => {
    if (el && el.tagName === 'SCRIPT' && el.src) {
      const rel = el.src.replace(/^\.\//, '');
      if (existsRel(rel)) {
        vm.runInContext(readRel(rel), vmCtx, { filename: rel });
        if (el.onload) el.onload();
      } else if (el.onerror) {
        el.onerror(new Error(`missing ${rel}`));
      }
    }
    return el;
  };

  const mockWin = {
    document: mockDoc,
    navigator: { serviceWorker: null, onLine: true, vibrate() {}, userAgent: '' },
    location: { protocol: 'http:', hostname: 'localhost', pathname: '/' },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: (cb) => { cb(); return 1; },
    cancelAnimationFrame() {},
    setTimeout: () => 1, clearTimeout() {},
    addEventListener() {}, removeEventListener() {},
    indexedDB: null,
    speechSynthesis: { getVoices: () => [], speak() {}, cancel() {}, addEventListener() {} },
    SpeechSynthesisUtterance: function (t) { this.text = t; },
    Intl, Math, Date, Map, Set, Promise, console, URL
  };
  mockWin.window = mockWin; mockWin.self = mockWin; mockWin.globalThis = mockWin;
  vmCtx = vm.createContext(mockWin);

  for (const s of scriptSrcs) vm.runInContext(readRel(s), vmCtx, { filename: s });

  const App = vmCtx.window.ToeicApp;
  const loader = vmCtx.window.ToeicLoader;
  const DB = vmCtx.window.ToeicDB;

  // Lazy boot checks
  check('App', 'Lazy boot loads 100 phrases', vmCtx.window.TOEIC_PHRASES.length === 100 && !loader.isAllLoaded(), vmCtx.window.TOEIC_PHRASES.length);
  App.renderProgress();
  check('App', 'Unloaded category shows 0/100 (not 0/1)', !App.el.catProgressList.innerHTML.includes('>0/1<'));

  // Full load
  await loader.loadAll();
  check('App', 'loadAll() loads 3000 unique phrases', loader.isAllLoaded() && App.PHRASES.length === 3000, App.PHRASES.length);

  App.renderHome();
  App.renderProgress();
  const progHtml = App.el.catProgressList.innerHTML;
  check('App', 'Progress renders 30 categories', (progHtml.match(/class="cat-prog-row"/g) || []).length === 30);
  check('App', 'Progress renders all 4 non-core tier pills', ['tier-pill-high', 'tier-pill-speaking', 'tier-pill-writing', 'tier-pill-realworld'].every((c) => progHtml.includes(c)));

  // Diacritic search
  App.runtime.searchQuery = 'nguyen nhan';
  App.renderVocabList(true);
  check('App', 'Diacritic-insensitive search works', App.runtime.vocabFiltered.length > 0, `${App.runtime.vocabFiltered.length} hits`);

  // 5-level streak mastery & wrong reset
  const ws = App.state.words[1];
  Object.assign(ws, App.createWordState(1));
  for (let k = 0; k < 5; k++) App.applyTurnAnswer(1, true, 'vi2en');
  check('App', '5 consecutive right => level 5', ws.streak === 5 && ws.level === 5, `s=${ws.streak},l=${ws.level}`);
  App.applyTurnAnswer(1, false, 'en2vi');
  check('App', 'Wrong answer resets streak & level to 0', ws.streak === 0 && ws.level === 0, `s=${ws.streak},l=${ws.level}`);

  // 500-turn scheduler stress test
  let lastId = null;
  let repeats = 0;
  let badOpts = 0;
  let dupOpts = 0;
  const seenIds = new Set();
  const seenCats = new Set();
  for (let i = 0; i < 500; i++) {
    const p = App.pickNextPhrase();
    if (!p || !p.id) { failures.push(`[Stress] Turn ${i} returned invalid phrase`); break; }
    if (p.id === lastId) repeats++;
    lastId = p.id;
    seenIds.add(p.id);
    seenCats.add(p.category);
    const dir = App.resolveDirection(App.state.words[p.id]);
    const opts = App.buildQuestionOptions(p);
    if (opts.length !== 4 || opts.filter((o) => o.id === p.id).length !== 1) badOpts++;
    const texts = opts.map((o) => (dir === 'en2vi' ? o.meaning : o.phrase).toLowerCase().trim());
    if (new Set(texts).size !== 4) dupOpts++;
    App.applyTurnAnswer(p.id, i % 4 !== 0, dir);
  }
  check('Stress', '500 turns: zero back-to-back repeats', repeats === 0, repeats);
  check('Stress', '500 turns: zero invalid option arrays', badOpts === 0, badOpts);
  check('Stress', '500 turns: zero duplicate option texts', dupOpts === 0, dupOpts);
  check('Stress', '500 turns: covers all 30 categories', seenCats.size === 30, `${seenCats.size}/30`);
  check('Stress', '500 turns: sees >= 100 unique phrases', seenIds.size >= 100, seenIds.size);

  // Single-item practicePoolIds
  App.runtime.practicePoolIds = new Set([1]);
  const one = App.pickNextPhrase();
  check('Stress', 'Single-item practicePoolIds safe', Boolean(one && one.id === 1));
  App.runtime.practicePoolIds = null;

  // Backup sanitization
  await DB.importBackup({
    schema: 'toeic1000-indexeddb-v1',
    progress: { turn: -5, totalCorrect: 'bad', streak: 99999999 },
    settings: { direction: 'invalid', theme: 'pink' },
    words: [
      { id: 1, seen: 5, correct: 5, wrong: 0, streak: 5, level: 5 },
      { id: 1, seen: 10, correct: 5, wrong: 5, streak: 0, level: 0 },
      { id: -2, seen: 1 },
      { id: 999999, seen: 1 }
    ],
    history: [{ turn: 1, phraseId: 1, isCorrect: true, direction: 'bogus', newLevel: 99 }]
  });
  await App.hydrateFromIndexedDB();
  check('DB', 'Backup sanitization clamps invalid values', App.state.settings.direction === 'mixed' && App.state.settings.theme === 'auto' && App.state.words[1].level === 0);
}

runAppTests()
  .catch((err) => {
    failures.push(`[App] UNCAUGHT EXCEPTION — ${err && err.stack ? err.stack.split('\n')[0] : err}`);
  })
  .finally(() => {
    const ms = Math.round(performance.now() - t0);
    if (failures.length === 0) {
      console.log(`PASS: ${passed} checks passed, 0 failed (${ms}ms)`);
      if (warnings.length) {
        console.log(`WARNINGS (${warnings.length}):`);
        for (const w of warnings) console.log(`  - ${w}`);
      }
      process.exit(0);
    } else {
      console.error(`FAIL: ${failures.length} failed, ${passed} passed (${ms}ms)`);
      for (const f of failures) console.error(`  ✗ ${f}`);
      if (warnings.length) {
        console.error(`WARNINGS (${warnings.length}):`);
        for (const w of warnings) console.error(`  - ${w}`);
      }
      process.exit(1);
    }
  });
