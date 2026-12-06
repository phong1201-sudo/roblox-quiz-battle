# G01 — Truy Tìm Bằng Chứng (đặc tả 1.1)

**Trạng thái:** Chờ build · **Nhánh:** `feat/ngu-van-g01` (từ `ngu-van`)
**Nguồn:** brief "G01 Build Brief 1.0" của Đại vương. Đã chốt: **bỏ Godot 3D, làm web HTML/JS**, phòng điều tra là tranh 2D có điểm chạm. Giữ nguyên căn cứ sư phạm, luật nội dung và tiêu chí nghiệm thu của brief.

## 1. Kỹ năng (theo brief)

1. Đọc kỹ câu hỏi, xác định từ khóa.
2. Tìm từ ngữ/hình ảnh/chi tiết liên quan trong văn bản.
3. Phân biệt chi tiết liên quan với chi tiết nhiễu.
4. Chọn đủ bằng chứng cần thiết.

Căn cứ: tài liệu "Các bước khi làm phần đọc" và "Rèn kỹ năng đọc hiểu thơ chương trình mới" (đọc kỹ đề → gạch chân từ quan trọng → đọc văn bản tìm từ ngữ/hình ảnh liên quan → đọc lại, sửa).

**Ngoài phạm vi:** viết bài, phân tích chuyên sâu, chiến đấu, multiplayer, cửa hàng, nhiều bản đồ, thế giới mở, hội thoại tự do, AI chấm.

## 2. Đo kỹ năng

| Kỹ năng | Chỉ số | Lõi | Ảnh hưởng mức đạt |
|---|---|---|---|
| Hiểu yêu cầu | `ti_le` từ khóa trúng, `so_tu_thua` | `core/cham-tu-khoa.js` | Không — chỉ báo |
| Độ bao phủ | `do_day_du` | `core/cham-bang-chung.js` | Có |
| Độ chính xác / liên quan | `do_chinh_xac`, danh sách `thua` | `core/cham-bang-chung.js` | Có |

Mức đạt mỗi nhiệm vụ: `dat` (đủ `toi_thieu` bằng chứng bắt buộc, không thừa) · `gan_dat` (trúng ≥ 1) · `chua_dat` · `bo_qua` (nộp rỗng). **PERFECT** bộ = mọi nhiệm vụ `dat` ngay lần đầu.

## 3. Vòng chơi (một nhiệm vụ)

1. **Nhận nhiệm vụ:** thẻ thám tử (tranh tĩnh + 1–2 câu thoại cố định) đưa yêu cầu. Không có hội thoại nhánh.
2. **Đọc yêu cầu:** chạm từng từ để gạch chân từ khóa → nút "Bắt đầu điều tra". Không chặn nếu gạch sai.
3. **Căn phòng:** tranh 2D, 4–6 đồ vật chạm được; mỗi đồ vật mở **một trang** của văn bản (trường `trang`). Đồ vật đã xem có dấu ✓. Nút "Xem toàn văn" luôn có (đọc cả văn bản trên một trang cuộn được). Không có trường `trang` thì bỏ căn phòng, vào thẳng toàn văn.
4. **Điều tra trên trang:** chạm cụm chữ để gạch đỏ / bỏ gạch. Mảnh không được tô sẵn. Cụm đã gạch vào **Hồ sơ** (thanh dưới đáy, đếm số manh mối, mở ra xem và bỏ được). Không thu trùng.
5. **Nộp hồ sơ.**
6. **Chưa `dat` lần đầu** → báo "còn thiếu n / có n chi tiết chưa trả lời đúng câu hỏi" (`goiYLamLai`), cho sửa **một** lần, chưa lộ đáp án.
7. **Phản hồi:** từng mảnh ✅ đúng · 🟡 chấp nhận · ❌ thừa (kèm lý do) · 🔍 bỏ sót (hiện ra, kèm lý do); kết quả từ khóa (từ trúng/sót); `giai_thich_chung`; mức đạt.
8. Hết bộ → bảng tổng kết theo 3 kỹ năng; gợi ý "hay chọn thừa" / "hay bỏ sót" / "chưa gạch đúng từ khóa" khi một chỉ số thấp rõ. Nút chơi lại.

Một bộ 5–8 nhiệm vụ, mục tiêu 5–8 phút.

## 4. Dữ liệu

Lược đồ chung: `01_KIEN_TRUC.md` §3. Nhiệm vụ G01:

```jsonc
{
  "id": "nv1",
  "van_ban": { "tieu_de": "", "tac_gia": "", "doan": [ /* chuỗi + mảnh {id,t} */ ] },
  "yeu_cau": "Tìm những chi tiết cho thấy ...",
  "tu_khoa": ["chăm chỉ", "cẩn thận"],      // tùy chọn; phải có nguyên văn trong yeu_cau
  "trang": [ { "ten": "Tủ sách", "doan": [0, 1] }, { "ten": "Bàn", "doan": [2] } ], // tùy chọn; phủ mọi đoạn đúng 1 lần
  "bang_chung": { "bat_buoc": ["m2"], "chap_nhan": [], "toi_thieu": 1 },
  "phan_hoi": { "m1": "vì sao không phù hợp ..." },   // bắt buộc cho mọi mảnh nhiễu
  "giai_thich_chung": ""
}
```

Ánh xạ với brief: `content_status: DEMO_CONTENT_NOT_CURRICULUM` = file trong `content/_mau/` (bắt buộc `trang_thai: "nhap"`). Brief dùng danh sách thẻ bằng chứng cắt sẵn (`evidence_items`); **không dùng** vì biến thành trắc nghiệm — bằng chứng phải nằm trong văn bản để con tự tìm.

`docs/CONTENT_PROVENANCE.md` **sinh tự động** từ trường `nguon` của mọi bộ (script của AG), không soạn tay.

## 5. Kỹ thuật

- HTML + JS module thuần, không framework, không build. Chạy độc lập bằng server tĩnh của `ngu-van/` (giữ tiền tố `/ngu-van/` để ghép vào sảnh không phải sửa đường dẫn).
- Tiến trình lưu `localStorage` (bọc try/catch) trong giai đoạn thử. Tài khoản, Sổ ghi nhớ của sảnh: đợt ghép.
- Hình ở `web/assets/g01/`, vị trí điểm chạm (theo % khung tranh) và tên tệp hình ở `web/g01/theme.js`. Đồ vật thứ k trong tranh ↔ `trang[k]`. Đổi tranh không đổi dữ liệu hay luật.
- Nhân vật thám tử: `web/assets/g01/tham-tu.webp` (640×1040, ~50 KB). Căn phòng chưa có tranh: khung CSS + emoji.

## 6. Skill (AG đọc, không cài plugin)

Từ `abagames/agentic-gamedev-skills` (MIT), chỉ 5 file `.agents/skills/<tên>/SKILL.md`:
`designing-mini-games`, `stress-testing-game-concepts`, `implementing-gameplay-invariants`, `smoke-testing-web-games`, `auditing-game-screen-readability`.
Ghi đã đọc gì, áp dụng gì vào `docs/BUILD_SKILLS_USED.md`. Skill xung đột với đặc tả → theo đặc tả.

## 7. Nghiệm thu (gộp brief §9)

**Chức năng:** khởi động được · nhận nhiệm vụ, gạch từ khóa · mở từng trang qua đồ vật và toàn văn · đọc trọn văn bản trên màn 375px · gạch/bỏ gạch, không thu trùng · nộp · chấm đúng các trường hợp đúng / sai / thiếu / thừa / bỏ qua / chấp nhận · phản hồi giải thích · làm lại 1 lần · tổng kết · chơi lại.
**Dữ liệu:** đọc từ JSON · JSON lỗi hiện thông báo dễ hiểu (dùng `kiemTraBo`) · không viết cứng văn bản/đáp án · thay tranh không hỏng tương tác.
**Chất lượng:** `npm run kiem-tra`, `npm test` qua · không lỗi console · `docs/TEST_REPORT.md` ghi rõ đã test / chưa test · không báo PASS khi chưa chạy.

## 8. Sau chơi thử

_(ghi 3 chỗ con vướng)_
