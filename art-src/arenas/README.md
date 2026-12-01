# Sân đấu 2D động (Băng, Lửa, Sét)

- `source/`: ảnh gốc (2752×1536).
- `prepare_backdrops.py`: thu về 1600 px, xóa dấu ngôi sao ở góc, tách lớp hiệu ứng.
  Kết quả nằm trong `public/assets/arenas/` (tổng khoảng 770 KB):
  - `frost.webp`: nền Băng. Tuyết rơi do code vẽ.
  - `thunder.webp`: nền Sét đã xóa tia sét. `thunder_bolts.webp`: lớp tia sét để chớp (trái và phải riêng).
  - `fire.webp`: nền Lửa. `fire_glow.webp`: lớp dung nham và lửa để nhấp nháy. Núi lửa phun do code vẽ, miệng núi ở pixel (786, 206).
- `prototype/animated_backdrops.html`: bản chạy thử ba hiệu ứng, chưa gắn vào game.
