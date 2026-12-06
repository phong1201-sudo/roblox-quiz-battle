# AG — 2 vs Boss: hai người đánh cùng lúc (spec)

Người viết: Claude (Ái khanh) · Người làm: Antigravity (Ái phi AG) · Ngày: 2026-12-06

## 0. Mục tiêu

Trong chế độ **2 vs Boss**, sau khi **cả hai** đã trả lời (hoặc hết giờ), cả lượt được diễn
**một lần, cùng lúc**, thay cho cảnh "người nhanh đánh trước, người chậm đánh sau" hiện nay
(nhìn lần lượt bị nhàm). Có 3 trường hợp:

| Trường hợp | Diễn biến | Máu |
|---|---|---|
| **Cùng đúng** | 2 nhân vật lao lên **đánh cùng lúc**, boss trúng cả 2 đòn (hiện 2 số `-1 HP` hoặc `-2 HP COMBO!`), boss **không phản đòn** | boss −2 (mỗi người −1, như hiện nay) |
| **Cùng sai** | 2 nhân vật lao lên đánh cùng lúc, **boss né** (lùi ra sau ~1,5 đơn vị rồi về chỗ, hiện `HỤT!` trên đầu cả hai), rồi **boss phản 2 đòn cùng lúc** vào 2 người | mỗi người mất máu như hiện nay (−1 đồ bộ, −2 đồ thường) |
| **1 đúng 1 sai** | người đúng đánh trúng boss, boss trúng đòn, **ngay sau đó** boss tấn công người sai | boss −1; người sai mất máu như hiện nay |

Đòn phản 2 người cùng lúc theo hệ boss:
- **Băng (frost):** bắn **2 tia băng** cùng lúc, mỗi tia vào một người.
- **Lửa (fire):** đập **2 luồng lửa** chạy trên mặt đất tới 2 người.
- **Sét (thunder):** chém **2 nhát kiếm** (boss đứng giữa sân hoặc tại chỗ, chém chéo 2 bên) và **2 luồng sét** đánh xuống 2 người.
- **Đột biến (mutant, boss Sinh):** đòn kiếm như Sét, có 2 vệt chém; giữ màu/hiệu ứng riêng của mutant.

Hiệu ứng trúng đòn trên người chơi (đóng băng / giật sét / lửa bao người) chạy **trên cả hai** người.

**Không đổi:**
- Luật máu.
- Luật "Oẳng" (người hết máu ngồi ngoài, boss thành boss một người: xem `roomManager.scoreQuestion`).
- Chế độ 1 vs 1.
- Chơi đơn.
- Luyện thi.

Khi **chỉ còn một người đứng** (người kia đã Oẳng), giữ nguyên luồng hiện tại (sự kiện `attack` từng người như chơi đơn).

## 1. Máy chủ: `server/roomManager.js` → `scoreQuestion`, nhánh Team vs Boss

Hiện tại vòng `for (const p of order)` đẩy từng sự kiện `attack` riêng. Đổi thành:

1. Tính kết quả cho cả hai như cũ (bossHp, hp, correctAnswerCount, knockout). **Giữ nguyên
   toàn bộ phép tính máu và đoạn xử lý Oẳng.**
2. Nếu **cả hai đều chưa Oẳng ở đầu lượt** thì đẩy **một** sự kiện tổng hợp **trước** các sự kiện `knockout`, nếu có:

```js
{
  type: 'team_round',
  outcome: 'both_correct' | 'both_wrong' | 'split',
  hits:    [{ playerId, outfit }],                       // người trả lời đúng (0, 1 hoặc 2)
  victims: [{ victimId, outfit, damage, hasElemental,    // người trả lời sai (0, 1 hoặc 2)
              remainingPlayerHp }],
  element: bossEl, bossElement: bossEl,
  currentBossHp: room.bossHp, bossMaxHp: room.bossMaxHp, totalQuestions: room.totalHp,
  questionIndex: room.currentIndex,
}
```

3. Nếu ở đầu lượt chỉ còn 1 người đứng, giữ nguyên các sự kiện `attack` như bây giờ.
4. Sự kiện `knockout` (nếu có người vừa hết máu trong lượt này) vẫn đẩy **sau** `team_round`.
   `bossMaxHp` của `team_round` là giá trị **trước** khi boss yếu đi; sự kiện `knockout` mang giá trị mới.

Kiểm tra nhanh bằng Node (không cần trình duyệt): tạo phòng giả hai người, cho 3 trường hợp,
in `combatEvents`. Tham khảo cách dựng phòng giả: cuối mục 5.

## 2. Máy người chơi: `public/js/game/combat.js` → `executeCombatTurn`

Thêm nhánh `if (ev.type === 'team_round') { ... return; }` (đặt ngay sau nhánh `knockout`).
Gọi `doneWrapper()` **một lần** khi mọi hoạt cảnh của lượt đã xong.

Các thứ dùng lại:
- `getFighterInstance(id)` lấy nhân vật.
- `inst.playSlash({ targetX, targetZ, onHit, onDone })` cho cú lao lên đánh (xem nhánh `attack` → `victimId === 'boss'`, khoảng dòng 830).
- `inst.playHurt()` và `inst.playDodge()`.
- `Boss.setBossPose('hit' | 'idle' | 'angry' | 'attack')`, `Boss.playBossHurt()`, `Boss.setBossHpPercent(pct)`, `hud.setBossVisualHpPercent(pct)`.
- `Effects.spawnDamageNumber`, `Effects.triggerPlayerHitVFX(el, victimObj, 3.2, {...})`, `spawnIncomingDamageNumbers`, `VFX.show*SlashVFX`, `VFX.showCombatFloatingBanner`.
- Đích của boss: luôn dùng `victim.group.position` (vị trí thế giới), không dùng gốc rig.

**a) `both_correct`:**
- Gọi `playSlash` cho **cả hai cùng lúc**. Đích lệch nhau theo `homePos.z` để hai người không chồng lên nhau, giống `targetZ = attacker.homePos.z * 0.4`.
- Mỗi `onHit` hiện số sát thương và hiệu ứng của đồ đang mặc.
- `Boss.playBossHurt()` chỉ gọi 1 lần (ở cú trúng đầu), cập nhật thanh máu boss theo `ev.currentBossHp / ev.bossMaxHp`.
- Banner: `COMBO! -2 HP`.
- Xong khi cả hai `onDone`.

**b) `both_wrong`:**
- Hai người lao lên như (a).
- Khoảng ~150 ms trước cú chém, boss **lùi ra sau**: tween vị trí boss +1,5 theo x trong 250 ms. Dùng `setBossPositionOverride(true)` trong lúc né, như `playBossAttack` đang làm.
- Mỗi `onHit` hiện `HỤT!` (màu `#94a3b8`); banner `BOSS NÉ ĐƯỢC!`.
- Khi cả hai đã quay về chỗ: boss về vị trí cũ rồi gọi **đòn đôi** ở (c).
- Mỗi nạn nhân: hiện số máu mất, `triggerPlayerHitVFX`, `playHurt`, cập nhật thanh máu từ `victims[i].remainingPlayerHp`.

**c) Đòn đôi của boss:** thêm `export function playBossDoubleAttack(element, targets, onPeak, onComplete)` vào `public/js/game/boss.js`.
- `targets = [{ playerPos, playerObject, playerHeight: 3.2 }, ...]`.
- `onPeak(i)` được gọi khi đòn trúng người thứ `i`.
- Làm theo mục 0:
  - Frost: 2 tia, dùng lại hàm tạo tia của đòn hiện tại, gọi 2 lần với 2 đích.
  - Fire: 2 luồng lửa.
  - Thunder và mutant: 2 vệt chém, 2 luồng sét.
- Boss **không** nhảy tới một người, vì phải đánh cả hai cùng lúc: đứng tại chỗ hoặc tiến ra giữa sân rồi về.
- Giữ bộ hẹn giờ an toàn (safety timer) như `playBossAttack`, để lượt không bao giờ bị kẹt.
- Với lửa: nếu đòn lửa tự gọi engulf trong `onImpact`, truyền `skipEngulf` như code hiện tại để không bao người 2 lần.

**d) `split`:** người đúng `playSlash` → trúng → `Boss.playBossHurt()` (boss −1) → ngay sau đó
`Boss.playBossAttack(el, onPeak, onDone, { playerPos: wrong.group.position, playerObject, playerHeight: 3.2 })`
vào người sai, như nhánh `attackerId === 'boss'` hiện tại. Không có cảnh "NÉ ĐÒN" của người đúng.

**Camera:**
- Dùng góc rộng thấy cả 2 người và boss.
- Nếu `triggerCinematicShot()` zoom quá sát thì thêm tham số để lượt `team_round` dùng góc rộng.
- Cuối lượt: `resetCameraToDefault(300, doneWrapper)`.

**Eye cut-in:** giữ nguyên luật hiện tại (sai câu 5, 15, 25… hiện boss; đúng câu 10, 20, 30… hiện nhân vật). Nếu cut-in đang gắn vào nhánh `attack` thì gọi tương ứng trong `team_round`.

## 3. Thời gian một lượt

Mục tiêu khoảng 3–4 giây cho cả lượt, không dài hơn lượt "lần lượt" hiện nay.
Kiểm tra `server/index.js` (`resolveQuestion`): máy chủ chờ một khoảng (review delay) trước câu tiếp theo.
Nếu hoạt cảnh dài hơn khoảng đó thì câu sau sẽ chen vào giữa hoạt cảnh: chỉnh delay cho đủ, nhưng không tăng quá cần thiết.

## 4. Không được làm

- Không đổi luật máu, luật Oẳng, chế độ 1 vs 1, chơi đơn, luyện thi.
- Không sửa `public/assets/**` (mô hình, ảnh).
- Không đổi định dạng các sự kiện cũ (`attack`, `dodge`, `knockout`), vì 1 vs 1 và chơi đơn vẫn dùng.

## 5. Kiểm tra trước khi báo xong

1. **Node:** dựng phòng giả, gọi `scoreQuestion` cho 3 trường hợp, in sự kiện ra.
   - Dựng phòng: `rm.rooms.set(code, room); rm.initHp(code); rm.nextQuestion(code)`.
   - Gán `room.playerQuestions = {a: set0, b: set1}` lấy từ `questionBank.sampleQuestionSets('fire','easy',2)`.
   - Cho `p.answer = rm.questionFor(room, p.id).answer` (đúng) hoặc `'Z'` (sai).
2. **Trình duyệt:** `npm start`, mở 2 tab, tạo phòng **2 vs Boss**, mức Dễ. Chơi đủ 3 trường hợp, với **mỗi boss** (Băng, Lửa, Sét, Đột biến). Kiểm tra:
   - Hai người đánh cùng lúc, không chồng lên nhau.
   - Boss né rồi phản 2 đòn cùng lúc, mỗi đòn đúng người.
   - Thanh máu hai bên đúng.
   - Câu tiếp theo không chen ngang hoạt cảnh.
3. **Oẳng:** cho một người sai liên tục tới khi Oẳng. Từ đó trở đi phải quay về luồng một người như hiện nay.
4. **1 vs 1** vẫn chạy như cũ.
5. Chụp 3–4 ảnh hoặc quay GIF ngắn từng trường hợp, lưu vào `docs/img/team_round_*.png`.

Làm trên nhánh `feat/team-simultaneous`, commit, push. Không merge vào main: Claude sẽ duyệt rồi merge.
