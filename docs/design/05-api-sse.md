# 05 — Hợp đồng REST API, SSE Event Stream, Crash Recovery & State Frontend

> **Trạng thái:** Đã triển khai & kiểm chứng.  
> **Liên quan:** [01-architecture.md](./01-architecture.md), [02-data-model.md](./02-data-model.md), [03-providers-security.md](./03-providers-security.md), [04-pipeline-prompts.md](./04-pipeline-prompts.md).

---

## 1. Quy ước REST API chung

- **Base URL:** `/api` (loopback `http://127.0.0.1:4310/api`).
- **Content-Type:** `application/json; charset=utf-8` (trừ endpoint multipart upload và file download export).
- **Validation:** Mọi request body, query params và path params validate bằng Zod schema từ `@novel-studio/shared`.
- **Error Envelope chuẩn (UX + AX):**
  ```json
  {
    "error": {
      "code": "CHAPTER_LOCKED_FOR_REBUILD",
      "message": "Chương đã có bản dịch nên không thể tách/gộp đoạn tự do. Hãy dùng 'Thay thế nguyên tác chương'.",
      "retryable": false,
      "details": {}
    }
  }
  ```
- **HTTP Status Mapping:** `400` validation/domain rule, `404` không tìm thấy, `409` xung đột (ví dụ trùng `source_term_folded`, đang chạy backup/restore), `422` lỗi parse file import (`IMPORT_PDF_NO_TEXT_LAYER`), `500` lỗi hệ thống bất ngờ (không lộ stack trace/API key ra response).

---

## 2. Danh mục REST API Endpoints

### 2.1. System & Diagnostics
| Method | Path | Mô tả |
|---|---|---|
| `GET` | `/api/health` | Trả `{ status: "ok", db: "ok", schemaVersion, uptimeMs }`. |
| `GET` | `/api/diagnostics` | Node version, SQLite WAL/FTS5, `agy.exe` path/version, secret store status, dung lượng `data/`, số bản backup. |
| `GET` | `/api/settings` | Đọc `app_settings` (`global_step_routing`, `ui_preferences`, `backup_policy`, `default_concurrency`). |
| `PUT` | `/api/settings/:key` | Cập nhật từng key trong `app_settings` (validate Zod theo key). |

### 2.2. Projects, Chapters & Paragraphs
| Method | Path | Mô tả |
|---|---|---|
| `GET` | `/api/projects` | Danh sách bộ truyện kèm thống kê (`totalChapters`, `translatedChapters`, `approvedChapters`, `pendingBibleCount`). |
| `POST` | `/api/projects` | Tạo bộ truyện mới (chọn `source_lang`, `genre_preset`). |
| `GET` | `/api/projects/:projectId` | Chi tiết bộ truyện + resolved `StyleProfile`, `PromptTemplate`, `step_routing` 4 tầng. |
| `PATCH` | `/api/projects/:projectId` | Cập nhật metadata, sparse overrides (`style_profile_override`, `prompt_overrides`, `step_routing_override`). |
| `DELETE` | `/api/projects/:projectId` | Hard-delete cascade (cũng xóa bản ghi FTS5 tương ứng). |
| `GET` | `/api/projects/:projectId/chapters` | Danh sách chương (filter `status`, phân trang, search qua FTS5). |
| `GET` | `/api/chapters/:chapterId` | Chi tiết chương + danh sách `paragraphs` (ordered by `seq`) + `qa_flags`. |
| `PATCH` | `/api/chapters/:chapterId` | Đổi tiêu đề, trạng thái (`review` ↔ `approved`), hoặc tóm tắt. |
| `POST` | `/api/chapters/:chapterId/replace-source` | Thay thế nguyên tác chương (yêu cầu `confirmResetTranslation: true` nếu đã có bản dịch). |
| `DELETE` | `/api/chapters/:chapterId` | Hard-delete chương + cascade paragraphs/flags/FTS. |
| `PATCH` | `/api/paragraphs/:paragraphId` | Lưu sửa tay `translated_text` (tự ghi `edit_history`, đặt `is_edited_by_user = 1`, cập nhật FTS5). |
| `GET` | `/api/paragraphs/:paragraphId/history` | Lịch sử chỉnh sửa (`edit_history` DESC). |
| `POST` | `/api/paragraphs/:paragraphId/restore-history` | Khôi phục một phiên bản từ `edit_history` (ghi thêm 1 bản ghi lịch sử mới). |
| `PATCH` | `/api/qa-flags/:flagId` | Đánh dấu `resolved: true/false` hoặc áp dụng `suggested_fix`. |

### 2.3. Import Nguyên tác
| Method | Path | Mô tả |
|---|---|---|
| `POST` | `/api/projects/:projectId/import/preview` | Nhận JSON `{ text, segmentationMode }` hoặc multipart file (`TXT`/`EPUB`/`DOCX`/`PDF`). Trả `previewId` (TTL 30m) + encoding detected + candidates + danh sách chương dự kiến. |
| `POST` | `/api/import/previews/:previewId/reparse` | Reparse preview khi người dùng đổi `encoding` hoặc `segmentationMode`. |
| `POST` | `/api/import/previews/:previewId/commit` | Ghi chính thức danh sách chương đã chỉnh tay (gộp/tách/đổi tên/bỏ chọn) + `startIndex` vào SQLite trong 1 transaction. |

### 2.4. Book Bible & Pronoun Rules
| Method | Path | Mô tả |
|---|---|---|
| `GET` | `/api/projects/:projectId/bible` | Danh sách `bible_entries` (filter `status`, `category`, `q` qua `bible_entries_fts`). |
| `POST` | `/api/projects/:projectId/bible` | Tạo `BibleEntry` (`origin: 'user'`, hỗ trợ đặt `locked` ngay từ Sync-back). |
| `PATCH` | `/api/bible/:entryId` | Sửa thuật ngữ/bí danh/ghi chú/trạng thái (`pending` / `approved` / `locked`). |
| `DELETE` | `/api/bible/:entryId` | Xóa `BibleEntry` + xóa bản ghi FTS5. |
| `POST` | `/api/projects/:projectId/bible/bulk-status` | Duyệt nhanh hàng loạt `pending` → `approved` hoặc `locked`. |
| `GET` | `/api/projects/:projectId/pronouns` | Danh sách `pronoun_rules` có hướng. |
| `POST` | `/api/projects/:projectId/pronouns` | Tạo quy tắc `A→B` (tùy chọn `createReverse`). |
| `PATCH` | `/api/pronouns/:ruleId` | Sửa quy tắc xưng hô / trạng thái. |
| `DELETE` | `/api/pronouns/:ruleId` | Xóa quy tắc xưng hô. |
| `GET` | `/api/projects/:projectId/bible/export` | `?format=json \| entries_csv \| pronouns_csv`. |
| `POST` | `/api/projects/:projectId/bible/import/preview` | Parse JSON/CSV và trả diff xung đột (`newCount`, `conflictUnlockedCount`, `conflictLockedCount`, `invalidRows`). |
| `POST` | `/api/projects/:projectId/bible/import/commit` | Ghi import với `conflictMode: 'skip' \| 'overwrite_unlocked' \| 'keep_locked'`. |

### 2.5. AI Providers (Masked Keys)
| Method | Path | Mô tả |
|---|---|---|
| `GET` | `/api/providers` | Trả cấu hình kèm `api_key_masked` + `secret_status` (**tuyệt đối không trả raw key**). |
| `POST` | `/api/providers` | Thêm cấu hình provider mới (mã hóa `apiKey` vào `secrets.enc.json`). |
| `PATCH` | `/api/providers/:id` | Cập nhật (nếu `apiKey` rỗng/bằng chuỗi mask thì giữ key cũ; `clearApiKey: true` để xóa). |
| `DELETE` | `/api/providers/:id` | Xóa provider config + xóa secret tương ứng trong `secrets.enc.json`. |
| `POST` | `/api/providers/:id/health` | Chạy `healthCheck()`. |
| `GET` | `/api/providers/:id/models` | `?refresh=1` — gọi `listModels()` (cache 10 phút với `agy_cli`). |

### 2.6. Pipeline Runs & Batch Jobs
| Method | Path | Mô tả |
|---|---|---|
| `GET` | `/api/projects/:projectId/runs` | Lịch sử các `PipelineRun`. |
| `POST` | `/api/projects/:projectId/runs` | Khởi động run đơn hoặc batch: `{ chapterIds, mode: 'sequential'|'parallel', concurrency, runExtract, runQa, overwriteUserEdits, stepOverrides? }`. |
| `GET` | `/api/runs/:runId` | Chi tiết run + danh sách `chapter_jobs`. |
| `POST` | `/api/runs/:runId/cancel` | Hủy toàn bộ run (kích hoạt `AbortController`, kill process tree `agy.exe`). |
| `POST` | `/api/runs/:runId/jobs/:jobId/cancel` | Hủy riêng 1 `chapter_job`. |
| `POST` | `/api/runs/:runId/retry-failed` | Tạo `PipelineRun` mới chỉ chứa các chương `failed` / `cancelled` của run trước. |
| `GET` | `/api/runs/:runId/events` | **SSE Event Stream** theo dõi tiến độ realtime. |

### 2.7. Export & Backup
| Method | Path | Mô tả |
|---|---|---|
| `POST` | `/api/projects/:projectId/export` | `{ format: 'txt'|'epub'|'docx'|'pdf', chapterIds?, titleMode, includeToc, rawStrategy }` → xuất atomic ra `data/exports/` và trả URL tải. |
| `GET` | `/api/exports/:fileName` | Tải file xuất (chặn path traversal bằng `path.basename` + verify nằm trong `data/exports/`). |
| `GET` | `/api/backups` | Danh sách các bản backup hiện có trong `data/backups/`. |
| `POST` | `/api/backups` | Tạo backup nóng ngay bằng `VACUUM INTO`. |
| `POST` | `/api/backups/:fileName/restore` | Thực hiện quy trình restore an toàn (tạo pre-restore backup trước). |

---

## 3. SSE Event Stream (`GET /api/runs/:runId/events`)

- **Headers:** `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`.
- **Heartbeat:** Gửi comment `: ping\n\n` mỗi `15 giây` để giữ kết nối xuyên suốt các bước suy luận dài.
- **Reconnect & Catch-up khi F5 / mất kết nối:** Ngay khi client mở kết nối SSE (lần đầu hoặc reconnect qua `EventSource`), server **luôn** phát `run_snapshot` đầu tiên lấy trực tiếp từ SQLite (trạng thái `pipeline_run` + toàn bộ `chapter_jobs`), sau đó mới đẩy các event trực tiếp. Client hoàn toàn **stateless** khi reload trang.

### Hợp đồng Event (`@novel-studio/shared`)

| `event` | Payload rút gọn | Hành động Frontend |
|---|---|---|
| `run_snapshot` | `{ run, jobs }` | Ghi đè trạng thái run & jobs hiện tại (nguồn chân lý sau F5). |
| `job_started` | `{ jobId, chapterId, attempt }` | Đánh dấu job `running`. |
| `step_changed` | `{ jobId, chapterId, step: 'extract'\|'translate'\|'qa' }` | Cập nhật badge bước hiện tại. |
| `paragraph_delta` | `{ jobId, chapterId, chunkIndex, deltaText }` | Nối vào streaming preview buffer (Zustand, **không** re-render toàn trang). |
| `chapter_completed` | `{ jobId, chapterId, chapterStatus, qaFlagCount, usage }` | Xóa streaming buffer, invalidate TanStack Query cho chapter/run. |
| `chapter_failed` | `{ jobId, chapterId, errorCode, errorMessage, retryable }` | Hiện lỗi UX + nút chạy lại. |
| `bible_pending_added` | `{ projectId, addedEntries, addedPronouns }` | Tăng badge đếm mục `pending` ở sidebar & invalidate Bible query. |
| `run_completed` | `{ runId, status, completedChapters, failedChapters }` | Đóng `EventSource`, hiện toast tổng kết. |
| `run_cancelled` | `{ runId, completedChapters, cancelledChapters }` | Đóng `EventSource`, cập nhật UI. |

---

## 4. Crash Recovery khi Server tắt đột ngột

Mỗi lần server khởi động (ngay sau khi chạy migrations):
1. Chạy `recoverInterruptedRuns()` bên trong 1 SQLite transaction:
   - Mọi `chapter_jobs` có `status IN ('queued', 'running')` → cập nhật `status = 'failed'`, `error_code = 'SERVER_INTERRUPTED'`, `error_message = 'Tiến trình bị gián đoạn do server khởi động lại.'`, `finished_at = now`.
   - Mọi `pipeline_runs` có `status IN ('queued', 'running')` → cập nhật `status = 'partial_failed'`, đồng bộ lại `completed_chapters` / `failed_chapters`, `finished_at = now`.
   - Mọi `chapters` đang kẹt ở `status IN ('extracting', 'translating', 'qa')` → đưa về `failed` (hoặc `raw` nếu chưa có bất kỳ `translated_text` nào).
2. Dọn `data/tmp/` (file `--json-schema` và upload preview mồ côi cũ hơn 1 giờ).
3. Người dùng mở lại app sẽ thấy ngay run bị gián đoạn cùng nút **"Chạy lại chương lỗi"**.

---

## 5. Kiến trúc Frontend State & Routing (`apps/web`)

### 5.1. Routes (`React Router`)
- `/` — Projects Dashboard
- `/projects/:projectId/chapters` — Danh sách chương & Batch Launcher
- `/projects/:projectId/import` — Nhập nguyên tác & Auto Chapter Splitter Preview
- `/projects/:projectId/editor/:chapterId` — Bàn biên tập song ngữ 2 cột
- `/projects/:projectId/bible` — Sổ tay truyện (`BibleEntry` + `PronounRule` + Import/Export)
- `/projects/:projectId/prompts` — Hồ sơ văn phong & Prompt Editor (4 tầng kế thừa)
- `/projects/:projectId/runs/:runId?` — Batch Monitor & lịch sử các phiên dịch
- `/settings` — Cấu hình AI Providers, Per-Step Routing, Theme, Backup/Restore & Diagnostics

### 5.2. Phân tách State
- **Server State (`TanStack Query`):** Cache toàn bộ REST responses; tự động invalidate theo SSE events (`chapter_completed`, `bible_pending_added`, `run_completed`).
- **Ephemeral UI State (`Zustand`):** `theme` (`light`/`dark`/`system`, persist `localStorage`), `activeParagraphId`, `streamingBuffers` (từ SSE `paragraph_delta`), `qaFilterOnly`, `syncBackSelection`, trạng thái lưu auto-save (`idle` | `saving` | `saved` | `error`).

### 5.3. Auto-Save Debounce trên Bàn biên tập
- Sửa đoạn văn trên UI → cập nhật local state tức thì → debounce **`600ms`** gọi `PATCH /api/paragraphs/:id`.
- **Flush ngay** (không chờ debounce) khi: `blur` ô nhập, bấm `Ctrl+S`, chuyển sang chương khác (`beforeunload` cảnh báo nếu còn thay đổi chưa lưu).
- Hiển thị pill trạng thái nhỏ ở thanh header: `Đang lưu...` / `Đã lưu` / `Lỗi lưu — Thử lại`.
