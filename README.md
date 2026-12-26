# English 3000 (Easy Vocab)

Ứng dụng web học **3.000 cụm từ tiếng Anh song ngữ Anh – Việt** (chuẩn **Oxford Phrase List, Oxford 3000/5000, Cambridge Collocations, NGSL/NAWL**) theo phong cách iOS tối giản, giúp luyện đủ 4 kỹ năng **Nghe – Nói – Đọc – Viết** từ TOEIC đến giao tiếp bản xứ C1–C2, không cần backend hay bước build.

## Link deploy (sẵn sàng triển khai)

- **GitHub Pages (tự động sau khi đẩy code lên `main`):**
  https://trantien2k5.github.io/easy-vocab/
- **Triển khai nhanh bằng 1 click:**
  - **GitHub Pages:** đẩy repo lên `github.com/trantien2k5/easy-vocab` → vào **Settings → Pages → Source: GitHub Actions**. Workflow [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml) đã cấu hình sẵn để tự deploy mỗi khi push lên `main`.
  - **Vercel:** https://vercel.com/new (chọn repo `easy-vocab`, Framework Preset: `Other`, không cần lệnh build).
  - **Netlify:** https://app.netlify.com/drop (kéo thả trực tiếp thư mục dự án).

> **Lưu ý:** Đường dẫn GitHub Pages ở trên sẽ hoạt động sau khi bạn tạo repo `easy-vocab` trên GitHub, push nhánh `main` và bật Pages (Source: GitHub Actions).

## Tính năng chính

- **3.000 cụm từ tiếng Anh chuẩn** chia làm **30 chủ đề × 100 cụm** thuộc **5 trụ cột kỹ năng** (*TOEIC Cốt lõi, TOEIC 750+, Giao tiếp bản xứ, Đọc & Viết học thuật, Đời sống & Hiện đại*), tham khảo từ **Oxford Phrase List, Oxford 3000/5000, Cambridge Collocations, NGSL/NAWL**, kèm phiên âm IPA, nghĩa Anh – Việt và câu ví dụ ngữ cảnh.
- **Mức độ thành thạo 5 cấp theo đúng liên tiếp:**
  - `1` Mới nhớ · `2` Đang nhớ · `3` Quen thuộc · `4` Vững vàng · `5` Thành thạo (đúng 5 lần liên tiếp).
  - Trả lời sai sẽ đặt lại chuỗi đúng của cụm từ về `0` để củng cố lại từ đầu.
- **Thuật toán lặp lại 100% theo lượt học:** không phụ thuộc đồng hồ/ngày giờ, học liên tục không giới hạn số câu mỗi phiên.
- **Tải dữ liệu cuốn chiếu:** lúc khởi động chỉ nạp `data/cat_01_meeting.js` (~27 KB, 100 cụm) cho nhẹ và nhanh; các chủ đề tiếp theo tự tải ngầm khi học gần hết hoặc khi mở tab **Kho từ** / **Tiến độ**.
- **Lưu trữ hoàn toàn bằng `IndexedDB`** (`toeic1000_db`): không dùng `localStorage`, hỗ trợ **Xuất / Nhập JSON** để sao lưu và khôi phục tiến độ.
- **Phát âm bản xứ (Web Speech API):** tự ưu tiên giọng tiếng Anh tự nhiên (Neural / Enhanced), chọn Anh – Mỹ / Anh – Anh, nghe chậm `0.76x` và hiệu ứng âm thanh phản hồi nhẹ.
- **Kho từ cuộn ảo (virtual scrolling):** tìm kiếm không dấu, lọc theo trạng thái và chủ đề, mượt ngay cả trên danh sách dài.
- **PWA cài đặt như app thật & offline 100%:** có `manifest.webmanifest`, icon PNG chuẩn iOS/Android và Service Worker (`sw.js`) tự cache toàn bộ ứng dụng + 30 chủ đề (3.000 cụm) để học không cần mạng.
- **3 chế độ câu hỏi:** `A → V`, `V → A`, `Điền từ` (Part 5/6) — hoặc `Mặc định` tự điều phối theo cấp độ (bắt buộc hỏi chủ động `V → A` ở bước từ cấp `4` lên cấp `5`).

## Cài đặt như ứng dụng (PWA)

Mở link deploy HTTPS trên điện thoại hoặc máy tính:
- **Android / Desktop (Chrome, Edge):** mở **Cài đặt** trong app → bấm **Cài đặt** (hoặc chọn *Install app* trên thanh địa chỉ).
- **iPhone / iPad (Safari):** bấm nút **Chia sẻ** → **Thêm vào Màn hình chính** để chạy toàn màn hình và học offline.

## Chạy cục bộ

Mở trực tiếp file `index.html` bằng trình duyệt (hoạt động ngay cả trên `file://` không cần server).

Hoặc chạy qua HTTP server tĩnh nếu muốn test như môi trường web thật:

```powershell
# Python 3
python -m http.server 8080
```

Sau đó mở `http://localhost:8080`.

## Phím tắt khi làm trắc nghiệm

| Phím | Tác dụng |
| --- | --- |
| `1` – `4` | Chọn đáp án A / B / C / D |
| `Enter` / `Space` | Chuyển sang câu tiếp theo |
| `R` | Nghe lại phát âm cụm từ |
| `Esc` | Đóng hộp thoại hoặc thoát màn hình học |

## Cấu trúc thư mục

```text
easy-vocab/
├── index.html                    # Khung giao diện & thứ tự nạp module
├── manifest.webmanifest          # Cấu hình cài đặt PWA
├── sw.js                         # Service Worker offline 100%
├── .github/workflows/
│   └── deploy-pages.yml          # Tự động deploy lên GitHub Pages
├── assets/
│   └── icons/                    # Bộ icon PNG/SVG cho iOS & Android
├── data/
│   ├── registry.js               # 5 trụ cột, 30 chủ đề, manifest ID 1–3000 & ToeicLoader
│   └── cat_01_meeting.js … cat_30_fluency_c1.js
└── src/
    ├── css/
    │   ├── base.css              # Design tokens, Light/Dark mode, layout chung, tab bar
    │   ├── home.css              # Header, Hero ring, metric pills, nút Học ngay
    │   ├── home-chart.css        # Biểu đồ 5 cột dọc & hàng cấp độ dùng chung
    │   ├── vocab.css             # Tab Kho từ (tìm kiếm, lọc, danh sách cuộn ảo)
    │   ├── progress.css          # Tab Tiến độ (KPI, 5 cấp, hàng chờ, 30 chủ đề, sao lưu)
    │   ├── quiz.css              # Màn trắc nghiệm, cloze & 4 đáp án
    │   ├── quiz-feedback.css     # Bảng giải thích trượt lên & hiệu ứng phát âm
    │   ├── sheets.css            # Modal shell, Cài đặt & iOS switches
    │   └── sheets-detail.css     # Chi tiết từ, hộp xác nhận, toast, chọn giọng, thẻ PWA
    └── js/
        ├── db.js                 # Tầng lưu trữ IndexedDB & chuẩn hóa sao lưu
        ├── audio.js              # Engine phát âm Web Speech API & Web Audio SFX
        ├── state.js              # Namespace dùng chung, chỉ mục, runtime & DOM refs
        ├── metrics.js            # Thống kê O(active), badges, theme & toast
        ├── scheduler.js          # Chấm điểm 9 yếu tố, random Softmax & prefetch
        ├── turn-engine.js        # Cập nhật lượt trả lời, đáp án nhiễu & chọn chiều hỏi
        ├── render-lists.js       # Render Kho từ cuộn ảo, Tiến độ & thẻ sao lưu
        ├── render-home.js        # Render màn Học, giọng đọc, confetti, cài đặt & tabs
        ├── quiz.js               # Luồng trắc nghiệm, sheets, sao lưu & nạp IndexedDB
        ├── app.js                # Gắn sự kiện, bắt lỗi tập trung & khởi động app
        └── pwa.js                # Đăng ký Service Worker & cài đặt ứng dụng
```

## Đẩy code lên GitHub

```powershell
git remote add origin https://github.com/trantien2k5/easy-vocab.git
git push -u origin main
```

Sau khi push, vào **Settings → Pages → Source: GitHub Actions** trên GitHub để kích hoạt đường dẫn deploy chính thức.
