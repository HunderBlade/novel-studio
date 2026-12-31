# 08 — Chiến lược kiểm thử, Observability cục bộ & Đóng gói Windows

> **Trạng thái:** Đã triển khai & kiểm chứng.  
> **Liên quan:** [01-architecture.md](./01-architecture.md), [03-providers-security.md](./03-providers-security.md), [05-api-sse.md](./05-api-sse.md).

---

## 1. Chiến lược kiểm thử (Test Pyramid)

**Quy tắc nền tảng:** Unit tests và Integration tests **tuyệt đối không** gọi mạng internet thật và **không** đọc/ghi vào thư mục `data/` hoặc `%LOCALAPPDATA%\novel-studio\` thật của người dùng (luôn dùng temp dir riêng và dọn trong `afterEach`).

| Tầng | Công cụ | Phạm vi bắt buộc |
|---|---|---|
| **Unit Tests** | Vitest | `foldVietnameseText` (gấp `đ`/`Đ` + bỏ dấu thanh), `maskApiKey`, `alignmentValidator` (`[P001]` thiếu/dư/trùng/lệch), `chapterSplitter` đa ngôn ngữ (Việt/Trung/Nhật/Hàn/Anh/Đức + lọc thoại false-positive), Book Bible lock invariants (`locked` bất khả xâm phạm), sparse override 4 tầng, `AES-256-GCM` round-trip. |
| **Provider Contract Tests** | Vitest + mock `fetch` / mock `spawn` | Cả 4 adapters (`agy_cli`, `gemini`, `openai_compat`, `anthropic`): streaming deltas, NDJSON chunk boundary cắt ngang ký tự UTF-8 đa byte, `--json-schema` (`structured_output`), repair retry 1 lần khi Zod fail, map đủ 10 mã lỗi AX/UX, abort & cleanup temp schema file sau `close`. |
| **Integration Tests** | Vitest + Fastify `inject` + SQLite temp DB | Migrations (`0001_init.sql`, `0002_fts.sql`), WAL + FK cascade + FTS5 tiếng Việt không dấu, backup `VACUUM INTO` & restore integrity check, `recoverInterruptedRuns()`, Import Preview/Commit (`TXT` encoding fallback, `EPUB`, `DOCX`, `PDF` scan rejection), Book Bible JSON/CSV round-trip + 3 chế độ xung đột, REST error envelope & SSE `run_snapshot`. |
| **Real Environment Smoke Tests** | Scripts riêng (chạy thủ công / theo Phase) | (1) Load thật `better-sqlite3@13.2.0` prebuild và `@primno/dpapi@2.0.1` trên Node `v26.2.0` (`ABI 147`); (2) Chạy thật 1 turn `agy.exe` qua `stdin` không `-p` + live `taskkill /T /F` giữa turn; (3) Kiểm tra mắt thực tế dấu tiếng Việt chồng (`ắ, ệ, ộ, ử, ỡ, đ`) trong file PDF xuất từ `pdfkit` và mục lục EPUB 3 trên Calibre/reader. |
| **E2E Flow** | Playwright (hoặc smoke script) | Luồng chính: tạo `Project` → import TXT qua Preview → cấu hình provider → chạy pipeline 1 chương (mock provider ở CI/local nhanh) → sửa tay trên Bàn biên tập → xem `edit_history` → Sync-back Book Bible `locked` → chuyển Sáng/Tối → export EPUB/TXT. |

---

## 2. Observability & Diagnostics cục bộ

### 2.1. Structured Logging (Pino)
- Ghi JSON structured logs ra `data/logs/server.log` (song song stdout khi dev) với **rotation 5 file × 5 MB** để không làm phình ổ cứng.
- **Redaction bắt buộc** (cả ở Pino config lẫn error wrapper):
  - `*.apiKey`, `*.api_key`, `*.secret`, `*.masterKey`
  - `req.headers.authorization`, `req.headers['x-api-key']`, `req.headers['x-goog-api-key']`
  - **Không** ghi nội dung nguyên tác chương truyện hay full prompt vào log mức `info`/`error` mặc định.
- Mọi log của pipeline đều đính kèm `{ runId, jobId, chapterId, step, providerKind, errorCode, durationMs }` để truy vết lỗi nhanh.

### 2.2. Endpoint & Màn hình Chẩn đoán (`GET /api/diagnostics`)
Trả về JSON an toàn (không chứa đường dẫn nhạy cảm ngoài `data/` hay bất kỳ secret nào):
```json
{
  "runtime": { "node": "v26.2.0", "platform": "win32", "uptimeSec": 142 },
  "database": { "driver": "better-sqlite3", "wal": true, "fts5": true, "schemaVersion": 2, "sizeBytes": 1245184 },
  "agyCli": { "detected": true, "path": "...\\agy.exe", "version": "1.6.4" },
  "secretStore": { "backend": "dpapi-addon", "masterKeyReady": true, "needsReentryCount": 0 },
  "storage": { "backupsCount": 3, "exportsCount": 2, "tmpOrphanFiles": 0 }
}
```

---

## 3. Đóng gói & Vận hành Windows (Single-Port + 1-Click Launcher)

### 3.1. Single-Port Production Server
- `pnpm build` biên dịch `@novel-studio/shared`, `apps/server/dist`, và `apps/web/dist`.
- Khi chạy production (`node apps/server/dist/index.js`):
  - Fastify bind cứng **`127.0.0.1`** (mặc định cổng **`4310`**, tùy biến qua biến môi trường `PORT`).
  - Serve `/api/*` + static files từ `apps/web/dist` (fallback `index.html` cho client routes).
  - Nếu cổng `4310` đang bận: báo lỗi rõ kèm gợi ý cổng đang dùng (hoặc tự tăng sang cổng trống kế tiếp nếu bật `AUTO_PORT=1`).

### 3.2. Native Desktop App Windows (`pywebview` Edge WebView2 — xem [ADR-0003](../adr/0003-desktop-standalone-app-shell.md))
1. **`dist/NovelStudio/NovelStudio.exe`** (build từ `apps/desktop-shell/main.py` qua `packaging/NovelStudio.spec`, `console=False`, `packaging/icon.ico`):
   - Tự khởi động Node server ẩn (`CREATE_NO_WINDOW`) nếu `http://127.0.0.1:<PORT>/api/health` chưa phản hồi.
   - Mở cửa sổ native Edge WebView2 (`gui="edgechromium"`), lưu profile tại `data/webview2-profile/`.
   - Chặn đóng cửa sổ (`closing`) khi `GET /api/system/status` trả `hasActiveRuns: true` để hiện Modal Editorial `<ConfirmDialog />` trước khi gọi `pywebview.api.confirm_close()`.
   - Khi thoát, gọi `POST /api/system/shutdown` để chạy `PRAGMA wal_checkpoint(TRUNCATE)` rồi tắt sạch server (fallback `taskkill /T /F`).
   - Hỗ trợ cờ `--smoke-test` để verify tự động gói đóng gói.
2. **`Start-Novel-Studio.bat`:** Gọi `dist\NovelStudio\NovelStudio.exe` (báo lỗi và hướng dẫn build lại nếu thiếu `.exe`).
3. **`Stop-Novel-Studio.bat`:** Gọi `POST /api/system/shutdown` để tắt sạch server thủ công khi cần.
4. **Bất biến UI:** Cấm `window.confirm` / `window.alert` / `window.prompt` — kiểm tra tự động trong integration test.

### 3.3. Quy trình Nâng cấp & Sao lưu định kỳ
- Người dùng muốn nâng cấp phiên bản: `git pull` (hoặc copy bản mới) → `pnpm install` → `pnpm build` → chạy lại launcher. Server tự tạo **auto-backup `VACUUM INTO`** trước khi chạy migration mới.
- Muốn chuyển máy: copy `data/novel-studio.db` (hoặc bản backup mới nhất trong `data/backups/`). Khi mở trên máy mới, chỉ cần nhập lại BYOK API keys (các provider sẽ hiện banner `needs_reentry`, không mất dữ liệu truyện hay Book Bible).
