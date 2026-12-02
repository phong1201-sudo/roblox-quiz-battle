# Đặc tả cho Antigravity: lửa thật hơn và hiệu ứng trúng đòn thống nhất

Nhánh: `feat/hit-vfx` (tách từ `main`). Làm trên nhánh này, **không merge vào main**. Claude kiểm tra rồi mới merge.

## Nguyên tắc

Đòn của nguyên tố nào trúng **ai** (nhân vật hay boss) thì người đó chịu **cùng một hiệu ứng**:

| Nguyên tố | Người trúng đòn |
|---|---|
| ❄️ Băng | Bị **đóng băng** trong khối băng, rồi băng vỡ |
| ⚡ Sét | **Rung giật như bị điện giật** khoảng 0,6 s, kèm tia điện nhỏ chạy quanh người |
| 🔥 Lửa | Đường lửa chạy tới chân, **bùng lên bao trùm người** khoảng 1 s, rồi tắt dần |

**Không dùng file ảnh lửa tải trên mạng** (ảnh pngtree hay freepik có bản quyền và hình mờ). Lửa vẽ bằng shader như mục 1: không thêm dung lượng, nhìn thật hơn, lại tự động chuyển động.

## 1. Lửa thật bằng shader (`public/js/game/fireShader.js`, file mới)

**Một vật liệu dùng chung** `createFireMaterial()`: `THREE.ShaderMaterial`, `transparent`, `depthWrite: false`, `blending: THREE.AdditiveBlending`, `side: DoubleSide`.

**Gắn lên mặt phẳng dọc** (`PlaneGeometry(1, 1.6)`, gốc ở đáy, luôn quay về camera), mỗi ngọn lửa một mặt.

**Uniforms:**
- `uTime`
- `uSeed` (mỗi ngọn lửa một giá trị, để không giống nhau)
- `uIntensity` (0..1, để bùng lên và tắt dần)

**Fragment shader** (dùng nguyên khối này):

```glsl
uniform float uTime, uSeed, uIntensity;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float v=0.0, a=0.5; for(int k=0;k<5;k++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
void main(){
  vec2 uv = vUv;
  float t = uTime * 1.6 + uSeed * 10.0;
  // lưỡi lửa: nhiễu cuộn lên trên, uốn ngang theo chiều cao
  vec2 q = vec2(uv.x * 3.0 + fbm(vec2(uv.y * 2.0 - t * 0.6, uSeed)) * 0.8, uv.y * 2.4 - t);
  float n = fbm(q);
  // thân lửa: rộng ở đáy, nhọn dần lên trên
  float body = 1.0 - smoothstep(0.0, 0.5 - uv.y * 0.32, abs(uv.x - 0.5));
  float flame = body * (n * 1.35 - uv.y * 0.95) ;
  flame = clamp(flame * 2.2, 0.0, 1.0) * uIntensity;
  // dải màu: trắng-vàng ở lõi, cam, đỏ sẫm ở mép
  vec3 col = mix(vec3(0.55,0.05,0.0), vec3(1.0,0.38,0.02), smoothstep(0.05,0.45,flame));
  col = mix(col, vec3(1.0,0.82,0.35), smoothstep(0.45,0.8,flame));
  col = mix(col, vec3(1.0,0.97,0.85), smoothstep(0.8,1.0,flame));
  gl_FragColor = vec4(col * flame * 1.6, flame);
}
```

**Vertex shader:** chuẩn, truyền `vUv`.

**Cập nhật `uTime`** trong vòng lặp hiệu ứng có sẵn (`updateEffects(dt)` hoặc tương đương).

**Hàm tiện ích:**
- `spawnFlame(pos, height, life, opts)`: tạo một mặt lửa, mặc định `uIntensity` tăng 0 → 1 trong 0,1 s, giữ, rồi giảm về 0 trong 0,3 s cuối. Có thêm vài đốm than hồng (`Points` nhỏ màu cam) bay lên.
- `engulf(targetObject3D, height, duration)`: 5–7 mặt lửa xếp vòng quanh người (bán kính khoảng 0,35 × chiều cao), cao bằng 1,1 lần người. Lửa **bám theo người** nếu người đang chuyển động. Thêm ánh sáng `PointLight` cam nhấp nháy ở ngực (tắt khi xong).

## 2. Đường lửa từ chỗ đập búa (`spawnBossFireWave` và đòn Lửa của người chơi)

Đổi hiệu ứng trong `spawnBossFireWave(startPos, targetPos, onImpact)`. Hàm này dùng cho **cả hai chiều**: boss Lửa đánh nhân vật, và nhân vật Lửa đánh boss.

1. **Chỗ búa chạm đất:** `spawnFlame` cao khoảng 1,5 tại `startPos`, sống 0,5 s, cộng vòng sáng loang trên mặt đất.
2. **Lửa lan dần** từ `startPos` tới `targetPos`:
   - Cứ 0,35 đơn vị lại một ngọn lửa thấp, cao 0,5–0,9, ngẫu nhiên lệch ngang ±0,15.
   - Ngọn lửa xuất hiện **lần lượt**, tốc độ khoảng 12 đơn vị/giây (từ boss tới người mất khoảng 0,7 s).
   - Mỗi ngọn sống khoảng 0,6 s rồi tắt, để lại vệt cháy sẫm trên sàn, mờ dần trong 1 s.
3. **Tới chân người:** gọi `onImpact` rồi `engulf(người trúng đòn, chiều cao người, 1.0)`. Lửa bùng lên bao trùm người.
4. **Bỏ** các khối hộp vàng hoặc cam cũ của sóng lửa.

## 3. Trúng đòn thống nhất (`effects.js` và `combat.js`)

Tạo **một hàm chung** `applyElementHit(element, targetObject3D, height, opts)`. Gọi nó khi **nhân vật trúng đòn boss** (thay phần hiệu ứng trong `triggerPlayerHitVFX`) và khi **boss trúng đòn nhân vật** (thêm vào chỗ boss trúng đòn trong `combat.js`).

- **`frost` (Băng):** khối băng trong suốt ôm người, giữ 0,6 s, rồi vỡ thành mảnh.
  - Dùng chung code với `freezeBossInIce` và khối băng của người chơi; kích thước tính theo `height`.
  - Boss trúng đòn Băng của nhân vật Băng cũng phải đóng băng như nhân vật.
- **`thunder` (Sét):**
  - Người trúng đòn **rung giật**: lệch vị trí ngẫu nhiên ±0,06 × chiều cao theo x và z, cứ 30–40 ms đổi một lần, trong 0,6 s, rồi về đúng chỗ cũ.
  - Kèm 3–4 tia điện nhỏ gấp khúc màu xanh trắng chớp quanh người, dùng lại hàm vẽ tia sét có sẵn.
  - Rung trên đối tượng con (`r.root` của rig), **không** đụng `bossGroup` hay `group` gốc, để khỏi lệch vị trí khi đang có tween khác.
- **`fire` (Lửa):** `engulf(...)` như mục 1.
  - Nếu trúng bằng đường lửa (đòn búa) thì `engulf` đã chạy ở bước 2 của mục 2, **đừng chạy hai lần**.
- **`mutant` (boss đột biến):** khi boss này đánh trúng nhân vật thì dùng hiệu ứng rung giật nhẹ, màu xanh lá, không có tia điện.
- **Nhân vật mặc định** (không có nguyên tố): giữ chớp đỏ như cũ.

**Né đòn:** không có hiệu ứng trúng đòn.

## 4. Bắt buộc

- **Không thêm file ảnh hay file 3D nào.**
- **Hiệu năng:**
  - Tổng số mặt lửa cùng lúc không quá 40.
  - Dọn sạch (`dispose`) khi hết hiệu ứng.
  - Máy yếu (cờ `lowPerf` hoặc hàm tương đương đang có): giảm một nửa số ngọn lửa.
- **Chơi đơn**, mỗi cặp một lượt, cả trả lời đúng lẫn sai:

  | Nhân vật của con | Boss |
  |---|---|
  | Băng | Băng |
  | Lửa | Lửa |
  | Sét | Sét |
  | bất kỳ | Băng nhân đột biến |

- **Thử trên khung điện thoại dựng đứng** (390×844) và máy tính.
- **Commit nhỏ theo từng mục 1 → 3**, rồi push nhánh `feat/hit-vfx`.

## 5. Báo cáo khi xong

- Những gì đã làm theo từng mục, những gì bỏ qua và lý do.
- Ảnh chụp lửa bùng bao trùm người, boss bị đóng băng, và lúc rung giật vì sét.
- Lỗi còn lại, nếu có.
