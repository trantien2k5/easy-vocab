#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   English 3000 — Smart Local Bug Hunter & Regression Engine v3
   Zero-Token · Zero-Dependency · Fast (~1-1.5s)
   ═══════════════════════════════════════════════════════════════════════════
   Usage:
     node tests/check.js            # Full diagnostic dashboard + fix hints
     node tests/check.js --verbose  # Show every individual passing check
     node tests/check.js --strict   # Fail (exit 1) if any warning exists
     node tests/check.js --json     # Output structured JSON report
     node tests/check.js --no-color # Plain text output

   Layers:
     1. Static, Security, A11y, Encoding & Cross-Reference Intelligence
     2. Service Worker & PWA Subpath Contract Audit
     3. Linguistic & Semantic Data Intelligence (3000 phrases, fuzzy, Jaccard, IPA)
     4. Audio & Native Voice Engine Regression
     5. Full E2E Quiz Flow, Loader Races, DB Round-Trip & Multi-Scenario Fuzzer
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
  cyan: '\x1b[36m'
} : { reset: '', bold: '', dim: '', green: '', red: '', yellow: '', cyan: '' };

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

// ── File & NLP Helpers ──────────────────────────────────────────────────────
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
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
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

// ── Workspace Inventory (recursive for organized subfolders) ────────────────
function walkFiles(relDir, extRe, rootLen = relDir.length + 1) {
  const out = [];
  const full = path.join(ROOT, relDir);
  if (!fs.existsSync(full)) return out;
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const childRel = path.posix.join(relDir.replace(/\\/g, '/'), entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(childRel, extRe, rootLen));
    else if (extRe.test(entry.name)) out.push(childRel.slice(rootLen));
  }
  return out.sort();
}
const cssFiles = walkFiles('src/css', /\.css$/);
const jsFiles = walkFiles('src/js', /\.js$/);
const dataFiles = walkFiles('data', /\.js$/);
const iconFiles = fs.readdirSync(path.join(ROOT, 'assets/icons')).filter((f) => /\.(png|svg)$/i.test(f)).sort();
const html = readRel('index.html');
const htmlIdList = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
const htmlIds = new Set(htmlIdList);
const scriptSrcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
const localLinks = [...html.matchAll(/<link[^>]+href="([^"]+)"/g)]
  .map((m) => m[1])
  .filter((u) => !/^https?:|^data:/i.test(u));

// ═══════════════════════════════════════════════════════════════════════════
// 1. STATIC, SECURITY, A11Y, ENCODING & CROSS-REFERENCE INTELLIGENCE
// ═══════════════════════════════════════════════════════════════════════════
runSection('Static & Security', () => {
  // Syntax across all JS
  for (const f of jsFiles) new vm.Script(readRel(`src/js/${f}`), { filename: `src/js/${f}` });
  for (const f of dataFiles) new vm.Script(readRel(`data/${f}`), { filename: `data/${f}` });
  new vm.Script(readRel('sw.js'), { filename: 'sw.js' });
  check('JS syntax valid (app, data, SW)', true, `${jsFiles.length + dataFiles.length + 1} files`);

  // Encoding / UTF-8 mojibake / BOM check
  const allTextFiles = [
    'index.html', 'manifest.webmanifest', 'sw.js', 'README.md',
    ...cssFiles.map((f) => `src/css/${f}`),
    ...jsFiles.map((f) => `src/js/${f}`),
    ...dataFiles.map((f) => `data/${f}`)
  ];
  const encodingIssues = [];
  for (const rel of allTextFiles) {
    const content = readRel(rel);
    if (content.charCodeAt(0) === 0xFEFF) encodingIssues.push(`${rel}:BOM`);
    if (content.includes('\uFFFD')) encodingIssues.push(`${rel}:U+FFFD`);
    if (/Ã[\u0080-\u00BF]|â€[™“”–—]/.test(content)) encodingIssues.push(`${rel}:mojibake`);
  }
  check('Clean UTF-8 encoding (no BOM / mojibake / U+FFFD)', encodingIssues.length === 0, encodingIssues.join(', '));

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
    blurCount += (clean.match(/backdrop-filter\s*:/gi) || []).length;
  }
  check('CSS braces balanced', cssErrors.length === 0, cssErrors.join(', '));
  const undefVars = [...new Set(usedVars.filter((x) => !definedVars.has(x.split(':')[1])))];
  check('All CSS var(--*) defined', undefVars.length === 0, undefVars.join(', '));
  check('60fps mobile backdrop-filter budget (<= 4)', blurCount <= 4, `${blurCount} uses`);
  note('CSS blur budget', `${blurCount}/4 backdrop-filter rules`);

  // HTML structure, duplicate IDs, CSP & Accessibility
  const dupIds = htmlIdList.filter((id, idx) => htmlIdList.indexOf(id) !== idx);
  check('Zero duplicate id="..." in index.html', dupIds.length === 0, [...new Set(dupIds)].join(', '));
  const inlineHandlers = html.match(/\son[a-z]+\s*=/gi) || [];
  check('Zero inline event handlers (CSP-safe)', inlineHandlers.length === 0, inlineHandlers.join(', '));
  const missingScripts = scriptSrcs.filter((s) => !existsRel(s));
  check('All <script src> exist', missingScripts.length === 0, missingScripts.join(', '));
  const missingLinks = localLinks.filter((l) => !existsRel(l));
  check('All local <link href> exist', missingLinks.length === 0, missingLinks.join(', '));
  check('HTML has lang="vi" & viewport meta', /<html[^>]+lang="vi"/.test(html) && /name="viewport"/.test(html));

  // Accessibility: icon-only buttons without text should have aria-label
  const badA11yBtns = [];
  for (const m of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
    const attrs = m[1];
    const innerText = m[2].replace(/<[^>]+>/g, '').trim();
    if (!innerText && !/aria-label=/i.test(attrs) && !/title=/i.test(attrs)) {
      const idMatch = attrs.match(/id="([^"]+)"/);
      badA11yBtns.push(idMatch ? `#${idMatch[1]}` : attrs.trim().slice(0, 40));
    }
  }
  check('All icon-only buttons have aria-label', badA11yBtns.length === 0, badA11yBtns.join(', '), 'Add aria-label for screen readers');

  // Orphan JS/CSS detection
  const scriptSet = new Set(scriptSrcs);
  const linkSet = new Set(localLinks);
  check('Zero orphaned src/js files', jsFiles.every((f) => scriptSet.has(`src/js/${f}`)), jsFiles.filter((f) => !scriptSet.has(`src/js/${f}`)).join(', '));
  check('Zero orphaned src/css files', cssFiles.every((f) => linkSet.has(`src/css/${f}`)), cssFiles.filter((f) => !linkSet.has(`src/css/${f}`)).join(', '));

  // Cross-file DOM ID & el.* property verification (catches typos like el.quizPromtMain!)
  const stateJs = readRel('src/js/core/state.js');
  const pwaJs = readRel('src/js/core/pwa.js');
  const missingDomIds = [
    ...[...stateJs.matchAll(/\$\('([^']+)'\)/g)].map((m) => `state.js:#${m[1]}`),
    ...[...pwaJs.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => `pwa.js:#${m[1]}`)
  ].filter((x) => !htmlIds.has(x.split('#')[1]));
  check('All JS DOM IDs exist in index.html', missingDomIds.length === 0, missingDomIds.join(', '));

  const elBlockMatch = stateJs.match(/const el = \{([\s\S]*?)\n  \};/);
  const definedElProps = new Set();
  if (elBlockMatch) {
    for (const m of elBlockMatch[1].matchAll(/^\s{4}([a-zA-Z0-9_]+)\s*:/gm)) definedElProps.add(m[1]);
  }
  const badElRefs = [];
  for (const f of jsFiles) {
    if (f.endsWith('state.js')) continue;
    const code = stripJsComments(readRel(`src/js/${f}`));
    for (const m of code.matchAll(/\bel\.([a-zA-Z0-9_]+)\b/g)) {
      if (!definedElProps.has(m[1])) badElRefs.push(`${f}:el.${m[1]}`);
    }
  }
  check('All el.* property references exist in state.js', badElRefs.length === 0, [...new Set(badElRefs)].join(', '), 'Fix typo or add element to el in src/js/state.js');

  const hintBtn = html.match(/id="btnToggleHint"[\s\S]*?<\/button>/);
  check('#btnToggleHint has inner <span>', Boolean(hintBtn && hintBtn[0].includes('<span')));

  // Security, storage, strict-mode, clock leaks & race-condition timer smells
  const securityHits = [];
  const storageHits = [];
  const clockLeaks = [];
  const rawHtmlRisk = [];
  const varLeaks = [];
  const noStrict = [];
  const unguardedTimers = [];
  const exportedAppKeys = new Set();

  for (const f of jsFiles) {
    const raw = readRel(`src/js/${f}`);
    const code = stripJsComments(raw);
    if (!/'use strict'|"use strict"/.test(code)) noStrict.push(f);
    if (/\b(eval\s*\(|new\s+Function|document\.write)\b/.test(code)) securityHits.push(f);
    if (/\b(localStorage|sessionStorage)\b/.test(code)) storageHits.push(f);
    if (/^\s*var\s+/m.test(code)) varLeaks.push(f);
    if (['srs/scheduler.js', 'srs/turn-engine.js'].includes(f) && /\b(Date\.now|new\s+Date|performance\.now)\b/.test(code)) {
      clockLeaks.push(f);
    }
    for (const m of code.matchAll(/\.innerHTML\s*=\s*`([\s\S]*?)`/g)) {
      for (const exprM of m[1].matchAll(/\$\{([^}]+)\}/g)) {
        const expr = exprM[1].trim();
        if (/\.(phrase|meaning|meaningEn|exampleVi|label|short)\b/.test(expr) && !/escapeHtml|formatExample/.test(expr)) {
          rawHtmlRisk.push(`${f}: \${${expr}}`);
        }
      }
    }
    // Check Object.assign(App, { ... }) duplicate exports
    for (const m of code.matchAll(/Object\.assign\(\s*App\s*,\s*\{([\s\S]*?)\}\s*\)/g)) {
      const keys = m[1].split(',').map((s) => s.trim().split(':')[0].trim()).filter((k) => /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k));
      for (const k of keys) exportedAppKeys.add(k);
    }
    // Smart check: flag bare setTimeout inside quiz.js/audio.js not stored in a timer var or guarded
    if (f === 'quiz.js' || f === 'audio.js') {
      raw.split(/\r?\n/).forEach((line, i) => {
        const trimmed = line.trim();
        if (/^(\/\/|\*)/.test(trimmed)) return;
        if (/^setTimeout\(/.test(trimmed)) {
          // Ignore safe voice-refresh timers (setTimeout(load, ...))
          if (/^setTimeout\(load,\s*\d+\)/.test(trimmed)) return;
          // Inspect next 2 lines for questionToken / seq guard
          const ctxLines = raw.split(/\r?\n/).slice(i, i + 4).join(' ');
          if (!/questionToken|speakSeq|pairSeq|seq\s*===|qToken/.test(ctxLines)) {
            unguardedTimers.push(`${f}:${i + 1}`);
          }
        }
      });
    }
  }
  check("All src/js modules use 'use strict'", noStrict.length === 0, noStrict.join(', '));
  check('Zero var declarations (modern const/let)', varLeaks.length === 0, varLeaks.join(', '));
  check('Zero eval / new Function / document.write', securityHits.length === 0, securityHits.join(', '));
  check('Zero localStorage / sessionStorage usage', storageHits.length === 0, storageHits.join(', '));
  check('100% turn-based scheduler (zero clock APIs)', clockLeaks.length === 0, clockLeaks.join(', '));
  check('All template innerHTML data interpolations escaped', rawHtmlRisk.length === 0, rawHtmlRisk.slice(0, 4).join(' | '));
  if (unguardedTimers.length) {
    warn('Bare setTimeout in quiz/audio without token guard', unguardedTimers.join(', '), 'Assign timer ID & clear/guard by token or seq');
  } else {
    check('Zero unguarded bare setTimeout in quiz.js/audio.js', true);
  }
  check('Anti-selection CSS active (inputs selectable)', /user-select:\s*none/.test(readRel('src/css/core/base.css')) && /input[\s\S]*user-select:\s*text/.test(readRel('src/css/core/base.css')));

  // Stale 1400 / 14 chủ đề UI text check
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
  check('Zero stale 1400/14 UI strings', stale.length === 0, stale.join(', '));
  note('App API exports', `${exportedAppKeys.size} functions/refs`);
});

// ═══════════════════════════════════════════════════════════════════════════
// 2. SERVICE WORKER & PWA SUBPATH CONTRACT AUDIT
// ═══════════════════════════════════════════════════════════════════════════
runSection('PWA & SW Contract', () => {
  const manifest = JSON.parse(readRel('manifest.webmanifest'));
  const missingIcons = (manifest.icons || []).map((i) => i.src).filter((s) => !existsRel(s));
  check('manifest.webmanifest valid JSON & icons exist', missingIcons.length === 0, missingIcons.join(', '));
  check('manifest uses relative start_url & scope', /^\.\//.test(manifest.start_url || '') && /^\.\//.test(manifest.scope || ''), `start=${manifest.start_url}, scope=${manifest.scope}`);
  check('manifest display === standalone', manifest.display === 'standalone', manifest.display);

  const swCode = readRel('sw.js');
  const events = new Set();
  const swCtx = {
    self: { addEventListener: (ev) => events.add(ev), skipWaiting() {}, clients: { claim() {} } },
    caches: {}, fetch() {}, URL
  };
  vm.createContext(swCtx);
  vm.runInContext(swCode + '\n;globalThis.__ASSETS = PRECACHE_ASSETS; globalThis.__CACHE = CACHE_NAME;', swCtx);
  const precacheRaw = swCtx.__ASSETS || [];
  const absPaths = precacheRaw.filter((p) => !p.startsWith('./'));
  check('SW registers install, activate, fetch handlers', events.has('install') && events.has('activate') && events.has('fetch'));
  check('SW precache uses 100% relative ./ paths (GH Pages safe)', absPaths.length === 0, absPaths.join(', '));

  const precache = precacheRaw.map((a) => a.replace(/^\.\//, ''));
  const missingCached = precache.filter((p) => p && !existsRel(p));
  check('SW precached assets all exist on disk', missingCached.length === 0, missingCached.join(', '));

  const precacheSet = new Set(precache);
  const mustCache = [
    'index.html', 'manifest.webmanifest',
    ...cssFiles.map((f) => `src/css/${f}`),
    ...jsFiles.map((f) => `src/js/${f}`),
    ...dataFiles.map((f) => `data/${f}`),
    ...iconFiles.map((f) => `assets/icons/${f}`)
  ];
  const uncached = mustCache.filter((f) => !precacheSet.has(f));
  check('SW precache covers 100% of app files', uncached.length === 0, uncached.join(', '));
  check('SW guards GET & http(s) protocol', /req\.method\s*!==\s*'GET'/.test(swCode) && /url\.protocol\s*!==\s*'http:'/.test(swCode));
  check('SW cleans old cache versions on activate', /startsWith\('toeic1400-cache-'\)/.test(swCode) && /caches\.delete/.test(swCode));
  check('SW supports message handshake (SKIP_WAITING & GET_VERSION)', events.has('message') && /SKIP_WAITING/.test(swCode) && /GET_VERSION/.test(swCode));
  check('SW waits for user update when already active', /if\s*\(\s*!self\.registration\.active\s*\)\s*\{\s*await\s+self\.skipWaiting\(\)/.test(swCode));
  check('SW precaches with cache: no-cache', /cache:\s*'no-cache'/.test(swCode));

  const pwaCode = readRel('src/js/core/pwa.js');
  check('PWA registers SW with updateViaCache: none & handles controllerchange', /updateViaCache:\s*'none'/.test(pwaCode) && /controllerchange/.test(pwaCode));
  check('PWA checks updates on visibilitychange & online', /visibilitychange/.test(pwaCode) && /addEventListener\('online'/.test(pwaCode));
  check('PWA exposes update banner & pull-to-refresh handlers', /btnApplyUpdate/.test(pwaCode) && /btnCheckUpdate/.test(pwaCode) && /pullRefreshPill/.test(pwaCode));

  const examCode = readRel('src/js/exam/exam.js');
  check('openExam awaits runtime.readyPromise before answering', /if\s*\(\s*runtime\s*&&\s*!runtime\.dbReady\s*&&\s*runtime\.readyPromise\s*\)\s*\{\s*await\s+runtime\.readyPromise/.test(examCode));
  const appCode = readRel('src/js/app.js');
  check('App refreshes daily streak on visibilitychange/focus resume', /syncStreakOnResume/.test(appCode) && /visibilitychange/.test(appCode) && /addEventListener\('focus'/.test(appCode));
  note('SW cache version', swCtx.__CACHE);
});

// ═══════════════════════════════════════════════════════════════════════════
// 3. LINGUISTIC & SEMANTIC DATA INTELLIGENCE (3,000 PHRASES)
// ═══════════════════════════════════════════════════════════════════════════
runSection('Data & Semantics', () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(readRel('data/registry.js'), ctx, { filename: 'data/registry.js' });
  const manifest = ctx.window.TOEIC_MANIFEST || [];
  const cats = ctx.window.TOEIC_CATEGORIES || {};
  const tiers = ctx.window.TOEIC_TIERS || {};
  check('5 tiers & 30 categories registered', Object.keys(tiers).length === 5 && manifest.length === 30);

  let expectedId = 1;
  let totalDataBytes = sizeRel('data/registry.js');
  let maxChunk = { file: '', bytes: 0 };
  const manifestFiles = new Set(['registry.js', 'exam/sample.js']);
  for (const m of manifest) {
    manifestFiles.add(m.file.replace(/^data\//, ''));
    if (!existsRel(m.file)) { check(`Exists ${m.file}`, false); continue; }
    const b = sizeRel(m.file);
    totalDataBytes += b;
    if (b > maxChunk.bytes) maxChunk = { file: m.file, bytes: b };
    const before = ctx.window.TOEIC_PHRASES.length;
    vm.runInContext(readRel(m.file), ctx, { filename: m.file });
    const added = ctx.window.TOEIC_PHRASES.length - before;
    check(`Cat ${m.key} === ${m.count} @ ID ${expectedId}`, added === m.count && m.startId === expectedId && Boolean(cats[m.key]), `${m.file}: n=${added}, start=${m.startId}`);
    expectedId += m.count;
  }

  check('Zero orphaned data/*.js files', dataFiles.every((f) => manifestFiles.has(f)), dataFiles.filter((f) => !manifestFiles.has(f)).join(', '));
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
    seenFuzzy.set(fk, [...(seenFuzzy.get(fk) || []), `${p.id}:${p.phrase}`]);
    const vk = p.meaning.toLowerCase().trim();
    seenVi.set(vk, [...(seenVi.get(vk) || []), p.phrase]);
    const ek = p.meaningEn.toLowerCase().trim();
    seenEn.set(ek, [...(seenEn.get(ek) || []), p.phrase]);
    if (p._excludePhrases && p._excludePhrases.length) unresolvedEx.push(`${p.id}:${p.phrase}`);
  }

  const fuzzyDups = [...seenFuzzy.entries()].filter(([, arr]) => arr.length > 1);
  const dupVi = [...seenVi.entries()].filter(([, arr]) => arr.length > 1);
  const dupEn = [...seenEn.entries()].filter(([, arr]) => arr.length > 1);

  check('Zero format/HTML/whitespace/cloze errors', fmtErr.length === 0, fmtErr.slice(0, 5).join(', '));
  check('Zero exact duplicate phrases', dupExact.length === 0, dupExact.slice(0, 5).join(', '));
  check('Zero exact duplicate Vietnamese meanings', dupVi.length === 0, dupVi.slice(0, 3).map(([k, a]) => `"${k}"=[${a.join(',')}]`).join(' | '));
  check('Zero exact duplicate English meanings', dupEn.length === 0, dupEn.slice(0, 3).map(([k, a]) => `"${k}"=[${a.join(',')}]`).join(' | '));
  check('Zero fuzzy near-duplicate phrases', fuzzyDups.length === 0, fuzzyDups.slice(0, 4).map(([, a]) => a.join(' vs ')).join(' | '));
  if (ipaWarn.length) warn('Unusual IPA entries', ipaWarn.slice(0, 5).join(', '));
  if (clozeWarn.length) warn('Very short cloze blanks', clozeWarn.slice(0, 5).join(', '));
  if (unresolvedEx.length) warn('Unresolved excludePhrases', `${unresolvedEx.length} entries`);

  // Same-category Jaccard overlap check on Vietnamese meanings
  const byCatPos = new Map();
  for (const p of all) {
    const key = `${p.category}|${p.pos}`;
    if (!byCatPos.has(key)) byCatPos.set(key, []);
    byCatPos.get(key).push({ p, tokens: tokenizeMeaning(p.meaning) });
  }
  const overlaps = [];
  for (const group of byCatPos.values()) {
    for (let i = 0; i < group.length; i++) {
      if (group[i].tokens.size < 3) continue;
      for (let j = i + 1; j < group.length; j++) {
        if (group[j].tokens.size < 3) continue;
        const sim = jaccard(group[i].tokens, group[j].tokens);
        if (sim >= 0.85) overlaps.push(`${group[i].p.phrase} ~ ${group[j].p.phrase} (${Math.round(sim * 100)}%)`);
      }
    }
  }
  check('Zero high meaning overlaps (>=85% Jaccard in same cat+pos)', overlaps.length === 0, overlaps.slice(0, 4).join(' | '));

  note('Data bundle', `${Math.round(totalDataBytes / 1024)} KB (max chunk: ${path.basename(maxChunk.file)} ${Math.round(maxChunk.bytes / 1024)} KB)`);
  note('POS balance', Object.entries(posCounts).map(([k, v]) => `${k}:${v}`).join('  '));
  note('Tier balance', Object.entries(tierCounts).map(([k, v]) => `${k}:${v}`).join('  '));
});

// ═══════════════════════════════════════════════════════════════════════════
// 4. AUDIO & NATIVE VOICE ENGINE REGRESSION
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
  vm.runInContext(readRel('src/js/core/audio.js'), ctx, { filename: 'src/js/core/audio.js' });
  const Audio = ctx.window.ToeicAudio;

  const bestAuto = Audio.pickBestVoice({ voiceAccent: 'auto', voiceURI: 'auto' });
  check('Ranks Multilingual Online Natural highest', Boolean(bestAuto && /Ava/i.test(bestAuto.name)), bestAuto && bestAuto.name);
  const bestGB = Audio.pickBestVoice({ voiceAccent: 'en-GB', voiceURI: 'auto' });
  check('Respects en-GB accent preference', Boolean(bestGB));
  win.navigator.onLine = false;
  const bestOff = Audio.pickBestVoice({ voiceAccent: 'auto', voiceURI: 'auto' });
  check('Switches to local voice when offline', Boolean(bestOff && bestOff.localService === true));
  win.navigator.onLine = true;

  // speakPair cancelled by stop()
  Audio.speakPair('hello', 'hello world', { autoSpeakExample: true });
  for (const [id, cb] of [...timers.entries()]) { timers.delete(id); cb(); }
  Audio.stop();
  for (const [id, cb] of [...timers.entries()]) { timers.delete(id); cb(); }
  check('stop() cancels delayed speakPair example timer', spoken.length === 1 && clearedCount >= 1);
});

// ═══════════════════════════════════════════════════════════════════════════
// 5. E2E QUIZ FLOW, LOADER RACES, DB ROUND-TRIP & MULTI-SCENARIO FUZZER
// ═══════════════════════════════════════════════════════════════════════════
async function runRuntimeSection() {
  beginSection('E2E, DB & Fuzzer');
  try {
    function makeEl(tag = 'div') {
      const node = {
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
      return node;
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

    // 1. Lazy loader edge cases
    check('Lazy boot loads 100 phrases', vmCtx.window.TOEIC_PHRASES.length === 100 && !loader.isAllLoaded());
    check('Unloaded categories show 0/100 (not 0/1)', (() => { App.renderProgress(); return !App.el.catProgressList.innerHTML.includes('>0/1<'); })());
    check('loadCategory(unknown) returns false safely', (await loader.loadCategory('nope')) === false);
    check('loadCategoryForId(99999) returns false safely', (await loader.loadCategoryForId(99999)) === false);
    check('Duplicate loadCategory(meeting) keeps 100 phrases', (await loader.loadCategory('meeting')) === true && App.PHRASES.length === 100);
    check('Duplicate registerPhrases adds 0', App.registerPhrases(App.PHRASES.slice(0, 10)) === 0 && App.PHRASES.length === App.SEARCH_INDEX.length);

    // 2. Offline retry & blank-quiz guard (tests the settled inFlight fix!)
    simulateOfflineFail = true;
    await App.openQuiz(2505);
    check('Offline forcedPhraseId keeps quiz closed safely', !App.runtime.quizOpen && !App.el.quizView.classList.contains('open'));
    App.switchTab('list');
    // Let the failed offline batch settle cleanly before testing online retry
    await new Promise((resolve) => setImmediate(resolve));
    check('Offline list tab still renders loaded subset (no hang)', App.el.vocabResultMeta.textContent !== 'Đang tải kho từ...');
    simulateOfflineFail = false;

    // 3. Sheet rapid close -> reopen race
    pendingTimers.clear();
    App.openSheet(App.el.settingsSheet);
    App.closeAllSheets();
    App.openSheet(App.el.settingsSheet);
    for (const [id, t] of [...pendingTimers.entries()]) { pendingTimers.delete(id); t.cb(); }
    check('Rapid close->reopen sheet stays visible', !App.el.settingsSheet.hidden && !App.el.sheetBackdrop.hidden);
    App.closeAllSheets();

    // 4. Concurrent double loadAll() must yield exactly 3000 unique phrases
    const loadStart = performance.now();
    await Promise.all([loader.loadAll(), loader.loadAll()]);
    const loadAllMs = Math.round(performance.now() - loadStart);
    check('Concurrent loadAll() loads 3000 unique phrases (retries failed tech)', loader.isAllLoaded() && App.PHRASES.length === 3000 && App.PHRASES.length === App.SEARCH_INDEX.length, `${App.PHRASES.length}`);

    // 5. Full E2E Quiz Flow across ALL 3 question directions (from Home tab)
    App.switchTab('home');
    let e2eOk = true;
    await App.openQuiz(1);
    for (const dir of ['en2vi', 'vi2en', 'cloze']) {
      App.state.settings.direction = dir;
      App.loadQuestion(dir === 'en2vi' ? 1 : (dir === 'vi2en' ? 2 : 3));
      const q = App.runtime.currentQ;
      if (!q || !q.options || q.options.length !== 4) { e2eOk = false; break; }
      const optBtns = (App.el.quizOptions.innerHTML.match(/class="option-btn"/g) || []).length;
      if (optBtns !== 4 || !App.el.quizPromptMain.textContent && !App.el.quizPromptMain.innerHTML) { e2eOk = false; break; }
      App.handleOptionSelect(q.phrase.id);
      if (!App.runtime.answered || !App.el.feedbackSheet.classList.contains('is-correct')) { e2eOk = false; break; }
      App.handleNextQuestion();
      if (App.runtime.answered) { e2eOk = false; break; }
    }
    App.state.settings.direction = 'mixed';
    App.closeQuiz();
    check('E2E quiz flow (en2vi, vi2en, cloze -> feedback -> next -> close)', e2eOk && !App.runtime.quizOpen && App.el.tabBar.classList.contains('tab-hidden') === false);

    // 6. Progress, Home & Diacritic Search renders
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

    // Helper reset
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

    // 7. Full DB round-trip test (commit -> export -> clear -> import -> hydrate)
    await DB.clearAll();
    resetState();
    App.applyTurnAnswer(1, true, 'en2vi');
    App.applyTurnAnswer(2, true, 'vi2en');
    App.applyTurnAnswer(2, false, 'en2vi');
    const hist = await DB.getRecentHistory(5);
    const backup = await DB.exportBackup(App.getProgressPayload(), { ...App.state.settings });
    check('DB getRecentHistory returns ascending order', hist.length === 3 && hist[0].turn === 1 && hist[2].turn === 3);
    check('DB exportBackup matches schema', backup.schema === 'toeic1000-indexeddb-v1' && backup.words.length === 2);

    let rejectedBad = false;
    try { await DB.importBackup({ schema: 'wrong' }); } catch (_) { rejectedBad = true; }
    check('DB importBackup rejects invalid schema without clearing', rejectedBad && (await DB.getStats()).wordCount === 2);

    await DB.clearAll();
    await DB.importBackup(backup);
    await App.hydrateFromIndexedDB();
    check('DB full export->clear->import->hydrate round-trip exact', App.state.turn === 3 && App.state.words[1].level === 1 && App.state.words[2].level === 0 && App.state.words[2].wrong === 1);

    // 8. 5-level mastery & Leech backoff
    resetState();
    const intervals = [];
    for (let k = 1; k <= 5; k++) intervals.push(App.applyTurnAnswer(1, true, 'vi2en').interval);
    const w1 = App.state.words[1];
    check('5 consecutive right => Lv.5 & monotonic intervals', w1.level === 5 && w1.streak === 5 && intervals.every((v, i) => i === 0 || v > intervals[i - 1]));
    const leech = [];
    for (let k = 1; k <= 8; k++) leech.push(App.applyTurnAnswer(1, false, 'en2vi').interval);
    check('Leech backoff clamps ease=1.3, recentErrors=5, resets Lv.0', w1.level === 0 && w1.ease === 1.3 && w1.recentErrors === 5 && leech[7] >= leech[0]);

    // 9. Fuzz A: Beginner 200 turns (60% acc)
    resetState();
    let begErr = 0; const begCats = new Set();
    for (let i = 0; i < 200; i++) {
      const p = App.pickNextPhrase();
      if (!p) { begErr++; break; }
      begCats.add(p.category);
      App.applyTurnAnswer(p.id, i % 5 < 3, App.resolveDirection(App.state.words[p.id]));
    }
    check('Fuzz A (200t, 60% acc): no stall & diverse categories', begErr === 0 && begCats.size >= 20, `${begCats.size} cats`);

    // 10. Fuzz B: Intermediate 500 turns (75% acc)
    resetState();
    let lastId = null; let repeats = 0; let badOpts = 0; let dupOpts = 0; let badScores = 0;
    const seenIds = new Set(); const seenCats = new Set();
    const pStart = performance.now();
    for (let i = 0; i < 500; i++) {
      const p = App.pickNextPhrase();
      if (!p || !p.id) { check('Fuzz B valid pick', false, `turn=${i}`); break; }
      if (!Number.isFinite(App.computeReviewPriority(p, App.state.words[p.id], App.state.turn + 1))) badScores++;
      if (p.id === lastId) repeats++;
      lastId = p.id;
      seenIds.add(p.id); seenCats.add(p.category);
      const dir = App.resolveDirection(App.state.words[p.id]);
      const opts = App.buildQuestionOptions(p);
      if (opts.length !== 4 || opts.filter((o) => o.id === p.id).length !== 1) badOpts++;
      const texts = opts.map((o) => (dir === 'en2vi' ? o.meaning : o.phrase).toLowerCase().trim());
      if (new Set(texts).size !== 4) dupOpts++;
      App.applyTurnAnswer(p.id, i % 4 !== 0, dir);
    }
    const fuzzMs = Math.round(performance.now() - pStart);
    check('Fuzz B (500t, 75% acc): 0 repeats/badOpts/dupOpts/NaN', repeats === 0 && badOpts === 0 && dupOpts === 0 && badScores === 0);
    check('Fuzz B (500t): visits 30/30 categories & >=100 phrases', seenCats.size === 30 && seenIds.size >= 100, `cats=${seenCats.size}/30, unique=${seenIds.size}`);

    // 11. Fuzz C: Mastery 300 turns (100% acc)
    resetState();
    let graduated = 0; let lv4Violations = 0;
    for (let i = 0; i < 300; i++) {
      const p = App.pickNextPhrase();
      const ws = App.state.words[p.id];
      const dir = App.resolveDirection(ws);
      if (ws.level === 4 && dir !== 'vi2en') lv4Violations++;
      if (App.applyTurnAnswer(p.id, true, dir).graduated) graduated++;
    }
    check('Fuzz C (300t, 100% acc): Lv.4 ALWAYS forces vi2en & graduates', lv4Violations === 0 && graduated >= 10, `grad=${graduated}, viol=${lv4Violations}`);

    // 12. Single-item pool & adversarial backup
    App.runtime.practicePoolIds = new Set([42]);
    check('Single-item practicePoolIds returns exact phrase', App.pickNextPhrase()?.id === 42);
    App.runtime.practicePoolIds = null;

    await DB.importBackup({
      schema: 'toeic1000-indexeddb-v1',
      progress: { turn: -999, totalCorrect: NaN, streak: Infinity, bestStreak: 1e9 },
      settings: { direction: '<script>', theme: 'neon', voiceAccent: 'mars', voiceURI: 'x'.repeat(500) },
      words: [
        { id: 1, seen: 5, correct: 5, wrong: 0, streak: 5, level: 5 },
        { id: 1, seen: 10, correct: 5, wrong: 5, streak: 0, level: 0 },
        { id: -5, seen: 1 }, { id: 999999, seen: 1 }, null, 'garbage'
      ],
      history: [{ turn: 1, phraseId: 1, isCorrect: 'yes', direction: 'bogus', newLevel: 99 }, { turn: -1, phraseId: 1 }]
    });
    await App.hydrateFromIndexedDB();
    const s = App.state.settings;
    check('Adversarial backup sanitized safely', s.direction === 'mixed' && s.theme === 'auto' && s.voiceAccent === 'auto' && s.voiceURI === 'auto' && App.state.turn === 0 && App.state.words[1].level === 0);

    // 13. Daily Streak (Fake Clock + Midnight Rollover + !dbReady race guard)
    const RealDate = vmCtx.Date;
    let fakeNowMs = new RealDate(2026, 11, 20, 10, 0, 0).getTime();
    function FakeDate(...args) {
      if (args.length === 0) return new RealDate(fakeNowMs);
      return new RealDate(...args);
    }
    FakeDate.now = () => fakeNowMs;
    FakeDate.parse = RealDate.parse;
    FakeDate.UTC = RealDate.UTC;
    vmCtx.Date = FakeDate;
    try {
      const savedReady = App.runtime.dbReady;
      const savedStreak = { ...App.runtime.dailyStreak };

      // Guard: !dbReady must NOT overwrite daily_streak
      App.runtime.dbReady = false;
      App.runtime.dailyStreak = { count: 7, best: 7, lastDate: '2026-12-19' };
      const blockedWrite = App.recordDailyActivity();
      check('Streak ignores write when dbReady === false', blockedWrite === false && App.runtime.dailyStreak.count === 7 && App.runtime.dailyStreak.lastDate === '2026-12-19');

      // Day 1 fresh start
      App.runtime.dbReady = true;
      App.runtime.dailyStreak = { count: 0, best: 0, lastDate: '' };
      const d1First = App.recordDailyActivity();
      const d1Second = App.recordDailyActivity();
      const d1Eff = App.getEffectiveDailyStreak();
      check('Streak day 1 increments once & sets doneToday', d1First === true && d1Second === false && d1Eff.count === 1 && d1Eff.best === 1 && d1Eff.doneToday === true);

      // Day 2 rollover (midnight passed, not studied yet -> pending)
      fakeNowMs = new RealDate(2026, 11, 21, 0, 5, 0).getTime();
      const d2Before = App.getEffectiveDailyStreak();
      App.renderHome();
      check('Streak day 2 rollover switches to is-pending', d2Before.count === 1 && d2Before.doneToday === false && App.el.homeStreakPill.classList.contains('is-pending') && !App.el.homeStreakPill.classList.contains('is-lit'));

      // Day 2 after study -> count 2, lit
      App.recordDailyActivity();
      const d2After = App.getEffectiveDailyStreak();
      App.renderHome();
      check('Streak day 2 after study increments to 2 & lights flame', d2After.count === 2 && d2After.best === 2 && d2After.doneToday === true && App.el.homeStreakPill.classList.contains('is-lit'));

      // Skip day 3 -> Day 4 resets count to 0 (pending cleared), preserves best=2
      fakeNowMs = new RealDate(2026, 11, 23, 9, 0, 0).getTime();
      const d4Before = App.getEffectiveDailyStreak();
      check('Streak resets to 0 after missing a full day, keeps best', d4Before.count === 0 && d4Before.best === 2 && d4Before.doneToday === false);
      App.recordDailyActivity();
      const d4After = App.getEffectiveDailyStreak();
      check('Streak restarts at 1 after miss, preserves best=2', d4After.count === 1 && d4After.best === 2 && d4After.doneToday === true);

      // Day 4 corrupted best < count gets clamped safely
      App.runtime.dailyStreak = { count: 6, best: 2, lastDate: '2026-12-23' };
      const hotEff = App.getEffectiveDailyStreak();
      App.renderHome();
      check('Streak >=5 activates is-hot & clamps best >= count', hotEff.best === 6 && App.el.homeStreakPill.classList.contains('is-hot'));

      App.runtime.dbReady = savedReady;
      App.runtime.dailyStreak = savedStreak;
    } finally {
      vmCtx.Date = RealDate;
    }

    // 14. TOEIC 1400 focus scope & Listening quiz mode
    resetState();
    App.state.settings.studyScope = 'toeic';
    let toeicScopeViol = 0;
    for (let i = 0; i < 40; i++) {
      const p = App.pickNextPhrase();
      if (!p || p.id > 1400) toeicScopeViol++;
      App.applyTurnAnswer(p.id, true, 'en2vi');
    }
    check('TOEIC 1400 studyScope strictly stays within ID 1..1400', toeicScopeViol === 0, `violations=${toeicScopeViol}`);

    App.state.settings.direction = 'listening';
    check('resolveDirection returns listening when selected', App.resolveDirection(App.state.words[1]) === 'listening');
    App.state.settings.studyScope = 'all';
    App.state.settings.direction = 'mixed';

    // 15. Real-world no-hint default & on-demand guide toggle
    check('showGuides defaults to false (real-world mode)', App.createDefaultSettings().showGuides === false);
    const examSrc = readRel('src/js/exam/exam.js');
    check('Exam guide toggle wired cleanly with analyzeExamQuestion', /analyzeExamQuestion/.test(examSrc) && /btnExamHint/.test(examSrc) && /examGuideBox/.test(examSrc));

    note('Lazy boot', `${bootMs} ms`);
    note('loadAll (3000)', `${loadAllMs} ms`);
    note('Render Home+Prog', `${renderMs} ms`);
    note('Diacritic search', `${searchMs} ms`);
    note('500-turn fuzz', `${fuzzMs} ms (${(fuzzMs / 500).toFixed(2)} ms/turn)`);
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

// ── Final Dashboard Renderer ────────────────────────────────────────────────
runRuntimeSection().finally(() => {
  const totalMs = Math.round(performance.now() - GLOBAL_START);
  const totalPassed = sections.reduce((s, x) => s + x.passed, 0);
  const totalFailed = sections.reduce((s, x) => s + x.failed.length, 0);
  const totalWarnings = sections.reduce((s, x) => s + x.warnings.length, 0);
  const healthScore = Math.max(0, Math.min(100, 100 - totalFailed * 12 - totalWarnings * 2));
  const exitFail = totalFailed > 0 || (FLAG_STRICT && totalWarnings > 0);

  if (FLAG_JSON) {
    console.log(JSON.stringify({ ok: !exitFail, healthScore, totalMs, passed: totalPassed, failed: totalFailed, warnings: totalWarnings, sections }, null, 2));
    process.exit(exitFail ? 1 : 0);
  }

  const scoreColor = healthScore >= 95 ? C.green : (healthScore >= 80 ? C.yellow : C.red);
  console.log(`\n${C.bold}${C.cyan}English 3000 — Smart Local Bug Hunter v3${C.reset} ${C.dim}(${totalMs}ms · Health ${scoreColor}${healthScore}/100${C.reset}${C.dim})${C.reset}`);
  console.log(`${C.dim}${'─'.repeat(70)}${C.reset}`);

  for (const sec of sections) {
    const icon = sec.failed.length ? `${C.red}✗${C.reset}` : (sec.warnings.length ? `${C.yellow}▲${C.reset}` : `${C.green}✓${C.reset}`);
    const failTxt = sec.failed.length ? ` ${C.red}${sec.failed.length} fail${C.reset}` : '';
    const warnTxt = sec.warnings.length ? ` ${C.yellow}${sec.warnings.length} warn${C.reset}` : '';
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

  console.log(`${C.dim}${'─'.repeat(70)}${C.reset}`);
  if (!exitFail) {
    console.log(`${C.green}${C.bold}PASS${C.reset} ${totalPassed} checks · ${totalWarnings} warnings · ${totalMs}ms\n`);
  } else {
    console.log(`${C.red}${C.bold}FAIL${C.reset} ${totalFailed} failed · ${totalPassed} passed · ${totalWarnings} warnings · ${totalMs}ms\n`);
  }
  process.exit(exitFail ? 1 : 0);
});
