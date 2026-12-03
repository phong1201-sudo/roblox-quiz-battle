# Đặc tả cho Antigravity: chế độ Luyện thi

Nhánh: `feat/exam-mode` (tách từ `main`, đã có sẵn dữ liệu). Làm trên nhánh này, **không merge vào main**. Claude kiểm tra rồi mới merge.

## 0. Đã có sẵn (Claude làm, đừng viết lại)

| File | Là gì |
|---|---|
| `data/exam/index.json` | Danh sách 4 bộ đề: `{ title, version, sets: [{ boss, label, subjects, count }] }` |
| `data/exam/{thunder,fire,frost,mutant}.json` | Mỗi file 50 câu. Định dạng như bộ câu hiện nay (`question`, `options[4]`, `answer` là số 0–3, `subject`, `explanation`), thêm hai trường: `image` (đường dẫn ảnh, có thể không có) và `origin` |
| `public/assets/exam/*.webp` | 16 ảnh cho câu hỏi có hình (hình chiếu, kí hiệu cửa, bản vẽ, bảng Excel), tổng khoảng 340 KB |

**Ghép bộ đề với boss:**

| Boss | Bộ đề |
|---|---|
| Sét | Bộ 1 – KHTN |
| Lửa | Bộ 2 – Công nghệ (nhiều câu có hình) |
| Băng | Bộ 3 – Lịch sử & Địa lí |
| Băng nhân đột biến | Bộ 4 – Tin học & GDCD |

## 1. Chọn chế độ ngay sau khi đăng nhập

Sau khi đăng nhập, hiện màn hình chọn chế độ với 2 thẻ lớn. Thẻ có ảnh boss làm nền, chữ to, bấm vừa ngón tay trên điện thoại.

- **⚔️ Luyện tập:** vào sảnh hiện nay, **không đổi gì**. Vẫn chọn độ khó; 3 boss thường thưởng vũ khí và bộ đồ; boss đột biến thưởng lá bài Trùm như cũ.
- **🎯 Luyện thi:** vào sảnh Luyện thi (mục 2).

Có nút quay lại màn chọn chế độ ở cả hai sảnh. Nhớ chế độ đã chọn lần trước (`localStorage`) để sáng nút đó lên, nhưng vẫn bắt con bấm chọn.

## 2. Sảnh Luyện thi

- **Tiêu đề:** lấy từ `index.json` (`title`).
- **4 thẻ boss:**
  - Tên bộ đề (`label`), các môn (`subjects`).
  - Thống kê **của riêng con**: số lượt chơi, số lần thắng, số lần PERFECT.
  - Nút "Vào đánh".
- **Không chọn độ khó.** Mỗi trận luôn đủ 50 câu, đảo thứ tự câu và thứ tự đáp án.
  - **Không dùng** bộ lọc câu na ná nhau (`_pickDistinct` / `group`) ở chế độ này. Bộ Công nghệ có nhiều câu giống chữ nhưng khác hình.
- **Ví thẻ** ở đầu sảnh (mục 4): 3 loại thẻ với số lượng, và tổng số phút.
- **Nhân vật:** dùng đúng bộ đồ và vũ khí con đang mặc bên Luyện tập. **Không** thưởng đồ ở chế độ này.
- **Chỉ chơi đơn** (phiên bản đầu). Ẩn phần chơi nhiều người trong sảnh Luyện thi.

## 3. Trong trận

- **Đòn đánh, hiệu ứng, sân đấu, clip PERFECT, màn kết thúc:** giữ y như Luyện tập.
- **Luật thắng:** đúng từ 50% trở lên là thắng; PERFECT được sai tối đa 1 câu (kèm dòng "May nhé...").

**Câu có hình** (`image`):
- Ảnh hiện trong một khung **phủ lên sân đấu** (bên trong `#arena-viewport`).
  - Nền tối mờ, ảnh căn giữa, `object-fit: contain`, chiếm tối đa diện tích sân đấu.
  - Góc khung có chữ "Câu N".
- Chạm vào ảnh thì phóng to toàn màn hình; chạm lần nữa thì thu nhỏ lại.
- Khung câu hỏi và 4 đáp án vẫn ở chỗ cũ, cỡ chữ như cũ.
- Bấm đáp án xong thì ảnh mờ dần trong 0,2 s và biến mất, **rồi** mới chạy đòn chém như thường.
- Tải trước (preload) ảnh của câu kế tiếp để không bị chờ.

**Sổ ghi nhớ:**
- Câu sai ghi vào Sổ ghi nhớ như cũ, kèm `image` và nhãn "Luyện thi".
- Khi ôn lại, câu có hình phải hiện cả hình.

## 4. Ví thẻ Luyện thi (thẻ như tiền)

**Cách tính:**
- Mỗi trận **PERFECT** ở chế độ Luyện thi cộng **10 phút** vào ví. PERFECT sai 1 câu cũng được tính.
- Ví lưu **tổng số phút**, rồi quy ra thẻ như đổi tiền, ưu tiên thẻ lớn nhất:

  | Thẻ | Giá trị |
  |---|---|
  | **Cực phẩm** | 30 phút |
  | **Khá khẩm** | 20 phút |
  | **Phế phẩm** | 10 phút |

- Ví dụ:
  - 110 phút = 3 Cực phẩm + 1 Khá khẩm.
  - 100 phút = 3 Cực phẩm + 1 Phế phẩm.
  - 40 phút = 1 Cực phẩm + 1 Phế phẩm.
- Mỗi lần PERFECT, thẻ nhỏ tự gộp thành thẻ lớn, đến Cực phẩm thì dừng và bắt đầu thẻ mới. Không có thẻ nào lớn hơn Cực phẩm.

**Dùng thẻ:**
- Con chọn loại thẻ muốn dùng, rồi bấm "Dùng" **2 lần** (như lá bài Trùm).
- Được dùng bất kì loại nào, miễn là ví còn đủ số phút. Ví trừ đúng số phút của loại thẻ đó, rồi quy ra thẻ lại, giống như đổi tiền thối lại.
- Ví dụ: ví có 1 Cực phẩm (30 phút), con dùng 10 phút → ví còn 20 phút = 1 Khá khẩm.
- Ví không đủ phút cho loại thẻ nào thì nút "Dùng" của loại đó mờ đi.

**Hình ảnh:** dùng lại 3 ảnh lá bài sẵn có `public/assets/cards/{trum_be,trum_nho,trum_cuoi}.webp`.
- Phế phẩm = `trum_be`, Khá khẩm = `trum_nho`, Cực phẩm = `trum_cuoi`.
- Ghi đè chữ "LUYỆN THI" nhỏ ở góc, để phân biệt với lá bài của chế độ Luyện tập.
- Khi được cộng phút sau trận PERFECT: hiện lá bài lật ra (dùng lại `showCardReveal`, chờ hết clip PERFECT bằng `EndScreen.afterIntro`). Ghi "+10 phút". Nếu vừa gộp lên thẻ mới thì ghi thêm, ví dụ: "Lên Cực phẩm!".

**Lưu trên máy chủ:** tạo file `server/examWallet.js`, theo đúng cách `server/cards.js` lưu (kv `wallet:<userId>`, không có MongoDB thì lưu file `data/wallets.json`).

```js
{ minutes: 110,
  stats: { thunder: { plays, wins, perfects }, fire: {...}, frost: {...}, mutant: {...} },
  history: [ { at, type: 'earn' | 'use', minutes, boss?, tier?, balance } ]  // giữ tối đa 300 dòng
}
```

## 5. Máy chủ

- **`server/questionBank.js`:**
  - Nạp `data/exam/*.json` vào kho riêng (kv `exam:<boss>`), cài lại khi `index.json.version` đổi, giống cơ chế `seed.json` hiện nay.
  - **Không đụng** 4 bộ câu Luyện tập.
- **API:**

  | API | Việc |
  |---|---|
  | `GET /api/exam/sets?userId=` | `index.json` kèm thống kê của người chơi |
  | `GET /api/exam/questions/:boss` | Đủ 50 câu, đã đảo thứ tự câu và đáp án, giữ `image` |
  | `POST /api/exam/result` | Nhận `{ userId, boss, verdict }`. Cộng `plays`; thắng thì cộng `wins`; PERFECT thì cộng `perfects` và +10 phút. Trả về `{ wallet, gained, newTier }` |
  | `GET /api/exam/wallet/:userId` | Ví của người chơi |
  | `POST /api/exam/wallet/use` | Nhận `{ userId, tier }`. Ví không đủ số phút thì trả lỗi |

- **Trang Admin:**
  - Thêm mục "Luyện thi": mỗi con một dòng gồm số phút còn lại, các thẻ, thống kê 4 boss, lịch sử nhận và dùng thẻ.
  - Có ô để phụ huynh **cộng hoặc trừ phút bằng tay**, có ghi lí do.
  - Thêm nút tải lên bộ đề Luyện thi mới (Word, định dạng như hiện nay) cho từng boss, ghi đè bộ cũ. Câu có hình thì Claude sẽ chuẩn bị file JSON sau.

## 6. Bắt buộc

- **Luyện tập không đổi gì:** chơi thử lại 1 trận Luyện tập để chắc chắn.
- **Thử trên khung điện thoại dựng đứng** (390×844), iPad và máy tính. Câu có hình phải nhìn rõ trên điện thoại.
- **Chơi một trận Luyện thi** với boss Lửa (nhiều câu có hình). Thử cả thắng và PERFECT, xem ví cộng phút. Dùng thử một thẻ.
- **Đăng xuất rồi đăng nhập tài khoản khác:** ví và thống kê phải là của tài khoản mới.
- **Commit nhỏ theo từng mục 1 → 5**, rồi push nhánh `feat/exam-mode`.

## 7. Báo cáo khi xong

- Những gì đã làm theo từng mục, những gì bỏ qua và lý do.
- Ảnh chụp: màn chọn chế độ, sảnh Luyện thi, một câu có hình trên điện thoại, ví thẻ.
- Lỗi còn lại, nếu có.
