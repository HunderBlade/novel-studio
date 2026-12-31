# 07 — Design System Editorial Sáng/Tối & Screen Specs

> **Trạng thái:** Đã triển khai & kiểm chứng.  
> **Liên quan:** [05-api-sse.md](./05-api-sse.md), [06-import-export.md](./06-import-export.md).

---

## 1. Design System — Phong cách Editorial (Giấy sách & Mực in)

Tối ưu cho trải nghiệm **đọc và biên tập văn học dài giờ** trên màn hình desktop, yên tĩnh, ít nhiễu thị giác, tương phản chữ đạt chuẩn **WCAG AA**.

### 1.1. Color Tokens (CSS Variables)

| Token | Sáng ("Giấy in trung tính") | Tối ("Đêm đọc dịu mắt") | Vai trò |
|---|---|---|---|
| `--bg-canvas` | `#F4F5F7` | `#141311` | Nền chính toàn ứng dụng |
| `--bg-surface` | `#FFFFFF` | `#1E1C19` | Thẻ, panel, cột biên tập |
| `--bg-subtle` | `#EAECEF` | `#26231F` | Sidebar, hàng active nhẹ, header phụ |
| `--border` | `#D8DCE3` | `#332F2A` | Đường kẻ mảnh phân tách cột/đoạn |
| `--text-primary` | `#181A1F` | `#EDE8DF` | Văn bản truyện & tiêu đề chính |
| `--text-secondary` | `#565D68` | `#A8A095` | Nhãn phụ, metadata, nguyên tác nhạt nhẹ |
| `--accent` | `#9A3412` | `#E07A5F` | Hành động chính (mực son/đất nung), focus ring |
| `--accent-hover` | `#7C2D12` | `#EC947D` | Trạng thái hover nút chính |
| `--status-locked` | `#1E3A8A` / bg `#EFF6FF` | `#93C5FD` / bg `#172554` | Mục Book Bible `locked` |
| `--status-approved` | `#166534` / bg `#F0FDF4` | `#86EFAC` / bg `#143322` | Chương / mục `approved` |
| `--status-pending` | `#B45309` / bg `#FFFBEB` | `#FCD34D` / bg `#3B2806` | Mục `pending`, `warning` QA |
| `--status-error` | `#B91C1C` / bg `#FEF2F2` | `#FCA5A5` / bg `#451414` | Lỗi pipeline, `error` QA |

### 1.2. Typography tiếng Việt

| Vai trò | Font Family | Cỡ & Line-height |
|---|---|---|
| Văn bản truyện (cột dịch & cột gốc) | `'Noto Serif', Georgia, serif` | `17px` (tùy chọn `15–21px`), `line-height: 1.78`, `max-width: 68ch` |
| Giao diện chrome (nút, bảng, nhãn) | `'Be Vietnam Pro', system-ui, sans-serif` | `14px`, `line-height: 1.5` |
| Mã `[P001]`, biến Prompt, API mask | `'JetBrains Mono', ui-monospace, monospace` | `12px`, `tabular-nums` |

### 1.3. Spacing & Layout Shell
- Sidebar trái cố định gọn **`240px`** (có thể thu gọn trên laptop nhỏ): chuyển dự án, menu điều hướng (`Chương`, `Nhập truyện`, `Sổ tay` + badge đếm `pending`, `Văn phong & Prompt`, `Phiên dịch`, `Xuất sách`), nút **Cài đặt** & công tắc **Sáng/Tối** ở đáy.
- Topbar mỏng **`52px`**: breadcrumb, trạng thái lưu (`auto-save`), trạng thái chạy batch live (nếu có), nút hành động chính.
- Border radius editorial tinh gọn (`6px` nút/input, `10px` thẻ/drawer), tránh bóng đổ dày; ưu tiên đường viền mảnh `1px solid var(--border)`.

---

## 2. Screen Specs cho 8 màn hình chính

### 2.1. Projects Dashboard (`/`)
- Lưới thẻ các bộ truyện (`title`, `author`, cặp ngôn ngữ, preset thể loại, tiến độ chương đã dịch/duyệt, badge `pending` Book Bible).
- Nút **"+ Tạo bộ truyện mới"** mở modal gọn (tên, tác giả, ngôn ngữ nguồn, thể loại preset).
- **Empty:** minh họa chữ tối giản + 2 nút `"Tạo bộ truyện đầu tiên"` & `"Kiểm tra Cài đặt AI"`.

### 2.2. Chapter List & Batch Launcher (`/projects/:projectId/chapters`)
- Thanh filter theo `status` (`Tất cả`, `raw`, `review`, `approved`, `failed`) + ô tìm kiếm FTS5 tiếng Việt không dấu.
- Bảng chương hỗ trợ chọn nhiều (checkbox + `Shift+Click`) kèm floating bar **"Dịch các chương đã chọn"**.
- Modal/Drawer **Batch Launcher:** chọn chế độ **`Tuần tự (1 luồng — giữ mạch)`** hoặc **`Song song (2–10 luồng)`**, bật/tắt `extract` & `qa`, chọn override model từng bước (nếu cần), cảnh báo nhẹ khi chạy song song trên bộ truyện chưa có mục Book Bible nào `locked`.
- Nút **Xuất sách** mở Export Modal (`TXT`/`EPUB`/`DOCX`/`PDF`, phạm vi, kiểu tiêu đề, mục lục).

### 2.3. Import & Auto Chapter Splitter Preview (`/projects/:projectId/import`)
- Tab chọn nguồn: **Dán văn bản** hoặc **Tải tệp (`TXT`, `EPUB`, `DOCX`, `PDF`)**.
- Sau khi parse, hiển thị màn hình **Preview bắt buộc** 2 vùng:
  - Trái: danh sách chương phát hiện được (checkbox chọn nhập, `chapter_index`, `title_source` sửa trực tiếp, số đoạn/từ, nút **Gộp với chương trên**).
  - Phải: xem trước nội dung đoạn của chương đang chọn (có nút **Tách chương tại dòng này**), thanh chọn đè **Encoding** (với TXT) và **Chế độ tách đoạn** (`auto` / `blank_line` / `single_newline`).
- Thanh đáy dính: chọn `startIndex` (mặc định tiếp nối chương cuối) + nút **"Xác nhận nhập N chương"**.

### 2.4. Bàn biên tập song ngữ 2 cột (`/projects/:projectId/editor/:chapterId`)
- Layout 2 cột đối chiếu cứng 1-1 theo từng hàng `[P001]`, `[P002]`... (đảm bảo 2 đoạn luôn ngang hàng nhau dù độ dài khác nhau).
- Cột trái: nguyên tác (`source_text`, font serif dịu hơn).
- Cột phải: bản dịch biên tập trực tiếp (`textarea` auto-resize hoặc click-to-edit mượt), viền trái màu theo `QAFlag` cao nhất (`error` đỏ, `warning` vàng, `info` xám).
- Chip nhỏ ngay dưới mỗi đoạn: `[P003]`, badge `Đã sửa tay` (nếu `is_edited_by_user = 1`), badge số `QAFlag` (bấm mở thẻ lỗi + nút **Áp dụng gợi ý** / **Bỏ qua**), nút **Lịch sử**, nút **Đồng bộ Book Bible**.
- **Drawer phải (toggleable 2 tab):**
  1. **Sổ tay liên quan** (các `BibleEntry`/`PronounRule` xuất hiện trong chương + thêm nhanh từ **Sync-back** mặc định `locked`).
  2. **Lịch sử sửa (`edit_history`)** của đoạn đang chọn kèm nút **Khôi phục bản này**.
- **Header biên tập:** điều hướng `← Chương trước / Chương sau →`, bộ lọc **`Chỉ hiện QA Flag`**, pill `Đã lưu` / `Đang lưu...`, nút **Dịch lại** (cảnh báo nếu có đoạn sửa tay), nút **Chạy QA lại**, và nút chính **`Duyệt chương (Ctrl+Enter)`**.

### 2.5. Book Bible & Pronoun Rules (`/projects/:projectId/bible`)
- 2 tab: **Thuật ngữ (`BibleEntry`)** và **Quy tắc xưng hô (`PronounRule`)**.
- Thanh lọc: `status` (`Tất cả`, `Chờ duyệt` kèm badge đếm, `Đã duyệt`, `Đã khóa`), `category`, ô tìm kiếm FTS5 tiếng Việt không dấu.
- Thao tác nhanh từng dòng: bấm chuyển trạng thái `pending → approved → locked` (icon ổ khóa rõ ràng).
- Bulk bar khi chọn nhiều mục `pending`: **"Duyệt đã chọn"** / **"Khóa đã chọn"**.
- Tab `PronounRule` hiển thị mũi tên có hướng `A → B` rõ ràng và có nút **"Tạo cặp đối ứng B → A"**.
- Nút **Import / Export** (`JSON`, `CSV` kèm preview xung đột `skip` / `overwrite_unlocked` / `keep_locked`).

### 2.6. Hồ sơ văn phong & Prompt Editor (`/projects/:projectId/prompts`)
- Khu trên: chọn `genre_preset` (5 thể loại) + chỉnh `StyleProfile` (`han_viet_level`, nhịp câu, giọng kể, thoại, ghi chú riêng, đoạn dịch mẫu).
- Khu dưới: 3 tab **`extract` / `translate` / `qa`**, editor monospace với chip chèn nhanh 10 biến `{{...}}`, badge chỉ rõ tầng đang hiệu lực (`Mặc định hệ thống` / `Preset thể loại` / `Đã ghi đè cho truyện`), và nút **"Khôi phục mặc định"**.

### 2.7. Batch Monitor (`/projects/:projectId/runs/:runId?`)
- Thanh tiến độ tổng (`completed / total / failed`), nút **Hủy phiên** và **Chạy lại chương lỗi**.
- Bảng `chapter_jobs` theo thời gian thực (SSE): tên chương, bước hiện tại (`extract` / `translate` / `qa`), `attempt_count`, token usage, thời gian chạy, nút hủy riêng từng job hoặc mở thẳng vào Bàn biên tập.
- Ngăn dưới (collapsible): **Live Streaming Preview** hiển thị text đang chảy của chương `running` được chọn.

### 2.8. Settings (`/settings`)
- 4 tab gọn:
  1. **Nguồn AI & Routing:** thẻ cấu hình cho `agy_cli`, `gemini`, `openai_compat`, `anthropic` (key luôn masked `sk-...a1b2`, nút **Kiểm tra kết nối**, **Làm mới model**, banner vàng nếu `secret_status: 'needs_reentry'`), kèm bảng **Phân công theo bước (`extract` / `translate` / `qa`)**.
  2. **Giao diện:** chọn Sáng / Tối / Theo hệ thống, cỡ chữ đọc truyện mặc định.
  3. **Sao lưu & Khôi phục:** danh sách 10 bản backup `.db`, nút **"Sao lưu ngay"**, nút **Khôi phục** (kèm cảnh báo xác nhận).
  4. **Chẩn đoán:** đọc từ `/api/diagnostics` (Node version, SQLite WAL/FTS5, `agy.exe` path/version, secret store status, dung lượng `data/`).

---

## 3. Bảng phím tắt toàn cục (Bàn biên tập)

| Phím tắt | Hành động |
|---|---|
| `↓` / `↑` hoặc `J` / `K` | Chuyển tới đoạn tiếp theo / trước đó (tự cuộn vào tầm nhìn). Khi đang gõ, `↓` / `↑` ở biên dòng cuối / đầu tự nhảy sang ô dịch kế tiếp / trước đó |
| `Alt+↓` / `Alt+↑` | Nhảy tức thì sang đoạn tiếp theo / trước đó từ bất kỳ dòng nào (giữ nguyên focus nếu đang gõ) |
| `E` hoặc `Enter` | Bắt đầu sửa đoạn đang chọn |
| `Escape` | Thoát ô nhập text / đóng drawer & popover |
| `Ctrl+S` | Lưu ngay đoạn đang sửa (flush debounce) |
| `Alt+N` / `Alt+P` | Nhảy tới đoạn có `QAFlag` chưa xử lý kế tiếp / trước đó |
| `Ctrl+Shift+B` | Mở popover **Đồng bộ về Book Bible** cho cụm từ đang chọn |
| `Ctrl+Enter` | Đánh dấu chương `approved` và chuyển sang chương tiếp theo |
| `Ctrl+Shift+L` | Chuyển nhanh giao diện Editorial Sáng / Tối |

---

## 4. Chuẩn Empty / Loading / Error States

- **Loading:** Skeleton mảnh theo đúng bố cục hàng/cột (không dùng spinner toàn màn hình chắn mắt).
- **Error:** Hộp lỗi nội tuyến mang mã lỗi AX nhỏ gọn (dễ tra cứu), thông báo tiếng Việt cụ thể và nút hành động rõ ràng (`Thử lại`, `Mở Cài đặt AI`, `Chạy lại chương lỗi`).
- **Empty:** Giữ ngắn gọn 1 câu giải thích + 1 nút CTA chính dẫn tới bước tiếp theo tự nhiên.
