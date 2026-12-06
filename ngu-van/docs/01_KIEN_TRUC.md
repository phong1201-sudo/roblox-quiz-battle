# Kiến trúc chung — Ngữ Văn

Tài liệu cho Claude và Ái phi AG. Giữ ngắn; chỉ ghi những gì đã chốt.

## 0. Giai đoạn thử: chạy độc lập

Đến khi bộ game chạy ổn, Ngữ Văn **không đụng vào Quiz Battle**: mọi thứ nằm trong `ngu-van/`, sống trên nhánh nền `ngu-van` (tạo từ `main`). Chạy thử bằng một server tĩnh nhỏ của riêng `ngu-van/`. Tài khoản, Sổ ghi nhớ và Admin của sảnh (mục 2) chỉ nối ở **đợt ghép**: khi đó nhánh `ngu-van` được merge vào `main` và thêm vài dòng route vào `server/index.js`.

## 1. Vị trí trong sảnh (sau khi ghép)

```
roblox-quiz-battle/
├── server/                 # server sảnh (Express + socket.io + MongoDB) — dùng chung
├── public/                 # Quiz Battle 3D
└── ngu-van/                # toàn bộ series Ngữ Văn
    ├── AGENTS.md           # luật cho AG khi làm trong thư mục này
    ├── docs/               # lộ trình, kiến trúc, đặc tả từng game, lệnh giao việc AG_*
    ├── content/            # DỮ LIỆU HỌC TẬP (JSON), tách khỏi code
    │   ├── _mau/           # ví dụ kỹ thuật, KHÔNG phải nội dung SGK
    │   └── g01/ ...        # mỗi game một thư mục
    ├── core/               # logic thuần (chấm điểm, kiểm tra dữ liệu) — chạy được cả trình duyệt lẫn Node
    ├── web/                # giao diện, phục vụ ở /ngu-van/
    │   ├── index.html      # cửa vào: danh sách game
    │   ├── shared/         # trình đọc văn bản, phản hồi, gọi API sảnh
    │   ├── g01/ ...        # mỗi game một thư mục
    │   └── assets/         # hình, âm thanh — đổi được mà không sửa logic
    ├── tools/              # script dòng lệnh (kiểm tra nội dung, chuyển Word → JSON)
    └── tests/              # node:test, không cần thư viện ngoài
```

**Không thêm build step, không thêm framework.** HTML + JS module thuần, giống phần Quiz. Server chỉ cần thêm:

```js
app.use('/ngu-van/content', express.static(path.join(__dirname, '..', 'ngu-van', 'content')));
app.use('/ngu-van', express.static(path.join(__dirname, '..', 'ngu-van', 'web')));
app.use('/ngu-van/core', express.static(path.join(__dirname, '..', 'ngu-van', 'core')));
```

## 2. Dùng chung với sảnh

| Thứ | Cách dùng |
|---|---|
| Tài khoản | Đăng nhập của sảnh (`public/js/auth.js`). Ngữ Văn không tự làm đăng nhập. |
| Sổ ghi nhớ | `server/notebook.js`. Nhiệm vụ chưa đạt lưu với `subject: "ngu-van"`, `game`, `taskId`. |
| Admin | Thêm mục "Ngữ Văn" vào `public/admin.html`: tải file Word, xem bản nháp, đánh dấu đã đối chiếu, xem hồ sơ kỹ năng. |
| Thẻ thưởng | Chưa nối. Chờ Đại vương chốt (mục 8 lộ trình). |

## 3. Lược đồ nội dung

Một file JSON = một **bộ nhiệm vụ** (thường ứng với một bài trong SGK).

```jsonc
{
  "id": "g01-ktt-bai1",            // duy nhất toàn series
  "game": "G01",
  "tieu_de": "Bài 1 — ...",
  "trang_thai": "nhap",             // "nhap" | "da_doi_chieu"
  "nguon": {
    "bo_sach": "",                  // Kết nối tri thức / Chân trời sáng tạo / Cánh diều
    "lop": 8, "tap": 1,
    "bai": "", "trang": "",
    "tai_lieu_khac": "",            // SGV, đề cương của cô...
    "doi_chieu_boi": "", "ngay_doi_chieu": ""
  },
  "nhiem_vu": [ /* theo lược đồ riêng của từng game, xem docs/Gxx_*.md */ ]
}
```

**Luật bắt buộc** (script `tools/kiem-tra-noi-dung.js` kiểm):
- `trang_thai: "da_doi_chieu"` ⇒ `nguon.bo_sach`, `nguon.bai`, `nguon.doi_chieu_boi`, `nguon.ngay_doi_chieu` không được trống.
- Mọi id được tham chiếu (đáp án, phản hồi) phải tồn tại trong văn bản.
- Thư mục `content/_mau/` chỉ được chứa `trang_thai: "nhap"`.

### 3.1 Văn bản và "mảnh" chọn được

Văn bản là mảng đoạn; mỗi đoạn là mảng phần tử. Phần tử là **chuỗi** (chữ thường, không chọn được) hoặc **mảnh** `{ "id", "t" }` (chạm để chọn được). Người soạn quyết định mảnh nào chọn được — cả bằng chứng đúng lẫn chi tiết nhiễu đều phải là mảnh, nếu không người chơi chỉ cần đoán chỗ nào bấm được.

```json
"van_ban": {
  "tieu_de": "...", "tac_gia": "",
  "doan": [
    ["Chữ thường ", {"id": "m1", "t": "cụm chọn được"}, " chữ thường."]
  ]
}
```

Một mảnh có thể là một từ, một cụm, một câu thơ — tùy kỹ năng. Thơ nên để mỗi dòng thơ là một đoạn.

## 4. Lõi chấm điểm

- Viết thành hàm thuần trong `core/`, không đụng DOM, không đụng mạng.
- Mỗi game xuất **chỉ số kỹ năng** (không chỉ điểm). G01: `do_day_du`, `do_chinh_xac`, `muc` (`dat` / `gan_dat` / `chua_dat` / `bo_qua`).
- Có test cho đủ 5 trường hợp: đúng, sai, thiếu, thừa, bỏ qua.

## 5. Hồ sơ kỹ năng (lưu ở server)

```jsonc
{ "userId": "...", "game": "G01", "boNhiemVu": "g01-ktt-bai1", "taskId": "nv1",
  "lan": 2, "muc": "gan_dat", "chiSo": { "do_day_du": 0.67, "do_chinh_xac": 1 }, "luc": "ISO time" }
```

Lưu từng lượt (không ghi đè) để thấy tiến bộ. Admin tổng hợp theo kỹ năng, không chỉ theo điểm.

## 6. Nhập liệu

Phụ huynh soạn trong Word theo `docs/MAU_NHAP_LIEU.md`, tải lên Admin → `tools/word-sang-json.js` chuyển thành JSON ở trạng thái `nhap` → phụ huynh xem thử → bấm "Đã đối chiếu" và điền nguồn.

## 7. Phân việc

| Việc | Ai |
|---|---|
| Đặc tả, lược đồ, lõi chấm điểm, test lõi, review, merge | Claude |
| Giao diện, nối server/Admin, chuyển Word → JSON, asset | Ái phi AG |
| Soạn và đối chiếu nội dung | Đại vương |
