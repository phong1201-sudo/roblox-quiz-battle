# Đặc tả cho Antigravity: đòn đánh v2 (Sét, mặc định, Lửa)

Nhánh: `feat/attacks-v2` (tách từ `main`). Không merge vào main.

**Giữ nguyên Băng (pháp sư):** đứng tại chỗ, giơ trượng, phóng tia băng. **Không sửa gì phần của Băng.**

## 1. Sét: nhảy lên cao, chém xuống người boss, rồi lùi về

Làm **giống đòn cũ của bản trước** (đoạn nhảy hiện vẫn dùng cho bộ mặc định trong `combat.js`, hàm xử lý trả lời đúng của chơi đơn), nhưng tác động lên nhân vật rig:

1. **Bật nhảy:** tween `inst.group.position` từ chỗ đứng lên **(1.5, 3.8, 0)**, khoảng 450 ms (lượt mốc có slow-mo thì theo đúng thời lượng cũ), tư thế `raise` (giơ kiếm).
2. **Chém xuống:** ở đỉnh, đổi sang `chop` và lao xuống **(3.2, 0.8, 0)** trong 150 ms. Lúc chạm thì gọi `onHit`.
3. **Sau `onHit`:** giữ nguyên hiệu ứng nguyên tố của Sét hiện có, gồm **tia sét giáng xuống đầu boss** (2 lần) và màn hình lóe.
4. **Lùi về:** nhảy lùi về chỗ đứng (giống `playLeapBack` cũ, khoảng 400–500 ms, tư thế `dodge`, rồi về `idle`), xong mới gọi `onDone`.
5. **Hướng nhìn:** khi đang nhảy, nhân vật quay thẳng về phía boss (bỏ góc lệch 35°); về tới chỗ đứng thì quay lại góc lệch 35° về phía camera.

**Bộ mặc định:** giữ nguyên đường cũ (đã nhảy và chém đúng ý Đại vương), không có hiệu ứng nguyên tố. Chỉ kiểm tra lại là nó vẫn chạy sau khi sửa.

## 2. Lửa: tư thế đứng mới và đòn đập đất

### 2a. Tư thế đứng (idle) mới: cầm búa chéo ngang người

Ảnh: `docs/img/fire_idle_stance.png`. Claude đã chốt các hướng này (không gian mô hình, nhìn về +Z):

```js
// hướng lúc nghỉ (rest) — dùng với aim(rest, target)
const REST = { armL: [0.17, -0.01, 0], hammer: [-0.75, 0.62, -0.22], armR: [-0.49, -0.86, -0.15] };
// tư thế đứng mới
const IDLE_TARGET = { armL: [0.3, -0.95, 0.1], hammer: [-0.6, 0.6, 0.55], armR: [0.3, -0.75, 0.6] };
// idle = { armL: aim(REST.armL, T.armL),
//          weapon: qArmL⁻¹ · aim(REST.hammer, T.hammer),
//          armR: aim(REST.armR, T.armR) }
```

- Sửa `REST_DIR.fire.weapon` trong `player.js` thành `[-0.75, 0.62, -0.22]`. Hướng này Claude đo lại chính xác từ mô hình; các tư thế `raise`/`smash` của Lửa tính lại theo hướng này.
- Rig `fire.rig.json` đã cập nhật: hộp cắt tay trái hẹp lại để không còn mảnh vụn khi xoay tay. Không sửa file này.
- `P.fire.idle` là tư thế trên, **không phải `{}`**.
- `hit` và `dodge` của Lửa **giữ búa theo tư thế đứng mới**: lấy `armL`/`weapon`/`armR` của idle, rồi cộng thêm phần thân, đầu, chân, `$offset` của HIT/DODGE chung. Như vậy búa không bật về tư thế trong tranh.
- Thẻ kho đồ của Lửa cũng hiển thị tư thế đứng mới.

### 2b. Đòn đánh: nhảy lên, đập búa xuống ĐẤT, lửa chạy tới boss

1. **Bật nhảy:** nhảy lên **cao tại chỗ** (tiến lên phía boss khoảng 1 đơn vị), đỉnh khoảng y = 3.0, mất 400 ms. Ở đỉnh, tư thế `raise`: búa giơ qua đầu bằng cả hai tay.
2. **Đập xuống:** rơi xuống trong 150 ms, tư thế `smash`, **đầu búa đập xuống mặt đất ngay trước mặt**, không phải vào boss.
3. **Lúc búa chạm đất:**
   - Một ngọn lửa bùng lên tại chỗ búa chạm (cột lửa ngắn, khoảng 0,3 s).
   - Rung màn hình nhẹ.
   - Rồi **đường lửa chạy dọc mặt đất từ chỗ búa tới chân boss**: dùng `Effects.spawnBossFireWave(điểm_búa_chạm, chân_boss, cb)` như đang làm. `onHit` gọi khi lửa tới boss.
4. **Về chỗ:** nhân vật lùi về chỗ đứng, về tư thế idle mới, rồi gọi `onDone`.

## 3. Chung

- Tổng thời lượng mỗi lượt không vượt quá thời gian an toàn trong `combat.js` (khoảng 6 s). Lượt mốc (milestone) có slow-mo vẫn phải chạy đúng.
- Hai người chơi (đồng đội đánh boss): người bên phải nhảy theo hướng ngược lại, rồi về đúng chỗ của mình.
- Không thêm file 3D hay ảnh nào. Hiệu ứng vẽ bằng code.

## 4. Kiểm tra và báo cáo

- Nếu máy không vào được trận (kẹt "Đang tải câu hỏi"), ghi rõ trong báo cáo. Claude sẽ chạy thử.
- Commit nhỏ theo mục 1 và 2, push nhánh `feat/attacks-v2`, báo lại.
