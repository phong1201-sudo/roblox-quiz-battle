# Đặc tả cho Antigravity: thay hình 3 lá bài thưởng (boss Băng nhân đột biến)

Nhánh: `feat/card-art` (tách từ `main`). Không merge vào main.

## Đã có sẵn (Claude làm)

Ảnh mới do Đại vương làm, đã xóa dấu Gemini, cắt góc trong suốt, nén webp (khoảng 125 KB mỗi ảnh):

| Lá | File | Tier trong dữ liệu |
|---|---|---|
| Trùm bé (Dễ, 10′) | `public/assets/cards/trum_be.webp` | `be` |
| Trùm nhỡ (Trung bình, 20′) | `public/assets/cards/trum_nho.webp` | `nho` |
| Trùm cuối (Khó, 30′) | `public/assets/cards/trum_cuoi.webp` | `cuoi` |

Ảnh đã có sẵn tiêu đề và lời chú thích, nên **không vẽ thêm chữ đè lên ảnh**.

## Việc cần làm

1. **`public/js/ui/cards.js` – `renderCard(card, opts)`:** thay toàn bộ lá bài vẽ bằng HTML/SVG bằng **ảnh** của tier tương ứng (`<img>`, `object-fit: contain`, giữ đúng tỉ lệ ảnh, ảnh Trùm bé hơi cao hơn hai ảnh kia).
   - Giữ hiệu ứng lấp lánh chạy qua (`.lbt-shine`), chỉ cho lá chưa dùng.
   - Lá đã dùng: ảnh xám nhạt (filter trên ảnh) và **giữ nguyên con dấu đỏ "ĐÃ DÙNG" + ngày giờ** đè lên giữa lá.
   - Dưới ảnh (bên ngoài lá) hiện một dòng nhỏ: "Nhận dd/mm/yyyy hh:mm · 20 câu PERFECT".
2. **Màn nhận lá bài** (`showCardReveal`): giữ hiệu ứng lật. Mặt trước là ảnh mới; mặt sau giữ như cũ.
3. **Bộ sưu tập** (`openCardCollection`): lưới hiện ảnh mới, cỡ nhỏ (khoảng 170 px ngang), nút "Dùng N phút" giữ nguyên (bấm 2 lần).
4. **Trang Admin** (`openAdminCards`): thêm ảnh nhỏ (khoảng 40 px) của lá trước mỗi dòng.
5. **`server/cards.js`:** đổi lời chú thích cho khớp ảnh mới (dùng cho lá nhận từ nay về sau):
   - be: "Con đạt được giải thưởng phế phẩm: +10' chơi, bỏ qua sự gào thét của quái vật mẹ"
   - nho: "Con đạt giải thưởng khá khẩm +20' chơi, bỏ qua sự gào thét của quái vật mẹ"
   - cuoi: "Con đạt được giải thưởng cực phẩm +30' chơi, bỏ qua sự gào thét của quái vật mẹ"

   Có thể bỏ hàm `noteFor` và cho chú thích vào `CARD_TYPES`.
6. **CSS (`public/css/style.css`):** gỡ các style lá bài cũ không còn dùng (`.lbt-inner`, `.lbt-art`…), giữ `.lbt-stamp`, `.lbt-shine`, `.lbt-flip`, `.lbt-back`, `.lbt-btn`, `.lbt-grid`. Lá phải vừa màn hình điện thoại dựng đứng (390 px ngang).
7. **Tăng số phiên bản cache** trong `public/index.html` (`?v=` của main.js và style.css).

## Kiểm tra

- Mở bộ sưu tập (có lá chưa dùng và đã dùng), màn nhận lá, trang Admin, trên cả khung máy tính và khung điện thoại.
- Commit, push nhánh `feat/card-art`, báo lại khi xong. Claude sẽ kiểm tra rồi merge.
