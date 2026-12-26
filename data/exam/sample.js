/* ═══════════════════════════════════════════════════════════════════════════
   English 3000 — Bộ đề mẫu Luyện thi TOEIC (12 câu gốc bám sát cấu trúc ETS)
   LƯU Ý: Đây là 12 câu mẫu biên soạn mới minh họa cấu trúc Part 2/5/6/7
   (không sao chép đề thi có bản quyền của ETS).
   Có thể nhập thêm file JSON bộ đề của riêng bạn ngay trong tab Luyện thi.
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  window.TOEIC_EXAM_SAMPLE = {
    sourceLabel: 'Mẫu minh họa chuẩn ETS (12 câu gốc)',
    questions: [
      // ── Part 2: Question–Response (có thể bấm nút Nghe để luyện tai) ──
      {
        id: 'p2-1',
        part: 2,
        topic: 'Lịch trình',
        audioText: 'When is the revised budget due?',
        question: 'Nghe câu hỏi và chọn câu đáp tự nhiên nhất.',
        options: [
          'By Friday afternoon.',
          'Yes, it was very helpful.',
          'In Conference Room B.'
        ],
        answer: 0,
        explanation: 'Câu hỏi bắt đầu bằng "When" (khi nào) nên đáp án đúng phải nêu thời điểm: "By Friday afternoon." (Trước chiều thứ Sáu).'
      },
      {
        id: 'p2-2',
        part: 2,
        topic: 'Địa điểm',
        audioText: 'Where did you leave the signed supplier agreement?',
        question: 'Nghe câu hỏi và chọn câu đáp tự nhiên nhất.',
        options: [
          'Next Tuesday morning.',
          'On the director’s desk.',
          'Sure, I will sign it.'
        ],
        answer: 1,
        explanation: 'Câu hỏi "Where" (ở đâu) cần thông tin vị trí: "On the director’s desk." (Trên bàn của giám đốc).'
      },
      {
        id: 'p2-3',
        part: 2,
        topic: 'Đề nghị',
        audioText: 'Would you like me to print extra handouts for the workshop?',
        question: 'Nghe câu hỏi và chọn câu đáp tự nhiên nhất.',
        options: [
          'Yes, ten more copies should be enough.',
          'The workshop started at nine.',
          'At the front reception desk.'
        ],
        answer: 0,
        explanation: 'Đây là lời đề nghị giúp đỡ ("Would you like me to..."), câu trả lời đồng ý lịch sự là "Yes, ten more copies should be enough."'
      },

      // ── Part 5: Incomplete Sentences ───────────────────────────────────
      {
        id: 'p5-1',
        part: 5,
        topic: 'Từ loại',
        question: 'The marketing team reviewed the survey results _______ before launching the campaign.',
        options: [
          'care',
          'careful',
          'carefully',
          'caring'
        ],
        answer: 2,
        explanation: 'Cần một trạng từ để bổ nghĩa cho động từ "reviewed" → chọn "carefully" (một cách cẩn thận).'
      },
      {
        id: 'p5-2',
        part: 5,
        topic: 'Giới từ',
        question: 'Customers who submit a claim online will receive a response _______ three business days.',
        options: [
          'within',
          'among',
          'beside',
          'during'
        ],
        answer: 0,
        explanation: '"Within + khoảng thời gian" diễn tả giới hạn thời gian/hạn chót: "within three business days" (trong vòng 3 ngày làm việc).'
      },
      {
        id: 'p5-3',
        part: 5,
        topic: 'Liên từ',
        question: 'The outdoor reception was moved inside _______ the sudden heavy rain.',
        options: [
          'although',
          'because of',
          'while',
          'unless'
        ],
        answer: 1,
        explanation: 'Sau chỗ trống là cụm danh từ ("the sudden heavy rain"), không phải mệnh đề → chọn giới từ chỉ nguyên nhân "because of".'
      },
      {
        id: 'p5-4',
        part: 5,
        topic: 'Thì & dạng động từ',
        question: 'All visitors _______ to wear an identification badge while inside the facility.',
        options: [
          'require',
          'requiring',
          'are required',
          'will requiring'
        ],
        answer: 2,
        explanation: 'Chủ ngữ "All visitors" mang nghĩa bị động (được yêu cầu đeo thẻ) → dùng "are required".'
      },

      // ── Part 6: Text Completion ────────────────────────────────────────
      {
        id: 'p6-1',
        part: 6,
        topic: 'Thông báo nội bộ',
        passageTitle: 'Thông báo sửa chữa',
        passage: 'The main elevator will undergo routine maintenance this Saturday from 8:00 A.M. to 2:00 P.M. During this period, please use the stairs or the service elevator near the east entrance. _______, employees traveling between the fourth and sixth floors should allow a few extra minutes.',
        question: 'Chọn từ nối phù hợp nhất cho chỗ trống.',
        options: [
          'As a result',
          'Instead',
          'However',
          'Otherwise'
        ],
        answer: 0,
        explanation: 'Câu sau nêu hệ quả hợp lý của việc thang máy chính bảo trì → dùng "As a result" (Vì vậy / Do đó).'
      },
      {
        id: 'p6-2',
        part: 6,
        topic: 'Email công việc',
        passageTitle: 'Email xác nhận giao hàng',
        passage: 'Thank you for ordering from Northbridge Supplies. Your desks have been packed and are ready for shipment. You will receive a tracking link by email as soon as the carrier _______ the package.',
        question: 'Chọn dạng động từ đúng cho mệnh đề thời gian.',
        options: [
          'picked up',
          'picks up',
          'will pick up',
          'picking up'
        ],
        answer: 1,
        explanation: 'Trong mệnh đề chỉ thời gian bắt đầu bằng "as soon as" nói về tương lai, động từ chia ở hiện tại đơn → "picks up".'
      },

      // ── Part 7: Reading Comprehension ──────────────────────────────────
      {
        id: 'p7-1',
        part: 7,
        topic: 'Email khách hàng',
        passageTitle: 'Email đổi trả đơn hàng',
        passage: 'Subject: Order 4821 Update\n\nDear Ms. Tran,\n\nYour shipment is scheduled to leave our warehouse on May 12. Unfortunately, the silver desk lamp you selected is temporarily out of stock. To avoid delaying the rest of your order, we have substituted the same model in matte black and refunded the $15 price difference. Please reply by May 10 if you prefer to cancel the lamp instead.\n\nSincerely,\nCustomer Support',
        question: 'Khách hàng cần làm gì nếu muốn hủy chiếc đèn bàn?',
        options: [
          'Chờ hàng rời kho vào ngày 12 tháng 5.',
          'Phản hồi email trước hoặc trong ngày 10 tháng 5.',
          'Gửi trả chiếc đèn màu đen sau khi nhận hàng.',
          'Gọi điện trực tiếp cho kho hàng để xác nhận.'
        ],
        answer: 1,
        explanation: 'Câu cuối ghi rõ: "Please reply by May 10 if you prefer to cancel the lamp instead."'
      },
      {
        id: 'p7-2',
        part: 7,
        topic: 'Thông báo hội thảo',
        passageTitle: 'Thư mời hội thảo trực tuyến',
        passage: 'Free Webinar: Effective Project Scheduling\nDate: June 18, 3:00 P.M. – 4:00 P.M.\n\nJoin project lead David Park as he shares practical checklists for keeping cross-functional teams on track. Attendance is limited to 150 participants, so early registration is encouraged. Everyone who registers will automatically receive a recording link the following day, even if they cannot attend live.',
        question: 'Điều gì được đảm bảo cho tất cả những người đăng ký?',
        options: [
          'Họ sẽ nhận được chứng chỉ hoàn thành ngay lập tức.',
          'Họ bắt buộc phải tham gia trực tiếp suốt buổi.',
          'Họ sẽ nhận được đường dẫn bản ghi vào ngày hôm sau.',
          'Họ được miễn phí tài liệu in gửi qua đường bưu điện.'
        ],
        answer: 2,
        explanation: 'Đoạn cuối nêu rõ: "Everyone who registers will automatically receive a recording link the following day, even if they cannot attend live."'
      },
      {
        id: 'p7-3',
        part: 7,
        topic: 'Tin nhắn công việc',
        passageTitle: 'Tin nhắn nhóm dự án',
        passage: 'Minh (9:14 A.M.): Has anyone checked the slide deck for the client meeting at 11?\nLinh (9:16 A.M.): Yes, I updated the pricing table, but the Q3 chart still needs final sales figures from Finance.\nMinh (9:18 A.M.): Got it. I’ll walk over to Finance right now and send you the numbers before 10.',
        question: 'Minh dự định làm gì tiếp theo?',
        options: [
          'Cập nhật lại bảng báo giá cho khách hàng.',
          'Dời lịch họp khách hàng sang buổi chiều.',
          'Qua phòng Tài chính để xin số liệu Q3.',
          'Gửi luôn bản trình chiếu hiện tại cho khách.'
        ],
        answer: 2,
        explanation: 'Minh trả lời: "I’ll walk over to Finance right now and send you the numbers before 10."'
      }
    ]
  };
})();
