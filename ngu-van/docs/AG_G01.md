# Lệnh giao việc cho Ái phi AG — Khung Ngữ Văn + G01 Truy Tìm Bằng Chứng

**Nhánh:** tạo `feat/ngu-van-g01` từ nhánh nền `ngu-van`, PR vào `ngu-van`.

> **Tạm dừng — chưa giao.** Lệnh này viết trước khi chốt chạy độc lập và dùng tối đa tài nguyên có sẵn. Sẽ viết lại sau khi chốt plan G01 và thử nghiệm H5P. Các bước nối server/Admin/Sổ ghi nhớ của sảnh dời sang đợt ghép.
**Đọc trước:** `ngu-van/AGENTS.md`, `ngu-van/docs/01_KIEN_TRUC.md`, `ngu-van/docs/G01_TRUY_TIM_BANG_CHUNG.md`.
**Không được sửa:** `ngu-van/core/`, các test có sẵn trong `ngu-van/tests/`, `ngu-van/content/_mau/`.
**Không thêm thư viện npm.** `mammoth` (đọc Word) đã có sẵn trong repo.

Làm lần lượt; mỗi bước một commit.

## Bước 1 — Server phục vụ Ngữ Văn

Trong `server/index.js`, **trước** dòng `app.use(express.static(publicDir, ...))`, thêm:

```js
const nguVanDir = path.join(__dirname, '..', 'ngu-van');
app.use('/ngu-van/core',    express.static(path.join(nguVanDir, 'core')));
app.use('/ngu-van/content', express.static(path.join(nguVanDir, 'content')));
app.use('/ngu-van',         express.static(path.join(nguVanDir, 'web')));
```

Thêm API danh sách bộ: `GET /api/ngu-van/bo?game=G01&nhap=0|1` → `[{ id, tieu_de, trang_thai, so_nhiem_vu, duong_dan }]`. Mặc định chỉ trả `da_doi_chieu`; `nhap=1` trả cả nháp (gồm `_mau/`). Dùng `kiemTraBo` từ `ngu-van/core/kiem-tra-noi-dung.js` (ES module → nạp bằng `await import()` trong CommonJS) và **bỏ qua file không hợp lệ** (log cảnh báo).

## Bước 2 — Cửa vào `/ngu-van/`

`ngu-van/web/index.html` + `web/shared/`:
- Đọc người dùng đang đăng nhập từ `localStorage['qb3d_user']` (của sảnh). Chưa đăng nhập → nút về `/` để đăng nhập.
- Danh sách 8 game theo lộ trình; chỉ G01 bấm được, các game khác hiện "Sắp mở".
- `web/shared/api.js`: hàm gọi `/api/ngu-van/bo`, `/api/ngu-van/luot` (bước 4), `/api/notebook/answer`.
- `web/shared/doc-van-ban.js`: dựng văn bản từ `doan` (chuỗi = chữ thường, mảnh = `<span>` chọn được). Mảnh **không** được trông khác chữ thường trước khi chạm. Dùng lại được cho G02–G06.

## Bước 3 — Màn chơi G01

`ngu-van/web/g01/` theo đặc tả §2:
1. Chọn bộ → chơi lần lượt các nhiệm vụ.
2. Hồ sơ vụ án (yêu cầu, chạm từ để gạch chân — không chấm) → Hiện trường (chọn mảnh, bộ đếm) → Nộp.
3. Gọi `chamBangChung()` từ `/ngu-van/core/cham-bang-chung.js`. Chưa `dat` lần đầu → dùng `goiYLamLai()` báo "còn thiếu n / có n mảnh không phù hợp", cho làm lại **một** lần, chưa lộ đáp án.
4. Phản hồi từng mảnh (✅ 🟡 ❌ 🔍) với `phan_hoi[id]`, rồi `giai_thich_chung` và mức đạt.
5. Cuối bộ: bảng tổng kết theo `do_day_du`, `do_chinh_xac`, số nhiệm vụ mỗi mức; nhãn "PERFECT" nếu mọi nhiệm vụ `dat` ngay lần đầu. Nút "Chơi lại bộ này".
6. `web/g01/theme.js` chứa mọi đường dẫn hình/âm thanh/màu; hình đặt ở `web/assets/g01/`. Tạm dùng CSS/emoji, không chờ hình.
7. Đọc `?nhap=1` để hiện bộ nháp.

## Bước 4 — Lưu kết quả

- `POST /api/ngu-van/luot` lưu một lượt theo `01_KIEN_TRUC.md` §5 (kho key/value sẵn có trong `server/db.js`, key `nguvan:<userId>`; không có MongoDB thì file `data/nguvan.json` — thêm vào `.gitignore`). `GET /api/ngu-van/luot/:userId` trả lịch sử.
- Mỗi nhiệm vụ chưa `dat` (lượt cuối) → gọi `/api/notebook/answer` với:
  `game: "nv-g01"`, `subject: "Ngữ văn"`, `correct: false`,
  `question: "[G01 <idBo>/<idNhiemVu>] <yeu_cau>"`, `correctText`: các mảnh bắt buộc nối bằng " · ", `chosenText`: các mảnh con đã chọn, `explanation: giai_thich_chung`.
  Nhiệm vụ `dat` → gọi lại cùng `question` với `correct: true` (để Sổ ghi nhớ tự gạch khi đúng 2 lần liên tiếp).

## Bước 5 — Nhập Word qua Admin

- `ngu-van/tools/word-sang-json.js`: hàm thuần `chuyenVanBanSangBo(text)` (nhận text thô do mammoth trích) theo `docs/MAU_NHAP_LIEU.md` → object bộ, `trang_thai: "nhap"`, id mảnh `m1, m2…` theo từng nhiệm vụ. Trả `{ bo, loi[] }`; sau đó chạy `kiemTraBo` và gộp lỗi.
- Test mới `ngu-van/tests/word-sang-json.test.js` (được phép thêm): mẫu trong `MAU_NHAP_LIEU.md` chuyển ra đúng; `[...]` đơn được giữ nguyên; thiếu `Giải thích n` của mảnh nhiễu → báo lỗi; số đáp án vượt số mảnh → báo lỗi.
- Admin (`public/admin.html`): mục "Ngữ Văn" — tải `.docx` → xem trước bản dựng như màn chơi + danh sách lỗi → Lưu (vào `ngu-van/content/g01/<idBo>.json`). Nút "Đánh dấu đã đối chiếu" bắt buộc nhập `doi_chieu_boi`, ngày tự điền. Bảng hồ sơ kỹ năng theo con.
- Lưu ý Render xóa đĩa khi khởi động lại: nội dung tải qua Admin phải lưu vào kho key/value (MongoDB) như bộ câu Quiz, file trong `content/` chỉ là bản có sẵn trong repo. API danh sách ở bước 1 gộp cả hai nguồn.

## Nghiệm thu (tự kiểm trước khi báo)

- [ ] `npm run kiem-tra`, `npm test` qua.
- [ ] `/` (Quiz Battle) vẫn chạy bình thường.
- [ ] `/ngu-van/?nhap=1`: chơi hết bộ mẫu; thử đủ 5 trường hợp đúng / sai / thiếu / thừa / bỏ qua và thấy phản hồi đúng.
- [ ] `/ngu-van/` (không `nhap`) không hiện bộ mẫu.
- [ ] Màn hình 375px: đọc và chạm thoải mái, không cuộn ngang.
- [ ] Nhiệm vụ chưa đạt xuất hiện trong Sổ ghi nhớ.
- [ ] Tải file Word theo mẫu lên Admin → ra bộ nháp chơi được.

Báo cáo theo `AGENTS.md` mục 10, kèm ảnh chụp màn hình điện thoại.
