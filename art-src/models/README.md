# Mô hình nhân vật (từ tranh của con, tạo bằng Hunyuan3D)

| File | Mặt lưới | Dung lượng | Ghi chú |
|---|---|---|---|
| `frost.glb`, `fire.glb`, `thunder.glb` | ~1,12 triệu | 3,3–3,5 MB (Draco) | bản gốc từ pipeline, quá nặng để điện thoại vẽ |
| `lite/*.glb` | 40 nghìn | ~1,7 MB | bản dùng cho game: giảm lưới bằng meshoptimizer, giữ nguyên ảnh bề mặt webp |

- Ở mức 15–20 nghìn mặt bắt đầu lộ chấm đen trên áo Băng và Sét, nên chọn 40 nghìn.
- `preview_4_views.png`: 4 góc (trước, phải, sau, trái) của bản gốc.
- Công cụ: `art-src/tools/decimate.js` (chạy với Playwright; meshoptimizer lấy từ github.com/zeux/meshoptimizer).
