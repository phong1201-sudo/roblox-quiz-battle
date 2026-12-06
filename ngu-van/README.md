# Ngữ Văn — series mini-game rèn kỹ năng

Một phần của sảnh **Vương Quốc Ngôn Từ**. Dùng chung tài khoản, Sổ ghi nhớ và trang Admin với Quiz Battle.

| Tài liệu | Nội dung |
|---|---|
| [docs/00_LO_TRINH.md](docs/00_LO_TRINH.md) | Lộ trình 8 game (+ ứng viên G09–G13), tiêu chí nghiệm thu, tiến độ |
| [docs/01_KIEN_TRUC.md](docs/01_KIEN_TRUC.md) | Cấu trúc thư mục, lược đồ nội dung, phân việc |
| [docs/G01_TRUY_TIM_BANG_CHUNG.md](docs/G01_TRUY_TIM_BANG_CHUNG.md) | Đặc tả G01 |
| [docs/AG_G01.md](docs/AG_G01.md) | Lệnh giao việc cho Ái phi AG |
| [docs/MAU_NHAP_LIEU.md](docs/MAU_NHAP_LIEU.md) | Mẫu soạn nội dung bằng Word |
| [AGENTS.md](AGENTS.md) | Luật cho agent làm trong thư mục này |

## Chạy

```bash
npm install          # ở gốc repo (một lần)
npm run nv:kiem-tra  # kiểm tra mọi file nội dung
npm run nv:test      # test lõi chấm điểm và kiểm tra nội dung
npm start            # chạy sảnh; sau khi G01 xong: http://localhost:3000/ngu-van/
```

Thử bộ nháp: thêm `?nhap=1` vào địa chỉ.

## Quy trình thêm một game

1. Bàn thiết kế trong chat riêng → chốt `docs/Gxx_<TEN>.md`.
2. Claude viết lõi chấm điểm + test (nếu game có luật chấm mới) và `docs/AG_Gxx.md`.
3. AG làm giao diện trên nhánh `feat/ngu-van-gxx`.
4. Claude review, chạy test, merge; cập nhật bảng tiến độ trong lộ trình.
5. Đại vương nạp nội dung thật qua Admin, đối chiếu, cho con chơi thử, ghi "Sau chơi thử".
