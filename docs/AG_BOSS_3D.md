# Đặc tả cho Antigravity: thay 4 boss bằng nhân vật 3D mới

Nhánh: `feat/bosses3d` (đã có sẵn mô hình và chỗ cắt khớp). Làm trên nhánh này, **không merge vào main**. Claude kiểm tra rồi mới merge.

Nguyên tắc của Đại vương: **thay thì thay cho hết.** Cả 4 boss dùng mô hình mới. Mỗi boss đánh theo vũ khí của mình, giống cách nhân vật của con đánh.

## 0. Đã có sẵn (Claude làm, đừng viết lại)

| File | Là gì |
|---|---|
| `public/assets/bosses3d/{fire,frost,thunder,mutant}_boss.glb` | Mô hình 4 boss, đã giảm còn 40 nghìn mặt (1,7–2 MB mỗi file). Ảnh bề mặt webp, **không Draco** |
| `public/assets/bosses3d/*_boss.rig.json` | Chỗ cắt khớp, đọc bằng `buildRig` trong `public/js/game/rigSplit.js` (đúng hàm đang dùng cho nhân vật của con) |
| `art-src/bosses/proto/*_poses.js` | Tư thế mẫu Claude đã thử, dùng với `pc.html` |
| `docs/img/boss_poses.png` | Ảnh tư thế: nghỉ, giơ vũ khí, ra đòn của từng boss |

**Quy ước:**
- Mô hình quay mặt về +Z, trục Y hướng lên.
- `buildRig(gltf.scene, rigJson, 6.4)`: boss cao 6,4, gấp đôi người chơi như hiện nay.
- Các khớp:

  | Boss | Khớp | Vũ khí |
  |---|---|---|
  | Băng (`frost_boss`) | `torso`, `head`, `armR`, `armL`, `weapon` (trượng, con của `armR`) | Áo choàng dài, nên **không có chân** |
  | Lửa (`fire_boss`) | `torso`, `head`, `legR`, `legL`, `weapon` | Búa cầm 2 tay. `weapon` gồm **cả 2 tay lẫn búa**, xoay quanh đường vai |
  | Sét (`thunder_boss`), Băng nhân đột biến (`mutant_boss`) | `torso`, `head`, `armR`, `armL`, `legR`, `legL`, `weapon` (kiếm, con của `armR`) | Áo choàng của Sét đi theo `torso` |

## 1. Tư thế (chép đúng số)

`E(x,y,z)` là Quaternion từ Euler. `A(from,to)` là `aim()` trong `rigSplit.js`. `L(qArm, from, to) = qArm⁻¹ · A(from, to)`, tức hướng vũ khí tính trong hệ của tay cầm (giống hàm `local` trong `player.js`).

```js
// Lửa
fire: {
  raise: { weapon: E(-0.5,0,-1.1), torso: E(-0.25,0,0), head: E(-0.15,0,0) },
  smash: { weapon: E(1.7,0,-1.1), torso: E(0.45,0,0), head: E(0.2,0,0), legR: E(-0.3,0,0), legL: E(0.25,0,0) },
}
// Băng
frost: {
  raise: { armR: E(-2.6,0,0.15), weapon: E(2.6,0,0), torso: E(-0.1,0,0) },
  cast:  { armR: E(-1.3,0,0), weapon: E(2.55,0,0), torso: E(0.1,0,0), armL: E(-0.6,0,0.4) },
}
// Sét và Băng nhân đột biến: chung công thức, chỉ khác hướng nghỉ
const SWORD_REST = {
  thunder: { arm: [-0.07,-0.24,0.08], blade: [-0.01,0.32,0.5] },
  mutant:  { arm: [-0.05,-0.22,0.14], blade: [0.47,0.32,0.49] },
};
const qU = A(arm, [-0.15,1,-0.25]), qD = A(arm, [0,-0.35,1]);
raise: { armR: qU, weapon: L(qU, blade, [0.1,0.5,-0.85]), torso: E(-0.2,0,0), head: E(-0.1,0,0), armL: E(-0.6,0,0.5) },
chop:  { armR: qD, weapon: L(qD, blade, [0.05,-0.55,1]), torso: E(0.4,0,0), head: E(0.15,0,0), legR: E(-0.4,0,0), legL: E(0.3,0,0), armL: E(0.3,0,0.3) },
```

**Dùng chung cho cả 4 boss:**
- `hit`: `torso: E(-0.35,0,0)`, `head: E(-0.3,0,0)`, hai tay hất ra (nếu có `armR`/`armL`).
- `idle`: `{}`, cộng "thở" nhẹ: `torso` nhún theo sin, biên độ khoảng 0,5% chiều cao.

Chuyển tư thế phải **mượt** trong 0,12–0,2 giây, dùng `applyPose` như ở nhân vật của con.

## 2. Nạp boss (`public/js/game/boss.js`)

1. **Thay `loadSingleBossPose` và 4 file tư thế:** mỗi boss chỉ nạp **1 file** `/assets/bosses3d/<el>_boss.glb` cùng `<el>_boss.rig.json`, rồi `buildRig(..., 6.4)`.
   - `el` là `thunder`, `fire`, `frost` hoặc `mutant`.
   - **`mutant` có mô hình riêng**, không còn mượn mô hình Băng tô xanh nữa.
2. **Gắn vào game:** đặt `r.root` vào `bossGroup` như cũ. `bossGroup` giữ vị trí `BOSS_HOME`, `rotation.y = -π/2`.
   - Riêng `r.root.rotation.y = +0.5` để boss **lệch về phía camera**, thấy rõ mặt.
   - Lúc nhảy chém, xoay `r.root` thẳng về phía người chơi (`0`), xong đòn trả lại `0.5`.
3. **`setBossPose(name)`:** chuyển sang dùng rig, với các tư thế `idle | angry | attack | hit`.
   - `angry`: dùng tư thế `raise` của boss đó, giữ 0,3 s.
   - `attack`: do `playBossAttack` điều khiển (mục 3).
4. **Hiệu ứng đổi màu:** đổi màu khi trúng đòn (đỏ), hóa băng hoặc cháy đen khi thua, v.v. vẫn chạy y như cũ.
   - Thêm vật liệu của mô hình rig vào `customBossMaterials` / `customBossOrigColors` / `customBossOrigEmissives` để các hiệu ứng này tìm thấy.
5. **Bỏ phần tô màu boss biến thể:** bỏ `tint`, `tintAmount`, `emissive` trong `bossVariants.js`, và bỏ lời gọi `_tintMaterial`.
   - Giữ `BOSS_VARIANTS.mutant.name`, `emoji` và `visualElement()` cho âm thanh và sân đấu.
6. **Trường hợp nạp hỏng:** vẫn dùng `createFallbackBlockBoss`.
7. **Máy yếu:** không còn tư thế nặng nào cần bỏ qua, vì cả 4 boss chỉ có 1 file. `bossActionPosesToLoad` thôi dùng cho boss.

## 3. Boss đánh khi con trả lời sai (`playBossAttack`)

Đòn chọn theo **vũ khí của boss**, không theo `visualElement`.

- **Vị trí người chơi:** người đang bị đánh, mặc định `(-4.5, 0, 0)`. Ở chế độ nhiều người, lấy vị trí người bị đánh nếu đã có sẵn, không thì dùng mặc định.
- **`onPeak`:** gọi đúng lúc đòn chạm người chơi để `combat.js` trừ máu và cho người chơi trúng đòn hoặc né như cũ.
- **Thời lượng:** mỗi đòn khoảng 1,2–1,8 giây. **Tăng hẹn giờ an toàn** (`_safetyTimer`, hiện là 1600 ms) lên 3000 ms.

| Boss | Động tác | Hiệu ứng (dùng lại hàm trong `effects.js`) |
|---|---|---|
| ❄️ Băng (trượng) | **Đứng tại chỗ.** `raise` 0,35 s, rồi `cast` 0,15 s (trượng chĩa vào người chơi), giữ khoảng 0,8 s, rồi về `idle` | **Tia băng từ đầu trượng** tới ngực người chơi, giống tia băng của nhân vật Băng (`createFrostBeamFX` trong `player.js`; chuyển hàm này sang `effects.js` và export để boss và người chơi dùng chung). Điểm đầu tia là đầu trượng, tính theo `weaponJoint.localToWorld(new Vector3(0.02, 0.5, -0.01))`. Gọi `onPeak` khi tia tới người chơi |
| 🔥 Lửa (búa) | `raise` trong lúc **nhảy tại chỗ** lên `y ≈ 2.5` (0,4 s), rồi `smash` khi rơi xuống đất (0,15 s). Rung màn hình | Chỗ búa chạm đất bùng lửa, rồi **đường lửa chạy dọc mặt đất tới chân người chơi**: `Effects.spawnBossFireWave(điểm búa chạm, chân người chơi, cb)`, giống đòn Lửa của con nhưng chạy ngược chiều. Gọi `onPeak` khi lửa tới người chơi |
| ⚡ Sét (kiếm) | **Nhảy về phía người chơi**: `raise`, tới đỉnh nhảy `(xNgười + 3.5, 4.5, 0)` trong 0,45 s. `chop` lao xuống `(xNgười + 2.2, 0.5, 0)` trong 0,15 s. Rồi `hit` nhẹ hoặc `idle`, nhảy vòng cung về `BOSS_HOME` (0,45 s) | Lúc chém: **sét giáng 2 lần xuống đầu người chơi** (`spawnSkyThunderbolt`, cách nhau 130 ms) cộng màn hình lóe trắng (`screenFlash`). Gọi `onPeak` ở nhát chém |
| 🧬 Băng nhân đột biến (kiếm) | Giống hệt Sét: nhảy tới, chém xuống, nhảy về | **Không có sét.** Chỉ có tia lóe trắng ngắn ở chỗ kiếm chạm và rung màn hình nhẹ. Gọi `onPeak` ở nhát chém |

**Bỏ hẳn** các đòn boss cũ (`spawnBossMoltenFlameWave` đi từ boss, `spawnBossFrostSpikeWave`, `spawnBossLightningBeam` đi ngang). Không xóa hàm nếu chỗ khác còn dùng.

**Lượt có slow-mo** (khoảnh khắc điện ảnh): nếu `combat.js` đang làm chậm thời gian khi boss đánh, đặt lại tốc độ bình thường **ở đỉnh nhảy**, giống cách đòn Sét của người chơi đang làm (`setTimeScale`).

## 4. Trúng đòn, né, thua

- **Trúng đòn** (`playBossHurt`): tư thế `hit` 0,4 s, rồi về `idle`. Giữ hiệu ứng nháy đỏ và rung như cũ.
- **Né** (`playBossDodge`): giữ chuyển động cũ của `bossGroup`.
- **Thua** (`triggerBossDefeat`): giữ hiệu ứng cũ (hóa băng vỡ, cháy đen, nổ…). Kiểm tra trên cả 4 boss, vì mô hình đã đổi.

## 5. Dọn dẹp

- **Xóa** `public/assets/boss/boss_{thunder,fire,frost}_{idle,angry,attack,hit}.glb` (12 file, khoảng 22 MB), nhưng chỉ khi game đã chạy ổn với boss mới.
- **Xóa code chết:** các đường nạp file cũ (`primaryUrl`, `fallbackUrl`, `emergencyUrl`, hàm `_tintMaterial`).
- **Tìm mọi chỗ còn trỏ tới `assets/boss/`** (lobby, kho đồ, Admin…) và chuyển sang mô hình mới. Nếu không có chỗ nào thì ghi vào báo cáo.
- **Nâng số phiên bản cache** (`?v=`) trong `index.html`.

## 6. Bắt buộc

- **Không thêm file 3D nào khác.** Hiệu ứng vẽ bằng code.
- **Chơi đơn**, mỗi boss một lượt: trả lời đúng (boss trúng đòn), trả lời sai (boss đánh, người chơi trúng đòn hoặc né), thắng boss (hiệu ứng thua).
- **Chơi một trận nhiều người** (2 tab).
- **Thử trên khung điện thoại dựng đứng** (390×844) và máy tính.
- **Commit nhỏ theo từng mục 2 → 5**, rồi push nhánh `feat/bosses3d`.

## 7. Báo cáo khi xong

- Những gì đã làm theo từng mục, những gì bỏ qua và lý do.
- Ảnh chụp từng đòn của 4 boss (nếu chụp được).
- Lỗi còn lại, nếu có.
