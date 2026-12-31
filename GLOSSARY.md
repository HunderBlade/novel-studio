# Glossary — Thuật ngữ chuẩn `novel-studio`

Dùng thống nhất các tên gọi sau trong database schema, API, TypeScript types, UI tiếng Việt và prompt template.

| Thuật ngữ (code/DB) | Nhãn UI tiếng Việt | Định nghĩa ngắn |
|---|---|---|
| `Project` | Bộ truyện | Một tác phẩm duy nhất gồm thông tin truyện, cấu hình văn phong, prompt override, danh sách chương và Sổ tay truyện riêng. |
| `Chapter` | Chương | Một chương của `Project`, có thứ tự `chapter_index`, tiêu đề gốc/dịch, tóm tắt (`summary`) và vòng đời trạng thái (`raw -> extracting -> translating -> qa -> review -> approved \| failed`). |
| `Paragraph` | Đoạn văn | Đơn vị đối chiếu song ngữ 1-1 nhỏ nhất trong một `Chapter`, gắn số thứ tự `seq` và mã cứng `marker` (`P001`, `P002`, ...) để không lệch khi AI dịch. |
| `Book Bible` | Sổ tay truyện | Bộ nhớ dài hạn của một `Project`, gồm `BibleEntry` và `PronounRule`, được AI đọc khi dịch/QA để giữ nhất quán tên gọi và xưng hô qua hàng trăm chương. |
| `BibleEntry` | Mục thuật ngữ | Một bản ghi duy nhất theo `source_term` (sau chuẩn hóa) trong một `Project` (nhân vật, địa danh, tông môn, cảnh giới, kỹ năng, vật phẩm, thuật ngữ khác); tên gọi phụ lưu ở danh sách bí danh (`aliases`), mang trạng thái `pending` / `approved` / `locked`. |
| `PronounRule` | Quy tắc xưng hô | Quy tắc cặp xưng hô **có hướng** từ `speaker` (người nói) tới `listener` (người nghe) — `A→B` độc lập với `B→A` — kèm cách tự xưng (`speaker_self`), cách gọi đối phương (`listener_address`) và ngữ cảnh áp dụng (`context_key`). |
| `StyleProfile` | Hồ sơ văn phong | Tập thông số định hình giọng dịch cho `Project` (preset thể loại, mức độ Hán-Việt, nhịp câu, ghi chú riêng, đoạn dịch mẫu), kế thừa ghi đè 4 tầng (Mặc định hệ thống → Preset thể loại → Bộ truyện → Phiên dịch). |
| `PromptTemplate` | Mẫu Prompt | Template prompt cho từng bước (`extract`, `translate`, `qa`), kế thừa ghi đè 4 tầng (Mặc định hệ thống → Preset thể loại → Bộ truyện → Phiên dịch). |
| `PipelineRun` | Phiên dịch (Run) | Một lần kích hoạt dịch đơn hoặc batch nhiều chương, lưu cấu hình bước chạy, độ song song (`concurrency`) và tiến độ tổng. |
| `ChapterJob` | Tác vụ chương | Bản ghi theo dõi quá trình xử lý một `Chapter` bên trong một `PipelineRun` (`queued`, `running`, `completed`, `failed`, `cancelled`). |
| `QAFlag` | Cảnh báo QA | Cờ lỗi gắn vào một `Paragraph` do bước tự kiểm tra sinh ra (lệch thuật ngữ, loạn xưng hô, sót ý, chưa dịch, văn phong cứng) để người dùng duyệt nhanh. |
| `ProviderConfig` | Cấu hình AI | Một kết nối tới nguồn AI (`agy_cli`, `gemini`, `openai_compat`, `anthropic`), gồm thông tin xác thực/đường dẫn binary, danh sách model và phân công cho từng bước pipeline. |
