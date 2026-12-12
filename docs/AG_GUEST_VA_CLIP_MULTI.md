# AG: Chế độ Khách (guest) + Clip chế độ nhiều người (spec)

Người viết: Claude · Người làm: Antigravity (Ái phi AG) · Ngày: 2026-12-12
Làm trên nhánh `feat/guest-and-multi-clips`. Push xong báo lại, **không merge**: Claude sẽ duyệt rồi merge.

---

## PHẦN A: Chế độ Khách (làm ngay)

### Mục tiêu
Ai mở game cũng **chơi được ngay**, không bị bắt đăng nhập hay đăng ký. Chỉ khi người chơi **đạt PERFECT**
(được thưởng mảnh đồ, lá bài trùm hoặc thẻ phút), game mới mời: *"Tạo nick để giữ phần thưởng? Không tạo thì tải lại game sẽ mất."*

### Hành vi
1. **Vào game:**
   - Nếu chưa đăng nhập, tự tạo tài khoản khách cục bộ: `{ guest: true, username: 'Khách-' + 4 chữ số ngẫu nhiên }`.
   - Khách chỉ sống trong bộ nhớ trang, không lưu localStorage, đúng ý "tải lại là mất".
   - Màn chọn chế độ, menu, chơi đơn, chơi nhiều người, luyện thi và sổ ghi nhớ đều dùng được.
   - Thanh tài khoản ở góc màn hình hiện `👤 Khách-1234`, với 2 nút "Đăng nhập" và "Tạo nick" thay cho "Đổi mật khẩu" và "Đăng xuất".
2. **Mọi chỗ đang chặn bằng `Auth.showAuthModal()` khi chưa đăng nhập** (khoảng 12 chỗ, tìm bằng `grep -rn "showAuthModal()" public/js`):
   - Bỏ chặn để khách chơi luôn.
   - **Giữ chặn** ở trang quản trị (admin) và ở "Đổi mật khẩu".
3. **Phần thưởng của khách** chỉ giữ trong bộ nhớ trang:
   - Mảnh đồ và bộ đồ mở khóa: Armory/Túi đồ phải hiển thị và mặc được ngay trong phiên.
   - Lá bài trùm.
   - Ví phút luyện thi (cộng phút, số trận, thắng, perfect).

   Máy chủ **không ghi** gì cho khách vì khách không có userId. Ở chế độ nhiều người, máy chủ hiện đã bỏ qua người không có `userId` khi cấp thưởng.
   Phía máy khách cần tự cộng phần thưởng cho khách khi thắng. Ví dụ ở trận nhiều người: dùng `verdicts[socket.id]` trong `game_over` để biết mình có PERFECT không, rồi cộng như chơi đơn.
4. **Khi khách vừa nhận phần thưởng** (sau màn mở đồ, mở lá bài hoặc lật thẻ phút), hiện hộp mời:
   - Tiêu đề: **"🎉 Bạn vừa nhận phần thưởng!"**
   - Nội dung: "Tạo nick (tên + mật khẩu) để giữ bộ đồ, lá bài và phút chơi. Không tạo thì tải lại game sẽ mất hết."
   - Nút **"Tạo nick ngay"** mở form đăng ký có sẵn, có điền sẵn ô tên. Kèm link nhỏ "Tôi đã có nick → Đăng nhập".
   - Nút **"Để sau"** đóng hộp. Hộp hiện lại ở lần PERFECT sau, tối đa 1 lần mỗi trận.
5. **Đăng ký hoặc đăng nhập thành công từ tài khoản khách:** chuyển toàn bộ phần thưởng của phiên khách vào tài khoản. Gọi đúng các API lưu hiện có:
   - Bộ đồ: `persistUnlockSet`, cùng API lưu mảnh đồ đang dùng khi PERFECT.
   - Lá bài: API cộng lá bài trùm.
   - Ví phút: API ví luyện thi (`server/examWallet.js`).

   Chỗ nào chưa có API thì thêm một route nhỏ, **có kiểm tra đăng nhập**, nhận danh sách phần thưởng của phiên khách:
   - Chỉ chấp nhận đúng các loại phần thưởng hợp lệ (bộ đồ có thật, lá bài có thật).
   - Giới hạn số lượng: tối đa 4 bộ đồ, 4 lá bài, 200 phút.

   Sau khi chuyển xong, thông báo "Đã lưu phần thưởng vào nick X".
6. **Đăng xuất:** quay về trạng thái khách mới, túi đồ trống (giữ cơ chế reset túi đồ khi đổi tài khoản, `qb3d_last_user`).
7. **Chơi nhiều người:** khách vào phòng với tên `Khách-1234`, và trong `create_room`/`join_room` **không gửi `userId`**.

### Không được làm
- Không đổi luật trận đấu hay luật phần thưởng.
- Không lưu khách xuống máy chủ hay MongoDB.
- Không bỏ đăng nhập của admin.

### Tự kiểm tra
- Mở game ở tab ẩn danh: chơi được ngay, không thấy form đăng nhập.
- Đạt PERFECT ở mức Dễ: nhận đồ, mặc được ngay, hộp mời hiện ra. Bấm "Để sau" rồi tải lại trang: đồ mất.
- Lặp lại, lần này bấm "Tạo nick ngay" và đăng ký, rồi tải lại trang và đăng nhập: đồ vẫn còn.
- Khách và người có nick chơi chung một phòng 2 vs Boss: chạy bình thường, chỉ người có nick được lưu ở máy chủ.
- Luyện thi bằng tài khoản khách: PERFECT cộng phút vào ví của phiên và hiện hộp mời.

---

## PHẦN B: Clip chế độ nhiều người (làm khi Trẫm đưa file)

Trẫm đặt 5 file vào `F:/Antigravity/clips_multi/`:

| File Trẫm đặt | Đưa vào repo thành | Phát khi |
|---|---|---|
| clip tiêu diệt boss Sét | `public/assets/clips/team_thunder.mp4` | 2 vs Boss, người chơi đạt **PERFECT hoặc Thắng** trước boss Sét |
| … boss Lửa | `public/assets/clips/team_fire.mp4` | như trên, boss Lửa |
| … boss Băng | `public/assets/clips/team_frost.mp4` | như trên, boss Băng |
| … boss Đột biến | `public/assets/clips/team_mutant.mp4` | như trên, boss Đột biến |
| clip 1 vs 1 | `public/assets/clips/pvp_win.mp4` | 1 vs 1, **người thắng** (người thua và trận hòa không phát) |

- **Nén như các clip perfect hiện có:** H.264, khoảng 720p, mỗi file khoảng 2 MB, không cần tiếng nếu clip không có tiếng.
- **Cách phát:** dùng lại `playClip()` trong `public/js/ui/endScreen.js`. Clip dừng ở khung cuối, rồi chữ kết quả mới hiện, giống clip PERFECT chơi đơn.
  - Phát cho cả luyện tập lẫn luyện thi ở chế độ nhiều người.
  - Nếu file không tồn tại (404) thì bỏ qua clip, vào màn kết quả như cũ.
- Sau khi chép xong, chuyển 5 file gốc vào `F:/Antigravity/clips_multi/_da_dung/` cho khỏi nhầm.

Nếu Trẫm chưa đưa file thì làm xong phần phát clip (code) trước, file thêm sau.

---

Báo lại khi xong:
- Đã thử những gì.
- Các API đã thêm hay sửa.
- Những chỗ đã bỏ chặn đăng nhập (liệt kê file và dòng).
