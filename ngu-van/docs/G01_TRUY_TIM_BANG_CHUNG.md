# G01 — Truy Tìm Bằng Chứng

**Trạng thái:** Chờ build · **Nhánh:** `feat/ngu-van-g01`

## 1. Kỹ năng và tiêu chí đo

**Kỹ năng:** đọc yêu cầu, tìm và chọn **đủ** bằng chứng phù hợp, **loại** chi tiết nhiễu.

| Chỉ số | Công thức | Ý nghĩa |
|---|---|---|
| `do_day_du` | số bằng chứng bắt buộc đã chọn / số bằng chứng bắt buộc | Có tìm đủ không |
| `do_chinh_xac` | (bắt buộc + chấp nhận đã chọn) / tổng số đã chọn | Có chọn bừa không |

| Mức | Điều kiện |
|---|---|
| `dat` | đã chọn ≥ `toi_thieu` bằng chứng bắt buộc **và** không chọn mảnh thừa |
| `gan_dat` | đã chọn ≥ 1 bằng chứng bắt buộc, chưa đạt mức trên |
| `chua_dat` | có chọn nhưng không trúng bằng chứng bắt buộc nào |
| `bo_qua` | nộp mà không chọn gì |

Mặc định `toi_thieu` = số bằng chứng bắt buộc. Người soạn được đặt thấp hơn khi đề chỉ yêu cầu "tìm 2 chi tiết" trong 4 chi tiết đúng.

**PERFECT** một bộ = mọi nhiệm vụ đạt mức `dat` ngay lần đầu.

## 2. Vòng chơi (một nhiệm vụ)

1. **Hồ sơ vụ án:** hiện yêu cầu. Người chơi chạm để gạch chân từ khóa trong yêu cầu (không chấm ở G01, chỉ để tập thói quen; G02 mới chấm).
2. **Hiện trường:** hiện văn bản. Mảnh chọn được trông như chữ thường cho tới khi chạm (không tô sẵn — tránh đoán vị trí). Chạm để chọn / bỏ chọn; bộ đếm "Đã thu: n manh mối".
3. **Nộp bằng chứng.** Không giới hạn thời gian ở bản đầu.
4. **Phản hồi** từng mảnh, có màu:
   - ✅ bằng chứng đúng — kèm `phan_hoi` nếu có;
   - 🟡 chấp nhận được — kèm lý do;
   - ❌ thừa/nhiễu — **bắt buộc** có lời giải thích vì sao không phù hợp;
   - 🔍 bỏ sót — hiện ra sau khi nộp, kèm giải thích.
   Cuối cùng là `giai_thich_chung` và mức đạt.
5. Chưa `dat` → cho **làm lại một lần** ngay (không hiện đáp án trước khi làm lại; chỉ báo "còn thiếu n" / "có n mảnh không phù hợp"), sau đó mới hiện phản hồi đầy đủ. Nhiệm vụ chưa đạt vào Sổ ghi nhớ.

Một bộ: 5–8 nhiệm vụ. Cuối bộ: bảng tổng kết theo chỉ số kỹ năng (không chỉ điểm), gợi ý "Con hay chọn thừa" hoặc "Con hay bỏ sót" khi một chỉ số thấp rõ rệt.

## 3. Lược đồ nhiệm vụ G01

```jsonc
{
  "id": "nv1",
  "van_ban": { "tieu_de": "", "tac_gia": "", "doan": [ /* xem 01_KIEN_TRUC.md §3.1 */ ] },
  "yeu_cau": "Tìm những chi tiết cho thấy ...",
  "bang_chung": {
    "bat_buoc": ["m2", "m5"],       // phải có
    "chap_nhan": ["m7"],             // chọn cũng không sai, không bắt buộc
    "toi_thieu": 2                   // tùy chọn, mặc định = bat_buoc.length
  },
  "phan_hoi": {                      // theo id mảnh; mọi mảnh KHÔNG thuộc bat_buoc/chap_nhan phải có
    "m1": "Chi tiết này nói về ..., không phải ...",
    "m2": "Đúng: ..."
  },
  "giai_thich_chung": ""
}
```

## 4. Hình ảnh và cảm giác

- Chủ đề thám tử, đồng bộ với "Vương Quốc Ngôn Từ". Mảnh đã chọn = gạch chân bút đỏ + biểu tượng kính lúp nhỏ.
- Mọi hình nằm ở `web/assets/g01/`, tham chiếu qua một file `web/g01/theme.js`. Đổi theme không sửa logic.
- Tranh của Cương có thể làm nhân vật thám tử (sau, không chặn bản đầu).

## 5. Ngoài phạm vi bản đầu

Giới hạn thời gian, chơi nhiều người, chế độ "phân loại bằng chứng vào nhận định" (để dành cho G03/G05), AI chấm.

## 6. Kiểm thử bắt buộc

- Lõi: `tests/cham-bang-chung.test.js` (đã có) — đúng, sai, thiếu, thừa, bỏ qua, chấp nhận, `toi_thieu`.
- Giao diện: chơi hết `content/_mau/g01-mau.json` ở chế độ `?nhap=1` trên điện thoại; bản thường không hiện bộ nháp.

## 7. Sau chơi thử

_(ghi lại chỗ con vướng)_
