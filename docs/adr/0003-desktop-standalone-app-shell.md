# ADR-0003 — Native Windows Desktop App Shell bằng `pywebview` (Edge WebView2) + `NovelStudio.exe`

- **Trạng thái:** Accepted (nâng cấp từ phương án Edge `--app` theo kiến trúc của `ObyG`)
- **Ngày:** 2026-12-31
- **Liên quan:** [08-testing-ops-packaging.md](../design/08-testing-ops-packaging.md), [02-data-model.md](../design/02-data-model.md).

## Bối cảnh

`novel-studio` ban đầu chạy qua terminal + tab trình duyệt, dễ bị người dùng lỡ tay tắt terminal làm dừng server. Người dùng muốn đóng gói thành **1 ứng dụng desktop native giống `ObyG`** (cửa sổ Edge WebView2 riêng, `icon.ico`, `console=False`, không thanh URL/tab, không dialog mặc định của trình duyệt, chặn đóng khi đang dịch dở).

## Quyết định

Giữ nguyên 100% backend Node.js (`apps/server`) + frontend React 19 (`apps/web`), và bọc ngoài bằng **vỏ mỏng Python `pywebview` (`apps/desktop-shell/main.py`)** đóng gói thành `dist/NovelStudio/NovelStudio.exe` qua PyInstaller (`packaging/NovelStudio.spec`):

1. **Native Edge WebView2 (`gui="edgechromium"`):** `console=False`, icon riêng `packaging/icon.ico`, lưu WebView2 profile tại `data/webview2-profile/`.
2. **Vòng đời đồng bộ 1 app:** Tự khởi động Node server ẩn (`CREATE_NO_WINDOW`) nếu `/api/health` chưa chạy; khi đóng cửa sổ app tự gọi `POST /api/system/shutdown` để chạy `PRAGMA wal_checkpoint(TRUNCATE)` rồi thoát sạch (fallback `taskkill /T /F`).
3. **Không dùng native browser dialogs:** Toàn bộ UI dùng Modal Editorial `<ConfirmDialog />` (`confirmAction()`); cấm `window.confirm`/`alert`/`prompt` (đã khóa bằng test tự động).
4. **Chặn đóng an toàn khi đang dịch dở:** Sự kiện `closing` kiểm tra `GET /api/system/status` (`hasActiveRuns`). Nếu đang có batch chạy, bắn event `novel-studio:request-close` mở modal xác nhận trước khi gọi `window.pywebview.api.confirm_close()`.
5. **Tương thích ngược dữ liệu:** Đọc/ghi trực tiếp tại `data/novel-studio.db` và `%LOCALAPPDATA%\novel-studio\master.key`.

## Các phương án đã cân nhắc

1. **Viết lại toàn bộ backend sang Python:** Tốn công gấp 3–4 lần và có nguy cơ regression lại toàn bộ 4 AI providers, DPAPI, SQLite FTS5, Importers/Exporters tiếng Việt.
2. **Electron (`apps/desktop`):** Nặng hơn (~150 MB binary) và thêm rủi ro ABI native addon cho `better-sqlite3` / `@primno/dpapi`.
3. **Edge `--app` mode thuần:** Gọn nhưng thiếu `JsBridge` native, không chặn đóng cửa sổ khi batch đang chạy và không có file `NovelStudio.exe` riêng.

## Hệ quả

- **Tích cực:** Trải nghiệm cửa sổ desktop native giống `ObyG`, bảo toàn 100% backend/tests/DB đã kiểm chứng, không cần cài Rust hay Electron.
- **Chi phí / Lưu ý:** Cần Node.js >= 22 có sẵn trên máy chạy `NovelStudio.exe` và build `pnpm build` khi cập nhật code JS/TS.
