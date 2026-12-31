# 04 — Pipeline 4 Bước, Context Budget Book Bible, Prompt Templates & Alignment/Retry

> **Trạng thái:** Đã triển khai & kiểm chứng.  
> **Liên quan:** [02-data-model.md](./02-data-model.md), [03-providers-security.md](./03-providers-security.md), [GLOSSARY.md](../../GLOSSARY.md).

---

## 1. Vòng đời `Chapter` & `ChapterJob`

```mermaid
stateDiagram-v2
    [*] --> raw
    raw --> extracting : runExtract = true
    raw --> translating : runExtract = false
    extracting --> translating : ok
    extracting --> failed : error / abort
    translating --> qa : runQa = true
    translating --> review : runQa = false
    translating --> failed : error / abort
    qa --> review : ok
    qa --> failed : error / abort
    review --> approved : user approve
    review --> translating : re-translate
    review --> qa : re-run qa
    failed --> extracting : retry
    failed --> translating : retry from translate
    failed --> qa : retry qa
    approved --> review : user edit
```

- **Quy tắc chuyển trạng thái `ChapterJob`:** `queued → running → completed | failed | cancelled`.
- Khi `chapter_job` chạy `extract` thất bại, chương sang `failed` nhưng vẫn giữ nguyên `paragraphs` gốc và các mục `pending` đã commit trước đó (hoặc rollback giao dịch của bước `extract` nếu lỗi xảy ra trước khi parse xong schema).
- Khi chạy lại riêng bước `qa`, không động tới `translated_text` hay `is_edited_by_user`, chỉ thay thế các `qa_flags` chưa `resolved` của chương đó.

---

## 2. Luồng xử lý 4 bước

### Bước 1 — `extract` (có thể bật/tắt)
- Đọc toàn bộ nguyên tác chương hiện tại cùng danh sách thuật ngữ đã biết (`source_term`, `target_term`, `status`).
- Gọi `generateStructured` trả schema:
  ```json
  {
    "bibleEntries": [
      {
        "category": "character|location|sect|realm|skill|item|term|other",
        "sourceTerm": "string",
        "suggestedTargetTerm": "string",
        "aliases": ["string"],
        "notes": "string"
      }
    ],
    "pronounRules": [
      {
        "speaker": "string",
        "listener": "string",
        "speakerSelf": "string",
        "listenerAddress": "string",
        "contextKey": "default",
        "contextNote": "string"
      }
    ]
  }
  ```
- **Luật bảo vệ dữ liệu cứng (DB Transaction):**
  - Nếu `source_term_folded` đã tồn tại ở trạng thái **`locked`**: **bỏ qua hoàn toàn**, tuyệt đối không sửa bất kỳ trường nào.
  - Nếu `source_term_folded` đã tồn tại ở trạng thái **`approved`**: **chỉ** bổ sung `aliases` / `notes` còn thiếu; **không** sửa `target_term` hay hạ trạng thái.
  - Nếu chưa tồn tại: chèn mới với `status = 'pending'`, `origin = 'ai'`, `first_chapter_index = chapter.chapter_index`.
  - Áp dụng tương tự cho `pronoun_rules` theo khóa `(project_id, speaker_folded, listener_folded, context_key)`.
  - Các mục `pending` **không bao giờ chặn** bước `translate` hay batch.

### Bước 2 — `translate`
- Đóng gói prompt theo Context Budget (Mục 3), đánh số cứng `[P001]`, `[P002]`, ... cho từng đoạn nguyên tác.
- Stream kết quả qua `streamText` → đẩy SSE `paragraph_delta` realtime về UI.
- Chạy **Alignment Validator** (Mục 5); xử lý partial retry hoặc chunk retry nếu lệch marker.
- Sinh `chapter.summary` (2–4 câu súc tích tóm tắt diễn biến chính, không spoil chương sau) qua **1 lời gọi phụ ngắn** hoặc block `<<SUMMARY>>...<</SUMMARY>>` ở cuối bản dịch nếu không bị cắt; ưu tiên gọi phụ nhẹ chỉ khi `mode === 'sequential'` hoặc bật `generateSummary: true` để tránh đội token (lưu ý `agy_cli` có overhead ~18.6k `input_tokens`/turn theo [Research 01](../research/01-agy-cli-protocol-windows.md), nên với `agy_cli` ưu tiên tách `<<SUMMARY>>` **trong cùng turn dịch**!).
- Lưu `translated_text`, `translated_folded`, cập nhật `word_count_translated`.

### Bước 3 — `qa` (có thể bật/tắt)
- Đối chiếu từng đoạn `[P001]` (`source_text` ↔ `translated_text`) kèm Book Bible (`approved` + `locked`) và `PronounRule` liên quan.
- Gọi `generateStructured` trả schema:
  ```json
  {
    "flags": [
      {
        "marker": "P003",
        "flagType": "term_mismatch|pronoun_drift|omission|awkward_style|untranslated",
        "severity": "info|warning|error",
        "message": "string",
        "suggestedFix": "string"
      }
    ]
  }
  ```
- Validator lọc bỏ các `marker` không tồn tại trong chương; ghi các flag hợp lệ vào `qa_flags` (`resolved = 0`), chuyển chương sang `review`.

### Bước 4 — `review` → `approved` (Người dùng trên Bàn biên tập)
- Duyệt/sửa từng đoạn, giải quyết `qa_flags`, đồng bộ nhanh từ vựng/xưng hô về Book Bible với trạng thái `locked`.
- Bấm Duyệt (`Ctrl+Enter`) chuyển `chapter.status = 'approved'`.

---

## 3. Context Budget & Lọc Book Bible (Truyện 500–1000 chương)

### 3.1. Chiến lược lọc ưu tiên 2 tầng
Chỉ đưa các mục `status IN ('approved', 'locked')` vào prompt dịch và QA:
1. **Tầng 1 — Khớp trực tiếp (ưu tiên tuyệt đối):**
   - Mọi `BibleEntry` mà `source_term` hoặc bất kỳ `alias` nào xuất hiện trong `source_text` của chương/chunk hiện tại (kiểm tra substring chuẩn hóa `foldVietnameseText`, kết hợp exact match gốc cho CJK không dấu cách).
   - Mọi `PronounRule` mà `speaker` hoặc `listener` xuất hiện trong chương/chunk hiện tại (ưu tiên `context_key = 'default'` và các quy tắc `locked`).
2. **Tầng 2 — Cốt lõi bổ trợ (chỉ thêm nếu còn budget):**
   - Tối đa **30** `BibleEntry` thuộc `category IN ('character', 'realm', 'sect')` có `status = 'locked'` hoặc `first_chapter_index` nhỏ/tần suất xuất hiện gần đây cao nhất.

### 3.2. Phân bổ ngân sách input token mặc định

| Thành phần | Tỷ trọng tối đa | Hành vi khi vượt ngưỡng |
|---|---:|---|
| System Prompt + `StyleProfile` | Cố định (~800–1.500 tokens) | Giữ nguyên |
| Nguyên tác chương / chunk hiện tại | **<= 55%** | Tự động chia chunk theo ranh giới `Paragraph` |
| Book Bible + `PronounRule` đã lọc | **<= 25%** | Cắt dần Tầng 2 trước, sau đó giữ ưu tiên `locked` → `approved` |
| `previous_summary` + 2–3 đoạn cuối chương trước | **<= 10%** | Giữ `summary` trước, rút bớt số đoạn tail từ 3 → 1 |
| Buffer an toàn | **10%** | Dự phòng sai số ước lượng token (~1 token ≈ 3–4 ký tự Latin / 1–2 ký tự CJK) |

### 3.3. Chunking chương quá dài
- Ngưỡng mặc định kích hoạt chunking: **`> 4.500 từ`** (hoặc `> 3.500 ký tự CJK` tuỳ `source_lang`) **hoặc `> 120 đoạn`**.
- Cắt theo **ranh giới `Paragraph` nguyên vẹn** (tuyệt đối không cắt giữa đoạn).
- Giữ nguyên `marker` liên tục xuyên suốt chương (ví dụ Chunk 1: `[P001]..[P060]`, Chunk 2: `[P061]..[P120]`).
- Khi dịch Chunk `k > 1`, đính kèm **2 đoạn cuối đã dịch** của Chunk `k - 1` vào ngữ cảnh tham chiếu (`read-only`, yêu cầu AI **không** lặp lại marker của chúng).

---

## 4. Prompt Templates, 5 Genre Presets & Biến Template

### 4.1. Sparse Override 4 tầng
Thứ tự kế thừa: `PipelineRun Override > Project Override > Genre Preset > System Default`.

### 4.2. Năm Preset thể loại (`genre_preset`)

| Mã (`genre_preset`) | Nhãn UI | `han_viet_level` | Đặc trưng `StyleProfile` mặc định |
|---|---|---|---|
| `tien_hiep` | Tiên hiệp | `high` (70–85%) | Giọng cổ phong hào sảng, giữ Hán-Việt chuẩn cho chiêu thức/cảnh giới/tông môn, xưng hô cổ (ta/ngươi/huynh/muội/tiền bối). |
| `huyen_huyen` | Huyền huyễn | `medium_high` (55–70%) | Nhịp chiến đấu nhanh, sắc nét; Hán-Việt vừa phải, câu văn giàu hình ảnh kỳ ảo. |
| `do_thi` | Đô thị | `low` (15–30%) | Tự nhiên, đời thường hiện đại Việt Nam; hạn chế Hán-Việt cứng nhắc, thoại gãy gọn (tôi/cậu/anh/em). |
| `light_novel` | Light Novel | `very_low` (5–15%) | Trẻ trung, giữ sắc thái biểu cảm đối thoại Nhật/Hàn, câu thoại nhanh, bảo toàn kính ngữ phù hợp ngữ cảnh Việt. |
| `phuong_tay` | Phương Tây | `very_low` (5–15%) | Văn phong tiểu thuyết dịch phương Tây trang nhã, câu văn mạch lạc, giữ tên riêng phương Tây chuẩn nhất quán. |

Cấu trúc `StyleProfile`: `{ hanVietLevel, sentenceRhythm, narrativeVoice, dialogueStyle, customNotes, samplePair?: { source, target } }`.

### 4.3. Biến placeholder chính thức trong Prompt Editor

| Biến | Có ở bước | Mô tả |
|---|---|---|
| `{{source_lang}}` | `extract`, `translate`, `qa` | Ngôn ngữ nguyên tác (ví dụ `Trung (zh)`, `Nhật (ja)`). |
| `{{target_lang}}` | `extract`, `translate`, `qa` | Ngôn ngữ đích (mặc định `Tiếng Việt (vi)`). |
| `{{style_profile}}` | `translate`, `qa` | Khối mô tả hồ sơ văn phong sau khi resolve 4 tầng. |
| `{{book_bible}}` | `extract`, `translate`, `qa` | Danh sách `BibleEntry` đã lọc theo chương hiện tại. |
| `{{pronoun_rules}}` | `extract`, `translate`, `qa` | Danh sách `PronounRule` có hướng liên quan đến chương. |
| `{{previous_summary}}` | `translate` | Tóm tắt chương liền trước (nếu có). |
| `{{previous_tail}}` | `translate` | 2–3 đoạn cuối chương liền trước (hoặc 2 đoạn cuối chunk trước). |
| `{{chapter_title}}` | `extract`, `translate`, `qa` | Tiêu đề gốc của chương. |
| `{{chapter_content}}` | `extract`, `translate`, `qa` | Nội dung nguyên tác đã gắn marker `[P001]`.. |
| `{{translated_content}}` | `qa` | Bản dịch tiếng Việt đã gắn marker `[P001]`.. |

---

## 5. Alignment Validator (`[P001]`..) & Bounded Partial Retry

```ts
// Quy ước parse marker ở đầu mỗi đoạn
const MARKER_LINE_REGEX = /^\[(P\d{3,5})\]\s*(.*)$/;
```

Sau khi nhận output từ AI ở bước `translate`:
1. Bóc tách block `<<SUMMARY>>...<</SUMMARY>>` (nếu có).
2. Phân tích từng đoạn theo marker `[P001]`..`[PNNN]`. Kiểm tra 4 điều kiện: **đủ số lượng**, **không trùng lặp**, **không có marker lạ**, **không rỗng đối với đoạn gốc có nội dung**.
3. **Chính sách Bounded Retry:**
   - **Lệch `<= 40%` số đoạn trong chunk:** Chỉ gửi **partial retry** đúng các đoạn thiếu/lỗi/rỗng kèm 1 đoạn liền trước và 1 đoạn liền sau (chỉ đọc) làm ngữ cảnh. Tối đa **2 lần**.
   - **Lệch `> 40%` số đoạn trong chunk:** Retry toàn bộ chunk với nhắc nhở cứng về định dạng marker. Tối đa **1 lần**.
   - **Vẫn lỗi sau bounded retry:** Lưu mọi đoạn hợp lệ đã dịch được; giữ nguyên rỗng hoặc đánh dấu cảnh báo cho đoạn lỗi kèm `QAFlag` (`flag_type: 'omission'`, `severity: 'error'`); chuyển chương sang `review` để người dùng xử lý tay — **tuyệt đối không loop vô hạn**.
4. **Bảo vệ đoạn sửa tay khi Re-translate:**
   - Mặc định `overwriteUserEdits = false`: vẫn gửi toàn bộ nguyên tác để AI giữ mạch, nhưng khi ghi DB sẽ **bỏ qua** các đoạn có `is_edited_by_user = 1`.
   - Khi người dùng xác nhận `overwriteUserEdits = true`: lưu bản cũ vào `edit_history` trước khi ghi đè.

---

## 6. Batch Engine (2 Chế độ & Cô lập lỗi)

| Chế độ (`pipeline_runs.mode`) | `concurrency` | Rolling Context (`summary` + tail) | Khi nào dùng |
|---|---|---|---|
| `sequential` | `1` (cố định) | Luôn đợi chương `N` xong để truyền `summary` + 2–3 đoạn cuối sang chương `N+1`. | Dịch 1–3 chương đầu truyện mới để khóa Book Bible, hoặc khi ưu tiên mạch văn tuyệt đối. |
| `parallel` | `2..10` (mặc định `2` nếu dùng `agy_cli`, `5` nếu BYOK) | Dùng Book Bible hiện có + `summary` nào đã sẵn sàng; **không** block chờ chương liền trước. | Dịch hàng loạt sau khi đã duyệt/khóa các tên nhân vật và xưng hô cốt lõi. |

- **Per-chapter error isolation:** Mỗi chương chạy trong `try/catch` riêng với `AbortController` riêng. Một chương `failed` hoặc `cancelled` không dừng các chương khác trong batch.
- **Kết hợp semaphore:** Mọi lượt gọi provider đều đi qua `ProviderConcurrencyManager` (xem [03-providers-security.md](./03-providers-security.md)) nên số tác vụ song song thực tế luôn bị chặn bởi cả `pipeline_runs.concurrency` lẫn `provider_configs.concurrency_limit`.
- **Trạng thái cuối `pipeline_run`:**
  - Tất cả `completed` → `completed`.
  - Có `cancelled` (và do người dùng hủy batch) → `cancelled`.
  - Còn lại có ít nhất 1 `failed` → `partial_failed` (hỗ trợ nút **"Chạy lại chương lỗi"** tạo `PipelineRun` mới chỉ chứa các chương `failed`/`cancelled`).
