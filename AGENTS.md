# AGENTS.md — English 3000

> Bản đồ cô đọng giúp AI nắm toàn bộ kiến trúc & ràng buộc dự án trong 1 lần đọc, không cần quét hết mã nguồn.

## 1. Tổng quan
- **Tên:** English 3000 — PWA học **3.000 cụm từ tiếng Anh** (song ngữ Việt–Anh, chuẩn Oxford/Cambridge, TOEIC + giao tiếp + viết + đời sống).
- **Stack:** HTML + CSS + Vanilla JS thuần (**zero build, zero dependency**). Chạy được cả `file://`, localhost và GitHub Pages (`https://trantien2k5.github.io/easy-vocab/`).
- **Remote:** `https://github.com/trantien2k5/easy-vocab.git` (nhánh `main`, deploy qua `.github/workflows/deploy-pages.yml`).

## 2. Quy tắc làm việc
- **Không tự chạy test, commit hay push** sau khi sửa code — chỉ làm khi người dùng yêu cầu.
- Lệnh test (khi được gọi): `node tests/check.js --strict` (`--verbose`, `--json`, `--no-color`). Toàn bộ kiểm tra chạy trong Node VM (`< 1s`, Health `/100`).
- Khi thêm/xóa file hoặc phát hành bản cập nhật mới: cập nhật `PRECACHE_ASSETS` và bump `CACHE_NAME` trong `sw.js` (hiện tại: `toeic1400-cache-v14`).

## 3. Ràng buộc bất biến (KHÔNG ĐƯỢC PHÁ)
- **Thuật toán SRS 100% theo lượt (`turn`)**: cấm dùng `Date`, `setInterval`, hay đồng hồ hệ thống trong `srs/scheduler.js` và `srs/turn-engine.js`. *(Ngoại lệ duy nhất: badge `daily_streak` ở UI lưu riêng trong `meta` key `'daily_streak'` để đếm số ngày học liên tiếp bằng ngày địa phương `YYYY-MM-DD`.)*
- **Lưu trữ 100% IndexedDB** (`toeic1000_db`, version `1`): cấm dùng `localStorage` / `sessionStorage`. Giữ nguyên **ID `1–1400`** và tên DB cũ để bảo toàn tiến độ người dùng.
- **Bảo mật / CSP strict:** cấm inline handler (`onclick=...`), `eval`, `new Function`, `document.write`; luôn dùng `escapeHtml()` khi dựng chuỗi `innerHTML`.
- **Hiệu năng 120fps / GPU compositor:** chỉ animate `transform` (`translate3d` / `scale3d`) và `opacity`; không animate `width`/`height`/`filter`/`box-shadow`; giữ `backdrop-filter <= 4` (hiện `2/4`); mọi vòng lặp `requestAnimationFrame` (như confetti) phải dùng delta-time độc lập FPS.
- **Anti-select CSS:** giữ `user-select: none` trên `html, body` (trừ `input, textarea, [contenteditable="true"]`).
- **PWA / GH Pages:** mọi đường dẫn trong `sw.js` và `manifest.webmanifest` phải là **tương đối (`./`)**; logo/icon không ghi cứng con số (`1400`/`3000`).
- **UI tối giản:**
  - Bottom tab bar 2 tab: `Học` (`home`) và `Luyện thi` (`exam`). `Kho từ` (`list`) và `Tiến độ` (`progress`) nằm gọn trong `Cài đặt` (`#settingsSheet`).
  - Màn hình chính (`#view-home`): header `English 3000` + pill streak (`#homeStreakPill`) + nút `⚙`, card biểu đồ 5 cột (`Mới`/`Nhớ`/`Quen`/`Vững`/`Thạo`), nút `Học ngay` căn giữa ngay dưới card.
  - Feedback sheet trong Quiz: **không** có dòng phụ lịch ôn (`Cần củng cố · 0/5 · Ôn lại sau ... lượt`).
  - **Không** hiển thị ký tự `#` ra UI (`Lượt 0`, `Order 4821`...).
  - Mọi `button` chỉ có icon phải có `aria-label`.
  - Mọi file JS dùng `'use strict'`, chỉ `const`/`let` (không `var`).

## 4. Bản đồ thư mục (sửa ở đâu?)

### Gốc
| File | Vai trò |
|---|---|
| `index.html` | Toàn bộ markup (`home`, `exam`, sub-views `list`/`progress`, `#view-quiz`, `#view-exam-quiz`, sheets), CSP meta, load scripts theo thứ tự. |
| `sw.js` | Service Worker offline-first (Stale-While-Revalidate, precache theo batch 6 file). |
| `manifest.webmanifest` | Cấu hình cài đặt PWA (`standalone`, relative `./`). |
| `tests/check.js` | Smart Local Bug Hunter v3 (102 checks: static/security/a11y, PWA, 3000 data semantics, audio, E2E/DB/fuzz). |
| `assets/icons/` | App icons (`icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon-180.png`). |

### `src/js/` (shared namespace `window.ToeicApp`)
| Thư mục / File | Vai trò |
|---|---|
| `core/db.js` | `window.ToeicDB` — IndexedDB (`meta`, `words`, `history`), `commitTurn()` nguyên tử, export/import JSON có sanitize, fallback in-memory. |
| `core/audio.js` | `window.ToeicAudio` — Web Speech API tự chấm điểm giọng bản xứ, tự fallback offline, quản lý timer chặt (`stop()`), SFX Web Audio. |
| `core/state.js` | Khởi tạo `App.state`, `runtime`, `el`, precomputed maps (`PHRASE_MAP`, `CATEGORY_GROUPS`, `POS_GROUPS`, `PHRASE_WORD_COUNT`, `MEANING_NORM`, `BIDIR_EXCLUDE`, `SEARCH_INDEX`). |
| `core/metrics.js` | `escapeHtml`, format cloze/highlight, `getSummaryCounts()` (O(active) có cache theo `turn`), `registerPhrases()`, `getWordBadge`, `applyTheme`, `showToast`, nối UI Audio. |
| `core/pwa.js` | Đăng ký SW, banner cài đặt PWA trong Cài đặt. |
| `srs/scheduler.js` | Thuật toán bốc từ 9 yếu tố (`computeReviewPriority`), `topKByPriority` 1-pass, Softmax `weightedRandomPick`, cân bằng chủ đề round-robin, `prefetchNextQuestion()`. |
| `srs/turn-engine.js` | `applyTurnAnswer()` (5 cấp đúng liên tiếp, sai reset `0`, leech backoff, ghi DB nguyên tử), `buildQuestionOptions()` (Top-3 scan), `resolveDirection()`. |
| `ui/render-lists.js` | Virtual list zero-GC cho **Kho từ**; render **Tiến độ** (5 cấp GPU `scale3d`, 30 chủ đề, top 5 từ hay sai, DB card). |
| `ui/render-home.js` | `renderHome()` (5 cột `scale3d` + streak pill 3 trạng thái), `launchConfetti()` (delta-time, DPR cap `2`), `syncSettingsUI()`, `populateVoiceDropdown()`, `switchTab()`. |
| `ui/quiz.js` | Vòng đời `#view-quiz`, guard `quizOpening`, `handleOptionSelect` (hoãn `paddingBottom` & `requestIdleCallback` prefetch), modal sheets, backup/restore, `hydrateFromIndexedDB()`. |
| `exam/exam.js` | Tab **Luyện thi** (`#view-exam`) & runner (`#view-exam-quiz`): Part 1–7, nghe Part 2, đoạn văn Part 6–7, nhập bộ đề JSON, lưu tiến độ trong `meta`. |
| `app.js` | Entry point: event listeners, swipe gestures iOS, keyboard shortcuts, error guards, `init()`. |

### `src/css/`
| Thư mục / File | Vai trò |
|---|---|
| `core/base.css` | Design tokens (Light/Dark), reset, `user-select: none`, shell mobile/desktop, `.view`, `.ios-header`, `.tab-bar`, reduced-motion, focus-visible, màu 5 cấp. |
| `views/home.css` | Ambient gradient Home, header, `.streak-pill`, nút CTA `.btn-primary-hero`. |
| `views/home-chart.css` | Card 5 cột dọc GPU `scale3d` ở Home + `.tier-badge`/`.tier-fill`. |
| `views/vocab.css` | Thanh tìm kiếm, filter/category chips, `.virtual-row`. |
| `views/progress.css` | KPI grid, stacked bar, 30 dòng chủ đề (`content-visibility: auto`, GPU `scale3d`), card IndexedDB, `.tier-pill-*`. |
| `views/exam.css` | Subview Back bar, hàng điều hướng trong Cài đặt, giao diện tab **Luyện thi** & Exam runner. |
| `overlays/quiz.css` | Overlay `.quiz-overlay`, topbar, prompt card, cloze blank, mastery dots, option buttons. |
| `overlays/quiz-feedback.css` | Slide-up `.feedback-sheet`, `.btn-continue`, `.is-speaking` pulse. |
| `overlays/sheets.css` | Backdrop, `.modal-sheet`, segmented control, iOS switch. |
| `overlays/sheets-detail.css` | Detail sheet, reset confirm sheet, `.confetti-canvas`, `.toast`, voice picker, PWA install card. |

### `data/` (3.000 cụm từ + bộ đề luyện thi mẫu, lazy-load cuốn chiếu)
- `registry.js`: manifest `window.TOEIC_TIERS`, `TOEIC_CATEGORIES`, `TOEIC_LOADER` (`window.ToeicLoader`).
- `exam/sample.js`: 12 câu mẫu gốc cấu trúc ETS (`Part 2/5/6/7`) cho tab **Luyện thi**.
- `vocab/<tier>/`: 30 file × 100 cụm, phân loại đúng theo 5 trụ cột:
  - `vocab/core/` (IDs `1–1000`): `cat_01_meeting` .. `cat_10_grammar` *(chỉ `cat_01` tải sẵn)*
  - `vocab/high/` (IDs `1001–1400`): `cat_11_advanced` .. `cat_14_analytics`
  - `vocab/speaking/` (IDs `1401–2000`): `cat_15_daily_life` .. `cat_20_idioms`
  - `vocab/writing/` (IDs `2001–2500`): `cat_21_discourse` .. `cat_25_writing_pro`
  - `vocab/realworld/` (IDs `2501–3000`): `cat_26_tech_ai` .. `cat_30_fluency_c1`
- Schema mỗi cụm: `{ id, phrase, ipa, meaning, meaningEn, pos, category, example, exampleVi, exclude? }` (marker `{{...}}` trong `example` dùng cho cloze & highlight).

## 5. Điểm lưu ý khi mở rộng
- Thêm DOM element mới: khai báo ID ở `index.html` **và** ánh xạ trong `const el = { ... }` ở `src/js/state.js` (`tests/check.js` kiểm tra chéo tự động).
- Thêm file JS/CSS/data mới: khai báo trong `index.html` (hoặc `data/registry.js`) **và** thêm vào `PRECACHE_ASSETS` trong `sw.js`.
- Tránh gọi `String().toLowerCase().trim()` hoặc `sort()` toàn mảng trong hot-path; dùng các map precomputed trong `state.js` và Top-K scan.
