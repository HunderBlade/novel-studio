# 06 — Đặc tả Import/Export & Auto Chapter Splitter

> **Trạng thái:** Đã triển khai & kiểm chứng.  
> **Liên quan:** [02-data-model.md](./02-data-model.md), [Research 02](../research/02-sqlite-and-io-libraries-windows.md).

---

## 1. Import Nguyên tác (Paste, TXT, EPUB, DOCX, PDF)

### 1.1. Stack & Quy trình theo định dạng

| Nguồn nhập | Thư viện | Cơ chế xử lý & Guardrails |
|---|---|---|
| **Paste trực tiếp** | Built-in | Nhận UTF-8 text từ textarea, chuẩn hóa NFC rồi chạy thẳng vào bộ tách chương + Preview. |
| **`TXT`** | `jschardet@4.1.0` + `iconv-lite@1.1.0` | **Thứ tự nhận diện encoding:** (1) Kiểm tra BOM (`EF BB BF`, `FF FE`, `FE FF`); (2) Thử strict `new TextDecoder('utf-8', { fatal: true })`; (3) Fallback `jschardet` (trả danh sách ứng viên hàng đầu: `GBK`/`GB18030`, `Big5`, `Shift_JIS`, `EUC-KR`, `Windows-1252`). Cho phép **chọn đè encoding** và reload Preview tức thì. |
| **`EPUB`** | `jszip@3.10.2` + `fast-xml-parser@5.12.2` | Đọc `META-INF/container.xml` → `content.opf` (manifest + spine). Trích xuất text từ từng file XHTML theo đúng thứ tự `spine` (`<p>`, `<div>`, `<h1>`–`<h6>`), giải mã HTML entities, bỏ `<script>`/`<style>`. Dùng trực tiếp ranh giới chương từ spine nếu hợp lý (hoặc chạy Auto Splitter). |
| **`DOCX`** | `mammoth@1.13.1` | Chuyển `.docx` thành HTML ngữ nghĩa sạch (`<p>`, `<h1>`–`<h6>`), tách thành từng đoạn văn. Fallback đọc `word/document.xml` bằng `jszip` + `fast-xml-parser` khi gặp file lỗi định dạng nhẹ. |
| **`PDF`** | `unpdf@3.1.1` | Chỉ hỗ trợ **PDF có text layer** (không OCR — Out of scope). Dùng `./pdfjs` khi cần ghép dòng theo tọa độ Y. **Heuristic phát hiện PDF scan:** nếu tổng ký tự non-whitespace `=== 0`, **hoặc** file `>= 2` trang và mật độ trung bình `< 25 ký tự/trang` → trả lỗi `IMPORT_PDF_NO_TEXT_LAYER` ("File PDF không có lớp văn bản (có thể là ảnh scan). Vui lòng OCR trước hoặc dùng bản TXT/EPUB/DOCX."). |

**Giới hạn an toàn upload:** Kích thước file tối đa mặc định `50 MB`; luôn ghi file upload tạm vào `data/tmp/` và xóa trong `finally` sau khi parse xong (hoặc khi preview hết hạn).

---

## 2. Chuẩn hóa đoạn văn (`Paragraph` Segmentation)

1. Chuẩn hóa Unicode sang **NFC** (`text.normalize('NFC')`).
2. Chuẩn hóa xuống dòng `\r\n` và `\r` → `\n`; loại bỏ ký tự điều khiển vô hình (`\u0000`, `\uFEFF` giữa văn bản, trailing spaces).
3. Chế độ tách đoạn (người dùng chọn được ở màn hình Preview):
   - **`auto` (mặc định):** nếu văn bản có mật độ dòng trống (`\n\s*\n`) >= 30% số dòng → tách theo dòng trống; ngược lại tách theo từng dòng `\n`.
   - **`blank_line`:** luôn tách theo dòng trống (hợp truyện phương Tây bị hard-wrap).
   - **`single_newline`:** mỗi dòng không rỗng là 1 đoạn (hợp truyện raw Trung/Nhật/Hàn).
4. Bỏ đoạn rỗng hoàn toàn. Đánh số `seq = 1..N`, `marker = 'P' + String(seq).padStart(total >= 1000 ? 4 : 3, '0')` (`P001`..`P999`, hoặc `P1000`+ nếu chương dài >= 1.000 đoạn).
5. Tính `word_count_source`: đếm ký tự CJK nếu là truyện Trung/Nhật, hoặc tách theo khoảng trắng cho ngôn ngữ có dấu cách.

---

## 3. Auto Chapter Splitter đa ngôn ngữ & Preview UX

### 3.1. Bộ nhận diện tiêu đề chương

| Ngôn ngữ | Mẫu chính (Regex neo đầu dòng `^`) |
|---|---|
| Tiếng Việt | `^(Chương|Hồi|Quyển|Phần|Tập|Ngoại truyện|Lời mở đầu)\s+([0-9]+|[IVXLCDM]+)\b.*$` |
| Tiếng Trung | `^(第\s*[0-9零一二三四五六七八九十百千万兩两]+\s*[章回節节卷集部篇]|楔子|序章|番外|后记|後記).*$` |
| Tiếng Nhật | `^(第\s*[0-9一二三四五六七八九十百千]+\s*[話話章巻部]|プロローグ|エピローグ|序章|番外).*$` |
| Tiếng Hàn | `^(제?\s*[0-9]+\s*(화|장|부|권)|프롤로그|에필로그|외전).*$` |
| Tiếng Anh | `^(Chapter|Part|Book|Prologue|Epilogue|Interlude)\s*([0-9]+|[IVXLCDM]+)?\b.*$` |
| Tiếng Đức | `^(Kapitel|Teil|Prolog|Epilog)\s+([0-9]+|[IVXLCDM]+)\b.*$` |

### 3.2. Bộ lọc chống False-Positive
- Bỏ qua dòng bắt đầu bằng dấu mở thoại (`“`, `"`, `「`, `『`, `—`, `-`) để tránh câu thoại như *"Chương 1 của kế hoạch..."*.
- Bỏ qua dòng quá dài (`> 120` ký tự) trừ khi khớp cứng dạng `Chương N:` / `第N章` ở đầu.
- Nếu không phát hiện tiêu đề nào, gộp toàn bộ thành 1 chương duy nhất để người dùng tự tách thủ công hoặc xác nhận nhập 1 chương.

### 3.3. Màn hình Preview (Bắt buộc trước khi ghi DB)
- Chưa ghi bất kỳ bản ghi `chapters` / `paragraphs` nào vào SQLite cho đến khi người dùng bấm **"Xác nhận nhập"**.
- Phía server lưu payload tạm (hoặc preview session ID có TTL 30 phút trong `data/tmp/imports/`).
- Tính năng trên Preview:
  - Chọn đè **Encoding** (với file `TXT`) và **Chế độ tách đoạn** (`auto` / `blank_line` / `single_newline`).
  - Danh sách chương dự kiến kèm `chapter_index`, `title_source`, số đoạn, số từ, và xem trước 3 dòng đầu/cuối.
  - Thao tác sửa trực tiếp: **Gộp với chương trước**, **Tách chương tại dòng chọn**, **Đổi tên tiêu đề**, **Bỏ chọn chương** (ví dụ trang bản quyền/mục lục rác), và chọn **`startIndex`** (tự mặc định `max(chapter_index) + 1` của project).

---

## 4. Export Bản dịch (`TXT`, `EPUB 3`, `DOCX`, `PDF`)

- **Phạm vi xuất:** 1 chương, khoảng/danh sách chương được chọn, hoặc toàn bộ bộ truyện.
- **Tùy chọn chung:**
  - Kiểu tiêu đề: `translated_only` (mặc định) hoặc `bilingual` (`Tiêu đề dịch / Tiêu đề gốc`).
  - Bao gồm mục lục tự động (`includeToc: true`).
  - Metadata: tên truyện, tác giả, ngôn ngữ (`vi`).
  - Chiến lược với chương chưa dịch xong: `skip_raw` (bỏ qua chương `raw`) hoặc `include_source_fallback` (kèm nguyên tác đánh dấu rõ).
- **Atomic write bắt buộc:** Luôn xuất ra `data/exports/<slug>-<timestamp>.<ext>.tmp` → flush → đóng toàn bộ handle/stream → `rename` sang file đích.

### Chi tiết từng định dạng

| Định dạng | Thư viện | Lưu ý kỹ thuật bắt buộc |
|---|---|---|
| **`TXT`** | Built-in / `iconv-lite` | UTF-8 (tùy chọn `includeBom: false`), phân tách chương bằng dòng tiêu đề sạch và `\n\n` giữa các đoạn. |
| **`EPUB 3`** | `jszip@3.10.2` (custom builder ~180 dòng) | Entry đầu tiên **`mimetype`** không nén (`STORE`, giá trị `application/epub+zip`). Đủ `META-INF/container.xml`, `OEBPS/content.opf` (`version="3.0"`, `<dc:language>vi</dc:language>`), `OEBPS/nav.xhtml` (`epub:type="toc"`), `OEBPS/toc.ncx` (tương thích máy đọc sách cũ). Mọi file XHTML đều khai báo `xml:lang="vi" lang="vi"` và XML-escape chặt chẽ. |
| **`DOCX`** | `docx@9.22.0` | Native TypeScript; dùng `HeadingLevel.HEADING_1` cho tiêu đề chương, `TableOfContents` (kèm ghi chú/option `updateFields`), font Unicode tiếng Việt (`Noto Serif` / `Times New Roman`), xuất qua `Packer.toBuffer(doc)` ghi atomic. |
| **`PDF`** | `pdfkit@0.21.0` | Stream trực tiếp ra file `.tmp` (tiết kiệm RAM với truyện dài). **Bắt buộc** gọi `.normalize('NFC')` trước khi render. Nhúng font offline **SIL OFL 1.1** lưu tại `apps/server/assets/fonts/`: `Noto Serif` (`Regular`, `Italic`, `Bold`, `BoldItalic`) cho nội dung truyện và `Be Vietnam Pro` (`Bold`) cho tiêu đề. Tuyệt đối **không** dùng Helvetica/Times mặc định của PDFKit. Thêm số trang footer và PDF outline bookmarks cho từng chương. |

---

## 5. Import / Export Book Bible (`JSON` & `CSV`)

### 5.1. Định dạng
- **`JSON`:** Chứa đồng thời cả `bibleEntries` và `pronounRules`:
  ```json
  {
    "schemaVersion": 1,
    "exportedAt": "2026-12-31T00:00:00.000Z",
    "projectTitle": "...",
    "bibleEntries": [],
    "pronounRules": []
  }
  ```
- **`CSV`:** Dùng `csv-parse@7.0.3` + `csv-stringify@6.9.0` với **`bom: true`** (để Microsoft Excel trên Windows mở tiếng Việt không vỡ font). Tách rõ 2 loại file:
  - `bible-entries.csv`: `category,source_term,target_term,aliases,notes,status` (`aliases` phân cách bằng dấu `|`).
  - `pronoun-rules.csv`: `speaker,listener,context_key,speaker_self,listener_address,context_note,status`.

### 5.2. Xem trước xung đột & 3 Chế độ Import
Trước khi ghi DB, endpoint preview trả thống kê: `newCount`, `unchangedCount`, `conflictUnlockedCount`, `conflictLockedCount`, `invalidRows[]`. Người dùng chọn chế độ:
- **`skip`:** Chỉ thêm mục mới; giữ nguyên mọi mục đã có.
- **`overwrite_unlocked`:** Thêm mục mới và cập nhật các mục `pending`/`approved`; **tuyệt đối bỏ qua mục `locked`**.
- **`keep_locked`:** Tương tự `overwrite_unlocked`, chỉ khác là nếu file import mang status thấp hơn (`pending`) cho mục đang `approved` thì giữ nguyên `approved` (không hạ cấp status).

> **Bất biến cứng:** Mục đang ở trạng thái `locked` trong DB **không bao giờ** bị ghi đè bởi bất kỳ chế độ import nào.
