# Bối cảnh dự án: Sảnh game học tập của Đại vương

Tài liệu này dùng làm **kiến thức chung** cho mọi đoạn chat trong project.
Cập nhật lần cuối: 01/12/2026.

## 1. Cách làm việc

- **Người dùng:** "Đại vương" (xưng "Trẫm"); gọi Claude là "Ái khanh" (Claude xưng "thần"). Trả lời bằng tiếng Việt, đi thẳng vào vấn đề, chính xác về kỹ thuật, không tâng bốc.
- **Phân vai:**
  - Claude bàn thiết kế, viết đặc tả, kiểm tra và đẩy code.
  - **Antigravity ("Ái phi AG")** chạy trên máy của Đại vương: thực thi code, tạo mô hình 3D.
  - Đại vương điều khiển cả hai, kể cả từ điện thoại.
- **GitHub:** làm xong là đẩy lên, không cần nhắc. Mỗi việc một nhánh riêng, rồi tạo PR và merge.
- **Chi phí:** ưu tiên giải pháp miễn phí hoặc rẻ.
- **Người chơi:** các con của Đại vương. Con trai lớp 8 (8A16) thích vẽ, và tranh của con được dùng làm nhân vật.

## 2. Định hướng chung: một sảnh game, nhiều game

- **Mô hình:** một sảnh chung (game center) kiểu Roblox. Mỗi con một tài khoản, chơi được nhiều game, game mới được thêm dần.
- **Dùng chung giữa các game:**
  - Tài khoản (MongoDB).
  - **Sổ ghi nhớ** (câu sai, ôn tập lại, có giải thích sau mỗi câu).
  - Định dạng câu hỏi Word.
  - Trang Admin cho phụ huynh.
- **Định dạng câu hỏi Word** (Admin đọc được):

  ```
  Câu 1. <câu hỏi>
  A. ...
  B. ...
  C. ...
  D. ...
  Đáp án: B
  Giải thích: ...
  ```

  - Đánh dấu đáp án bằng dòng "Đáp án:", không dùng chữ đậm hay dấu *.
  - Tránh viết các nhận định "(a)…(d)" liền trên dòng câu hỏi, và tránh công thức dạng "d.V".
- **Luật trộn câu:** xáo cả thứ tự câu lẫn thứ tự đáp án. Các câu na ná nhau, hoặc cùng nhóm kiến thức (trường `group`), không ra chung một trận.

## 3. Game đã có: Quiz Battle 3D

- **Repo:** `phong1201-sudo/roblox-quiz-battle` (Node/Express + socket.io + Three.js r128, MongoDB). Chạy trên Render (gói miễn phí).
- **4 boss, mỗi boss một môn:**

  | Boss | Môn | Số câu |
  |---|---|---|
  | Sét | Hóa | 79 |
  | Lửa | Lý | 50 |
  | Băng | Sinh | 75 |
  | Băng nhân đột biến (`mutant`) | Sinh chuyên | 100 |

  - Các bộ câu thường lấy từ bộ CLB KHTN 8.
  - Bộ Sinh chuyên dựa trên tài liệu HSG Sinh 8: 50 câu Claude soạn, 50 câu Đại vương soạn.
- **Độ khó:** Dễ 20 câu, Trung bình 30 câu, Khó 50 câu. Có chơi đơn và nhiều người (đồng đội đánh boss, hoặc đấu 1 chọi 1).
- **Thưởng PERFECT** (không sai câu nào):
  - Boss thường: Dễ được vũ khí, Trung bình được bộ đồ, Khó được cả hai.
  - Boss chuyên: lá bài điện thoại. Trùm bé 10′, Trùm nhỡ 20′, Trùm cuối 30′. Có bộ sưu tập và nút "Dùng" phải bấm 2 lần. Phụ huynh xem ở trang Admin.
- **Đang làm** (chưa gộp vào main):
  - **Nhân vật mới theo tranh của con** (Băng: pháp sư cầm trượng; Lửa: búa; Sét: kiếm). Hướng làm:
    - AG đưa tranh vào Tencent Hunyuan3D, rồi nén bằng pipeline có sẵn.
    - Claude cắt mô hình thành các khối kiểu Roblox (đầu, thân, tay, chân, vũ khí) và cho xoay quanh khớp. Không cần Mixamo.
    - Phương án dự phòng: cắt chính bức tranh thành con rối giấy, đã thử chạy được.
    - Nhánh `art/hunyuan-test`, tranh nằm ở `art-src/drawings/`.
  - **Đòn đánh theo ý con:**
    - Lửa: đập búa bằng 2 tay, một đường lửa chạy dọc mặt đất tới boss.
    - Sét: chém 1 tay, tia sét giáng xuống đầu boss.
    - Băng: chĩa trượng ra trước, luồng băng phóng tới boss.
    - Mặc định: chém thường, không hiệu ứng.
  - **4 sân đấu 2D động:** Băng (tuyết rơi), Sét (tia sét giáng), Lửa (núi lửa phun), Đấu trường băng cho boss chuyên (khán giả reo khi đúng, la ó khi sai, cả sân đứng dậy khi PERFECT). Nhánh `art/arenas`, tổng khoảng 1 MB.
  - Gắn nhân vật và sân đấu vào game trong cùng một đợt.
- **Lưu ý dung lượng:** file 3D phải nhỏ, vì điện thoại dễ lag. Mỗi nhân vật cố gắng chỉ vài MB.

## 4. Game sắp làm

- **Series Ngữ Văn (06/12/2026):** thay cho hai game Văn lớn trước đây (Thám Tử, Thợ Rèn), làm 8 mini-game rèn kỹ năng G01–G08 (có thể thêm G09+). Toàn bộ nằm ở `ngu-van/`; bắt đầu từ `ngu-van/README.md` và `ngu-van/docs/00_LO_TRINH.md`. Mỗi game được bàn trong một đoạn chat riêng của project này.
- **Ý tưởng cũ đã bàn:** leo tháp, phòng thoát hiểm. Đại vương có app tạo 3D từ ảnh 2D.
- **Quy trình cho mỗi game:**
  1. Bàn trong chat riêng.
  2. Chốt bản thiết kế ngắn, lưu vào `docs/<ten-game>.md` trong repo.
  3. Claude viết lệnh giao việc cho AG.
  4. AG làm trên nhánh riêng; Claude kiểm tra rồi merge.
- **Thứ tự code:** dựng **khung sảnh chung** trước (menu chọn game, dùng chung tài khoản và Sổ ghi nhớ), rồi mới làm từng game. Như vậy các game không đụng nhau.
