// TOEIC 1400 — Category Registry, Canonical ID Manifest & Lazy Rolling Loader
// Mỗi mục được nạp theo dạng tuple chuẩn:
// [phrase, ipa, meaningVi, meaningEn, pos, exampleEn, exampleVi, excludePhrases?]

window.TOEIC_CATEGORIES = {
  meeting:   { label: 'Hội họp & Dự án',     short: 'Hội họp',    color: '#007AFF', tier: 'core' },
  contract:  { label: 'Hợp đồng & Pháp lý',  short: 'Hợp đồng',   color: '#5856D6', tier: 'core' },
  finance:   { label: 'Tài chính & Kế toán', short: 'Tài chính',  color: '#34C759', tier: 'core' },
  hr:        { label: 'Nhân sự & Tuyển dụng',short: 'Nhân sự',    color: '#FF9500', tier: 'core' },
  office:    { label: 'Văn phòng & Vận hành',short: 'Vận hành',   color: '#00C7BE', tier: 'core' },
  customer:  { label: 'Khách hàng & Dịch vụ',short: 'Khách hàng', color: '#FF2D55', tier: 'core' },
  shipping:  { label: 'Kho vận & Mua sắm',   short: 'Kho vận',    color: '#AF52DE', tier: 'core' },
  marketing: { label: 'Tiếp thị & Kinh doanh',short: 'Tiếp thị',  color: '#FF6B35', tier: 'core' },
  travel:    { label: 'Công tác & Sự kiện',  short: 'Công tác',   color: '#32ADE6', tier: 'core' },
  grammar:   { label: 'Cụm giới từ & Thành ngữ', short: 'Giới từ', color: '#8E8E93', tier: 'core' },
  // ── 4 Chủ đề điểm cao TOEIC Band 750–950+ (IDs 1001–1400, giữ nguyên ID 1–1000) ──
  advanced:  { label: 'Từ vựng nâng cao',     short: '750+ Nâng cao', color: '#4F46E5', tier: 'high' },
  traps:     { label: 'Bẫy Part 5/6 kinh điển', short: 'Bẫy P5/6',     color: '#DC2626', tier: 'high' },
  notices:   { label: 'Thông báo & Email Part 7', short: 'Email P7',   color: '#0D9488', tier: 'high' },
  analytics: { label: 'Số liệu, Xanh & Công nghệ', short: 'Số liệu',   color: '#CA8A04', tier: 'high' }
};

// Manifest cố định để giữ nguyên ID 1..1400 bất kể thứ tự tải cuốn chiếu
window.TOEIC_MANIFEST = [
  { key: 'meeting',   file: 'data/cat_01_meeting.js',   count: 100, startId: 1 },
  { key: 'contract',  file: 'data/cat_02_contract.js',  count: 100, startId: 101 },
  { key: 'finance',   file: 'data/cat_03_finance.js',   count: 100, startId: 201 },
  { key: 'hr',        file: 'data/cat_04_hr.js',        count: 100, startId: 301 },
  { key: 'office',    file: 'data/cat_05_office.js',    count: 100, startId: 401 },
  { key: 'customer',  file: 'data/cat_06_customer.js',  count: 100, startId: 501 },
  { key: 'shipping',  file: 'data/cat_07_shipping.js',  count: 100, startId: 601 },
  { key: 'marketing', file: 'data/cat_08_marketing.js', count: 100, startId: 701 },
  { key: 'travel',    file: 'data/cat_09_travel.js',    count: 100, startId: 801 },
  { key: 'grammar',   file: 'data/cat_10_grammar.js',   count: 100, startId: 901 },
  { key: 'advanced',  file: 'data/cat_11_advanced.js',  count: 100, startId: 1001 },
  { key: 'traps',     file: 'data/cat_12_traps.js',     count: 100, startId: 1101 },
  { key: 'notices',   file: 'data/cat_13_notices.js',   count: 100, startId: 1201 },
  { key: 'analytics', file: 'data/cat_14_analytics.js', count: 100, startId: 1301 }
];

window.TOEIC_TOTAL_PHRASES = window.TOEIC_MANIFEST.reduce((s, m) => s + m.count, 0);

window.TOEIC_MANIFEST_MAP = {};
for (const entry of window.TOEIC_MANIFEST) {
  window.TOEIC_MANIFEST_MAP[entry.key] = entry;
}

window.TOEIC_RAW_GROUPS = [];
window.TOEIC_PHRASES = [];
window.TOEIC_LOADED_KEYS = new Set();
window.TOEIC_PHRASE_TO_ID = new Map();
const _pendingExcludeByObj = [];
let _onCategoryUnpacked = null;

function _unpackCategoryTuples(categoryKey, tuples) {
  const meta = window.TOEIC_MANIFEST_MAP[categoryKey];
  if (!meta) return [];
  if (window.TOEIC_LOADED_KEYS.has(categoryKey)) return [];
  window.TOEIC_LOADED_KEYS.add(categoryKey);

  const newlyAdded = [];
  for (let i = 0; i < tuples.length; i++) {
    const item = tuples[i];
    const [phrase, ipa, meaning, meaningEn, pos, example, exampleVi, excludePhrases] = item;
    const obj = {
      id: meta.startId + i,
      phrase,
      ipa,
      meaning,
      meaningEn,
      category: categoryKey,
      pos,
      example,
      exampleVi,
      _excludePhrases: Array.isArray(excludePhrases) ? excludePhrases : [],
      exclude: []
    };
    newlyAdded.push(obj);
    window.TOEIC_PHRASES.push(obj);
    window.TOEIC_PHRASE_TO_ID.set(phrase.toLowerCase(), obj.id);
    if (obj._excludePhrases.length) _pendingExcludeByObj.push(obj);
  }

  // Giải mã liên kết exclude cuốn chiếu bất cứ khi nào cụm từ đích đã có mặt
  for (let i = _pendingExcludeByObj.length - 1; i >= 0; i--) {
    const obj = _pendingExcludeByObj[i];
    const stillWaiting = [];
    for (const exPhrase of obj._excludePhrases) {
      const targetId = window.TOEIC_PHRASE_TO_ID.get(String(exPhrase).toLowerCase());
      if (Number.isFinite(targetId) && targetId !== obj.id) {
        if (!obj.exclude.includes(targetId)) obj.exclude.push(targetId);
      } else {
        stillWaiting.push(exPhrase);
      }
    }
    if (stillWaiting.length === 0) {
      delete obj._excludePhrases;
      _pendingExcludeByObj.splice(i, 1);
    } else {
      obj._excludePhrases = stillWaiting;
    }
  }

  return newlyAdded;
}

window.registerToeicCategory = function registerToeicCategory(categoryKey, tuples) {
  window.TOEIC_RAW_GROUPS.push({ categoryKey, tuples });
  const added = _unpackCategoryTuples(categoryKey, tuples);
  if (added.length && typeof _onCategoryUnpacked === 'function') {
    _onCategoryUnpacked(categoryKey, added);
  }
  return added;
};

window.finalizeToeicDataset = function finalizeToeicDataset() {
  return window.TOEIC_PHRASES;
};

// Trình tải tài nguyên cuốn chiếu qua <script> (chạy tốt trên cả file:// và HTTP)
window.ToeicLoader = (() => {
  const inFlight = new Map();
  let allPromise = null;

  function onCategoryReady(cb) {
    _onCategoryUnpacked = typeof cb === 'function' ? cb : null;
  }

  function findKeyByPhraseId(id) {
    const num = Number(id);
    for (const m of window.TOEIC_MANIFEST) {
      if (num >= m.startId && num < m.startId + m.count) return m.key;
    }
    return null;
  }

  function loadCategory(key) {
    const meta = window.TOEIC_MANIFEST_MAP[key];
    if (!meta) return Promise.resolve(false);
    if (window.TOEIC_LOADED_KEYS.has(key)) return Promise.resolve(true);
    if (inFlight.has(key)) return inFlight.get(key);

    if (typeof document === 'undefined' || !document.createElement) {
      return Promise.resolve(false);
    }

    const promise = new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = meta.file;
      script.async = true;
      script.onload = () => {
        inFlight.delete(key);
        resolve(window.TOEIC_LOADED_KEYS.has(key));
      };
      script.onerror = () => {
        inFlight.delete(key);
        resolve(false);
      };
      document.head.appendChild(script);
    });

    inFlight.set(key, promise);
    return promise;
  }

  function loadNextCategory() {
    const next = window.TOEIC_MANIFEST.find((m) => !window.TOEIC_LOADED_KEYS.has(m.key) && !inFlight.has(m.key));
    if (!next) return Promise.resolve(false);
    return loadCategory(next.key);
  }

  function loadCategoryForId(id) {
    const key = findKeyByPhraseId(id);
    return key ? loadCategory(key) : Promise.resolve(false);
  }

  function loadAll() {
    const missing = window.TOEIC_MANIFEST.filter((m) => !window.TOEIC_LOADED_KEYS.has(m.key));
    if (missing.length === 0) return Promise.resolve(true);
    if (allPromise) return allPromise;
    allPromise = Promise.all(missing.map((m) => loadCategory(m.key)))
      .then(() => {
        allPromise = null;
        return window.TOEIC_LOADED_KEYS.size === window.TOEIC_MANIFEST.length;
      });
    return allPromise;
  }

  function isAllLoaded() {
    return window.TOEIC_LOADED_KEYS.size >= window.TOEIC_MANIFEST.length;
  }

  return {
    manifest: window.TOEIC_MANIFEST,
    loadedKeys: window.TOEIC_LOADED_KEYS,
    onCategoryReady,
    findKeyByPhraseId,
    loadCategory,
    loadCategoryForId,
    loadNextCategory,
    loadAll,
    isAllLoaded
  };
})();
