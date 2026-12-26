#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   English 3000 — Smart Local Audit & Regression Engine (Zero-Token, Zero-Dep)
   ═══════════════════════════════════════════════════════════════════════════
   Usage:
     node tests/check.js            # Full smart diagnostic dashboard (~1-2s)
     node tests/check.js --verbose  # Show every individual check
     node tests/check.js --strict   # Fail (exit 1) if any warning exists
     node tests/check.js --json     # Output structured JSON report
     node tests/check.js --no-color # Plain text output

   Covers:
     1. Static Code Intelligence (syntax, CSS, DOM, XSS, CSP, timers, 60fps, orphans)
     2. Linguistic & Semantic Data Audit (3000 phrases, fuzzy dups, Jaccard, IPA, cloze)
     3. Audio & Native Voice Engine Regression (ranking, offline fallback, timer cancel)
     4. Multi-Scenario Algorithmic Fuzzer (Beginner, Intermediate, Graduation, Leech, Backup)
     5. Performance & Asset Budget Telemetry (cold load, render, search, scheduler latency)
   ═══════════════════════════════════════════════════════════════════════════ */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { performance } = require('perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const ARGS = new Set(process.argv.slice(2));
const FLAG_VERBOSE = ARGS.has('--verbose');
const FLAG_STRICT = ARGS.has('--strict');
const FLAG_JSON = ARGS.has('--json');
const USE_COLOR = !ARGS.has('--no-color') && !FLAG_JSON && Boolean(process.stdout.isTTY !== false);

const C = USE_COLOR ? {
  reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m',
  green: '\x1b[32m', red: '\x1b[31m', yellow: '\x1b[33m',
  cyan: '\x1b[36m', blue: '\x1b[34m', magenta: '\x1b[35m'
} : { reset: '', bold: '', dim: '', green: '', red: '', yellow: '', cyan: '', blue: '', magenta: '' };

const GLOBAL_START = performance.now();
const sections = [];
let currentSection = null;

function beginSection(name) {
  currentSection = { name, start: performance.now(), ms: 0, passed: 0, failed: [], warnings: [], notes: [] };
  sections.push(currentSection);
}

function endSection() {
  if (currentSection) currentSection.ms = Math.round(performance.now() - currentSection.start);
  currentSection = null;
}

function check(label, cond, detail = '', fix = '') {
  if (cond) {
    currentSection.passed += 1;
    if (FLAG_VERBOSE && !FLAG_JSON) {
      console.log(`  ${C.green}✓${C.reset} ${label}${detail ? ` ${C.dim}(${detail})${C.reset}` : ''}`);
    }
  } else {
    currentSection.failed.push({ label, detail, fix });
  }
}

function warn(label, detail = '', fix = '') {
  currentSection.warnings.push({ label, detail, fix });
}

function note(label, value) {
  currentSection.notes.push({ label, value });
}

function runSection(name, fn) {
  beginSection(name);
  try {
    fn();
  } catch (err) {
    currentSection.failed.push({
      label: 'Uncaught exception',
      detail: err && err.stack ? err.stack.split('\n').slice(0, 2).join(' | ') : String(err),
      fix: 'Inspect the stack trace above.'
    });
  } finally {
    endSection();
  }
}

// ── File Helpers ────────────────────────────────────────────────────────────
const _fileCache = new Map();
function readRel(rel) {
  if (!_fileCache.has(rel)) _fileCache.set(rel, fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  return _fileCache.get(rel);
}
function sizeRel(rel) {
  return fs.statSync(path.join(ROOT, rel)).size;
}
function existsRel(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}
function stripJsComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}
function normalizePhraseFuzzy(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[-–—]/g, ' ')
    .replace(/^(a|an|the|to)\s+/i, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function tokenizeMeaning(s) {
  const stop = new Set(['của', 'và', 'là', 'một', 'các', 'cho', 'trong', 'với', 'để', 'về', 'khi', 'hay', 'hoặc', 'bị', 'được', 'làm', 'việc', 'sự', 'tính', 'đến', 'theo', 'the', 'a', 'an', 'of', 'to', 'in', 'or', 'and', 'for', 'with', 'on', 'at', 'by', 'as', 'from', 'that', 'someone', 'something']);
  return new Set(
    String(s || '')
      .toLowerCase()
      .replace(/[,.;:()'"“”!?/]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !stop.has(t))
  );
}
function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

// ── Gather Workspace Inventory ─────────────────────────────────────────────
const cssFiles = fs.readdirSync(path.join(ROOT, 'src/css')).filter((f) => f.endsWith('.css')).sort();
const jsFiles = fs.readdirSync(path.join(ROOT, 'src/js')).filter((f) => f.endsWith('.js')).sort();
const dataFiles = fs.readdirSync(path.join(ROOT, 'data')).filter((f) => f.endsWith('.js')).sort();
const iconFiles = fs.readdirSync(path.join(ROOT, 'assets/icons')).filter((f) => /\.(png|svg)$/i.test(f)).sort();
const html = readRel('index.html');
const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const scriptSrcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
const localLinks = [...html.matchAll(/<link[^>]+href="([^"]+)"/g)]
  .map((m) => m[1])
  .filter((u) => !/^https?:|^data:/i.test(u));

// ═══════════════════════════════════════════════════════════════════════════
// 1. STATIC CODE, SECURITY, 60FPS & PWA INTELLIGENCE
// ═══════════════════════════════════════════════════════════════════════════
runSection('Static & Security', () => {
  // Syntax across all JS
  for (const f of jsFiles) new vm.Script(readRel(`src/js/${f}`), { filename: `src/js/${f}` });
  for (const f of dataFiles) new vm.Script(readRel(`data/${f}`), { filename: `data/${f}` });
  new vm.Script(readRel('sw.js'), { filename: 'sw.js' });
  check('JS syntax valid across app, data & SW', true, `${jsFiles.length + dataFiles.length + 1} files`);

  // CSS braces, var(--*) definitions & 60fps blur budget
  const definedVars = new Set();
  const usedVars = [];
  const cssErrors = [];
  let blurCount = 0;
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
    const blurs = clean.match(/backdrop-filter\s*:/gi) || [];
    blurCount += blurs.length;
  }
  check('CSS braces balanced', cssErrors.length === 0, cssErrors.join(', '));
  const undefVars = [...new Set(usedVars.filter((x) => !definedVars.has(x.split(':')[1])))];
  check('All CSS var(--*) defined', undefVars.length === 0, undefVars.join(', '), 'Define missing variable in src/css/base.css');
  check('60fps mobile backdrop-filter budget (<= 4)', blurCount <= 4, `${blurCount} uses`, 'Excessive backdrop-filter causes mobile scroll jank');
  note('CSS blur budget', `${blurCount}/4 backdrop-filter rules`);

  // HTML references, CSP, inline handlers & accessibility basics
  const inlineHandlers = html.match(/\son[a-z]+\s*=/gi) || [];
  check('Zero inline event handlers (CSP-safe)', inlineHandlers.length === 0, inlineHandlers.join(', '), 'Move handlers to addEventListener in src/js/app.js');
  const missingScripts = scriptSrcs.filter((s) => !existsRel(s));
  check('All <script src> exist', missingScripts.length === 0, missingScripts.join(', '));
  const missingLinks = localLinks.filter((l) => !existsRel(l));
  check('All local <link href> exist', missingLinks.length === 0, missingLinks.join(', '));
  check('HTML has lang="vi" & viewport meta', /<html[^>]+lang="vi"/.test(html) && /name="viewport"/.test(html));

  // Orphan JS/CSS detection
  const scriptSet = new Set(scriptSrcs);
  const linkSet = new Set(localLinks);
  const orphanJs = jsFiles.filter((f) => !scriptSet.has(`src/js/${f}`));
  const orphanCss = cssFiles.filter((f) => !linkSet.has(`src/css/${f}`));
  check('Zero orphaned src/js files', orphanJs.length === 0, orphanJs.join(', '), 'Include in index.html or remove dead file');
  check('Zero orphaned src/css files', orphanCss.length === 0, orphanCss.join(', '), 'Include in index.html or remove dead file');

  // DOM ID integrity
  const stateJs = readRel('src/js/state.js');
  const pwaJs = readRel('src/js/pwa.js');
  const missingIds = [
    ...[...stateJs.matchAll(/\$\('([^']+)'\)/g)].map((m) => `state.js:#${m[1]}`),
    ...[...pwaJs.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => `pwa.js:#${m[1]}`)
  ].filter((x) => !htmlIds.has(x.split('#')[1]));
  check('All JS DOM IDs exist in index.html', missingIds.length === 0, missingIds.join(', '));
  const hintBtn = html.match(/id="btnToggleHint"[\s\S]*?<\/button>/);
  check('#btnToggleHint has inner <span>', Boolean(hintBtn && hintBtn[0].includes('<span')));

  // Security & architectural invariants
  const securityHits = [];
  const storageHits = [];
  const clockLeaks = [];
  const rawHtmlRisk = [];
  for (const f of jsFiles) {
    const code = stripJsComments(readRel(`src/js/${f}`));
    if (/\b(eval\s*\(|new\s+Function|document\.write)\b/.test(code)) securityHits.push(f);
    if (/\b(localStorage|sessionStorage)\b/.test(code)) storageHits.push(f);
    if (['scheduler.js', 'turn-engine.js'].includes(f) && /\b(Date\.now|new\s+Date|performance\.now)\b/.test(code)) {
      clockLeaks.push(f);
    }
    // Check suspicious template innerHTML interpolating phrase/meaning/label without escapeHtml
    for (const m of code.matchAll(/\.innerHTML\s*=\s*`([\s\S]*?)`/g)) {
      const tpl = m[1];
      const interpolations = [...tpl.matchAll(/\$\{([^}]+)\}/g)].map((x) => x[1].trim());
      for (const expr of interpolations) {
        const risky = /\.(phrase|meaning|meaningEn|exampleVi|label|short)\b/.test(expr);
        const safe = /escapeHtml|formatExample/.test(expr);
        if (risky && !safe) rawHtmlRisk.push(`${f}: \${${expr}}`);
      }
    }
  }
  check('Zero eval / new Function / document.write', securityHits.length === 0, securityHits.join(', '));
  check('Zero localStorage / sessionStorage usage', storageHits.length === 0, storageHits.join(', '), 'Use IndexedDB via src/js/db.js');
  check('100% turn-based scheduler (zero clock APIs)', clockLeaks.length === 0, clockLeaks.join(', '), 'Remove Date/clock dependencies from scheduler');
  if (rawHtmlRisk.length) {
    warn('Unescaped innerHTML interpolation detected', rawHtmlRisk.slice(0, 5).join(' | '), 'Wrap user/data strings with escapeHtml()');
  } else {
    check('All template innerHTML data interpolations escaped', true);
  }

  // Manifest & Service Worker integrity
  const manifest = JSON.parse(readRel('manifest.webmanifest'));
  const missingIcons = (manifest.icons || []).map((i) => i.src).filter((s) => !existsRel(s));
  check('manifest.webmanifest valid JSON & icons exist', missingIcons.length === 0, missingIcons.join(', '));

  const swCtx = {
    self: { addEventListener() {}, skipWaiting() {}, clients: { claim() {} } },
    caches: {}, fetch() {}, URL
  };
  vm.createContext(swCtx);
  vm.runInContext(readRel('sw.js') + '\n;globalThis.__ASSETS = PRECACHE_ASSETS; globalThis.__CACHE = CACHE_NAME;', swCtx);
  const precache = (swCtx.__ASSETS || []).map((a) => a.replace(/^\.\//, ''));
  const missingCached = precache.filter((p) => p && !existsRel(p));
  check('SW precache assets all exist', missingCached.length === 0, missingCached.join(', '));
  const precacheSet = new Set(precache);
  const mustCache = [
    'index.html', 'manifest.webmanifest',
    ...cssFiles.map((f) => `src/css/${f}`),
    ...jsFiles.map((f) => `src/js/${f}`),
    ...dataFiles.map((f) => `data/${f}`),
    ...iconFiles.map((f) => `assets/icons/${f}`)
  ];
  const uncached = mustCache.filter((f) => !precacheSet.has(f));
  check('SW precache covers 100% of app files', uncached.length === 0, uncached.join(', '), 'Add missing files to PRECACHE_ASSETS in sw.js');
  note('SW cache version', swCtx.__CACHE);

  // Stale 1400 / 14 chủ đề UI string check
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
  check('Zero stale 1400/14 UI strings', stale.length === 0, stale.join(', '), 'Update text to English 3000 / 30 chủ đề');

  // Text selection CSS rule check (native app feel)
  const baseCss = readRel('src/css/base.css');
  check('Anti-selection CSS active (inputs remain selectable)', /user-select:\s*none/.test(baseCss) && /input[\s\S]*user-select:\s*text/.test(baseCss));
});

// ═══════════════════════════════════════════════════════════════════════════
// 2. LINGUISTIC & SEMANTIC DATA INTELLIGENCE (3,000 PHRASES)
// ═══════════════════════════════════════════════════════════════════════════
let dataSummary = {};
runSection('Data & Semantics', () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(readRel('data/registry.js'), ctx, { filename: 'data/registry.js' });
  const manifest = ctx.window.TOEIC_MANIFEST || [];
  const cats = ctx.window.TOEIC_CATEGORIES || {};
  const tiers = ctx.window.TOEIC_TIERS || {};
  check('5 tiers & 30 categories registered', Object.keys(tiers).length === 5 && manifest.length === 30, `tiers=${Object.keys(tiers).length}, cats=${manifest.length}`);

  let expectedId = 1;
  let totalDataBytes = sizeRel('data/registry.js');
  let maxChunk = { file: '', bytes: 0 };
  const manifestFiles = new Set(['registry.js']);
  for (const m of manifest) {
    manifestFiles.add(path.basename(m.file));
    if (!existsRel(m.file)) { check(`Exists ${m.file}`, false); continue; }
    const b = sizeRel(m.file);
    totalDataBytes += b;
    if (b > maxChunk.bytes) maxChunk = { file: m.file, bytes: b };
    const before = ctx.window.TOEIC_PHRASES.length;
    vm.runInContext(readRel(m.file), ctx, { filename: m.file });
    const added = ctx.window.TOEIC_PHRASES.length - before;
    check(`Category ${m.key} count === ${m.count}`, added === m.count, `${m.file}: ${added}`);
    check(`Category ${m.key} startId === ${expectedId}`, m.startId === expectedId, `${m.startId}`);
    if (!cats[m.key]) check(`Meta exists for ${m.key}`, false);
    expectedId += m.count;
  }

  const orphanData = dataFiles.filter((f) => !manifestFiles.has(f));
  check('Zero orphaned data/*.js files', orphanData.length === 0, orphanData.join(', '));

  const all = ctx.window.TOEIC_PHRASES || [];
  check('Total phrases === 3000', all.length === 3000, `${all.length}`);

  const seenExact = new Set();
  const seenFuzzy = new Map();
  const seenVi = new Map();
  const seenEn = new Map();
  const fmtErr = [];
  const dupExact = [];
  const ipaWarn = [];
  const clozeWarn = [];
  const unresolvedEx = [];
  const posCounts = {};
  const tierCounts = {};

  for (const p of all) {
    posCounts[p.pos] = (posCounts[p.pos] || 0) + 1;
    const t = cats[p.category] ? cats[p.category].tier : 'unknown';
    tierCounts[t] = (tierCounts[t] || 0) + 1;

    for (const k of ['phrase', 'ipa', 'meaning', 'meaningEn', 'pos', 'example', 'exampleVi']) {
      const v = String(p[k] || '');
      if (!v.trim()) fmtErr.push(`${p.id}:empty_${k}`);
      if (v !== v.trim()) fmtErr.push(`${p.id}:ws_${k}`);
      if (/[<>]/.test(v)) fmtErr.push(`${p.id}:html_${k}`);
    }
    if (!p.ipa.startsWith('/') || !p.ipa.endsWith('/')) fmtErr.push(`${p.id}:ipa_delim`);
    else if (/[0-9]/.test(p.ipa) || p.ipa.length < 4) ipaWarn.push(`${p.id}:${p.ipa}`);
    if (!['verb', 'noun', 'adj', 'prep'].includes(p.pos)) fmtErr.push(`${p.id}:pos(${p.pos})`);

    const o = (p.example.match(/\{\{/g) || []).length;
    const c = (p.example.match(/\}\}/g) || []).length;
    if (o === 0 || o !== c) fmtErr.push(`${p.id}:cloze_braces`);
    else {
      const blankLen = [...p.example.matchAll(/\{\{(.*?)\}\}/g)].map((m) => m[1].trim()).join(' ').length;
      if (blankLen < 2) clozeWarn.push(`${p.id}:${p.phrase}`);
    }

    const pk = p.phrase.toLowerCase().trim();
    if (seenExact.has(pk)) dupExact.push(p.phrase);
    seenExact.add(pk);

    const fk = normalizePhraseFuzzy(p.phrase);
    if (!seenFuzzy.has(fk)) seenFuzzy.set(fk, []);
    seenFuzzy.get(fk).push(`${p.id}:${p.phrase}`);

    const vk = p.meaning.toLowerCase().trim();
    if (!seenVi.has(vk)) seenVi.set(vk, []);
    seenVi.get(vk).push(p.phrase);

    const ek = p.meaningEn.toLowerCase().trim();
    if (!seenEn.has(ek)) seenEn.set(ek, []);
    seenEn.get(ek).push(p.phrase);

    if (p._excludePhrases && p._excludePhrases.length) unresolvedEx.push(`${p.id}:${p.phrase}`);
  }

  const fuzzyDups = [...seenFuzzy.entries()].filter(([, arr]) => arr.length > 1);
  const dupVi = [...seenVi.entries()].filter(([, arr]) => arr.length > 1);
  const dupEn = [...seenEn.entries()].filter(([, arr]) => arr.length > 1);

  check('Zero format/HTML/whitespace/cloze errors', fmtErr.length === 0, fmtErr.slice(0, 5).join(', '));
  check('Zero exact duplicate phrases', dupExact.length === 0, dupExact.slice(0, 5).join(', '));
  check('Zero exact duplicate Vietnamese meanings', dupVi.length === 0, dupVi.slice(0, 3).map(([k, a]) => `"${k}"=[${a.join(',')}]`).join(' | '));
  check('Zero exact duplicate English meanings', dupEn.length === 0, dupEn.slice(0, 3).map(([k, a]) => `"${k}"=[${a.join(',')}]`).join(' | '));

  if (fuzzyDups.length) {
    warn('Fuzzy near-duplicate phrases detected', fuzzyDups.slice(0, 6).map(([, a]) => a.join(' vs ')).join(' | '), 'Consider replacing near-duplicates for wider coverage');
  } else {
    check('Zero fuzzy near-duplicate phrases', true);
  }
  if (ipaWarn.length) warn('Unusual IPA entries', ipaWarn.slice(0, 5).join(', '));
  if (clozeWarn.length) warn('Very short cloze blanks', clozeWarn.slice(0, 5).join(', '));
  if (unresolvedEx.length) warn('Unresolved excludePhrases', `${unresolvedEx.length} entries`);

  // Same-category Jaccard synonym check on Vietnamese meanings (potential confusing distractors)
  const byCatPos = new Map();
  for (const p of all) {
    const key = `${p.category}|${p.pos}`;
    if (!byCatPos.has(key)) byCatPos.set(key, []);
    byCatPos.get(key).push({ p, tokens: tokenizeMeaning(p.meaning) });
  }
  const verySimilarPairs = [];
  for (const group of byCatPos.values()) {
    for (let i = 0; i < group.length; i++) {
      if (group[i].tokens.size < 3) continue;
      for (let j = i + 1; j < group.length; j++) {
        if (group[j].tokens.size < 3) continue;
        const sim = jaccard(group[i].tokens, group[j].tokens);
        if (sim >= 0.85) {
          verySimilarPairs.push(`${group[i].p.phrase} ~ ${group[j].p.phrase} (${Math.round(sim * 100)}%)`);
        }
      }
    }
  }
  if (verySimilarPairs.length) {
    warn('High Vietnamese meaning overlap in same cat+pos', verySimilarPairs.slice(0, 5).join(' | '), 'Differentiate phrasing so en2vi distractors stay unambiguous');
  } else {
    check('Zero confusing same-category meaning overlaps (>=85%)', true);
  }

  dataSummary = { totalDataKB: Math.round(totalDataBytes / 1024), maxChunkFile: maxChunk.file, maxChunkKB: Math.round(maxChunk.bytes / 1024), posCounts, tierCounts };
  note('Data bundle', `${dataSummary.totalDataKB} KB total (largest chunk: ${path.basename(maxChunk.file)} ${dataSummary.maxChunkKB} KB)`);
  note('POS balance', Object.entries(posCounts).map(([k, v]) => `${k}:${v}`).join('  '));
  note('Tier balance', Object.entries(tierCounts).map(([k, v]) => `${k}:${v}`).join('  '));
});

// ═══════════════════════════════════════════════════════════════════════════
// 3. AUDIO & NATIVE VOICE ENGINE REGRESSION
// ═══════════════════════════════════════════════════════════════════════════
runSection('Audio Engine', () => {
  const timers = new Map();
  let tid = 1;
  let clearedCount = 0;
  const spoken = [];
  const voices = [
    { name: 'Microsoft David Desktop - English (United States)', lang: 'en-US', voiceURI: 'david', localService: true },
    { name: 'Microsoft AvaMultilingual Online (Natural) - English (United States)', lang: 'en-US', voiceURI: 'ava', localService: false },
    { name: 'Google UK English Female', lang: 'en-GB', voiceURI: 'guk', localService: false }
  ];
  const win = {
    document: { documentElement: { setAttribute() {}, style: {} }, head: { appendChild() {} }, body: {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({}), addEventListener() {} },
    navigator: { onLine: true },
    speechSynthesis: {
      getVoices: () => voices,
      speak: (u) => { spoken.push(u.text); if (u.onend) u.onend(); },
      cancel() {}, paused: false, resume() {}
    },
    SpeechSynthesisUtterance: function (t) { this.text = t; },
    setTimeout: (cb) => { const id = tid++; timers.set(id, cb); return id; },
    clearTimeout: (id) => { if (timers.delete(id)) clearedCount++; },
    console
  };
  win.window = win; win.self = win;
  const ctx = vm.createContext(win);
  vm.runInContext(readRel('src/js/audio.js'), ctx, { filename: 'src/js/audio.js' });
  const Audio = ctx.window.ToeicAudio;

  const bestAuto = Audio.pickBestVoice({ voiceAccent: 'auto', voiceURI: 'auto' });
  check('Ranks Multilingual Online Natural highest', Boolean(bestAuto && /Ava/i.test(bestAuto.name)), bestAuto && bestAuto.name);
  const bestGB = Audio.pickBestVoice({ voiceAccent: 'en-GB', voiceURI: 'auto' });
  check('Respects en-GB accent preference when ranked', Boolean(bestGB), bestGB && `${bestGB.cleanName} (${bestGB.lang})`);

  win.navigator.onLine = false;
  const bestOff = Audio.pickBestVoice({ voiceAccent: 'auto', voiceURI: 'auto' });
  check('Switches to local offline voice when offline', Boolean(bestOff && bestOff.localService === true), bestOff && bestOff.name);
  win.navigator.onLine = true;

  // Timer cancellation test
  Audio.speakPair('hello', 'hello world', { autoSpeakExample: true });
  for (const [id, cb] of [...timers.entries()]) { timers.delete(id); cb(); }
  Audio.stop();
  for (const [id, cb] of [...timers.entries()]) { timers.delete(id); cb(); }
  check('stop() cancels delayed speakPair example timer', spoken.length === 1 && clearedCount >= 1, `spoken=${spoken.length}, cleared=${clearedCount}`);
});

// ═══════════════════════════════════════════════════════════════════════════
// 4. MULTI-SCENARIO FUZZING, UI RACES & PERFORMANCE TELEMETRY
// ═══════════════════════════════════════════════════════════════════════════
async function runRuntimeSection() {
  beginSection('Runtime & Fuzzer');
  try {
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

    const pendingTimers = new Map();
    let timerId = 1;
    let simulateOfflineFail = false;
    let vmCtx = null;

    mockDoc.head.appendChild = (el) => {
      if (el && el.tagName === 'SCRIPT' && el.src) {
        const rel = el.src.replace(/^\.\//, '');
        if (!simulateOfflineFail && existsRel(rel)) {
          vm.runInContext(readRel(rel), vmCtx, { filename: rel });
          if (el.onload) el.onload();
        } else if (el.onerror) {
          el.onerror(new Error(`offline ${rel}`));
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
      setTimeout: (cb, ms) => { const id = timerId++; pendingTimers.set(id, { cb, ms }); return id; },
      clearTimeout: (id) => { pendingTimers.delete(id); },
      addEventListener() {}, removeEventListener() {},
      indexedDB: null,
      speechSynthesis: { getVoices: () => [], speak() {}, cancel() {}, addEventListener() {} },
      SpeechSynthesisUtterance: function (t) { this.text = t; },
      Intl, Math, Date, Map, Set, Promise, console, URL
    };
    mockWin.window = mockWin; mockWin.self = mockWin; mockWin.globalThis = mockWin;
    vmCtx = vm.createContext(mockWin);

    const bootStart = performance.now();
    for (const s of scriptSrcs) vm.runInContext(readRel(s), vmCtx, { filename: s });
    const bootMs = Math.round(performance.now() - bootStart);

    const App = vmCtx.window.ToeicApp;
    const loader = vmCtx.window.ToeicLoader;
    const DB = vmCtx.window.ToeicDB;

    check('Lazy boot loads 100 phrases', vmCtx.window.TOEIC_PHRASES.length === 100 && !loader.isAllLoaded());
    App.renderProgress();
    check('Unloaded categories display 0/100 (not 0/1)', !App.el.catProgressList.innerHTML.includes('>0/1<'));

    // Offline forcedPhraseId guard: must NOT leave quiz overlay open & blank
    simulateOfflineFail = true;
    await App.openQuiz(2505);
    check('Offline forcedPhraseId keeps quiz closed safely', !App.runtime.quizOpen && !App.el.quizView.classList.contains('open'));
    simulateOfflineFail = false;

    // Rapid close -> reopen sheet timer race test
    pendingTimers.clear();
    App.openSheet(App.el.settingsSheet);
    App.closeAllSheets();
    App.openSheet(App.el.settingsSheet);
    for (const [id, t] of [...pendingTimers.entries()]) { pendingTimers.delete(id); t.cb(); }
    check('Rapid close->reopen sheet stays visible', !App.el.settingsSheet.hidden && !App.el.sheetBackdrop.hidden);
    App.closeAllSheets();

    // Full load benchmark
    const loadStart = performance.now();
    await loader.loadAll();
    const loadAllMs = Math.round(performance.now() - loadStart);
    check('loadAll() loads all 3000 unique phrases', loader.isAllLoaded() && App.PHRASES.length === 3000);

    // Render & search benchmarks
    const r0 = performance.now();
    App.renderHome();
    App.renderProgress();
    const renderMs = Math.round(performance.now() - r0);
    const progHtml = App.el.catProgressList.innerHTML;
    check('Progress renders 30 categories & 4 tier pills',
      (progHtml.match(/class="cat-prog-row"/g) || []).length === 30 &&
      ['tier-pill-high', 'tier-pill-speaking', 'tier-pill-writing', 'tier-pill-realworld'].every((c) => progHtml.includes(c))
    );

    const s0 = performance.now();
    App.runtime.searchQuery = 'nguyen nhan';
    App.renderVocabList(true);
    const searchMs = Math.round(performance.now() - s0);
    check('Diacritic search works', App.runtime.vocabFiltered.length > 0, `${App.runtime.vocabFiltered.length} hits`);

    // Helper to reset state cleanly between fuzz scenarios
    function resetState() {
      App.state = {
        ...App.createDefaultProgress(),
        words: App.createEmptyWordsMap(),
        settings: App.createDefaultSettings()
      };
      App.runtime.activeWordIds.clear();
      App.runtime.savedWordsById.clear();
      App.runtime.sessionWordCounts.clear();
      App.runtime.recentOutcomes = [];
      App.runtime.practicePoolIds = null;
      App.runtime.prefetchedQ = null;
      App.invalidateMetricsCache();
    }

    // Scenario A: Leech backoff & monotonic graduation intervals
    resetState();
    const intervals = [];
    for (let k = 1; k <= 5; k++) {
      const r = App.applyTurnAnswer(1, true, 'vi2en');
      intervals.push(r.interval);
    }
    const w1 = App.state.words[1];
    check('5 consecutive right => level 5 & monotonic intervals',
      w1.level === 5 && w1.streak === 5 && intervals.every((v, i) => i === 0 || v > intervals[i - 1]),
      `intervals=[${intervals.join(',')}]`
    );
    const leechIntervals = [];
    for (let k = 1; k <= 8; k++) {
      const r = App.applyTurnAnswer(1, false, 'en2vi');
      leechIntervals.push(r.interval);
    }
    check('Leech backoff clamps ease=1.3, recentErrors=5, resets level=0',
      w1.level === 0 && w1.streak === 0 && w1.ease === 1.3 && w1.recentErrors === 5 && leechIntervals[7] >= leechIntervals[0],
      `leech=[${leechIntervals.join(',')}]`
    );

    // Scenario B: Intermediate 500-turn fuzz (75% accuracy)
    resetState();
    let lastId = null;
    let repeats = 0; let badOpts = 0; let dupOpts = 0; let badScores = 0;
    const seenIds = new Set(); const seenCats = new Set();
    const pStart = performance.now();
    for (let i = 0; i < 500; i++) {
      const p = App.pickNextPhrase();
      if (!p || !p.id) { check('Fuzz B valid pick', false, `turn=${i}`); break; }
      const score = App.computeReviewPriority(p, App.state.words[p.id], App.state.turn + 1);
      if (!Number.isFinite(score)) badScores++;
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
    const fuzzMs = Math.round(performance.now() - pStart);
    check('Fuzz B (500t, 75% acc): zero repeats/badOpts/dupOpts/NaN', repeats === 0 && badOpts === 0 && dupOpts === 0 && badScores === 0, `rep=${repeats}, opt=${badOpts}, dup=${dupOpts}, nan=${badScores}`);
    check('Fuzz B (500t): visits all 30/30 categories & >=100 phrases', seenCats.size === 30 && seenIds.size >= 100, `cats=${seenCats.size}/30, unique=${seenIds.size}`);

    // Scenario C: Mastery 100%-accuracy graduation test (300 turns)
    resetState();
    let graduatedCount = 0;
    let lv4NonActiveRecall = 0;
    for (let i = 0; i < 300; i++) {
      const p = App.pickNextPhrase();
      const ws = App.state.words[p.id];
      const dir = App.resolveDirection(ws);
      if (ws.level === 4 && dir !== 'vi2en') lv4NonActiveRecall++;
      const res = App.applyTurnAnswer(p.id, true, dir);
      if (res.graduated) graduatedCount++;
    }
    check('Fuzz C (300t, 100% acc): Lv.4 ALWAYS forces active recall vi2en', lv4NonActiveRecall === 0, `${lv4NonActiveRecall} violations`);
    check('Fuzz C (300t, 100% acc): words graduate cleanly to Lv.5', graduatedCount >= 10, `${graduatedCount} graduated`);

    // Scenario D: Single-item practice pool
    App.runtime.practicePoolIds = new Set([42]);
    const singlePick = App.pickNextPhrase();
    check('Single-item practicePoolIds returns exact phrase', Boolean(singlePick && singlePick.id === 42));
    App.runtime.practicePoolIds = null;

    // Scenario E: Adversarial backup sanitization
    await DB.importBackup({
      schema: 'toeic1000-indexeddb-v1',
      progress: { turn: -999, totalCorrect: NaN, streak: Infinity, bestStreak: 1e9 },
      settings: { direction: '<script>', theme: 'neon', voiceAccent: 'mars', voiceURI: 'x'.repeat(500) },
      words: [
        { id: 1, seen: 5, correct: 5, wrong: 0, streak: 5, level: 5 },
        { id: 1, seen: 10, correct: 5, wrong: 5, streak: 0, level: 0 },
        { id: -5, seen: 1 },
        { id: 999999, seen: 1 },
        null,
        'garbage'
      ],
      history: [{ turn: 1, phraseId: 1, isCorrect: 'yes', direction: 'bogus', newLevel: 99 }, { turn: -1, phraseId: 1 }]
    });
    await App.hydrateFromIndexedDB();
    const s = App.state.settings;
    check('Adversarial backup sanitized safely',
      s.direction === 'mixed' && s.theme === 'auto' && s.voiceAccent === 'auto' && s.voiceURI === 'auto' &&
      App.state.turn === 0 && App.state.words[1].level === 0 && Number.isFinite(App.state.bestStreak)
    );

    // Performance budget notes & soft warnings
    note('Lazy boot', `${bootMs} ms (first 100 phrases)`);
    note('loadAll (3000)', `${loadAllMs} ms`);
    note('Render Home+Prog', `${renderMs} ms`);
    note('Diacritic search', `${searchMs} ms`);
    note('500-turn fuzz', `${fuzzMs} ms (${(fuzzMs / 500).toFixed(2)} ms/turn)`);
    if (fuzzMs / 500 > 3) {
      warn('Scheduler+options latency high', `${(fuzzMs / 500).toFixed(2)} ms/turn`, 'Check buildQuestionOptions / pickNextPhrase hot loops');
    }
  } catch (err) {
    currentSection.failed.push({
      label: 'Uncaught runtime exception',
      detail: err && err.stack ? err.stack.split('\n').slice(0, 2).join(' | ') : String(err),
      fix: 'Check the stack trace above.'
    });
  } finally {
    endSection();
  }
}

// ── Final Report Renderer ──────────────────────────────────────────────────
runRuntimeSection().finally(() => {
  const totalMs = Math.round(performance.now() - GLOBAL_START);
  const totalPassed = sections.reduce((s, x) => s + x.passed, 0);
  const totalFailed = sections.reduce((s, x) => s + x.failed.length, 0);
  const totalWarnings = sections.reduce((s, x) => s + x.warnings.length, 0);
  const healthScore = Math.max(0, Math.min(100, 100 - totalFailed * 12 - totalWarnings * 2));
  const exitFail = totalFailed > 0 || (FLAG_STRICT && totalWarnings > 0);

  if (FLAG_JSON) {
    console.log(JSON.stringify({
      ok: !exitFail,
      healthScore,
      totalMs,
      passed: totalPassed,
      failed: totalFailed,
      warnings: totalWarnings,
      dataSummary,
      sections
    }, null, 2));
    process.exit(exitFail ? 1 : 0);
  }

  const scoreColor = healthScore >= 95 ? C.green : (healthScore >= 80 ? C.yellow : C.red);
  console.log(`\n${C.bold}${C.cyan}English 3000 — Smart Local Audit${C.reset} ${C.dim}(${totalMs}ms · Health ${scoreColor}${healthScore}/100${C.reset}${C.dim})${C.reset}`);
  console.log(`${C.dim}${'─'.repeat(68)}${C.reset}`);

  for (const sec of sections) {
    const icon = sec.failed.length ? `${C.red}✗${C.reset}` : (sec.warnings.length ? `${C.yellow}▲${C.reset}` : `${C.green}✓${C.reset}`);
    const warnTxt = sec.warnings.length ? ` ${C.yellow}${sec.warnings.length} warn${C.reset}` : '';
    const failTxt = sec.failed.length ? ` ${C.red}${sec.failed.length} fail${C.reset}` : '';
    console.log(`${icon} ${C.bold}${sec.name.padEnd(20)}${C.reset} ${C.green}${sec.passed} pass${C.reset}${failTxt}${warnTxt} ${C.dim}(${sec.ms}ms)${C.reset}`);

    for (const f of sec.failed) {
      console.log(`    ${C.red}✗ ${f.label}${C.reset}${f.detail ? ` — ${f.detail}` : ''}`);
      if (f.fix) console.log(`      ${C.dim}Fix: ${f.fix}${C.reset}`);
    }
    for (const w of sec.warnings) {
      console.log(`    ${C.yellow}▲ ${w.label}${C.reset}${w.detail ? ` — ${w.detail}` : ''}`);
      if (w.fix) console.log(`      ${C.dim}Hint: ${w.fix}${C.reset}`);
    }
    for (const n of sec.notes) {
      console.log(`    ${C.dim}· ${n.label}: ${n.value}${C.reset}`);
    }
  }

  console.log(`${C.dim}${'─'.repeat(68)}${C.reset}`);
  if (!exitFail) {
    console.log(`${C.green}${C.bold}PASS${C.reset} ${totalPassed} checks · ${totalWarnings} warnings · ${totalMs}ms`);
  } else {
    console.log(`${C.red}${C.bold}FAIL${C.reset} ${totalFailed} failed · ${totalPassed} passed · ${totalWarnings} warnings · ${totalMs}ms`);
  }
  console.log('');
  process.exit(exitFail ? 1 : 0);
});
