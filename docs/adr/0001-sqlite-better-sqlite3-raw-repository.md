# ADR-0001 — Chọn `better-sqlite3` và Raw Typed Repository thay vì `node:sqlite` hoặc ORM

- **Trạng thái:** Accepted
- **Ngày:** 2026-12-31
- **Liên quan:** [Research 02](../research/02-sqlite-and-io-libraries-windows.md), [02-data-model.md](../design/02-data-model.md).

## Bối cảnh

`novel-studio` là ứng dụng web local-first cá nhân trên Windows (Node.js `v26.2.0`). Schema gồm khoảng 11 bảng nghiệp vụ, 2 bảng ảo FTS5 (`paragraphs_fts`, `bible_entries_fts`) cần chuẩn hóa `*_folded` cho tiếng Việt (`đ`/`Đ`), sử dụng `PRAGMA` WAL/FK, `VACUUM INTO` hot backup, và cần tránh phụ thuộc `node-gyp`/C++ Build Tools khi cài trên Windows.

## Quyết định

Sử dụng **`better-sqlite3@13.2.0`** kết hợp **Raw Typed Repository** (SQL thuần + validate bằng Zod schemas từ `@novel-studio/shared`), bọc sau một interface mỏng `DbClient` ở `apps/server/src/db/`.

## Các phương án đã cân nhắc

1. **`node:sqlite` (`DatabaseSync` tích hợp trong Node.js):**
   - Ưu: Zero dependency.
   - Nhược: Theo tài liệu chính thức `nodejs.org`, đang ở trạng thái **`Stability: 1.2 - Release candidate`** (API vẫn có thể thay đổi giữa các minor Node.js); một số bản phân phối Node tùy biến có thể tắt cờ `FTS5`.
2. **`drizzle-orm`:**
   - Ưu: Type-safe query builder tốt trên `better-sqlite3`.
   - Nhược: Schema có FTS5 virtual tables, `PRAGMA`, `VACUUM INTO` và truy vấn lọc Book Bible động nên vẫn phải viết SQL thuần. Ngoài ra `drizzle-orm@0.45.4` (và `1.0.0-rc.6`) chưa hỗ trợ adapter `./node-sqlite` nếu sau này muốn chuyển driver.
3. **`sql.js` (WASM in-memory):**
   - Nhược: Phải nạp toàn bộ DB vào RAM, không có WAL multi-process locking thật và mặc định không bật FTS5.

## Hệ quả

- **Tích cực:** Từ `better-sqlite3@13.0.0`, thư viện chuyển sang N-API và đóng gói sẵn prebuilds cho `win32-x64` / `win32-arm64` (không cần `node-gyp`). Kiểm soát toàn diện WAL, FTS5, transactions và `VACUUM INTO`.
- **Chi phí / Lưu ý:** Cần viết SQL và mapper tay cho ~11 bảng (nhưng phạm vi nhỏ, dễ đọc và dễ review). Phải smoke test load prebuild thực tế trên Node `v26.2.0` (`ABI 147`) ở Phase 0.
- **Khả năng đảo ngược:** Cao — nếu `node:sqlite` đạt Stable sau này, chỉ cần thay thế phần cài đặt bên trong `DbClient` wrapper mà không chạm tới tầng service/pipeline/routes.
