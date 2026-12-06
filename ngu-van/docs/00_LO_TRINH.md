# LỘ TRÌNH MINI-GAME RÈN KỸ NĂNG NGỮ VĂN

**Phiên bản:** 1.1 (bổ sung từ bản 1.0 của Đại vương)
**Mục đích:** Bản đồ tổng thể để theo dõi game đã hoàn thành, nghiệm thu và chọn game tiếp theo.
**Vị trí:** thư mục `ngu-van/` trong repo sảnh game `roblox-quiz-battle`, dùng chung tài khoản, Sổ ghi nhớ và trang Admin.

> Phần đánh dấu **[Mới 1.1]** là phần thần bổ sung. Phần còn lại giữ nguyên ý bản 1.0.

## 1. Nguyên tắc

- Kiến thức, văn bản, đáp án và phương pháp phải dựa trên SGK, SGV và tài liệu hướng dẫn của giáo viên. Không tự bịa nội dung rồi gắn nhãn là kiến thức trong sách.
- Mỗi game có một kỹ năng trọng tâm, một vòng chơi ngắn, có thể đo kết quả.
- Không biến tất cả thành trắc nghiệm. Phải có tìm kiếm, phân loại, sắp xếp, giải thích, lập luận và biên tập.
- Nội dung học tập tách khỏi code gameplay; asset tách khỏi logic để đổi phong cách hình ảnh không phải viết lại game.
- Danh mục dưới đây là khung thiết kế sản phẩm tổng hợp từ tài liệu hiện có, không phải tên kỹ năng nguyên văn do giáo viên đặt.
- **[Mới 1.1] Nguồn là dữ liệu, không phải lời hứa.** Mỗi nhiệm vụ mang trường `nguon` (bộ sách, lớp, tập, bài, trang) và `trang_thai` (`nhap` / `da_doi_chieu`). Game bản chính thức **chỉ hiện nhiệm vụ `da_doi_chieu`**; bản nháp chỉ hiện khi bật chế độ thử (`?nhap=1`). Script `kiem-tra-noi-dung` chặn việc đánh dấu đã đối chiếu mà thiếu nguồn.
- **[Mới 1.1] AI không phải người chấm cuối.** Với câu trả lời mở (G03, G05–G08), chấm bằng rubric dạng checklist; AI (Gemini gói miễn phí) chỉ gợi ý mức và nhận xét, phụ huynh duyệt được trên Admin. Kết quả AI không được tính vào "PERFECT" hay thẻ thưởng.
- **[Mới 1.1] Vòng chơi 5–10 phút, chơi tốt trên điện thoại.** Đọc văn bản trên màn hình nhỏ là điểm nghẽn lớn nhất: chữ ≥ 17px, chạm để chọn cụm từ, không kéo-thả bắt buộc.

## 2. Danh mục game

| Mã | Game | Kỹ năng trọng tâm | Người chơi phải làm được |
|---|---|---|---|
| G01 | **Truy Tìm Bằng Chứng** | Tìm và lựa chọn bằng chứng | Đọc yêu cầu, tìm từ ngữ/hình ảnh/chi tiết liên quan, loại chi tiết nhiễu, chọn đủ bằng chứng |
| G02 | **Thợ Săn Đề Bài** | Phân tích yêu cầu | Gạch từ khóa, xác định đối tượng, phạm vi, thao tác và số ý cần trả lời |
| G03 | **Giải Mã Ý Nghĩa** | Giải thích và suy luận | Giải thích từ ngữ, hình ảnh, câu/đoạn; liên kết bằng chứng với cách hiểu |
| G04 | **Thợ Săn Ngôn Từ** | Nhận diện kiến thức tiếng Việt/văn học | Nhận diện phương thức biểu đạt, thể thơ, biện pháp tu từ và dấu hiệu ngôn ngữ |
| G05 | **Người Dệt Thơ** | Phân tích thơ | Phân tích chủ đề, hình ảnh, từ ngữ, biện pháp tu từ, mạch cảm xúc, giọng điệu, hiệu quả thẩm mỹ |
| G06 | **Thám Tử Cốt Truyện** | Phân tích truyện | Theo dõi sự việc; phân tích nhân vật qua hành động, lời nói, suy nghĩ, tâm trạng; liên hệ chủ đề |
| G07 | **Đấu Trường Lập Luận** | Lập luận và phản biện | Nêu lập trường, lý lẽ, bằng chứng; xem xét ý kiến trái chiều và phản bác có căn cứ |
| G08 | **Xưởng Chế Tác Bài Văn** | Tạo lập và chỉnh sửa bài viết | Tìm ý, lập dàn ý, sắp xếp đoạn, viết câu/đoạn, liên kết ý, rà soát và sửa bài |

### 2.1 [Mới 1.1] Quan hệ với hai game Văn đã bàn trước

Sảnh "Vương Quốc Ngôn Từ – Mùa 1" từng dự kiến hai game Văn lớn: **Thám Tử Đọc Hiểu & Phản Biện** và **Thợ Rèn Ngôn Từ**. Đề nghị không làm song song mà **gộp vào lộ trình này**:

| Game cũ | Thành các game nhỏ |
|---|---|
| Thám Tử Đọc Hiểu & Phản Biện | G01, G02, G03, G06 (đọc hiểu) + phần phản biện của G07 |
| Thợ Rèn Ngôn Từ | G08 (và phần viết đoạn của G07) |

Cốt truyện visual novel của Thám Tử vẫn dùng được làm **lớp vỏ** nối các game nhỏ, sau khi từng game đã chạy độc lập.

### 2.2 [Mới 1.1] Ứng viên mở rộng (G09 trở đi)

Chỉ là ứng viên, phải đối chiếu với chương trình và SGK con đang học trước khi đưa vào lộ trình:

| Mã dự kiến | Ý tưởng | Kỹ năng | Dùng lại |
|---|---|---|---|
| G09 | Thợ Đọc Văn Bản Thông Tin | Đọc hiểu văn bản thông tin: ý chính, cách trình bày, phương tiện phi ngôn ngữ | G01, G02 |
| G10 | Phòng Thí Nghiệm Tiếng Việt | Thực hành tiếng Việt theo bài học (từ, câu, biện pháp tu từ) | G04 |
| G11 | Cầu Nối Văn Bản | So sánh, liên hệ hai văn bản cùng chủ đề | G01, G03 |
| G12 | Nhà Phê Bình Nhí | Nghị luận văn học: nêu nhận định về tác phẩm, chọn dẫn chứng | G05, G06, G07 |
| G13 | Sổ Tay Ôn Thi | Trộn nhiệm vụ của nhiều game theo dạng đề kiểm tra | Tất cả |

## 3. Thứ tự triển khai

### Chặng 0 — [Mới 1.1] Khung dùng chung (làm một lần, nhỏ)
- Lược đồ nội dung (`ngu-van/content/`), script kiểm tra nội dung, lõi chấm điểm tách riêng có test.
- Cửa vào `/ngu-van/` trong sảnh, dùng chung tài khoản và Sổ ghi nhớ hiện có.
- Không làm framework. Chỉ thứ G01 cần.

### Chặng A — Nền tảng đọc hiểu
1. **G01 Truy Tìm Bằng Chứng:** game đầu tiên; xây hệ thống văn bản, manh mối, lựa chọn bằng chứng và phản hồi.
2. **G02 Thợ Săn Đề Bài:** dùng lại giao diện đọc và đánh dấu từ khóa.
3. **G03 Giải Mã Ý Nghĩa:** mở rộng từ tìm chi tiết sang giải thích và suy luận.

### Chặng B — Phân tích văn bản
4. **G04 Thợ Săn Ngôn Từ:** thư viện kiến thức và cơ chế nhận diện/phân loại.
5. **G05 Người Dệt Thơ:** kết hợp bằng chứng, giải thích và phân tích đặc trưng thơ.
6. **G06 Thám Tử Cốt Truyện:** dùng lại bằng chứng, thêm trình tự sự việc và hồ sơ nhân vật.

### Chặng C — Tạo lập bài viết
7. **G07 Đấu Trường Lập Luận:** tổ chức luận điểm, lý lẽ, bằng chứng, ý kiến trái chiều và phản bác.
8. **G08 Xưởng Chế Tác Bài Văn:** tìm ý, dàn ý, cấu trúc đoạn/bài, diễn đạt và chỉnh sửa.

Thứ tự này tối ưu cho việc tái sử dụng hệ thống, không bắt buộc người chơi đi theo một tuyến truyện tuyến tính.

**[Mới 1.1] Gợi ý đổi thứ tự có điều kiện:** nếu sắp kiểm tra phần tiếng Việt, có thể kéo G04 lên ngay sau G01 vì G04 ít phụ thuộc G02–G03 nhất.

## 4. Hệ thống có thể tái sử dụng

| Hệ thống | Game có thể dùng lại |
|---|---|
| Đọc văn bản, đánh dấu từ khóa | G01–G06 |
| Tìm kiếm/thu thập bằng chứng | G01, G05, G06, G07 |
| Ghép bằng chứng với nhận định | G01, G03, G05, G06, G07 |
| Câu hỏi và phản hồi | Hầu hết game |
| Sắp xếp trình tự/cấu trúc | G03, G05, G06, G08 |
| Rubric/câu trả lời mở | G03, G05, G06, G07, G08 |
| Biên tập văn bản | G07, G08 |
| Nhiệm vụ, tiến trình, phần thưởng | Tất cả game |
| **[Mới 1.1]** Hồ sơ kỹ năng (bản đồ kỹ năng của con qua các game) | Tất cả game |
| **[Mới 1.1]** Sổ ghi nhớ (có sẵn ở sảnh): lưu nhiệm vụ làm chưa đạt để chơi lại | Tất cả game |
| **[Mới 1.1]** Nhập liệu từ Word qua Admin (giống bộ câu Quiz) | Tất cả game |

Không xây framework tổng quát quá lớn từ đầu. Chỉ tách module khi có nhu cầu tái sử dụng hoặc lợi ích kiểm thử rõ ràng.

## 5. Tiêu chí nghiệm thu

Một game chỉ được đánh dấu hoàn thành khi:
- [ ] Chạy được từ đầu đến cuối, không chỉ là màn hình demo.
- [ ] Có kỹ năng trọng tâm và tiêu chí đo rõ ràng.
- [ ] Dữ liệu học tập đã đối chiếu với nguồn giáo viên.
- [ ] Có lượt chơi hoàn chỉnh và chơi lại được.
- [ ] Phản hồi giải thích đúng/sai hoặc cần cải thiện.
- [ ] Đo kỹ năng, không chỉ cộng điểm tổng.
- [ ] Kiểm thử trường hợp đúng, sai, thiếu, thừa và bỏ qua.
- [ ] Dữ liệu học tập tách khỏi code.
- [ ] Thay asset không làm hỏng gameplay.
- [ ] Có hướng dẫn chạy và ghi chú lỗi còn tồn tại.
- [ ] **[Mới 1.1]** `npm run kiem-tra` và `npm test` đều qua.
- [ ] **[Mới 1.1]** Chơi thử trên điện thoại thật; một lượt nằm trong 5–10 phút.
- [ ] **[Mới 1.1]** Con chơi thử ít nhất một lượt; ghi lại chỗ con vướng vào `docs/Gxx_*.md` mục "Sau chơi thử".
- [ ] **[Mới 1.1]** Nhiệm vụ chưa đạt được đưa vào Sổ ghi nhớ.

## 6. Theo dõi tiến độ

**[Mới 1.1] Các trạng thái:** Chưa bắt đầu → Đang thiết kế → Chờ build → Đang build → Nghiệm thu → Hoàn thành.

| Mã | Game | Trạng thái | Đặc tả | Nhánh |
|---|---|---|---|---|
| — | Khung dùng chung | **Đang build** | `01_KIEN_TRUC.md` | `feat/ngu-van-khung` |
| G01 | Truy Tìm Bằng Chứng | **Chờ build** (web, đặc tả 1.1) | `G01_TRUY_TIM_BANG_CHUNG.md` | `feat/ngu-van-g01` |
| G02 | Thợ Săn Đề Bài | Chưa bắt đầu | | |
| G03 | Giải Mã Ý Nghĩa | Chưa bắt đầu | | |
| G04 | Thợ Săn Ngôn Từ | Chưa bắt đầu | | |
| G05 | Người Dệt Thơ | Chưa bắt đầu | | |
| G06 | Thám Tử Cốt Truyện | Chưa bắt đầu | | |
| G07 | Đấu Trường Lập Luận | Chưa bắt đầu | | |
| G08 | Xưởng Chế Tác Bài Văn | Chưa bắt đầu | | |

## 7. Căn cứ tài liệu hiện có

- **Các bước khi làm phần đọc:** đọc kỹ đề; gạch chân từ khóa; đặt câu hỏi để xác định yêu cầu; trả lời tách bạch; đọc lại và sửa.
- **Rèn kỹ năng đọc hiểu thơ:** đọc kỹ câu hỏi, gạch chân từ khóa, tìm từ ngữ/hình ảnh liên quan; xác định nội dung chính và giải thích câu thơ.
- **Phân tích tác phẩm truyện:** xác định chủ đề, nhân vật trung tâm; phân tích hành động/lời nói/suy nghĩ/tâm trạng; tìm và lựa chọn bằng chứng; giải thích bằng chứng; đánh giá nhân vật và liên hệ chủ đề.
- **Phân tích đoạn thơ:** cảm hứng chủ đạo, chủ đề, bằng chứng tiêu biểu, hình ảnh, biện pháp tu từ, mạch cảm xúc, giọng điệu và hiệu quả thẩm mỹ.
- **Nghị luận xã hội:** giải thích vấn đề, phân tích biểu hiện/thực trạng/nguyên nhân, ý nghĩa hoặc hậu quả, phản biện, giải pháp và liên hệ bản thân.

Trước khi tạo nhiệm vụ cụ thể, phải kiểm tra đúng văn bản, phiên bản sách và hướng dẫn giáo viên. Không tự tạo dẫn chứng rồi gán cho tác phẩm thật.

## 8. [Mới 1.1] Việc Đại vương cần chốt

1. **Bộ SGK** con đang học (Kết nối tri thức / Chân trời sáng tạo / Cánh diều) — ghi vào trường `nguon.bo_sach`.
2. **Các bài trong học kỳ hiện tại** để soạn lô nhiệm vụ G01 đầu tiên (đề nghị 5–8 nhiệm vụ cho một bài).
3. **Phần thưởng:** dùng chung thẻ điện thoại của sảnh, hay hệ thưởng riêng cho Văn.
