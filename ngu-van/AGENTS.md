# Luật làm việc trong `ngu-van/` (cho Ái phi AG và mọi agent)

Đọc trước: `docs/00_LO_TRINH.md`, `docs/01_KIEN_TRUC.md`, rồi đặc tả của game đang làm (`docs/Gxx_*.md`) và lệnh giao việc (`docs/AG_Gxx.md`).

1. **Không tự soạn nội dung học tập.** Không viết văn bản, đáp án hay lời giải thích rồi gán cho SGK hay tác phẩm thật. Chỉ dùng `content/_mau/` để thử, và không đổi trạng thái của nó.
2. **Nội dung tách khỏi code.** Không viết cứng văn bản/đáp án trong JS/HTML. Mọi thứ đọc từ `content/*.json`.
3. **Không sửa `core/` và `tests/`** trừ khi lệnh giao việc cho phép. Nếu thấy lõi sai, ghi vào báo cáo để Claude sửa.
4. **Giao diện gọi lõi, không chép lõi.** Import `../core/*.js` (server phục vụ ở `/ngu-van/core/`).
5. **Không thêm framework, build step hay thư viện npm** nếu lệnh giao việc không cho phép. HTML + JS module thuần.
6. **Điện thoại trước:** chữ ≥ 17px, vùng chạm ≥ 44px, không bắt buộc kéo-thả.
7. **Asset** chỉ ở `web/assets/<game>/`, tham chiếu qua `web/<game>/theme.js`.
8. Trước khi báo xong: `npm run nv:kiem-tra` và `npm run nv:test` phải qua; không làm hỏng Quiz Battle (mở `/` vẫn chạy).
9. Làm trên nhánh được giao, commit nhỏ, tiếng Việt có dấu. Không merge vào `main` — Claude review rồi merge.
10. Báo cáo cuối: đã làm gì, chưa làm gì, lỗi còn tồn tại, cách chạy thử.
