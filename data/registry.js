// TOEIC & Native Fluency 3000 — Smart Category Registry, Canonical ID Manifest & Lazy Rolling Loader
// Mỗi mục được nạp theo dạng tuple chuẩn:
// [phrase, ipa, meaningVi, meaningEn, pos, exampleEn, exampleVi, excludePhrases?]
// Tham khảo khung chuẩn: Oxford Phrase List, Oxford 3000/5000, Cambridge Collocations, NGSL/NAWL.

window.TOEIC_TIERS = {
  core:      { label: 'TOEIC Cốt lõi',       short: 'Cốt lõi',     color: '#007AFF' },
  high:      { label: 'TOEIC 750+',          short: '750+',        color: '#4F46E5' },
  speaking:  { label: 'Giao tiếp bản xứ',    short: 'Giao tiếp',   color: '#FF9500' },
  writing:   { label: 'Đọc & Viết học thuật', short: 'Đọc & Viết', color: '#0D9488' },
  realworld: { label: 'Đời sống & Hiện đại', short: 'Đời sống',    color: '#34C759' }
};

window.TOEIC_CATEGORIES = {
  // ── 10 Chủ đề TOEIC cốt lõi (IDs 1–1000, giữ nguyên) ───────────────────────
  meeting:   { label: 'Hội họp & Dự án',        short: 'Hội họp',      color: '#007AFF', tier: 'core' },
  contract:  { label: 'Hợp đồng & Pháp lý',     short: 'Hợp đồng',     color: '#5856D6', tier: 'core' },
  finance:   { label: 'Tài chính & Kế toán',    short: 'Tài chính',    color: '#34C759', tier: 'core' },
  hr:        { label: 'Nhân sự & Tuyển dụng',   short: 'Nhân sự',      color: '#FF9500', tier: 'core' },
  office:    { label: 'Văn phòng & Vận hành',   short: 'Vận hành',     color: '#00C7BE', tier: 'core' },
  customer:  { label: 'Khách hàng & Dịch vụ',   short: 'Khách hàng',   color: '#FF2D55', tier: 'core' },
  shipping:  { label: 'Kho vận & Mua sắm',      short: 'Kho vận',      color: '#AF52DE', tier: 'core' },
  marketing: { label: 'Tiếp thị & Kinh doanh',  short: 'Tiếp thị',     color: '#FF6B35', tier: 'core' },
  travel:    { label: 'Công tác & Sự kiện',     short: 'Công tác',     color: '#32ADE6', tier: 'core' },
  grammar:   { label: 'Cụm giới từ & Thành ngữ', short: 'Giới từ',     color: '#8E8E93', tier: 'core' },

  // ── 4 Chủ đề TOEIC Band 750–950+ (IDs 1001–1400, giữ nguyên) ───────────────
  advanced:  { label: 'Từ vựng nâng cao',       short: '750+ Nâng cao', color: '#4F46E5', tier: 'high' },
  traps:     { label: 'Bẫy Part 5/6 kinh điển', short: 'Bẫy P5/6',      color: '#DC2626', tier: 'high' },
  notices:   { label: 'Thông báo & Email P7',   short: 'Email P7',      color: '#0D9488', tier: 'high' },
  analytics: { label: 'Số liệu, Xanh & Số hóa', short: 'Số liệu',       color: '#CA8A04', tier: 'high' },

  // ── 6 Chủ đề Giao tiếp bản xứ (IDs 1401–2000) ──────────────────────────────
  daily:     { label: 'Giao tiếp hằng ngày',    short: 'Hằng ngày',     color: '#FF9500', tier: 'speaking' },
  opinions:  { label: 'Quan điểm & Tranh luận', short: 'Quan điểm',     color: '#F59E0B', tier: 'speaking' },
  emotions:  { label: 'Cảm xúc & Phản xạ',      short: 'Cảm xúc',       color: '#EC4899', tier: 'speaking' },
  phrasal1:  { label: 'Cụm động từ thiết yếu A', short: 'Phrasal A',    color: '#0EA5E9', tier: 'speaking' },
  phrasal2:  { label: 'Cụm động từ thiết yếu B', short: 'Phrasal B',    color: '#6366F1', tier: 'speaking' },
  idioms:    { label: 'Thành ngữ bản xứ',       short: 'Thành ngữ',     color: '#E11D48', tier: 'speaking' },

  // ── 5 Chủ đề Đọc & Viết học thuật (IDs 2001–2500) ──────────────────────────
  discourse: { label: 'Liên kết & Mạch lạc câu', short: 'Liên kết',     color: '#14B8A6', tier: 'writing' },
  academic:  { label: 'Học thuật & Phân tích',   short: 'Học thuật',    color: '#0284C7', tier: 'writing' },
  colloc1:   { label: 'Collocations Động–Danh',  short: 'Động–Danh',    color: '#7C3AED', tier: 'writing' },
  colloc2:   { label: 'Collocations Tính–Danh',  short: 'Tính–Danh',    color: '#9333EA', tier: 'writing' },
  writing:   { label: 'Viết chuyên nghiệp',      short: 'Viết Pro',     color: '#0F766E', tier: 'writing' },

  // ── 5 Chủ đề Đời sống & Hiện đại (IDs 2501–3000) ───────────────────────────
  tech:      { label: 'Công nghệ, Số hóa & AI',  short: 'Công nghệ',    color: '#2563EB', tier: 'realworld' },
  health:    { label: 'Sức khỏe & Lối sống',     short: 'Sức khỏe',     color: '#16A34A', tier: 'realworld' },
  society:   { label: 'Xã hội, GD & Môi trường', short: 'Xã hội',       color: '#059669', tier: 'realworld' },
  media:     { label: 'Truyền thông & Văn hóa',  short: 'Văn hóa',      color: '#EA580C', tier: 'realworld' },
  fluency:   { label: 'Diễn đạt nâng cao C1–C2', short: 'C1–C2',        color: '#BE185D', tier: 'realworld' }
};

// Manifest cố định để giữ nguyên ID 1..3000 bất kể thứ tự tải cuốn chiếu
window.TOEIC_MANIFEST = [
  { key: 'meeting',   file: 'data/vocab/core/cat_01_meeting.js',            count: 100, startId: 1 },
  { key: 'contract',  file: 'data/vocab/core/cat_02_contract.js',           count: 100, startId: 101 },
  { key: 'finance',   file: 'data/vocab/core/cat_03_finance.js',            count: 100, startId: 201 },
  { key: 'hr',        file: 'data/vocab/core/cat_04_hr.js',                 count: 100, startId: 301 },
  { key: 'office',    file: 'data/vocab/core/cat_05_office.js',             count: 100, startId: 401 },
  { key: 'customer',  file: 'data/vocab/core/cat_06_customer.js',           count: 100, startId: 501 },
  { key: 'shipping',  file: 'data/vocab/core/cat_07_shipping.js',           count: 100, startId: 601 },
  { key: 'marketing', file: 'data/vocab/core/cat_08_marketing.js',          count: 100, startId: 701 },
  { key: 'travel',    file: 'data/vocab/core/cat_09_travel.js',             count: 100, startId: 801 },
  { key: 'grammar',   file: 'data/vocab/core/cat_10_grammar.js',            count: 100, startId: 901 },
  { key: 'advanced',  file: 'data/vocab/high/cat_11_advanced.js',           count: 100, startId: 1001 },
  { key: 'traps',     file: 'data/vocab/high/cat_12_traps.js',              count: 100, startId: 1101 },
  { key: 'notices',   file: 'data/vocab/high/cat_13_notices.js',            count: 100, startId: 1201 },
  { key: 'analytics', file: 'data/vocab/high/cat_14_analytics.js',          count: 100, startId: 1301 },
  { key: 'daily',     file: 'data/vocab/speaking/cat_15_daily_life.js',     count: 100, startId: 1401 },
  { key: 'opinions',  file: 'data/vocab/speaking/cat_16_opinions.js',       count: 100, startId: 1501 },
  { key: 'emotions',  file: 'data/vocab/speaking/cat_17_emotions.js',       count: 100, startId: 1601 },
  { key: 'phrasal1',  file: 'data/vocab/speaking/cat_18_phrasal_core.js',   count: 100, startId: 1701 },
  { key: 'phrasal2',  file: 'data/vocab/speaking/cat_19_phrasal_work.js',   count: 100, startId: 1801 },
  { key: 'idioms',    file: 'data/vocab/speaking/cat_20_idioms.js',         count: 100, startId: 1901 },
  { key: 'discourse', file: 'data/vocab/writing/cat_21_discourse.js',       count: 100, startId: 2001 },
  { key: 'academic',  file: 'data/vocab/writing/cat_22_academic.js',        count: 100, startId: 2101 },
  { key: 'colloc1',   file: 'data/vocab/writing/cat_23_verbs_colloc.js',    count: 100, startId: 2201 },
  { key: 'colloc2',   file: 'data/vocab/writing/cat_24_adj_noun.js',        count: 100, startId: 2301 },
  { key: 'writing',   file: 'data/vocab/writing/cat_25_writing_pro.js',     count: 100, startId: 2401 },
  { key: 'tech',      file: 'data/vocab/realworld/cat_26_tech_ai.js',       count: 100, startId: 2501 },
  { key: 'health',    file: 'data/vocab/realworld/cat_27_health.js',        count: 100, startId: 2601 },
  { key: 'society',   file: 'data/vocab/realworld/cat_28_society.js',       count: 100, startId: 2701 },
  { key: 'media',     file: 'data/vocab/realworld/cat_29_media_culture.js', count: 100, startId: 2801 },
  { key: 'fluency',   file: 'data/vocab/realworld/cat_30_fluency_c1.js',    count: 100, startId: 2901 }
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

    let settled = false;
    const promise = new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = meta.file;
      script.async = true;
      script.onload = () => {
        settled = true;
        inFlight.delete(key);
        resolve(window.TOEIC_LOADED_KEYS.has(key));
      };
      script.onerror = () => {
        settled = true;
        inFlight.delete(key);
        if (typeof script.remove === 'function') script.remove();
        resolve(false);
      };
      document.head.appendChild(script);
    });

    if (!settled) inFlight.set(key, promise);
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
    // Tải theo lô 6 file để tránh nghẽn mạng mobile khi mở Kho từ
    allPromise = (async () => {
      const BATCH = 6;
      for (let i = 0; i < missing.length; i += BATCH) {
        const results = await Promise.all(missing.slice(i, i + BATCH).map((m) => loadCategory(m.key)));
        // Nếu cả lô đều lỗi (mất mạng), dừng sớm để lần sau thử lại nhanh hơn
        if (results.length > 0 && results.every((ok) => !ok)) break;
      }
      allPromise = null;
      return window.TOEIC_LOADED_KEYS.size === window.TOEIC_MANIFEST.length;
    })();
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
