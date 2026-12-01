# Đặc tả cho Antigravity: nhân vật 3D theo tranh của con

Nhánh: `feat/characters3d` (tách từ `main`). Làm trên nhánh này, **không merge vào main**. Claude kiểm tra rồi mới merge.

## 0. Đã có sẵn (Claude làm, đừng viết lại)

| File | Là gì |
|---|---|
| `public/assets/characters3d/{frost,fire,thunder}.glb` | Mô hình từ tranh của con, đã giảm còn 40 nghìn mặt (khoảng 1,7 MB mỗi file). Ảnh bề mặt dạng webp, **không dùng Draco** |
| `public/assets/characters3d/{frost,fire,thunder}.rig.json` | Chỗ cắt khớp của từng nhân vật: đầu, thân, 2 tay, 2 chân, vũ khí, cùng tâm xoay của từng khớp |
| `public/js/game/rigSplit.js` | `buildRig(gltf.scene, rigJson, 3.2)` trả về `{ root, joints, parts, rest, hasWeapon }`, kèm `aim(from, to)`, `applyPose(r, poseA, poseB, t)`, `resetPose(r)` |
| `art-src/prototypes/frost_cast_proof.html` | **Mẫu chuẩn**: Băng giơ trượng, chĩa ra trước, phóng tia băng tới boss, trúng đòn, né. Video: `Bang_PhongBang_ThuNghiem.mp4` |

**Quy ước:**
- Mô hình quay mặt về +Z, trục Y hướng lên.
- `joints` gồm `hips`, `torso`, `head`, `armR`, `armL`, `legR`, `legL`, `weapon`.
- Vũ khí là con của tay cầm: Băng cầm ở `armR`, Lửa và Sét cầm ở `armL` (tay bên phải người xem).
- Một tư thế là `{ joint: Quaternion }`, thêm `$offset` (Vector3) nếu muốn dịch hông.
- Hướng tay và vũ khí lúc nghỉ, dùng với `aim()`:

  | Nhân vật | Tay cầm (vai → bàn tay) | Vũ khí |
  |---|---|---|
  | frost | `[-0.22,-0.15,0]` | trục trượng `[0.095,0.55,0]` |
  | fire | `[0.17,-0.01,0]` | cán búa, từ tay về đầu búa: `[-0.43,0.36,0]` |
  | thunder | `[0.13,-0.24,0]` | lưỡi kiếm `[0.30,0.31,0]` |

## 1. Thay nhân vật trong game

1. **Hàm tạo nhân vật mới:** trong `public/js/game/player.js`, thêm `createRiggedPlayerInstance(scene, outfit, homePos, facingY)` cho `outfit` là `frost`, `fire`, `thunder`.
   - Nạp GLB và rig.json, gọi `buildRig(..., 3.2)`.
   - Trả về **đúng giao diện cũ** của `createPlayerInstance`: `{ group, poses, setPose, homePos, facingY, outfit, playSlash, playHurt, playDodge }`. Như vậy `scene.js` và `combat.js` gần như không phải sửa.
   - `group` chứa `r.root`.
   - Hướng nhìn: quay về phía boss nhưng **lệch 35° về phía camera** (`facingY - 0.6` với người chơi bên trái) để thấy rõ tranh của con.
2. **Rẽ nhánh trong `createPlayerInstance`:** outfit `frost`/`fire`/`thunder` thì gọi hàm mới; `default` vẫn dùng 4 file tư thế cũ cho đến khi con vẽ nhân vật mặc định.
3. **`setPose(name)`** với `idle | slash | hit | dodge`: chuyển **mượt** sang tư thế đích trong 0,12–0,2 giây (dùng `applyPose`), không giật hình.
   - Ở tư thế idle có "thở" nhẹ: `torso.position.y += sin(t*3) * 0.004`. Cập nhật trong `updatePlayer(dt)`.
   - `Player.setPlayerPose(...)` toàn cục mà `combat.js` đang gọi phải chuyển tới instance có rig.
4. **Xóa 12 file cũ** `public/assets/character/player_{fire,frost,thunder}_{idle,slash,hit,dodge}.glb`, nhưng chỉ khi game đã chạy ổn bằng nhân vật mới. Giữ lại `player_default_*`.

## 2. Đòn đánh theo ý con (`playSlash`)

Gọi `onHit` đúng lúc đòn chạm boss để `combat.js` trừ máu và rung boss như cũ. Tổng thời lượng mỗi đòn khoảng 1,0–1,3 giây.

| Nhân vật | Động tác | Hiệu ứng (vẽ bằng code, không thêm file ảnh) |
|---|---|---|
| ❄️ Băng (pháp sư) | **Một tay**: giơ trượng lên (0,35 s), rồi chĩa thẳng về boss (0,15 s), giữ 1 s. Làm y như mẫu `frost_cast_proof.html` | Tia băng từ **đầu trượng** tới boss: trụ sáng + lõi trắng + mảnh băng chạy dọc + quả cầu sáng ở boss. `onHit` khi tia tới boss |
| 🔥 Lửa | **Hai tay** giơ búa qua đầu, ngả người ra sau (0,4 s), rồi **đập xuống đất** trước mặt (0,15 s). Tay còn lại (`armR`) cũng đưa lên như cùng cầm cán | Lúc búa chạm đất: một **đường lửa chạy dọc mặt đất** từ chỗ búa tới chân boss (khoảng 0,5 s, các đốm cam/vàng bốc lên, để lại vệt cháy rồi tắt dần), cộng rung màn hình nhẹ. `onHit` khi đường lửa tới boss |
| ⚡ Sét | **Một tay** vung kiếm từ trên xuống chéo (giơ 0,3 s, chém 0,12 s) | Ngay sau nhát chém: **tia sét giáng từ trên trời xuống đầu boss**, dạng tia gấp khúc, chớp 2 lần, kèm màn hình lóe trắng nhẹ. `onHit` khi sét chạm boss |
| Mặc định | Giữ đòn chém cũ | Không hiệu ứng |

**Trúng đòn** (`playHurt`): ngả người ra sau, đầu giật, hai tay hất lên, lùi nhẹ, sau 0,4 s trở về.
**Né** (`playDodge`): nghiêng người và hạ thấp, lùi chéo ra sau, khoảng 0,5 s.
Cả hai đã có mẫu trong `frost_cast_proof.html` (tư thế `hit`, `dodge`); dùng chung cho cả ba nhân vật.

Hiệu ứng nào đã có trong `effects.js` / `vfx.js` (sét, lửa, băng của boss) thì **dùng lại**, chỉ đổi điểm đầu và hướng.

## 3. Thưởng vũ khí và bộ đồ (luật cũ)

- PERFECT Dễ được vũ khí, Trung bình được bộ đồ, Khó được cả hai. Dữ liệu `inventory[element]` gồm `weapon`, `outfit`, đã có sẵn.
- **Có bộ đồ, chưa có vũ khí:** hiện nhân vật, **ẩn** `r.parts.weapon`, dùng đòn chém tay không đơn giản và không có hiệu ứng nguyên tố.
- **Có vũ khí, chưa có bộ đồ:** hiện nhân vật mặc định, gắn **mesh vũ khí** của nguyên tố đó vào tay phải của nhân vật mặc định. Nếu khó thì bỏ qua và ghi vào báo cáo.
- **Có đủ bộ:** nhân vật và vũ khí đầy đủ, kèm hiệu ứng nguyên tố.
- Luật sát thương giữ nguyên như hiện tại.

## 4. Kho đồ (armory)

- Thẻ của 3 bộ nguyên tố hiển thị **nhân vật mới xoay chậm** (dùng `buildRig`, tư thế idle) thay cho file idle cũ.
- Thẻ chưa mở khóa vẫn hiện tối như cũ.

## 5. Bắt buộc

- **Dung lượng:** không thêm file 3D nào khác. Hiệu ứng vẽ bằng code.
- **Hiệu năng:** dùng chung một mô hình đã nạp (cache theo `outfit`) khi 2 người chơi mặc cùng bộ. Với instance thứ hai, clone `r.root`, hoặc gọi lại `buildRig` từ cùng `gltf.scene` (rẻ, vì dùng chung vertex buffer).
- **Thử trên khung điện thoại dựng đứng** (390×844) và máy tính.
- **Chơi một lượt** đơn với mỗi bộ: đủ đòn đánh, trúng đòn, né, kết thúc trận.
- **Chơi một trận nhiều người** (2 tab) với 2 bộ khác nhau.
- **Commit nhỏ theo từng mục 1 → 4**, rồi push nhánh `feat/characters3d`.

## 6. Báo cáo khi xong

- Những gì đã làm theo từng mục, những gì bỏ qua và lý do.
- Ảnh hoặc video ngắn (nếu chụp được) của từng đòn.
- Lỗi còn lại, nếu có.
