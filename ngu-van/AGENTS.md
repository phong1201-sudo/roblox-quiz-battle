# Luật làm việc trong `ngu-van/` (cho Ái phi AG và mọi agent)

Đọc trước: `docs/00_LO_TRINH.md`, `docs/01_KIEN_TRUC.md`, rồi đặc tả của game đang làm (`docs/Gxx_*.md`) và lệnh giao việc (`docs/AG_Gxx.md`).

1. **Không tự soạn nội dung học tập.** Không viết văn bản, đáp án hay lời giải thích rồi gán cho SGK hay tác phẩm thật. Chỉ dùng `content/_mau/` để thử, và không đổi trạng thái của nó.
2. **Nội dung tách khỏi code.** Không viết cứng văn bản/đáp án trong JS/HTML. Mọi thứ đọc từ `content/*.json`.
3. **Không sửa `core/` và `tests/`** trừ khi lệnh giao việc cho phép. Nếu thấy lõi sai, ghi vào báo cáo để Claude sửa.
4. **Giao diện gọi lõi, không chép lõi.** Chỉ dùng **đường dẫn tương đối** (vd `../core/cham-bang-chung.js`), không dùng `/ngu-van/...` tuyệt đối — để chạy được cả ở server thử lẫn GitHub Pages.
5. **Không thêm framework, build step hay thư viện npm** nếu lệnh giao việc không cho phép. HTML + JS module thuần.
6. **Điện thoại trước:** chữ ≥ 17px, vùng chạm ≥ 44px, không bắt buộc kéo-thả.
7. **Asset** chỉ ở `web/assets/<game>/`, tham chiếu qua `web/<game>/theme.js`.
7b. **Nội dung thật không lên GitHub** (repo công khai): `content/` ngoài `_mau/` và mọi file `.docx` đã bị `ngu-van/.gitignore` chặn — không gỡ chặn, không commit chúng.
8. Trước khi báo xong: trong `ngu-van/`, `npm run kiem-tra` và `npm test` phải qua.
9. **Giai đoạn thử, Ngữ Văn tách khỏi Quiz Battle:** không sửa file nào ngoài `ngu-van/`. Nhánh nền là `ngu-van`; mỗi việc một nhánh `feat/ngu-van-...` tạo từ `ngu-van`, PR vào `ngu-van`, không bao giờ vào `main`. Commit nhỏ, tiếng Việt có dấu.
10. Báo cáo cuối: đã làm gì, chưa làm gì, lỗi còn tồn tại, cách chạy thử.
