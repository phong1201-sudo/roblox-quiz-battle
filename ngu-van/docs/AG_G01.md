# Lệnh giao việc cho Ái phi AG — G01 Truy Tìm Bằng Chứng (bản web)

**Nhánh:** `git fetch origin && git checkout -b feat/ngu-van-g01 origin/ngu-van`. Mở PR vào `ngu-van`, **không bao giờ vào `main`**.
**Đọc trước, theo thứ tự:** `ngu-van/AGENTS.md` → `ngu-van/docs/G01_TRUY_TIM_BANG_CHUNG.md` (đặc tả, quan trọng nhất) → `ngu-van/docs/01_KIEN_TRUC.md` §0, §3 → `ngu-van/docs/MAU_NHAP_LIEU.md`.
**Chỉ sửa trong `ngu-van/`.** Không sửa `core/`, các test có sẵn, `content/_mau/`. Thấy lõi sai → ghi vào báo cáo.
**Không thêm thư viện npm.** Được dùng `mammoth` sẵn có ở `node_modules` gốc repo (chạy `npm install` ở gốc một lần).

Làm lần lượt, mỗi bước một commit, chạy `npm test` trong `ngu-van/` sau mỗi bước.

## Bước 0 — Đọc skill (không cài plugin)

`git clone --depth 1 https://github.com/abagames/agentic-gamedev-skills` ra **ngoài** repo. Chỉ đọc 5 file `.agents/skills/<tên>/SKILL.md` liệt kê ở đặc tả §6. Viết `ngu-van/docs/BUILD_SKILLS_USED.md`: tên skill, đường dẫn, điều đã áp dụng (mỗi skill 2–4 dòng). Không lấy skill retro/arcade/Godot.

## Bước 1 — Server tĩnh để chạy thử

`ngu-van/tools/chay-thu.js` dùng `node:http` thuần (không Express), cổng mặc định 5173:
- `/ngu-van/` → `web/`, `/ngu-van/core/` → `core/`, `/ngu-van/content/` → `content/`. Đúng MIME cho `.js`, `.json`, `.css`, `.png`, `.jpg`, `.webp`, `.svg`; chặn `..`.
- `GET /ngu-van/api/bo?game=G01&nhap=0|1` → `[{ id, tieu_de, trang_thai, so_nhiem_vu, duong_dan }]`; mặc định chỉ `da_doi_chieu`, `nhap=1` thêm bản nháp và `_mau/`. Lọc bằng `kiemTraBo`; file lỗi thì bỏ qua và in lỗi ra console.
- Thêm script `"chay": "node tools/chay-thu.js"` vào `ngu-van/package.json`. In ra địa chỉ LAN để mở trên điện thoại cùng wifi.

## Bước 2 — Màn chơi G01

`ngu-van/web/index.html` (danh sách game, chỉ G01 mở) và `ngu-van/web/g01/`, làm đúng **đặc tả §3** (8 bước vòng chơi).
- `web/shared/doc-van-ban.js`: dựng văn bản từ `doan` (chuỗi = chữ thường, mảnh = `<span data-id>` chạm được, **trông như chữ thường**). Dùng lại cho G02–G06.
- Gọi lõi: `chamBangChung`, `goiYLamLai` (`/ngu-van/core/cham-bang-chung.js`), `chamTuKhoa`, `tachTu` (`/ngu-van/core/cham-tu-khoa.js`). Từ trong đề được gạch theo **vị trí** trong `tachTu(yeu_cau)`.
- Căn phòng: khung tranh tỉ lệ cố định, điểm chạm đặt theo % trong `web/g01/theme.js`; đồ vật thứ k mở `trang[k]`. Chưa có tranh: nền CSS + emoji, điểm chạm là nút có tên đồ vật.
- Tiến trình và lịch sử lượt: `localStorage` khóa `nguvan_g01`, bọc try/catch. `?nhap=1` hiện bộ nháp.
- Điện thoại trước: chữ ≥ 17px, vùng chạm ≥ 44px, không kéo-thả, không cuộn ngang ở 375px.

## Bước 3 — Chuyển Word → JSON

- `ngu-van/tools/word-sang-json.js`: hàm thuần `chuyenVanBanSangBo(text)` theo `MAU_NHAP_LIEU.md` (gồm `## đồ vật` → `trang`, `Từ khóa:` → `tu_khoa`, `[[...]]` → mảnh `m1, m2…` theo từng nhiệm vụ, `[...]` đơn giữ nguyên). Trả `{ bo, loi }`, rồi gộp lỗi của `kiemTraBo`. Bộ mới luôn `trang_thai: "nhap"`.
- CLI: `node tools/word-sang-json.js <file.docx>` → đọc bằng mammoth (`extractRawText`), ghi `content/g01/<Mã bộ>.json`, in lỗi tiếng Việt dễ hiểu kèm số nhiệm vụ.
- Được thêm test `ngu-van/tests/word-sang-json.test.js`: ví dụ trong `MAU_NHAP_LIEU.md` ra đúng; `[...]` đơn giữ nguyên; thiếu `Giải thích n` của mảnh nhiễu → lỗi; số đáp án vượt số mảnh → lỗi; từ khóa không có trong đề → lỗi.
- `ngu-van/tools/nguon-noi-dung.js` → sinh `docs/CONTENT_PROVENANCE.md` (bảng: mã bộ, trạng thái, bộ sách, bài, trang, người đối chiếu, ngày) từ mọi file trong `content/`.

## Bước 4 — Tự kiểm và báo cáo

- Chơi hết `?nhap=1` trên điện thoại thật (hoặc DevTools 375px): thử đủ đúng / sai / thiếu / thừa / bỏ qua / chấp nhận, làm lại 1 lần, chơi lại. Không `nhap` thì không thấy bộ mẫu.
- Đổi tên tệp tranh trong `theme.js` sang tệp khác → vẫn chơi được.
- Sửa hỏng một file JSON tạm thời → giao diện báo lỗi dễ hiểu, không trắng trang.
- Viết `ngu-van/docs/TEST_REPORT.md`: bảng ca kiểm thử, kết quả, đã test / chưa test, lỗi còn tồn tại, kèm 3 ảnh chụp màn hình điện thoại (`docs/img/`).
- Cập nhật `ngu-van/README.md` mục Chạy.
- Đẩy nhánh, mở PR vào `ngu-van`, báo cáo theo `AGENTS.md` mục 10. **Không báo PASS cho điều chưa chạy.**
