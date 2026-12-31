# ADR-0002 — Mã hóa BYOK API Keys bằng AES-256-GCM tách khỏi SQLite + Master Key bọc Windows DPAPI

- **Trạng thái:** Accepted
- **Ngày:** 2026-12-31
- **Liên quan:** [Research 02](../research/02-sqlite-and-io-libraries-windows.md), [03-providers-security.md](../design/03-providers-security.md).

## Bối cảnh

`novel-studio` là ứng dụng local-first trên Windows cho phép người dùng tự cắm API key (Gemini, OpenAI-compatible, Anthropic). Người dùng cần sao lưu/chia sẻ file SQLite `data/novel-studio.db` dễ dàng mà không vô tình làm lộ API key, đồng thời không phải nhớ master password mỗi lần mở ứng dụng.

## Quyết định

Áp dụng kiến trúc bảo vệ 2 lớp tách hoàn toàn khỏi SQLite:

1. Sinh một **master key ngẫu nhiên 32-byte**, bọc bằng Windows DPAPI (`CurrentUser` scope) và lưu tại `%LOCALAPPDATA%\novel-studio\master.key`.
2. Mã hóa từng API key bằng **`AES-256-GCM`** (IV 12-byte ngẫu nhiên + authTag 16-byte) lưu tại `data/secrets.enc.json` (ghi atomic).
3. Bảng `provider_configs` trong SQLite chỉ lưu `secret_ref` và `api_key_masked`.
4. Ưu tiên addon N-API `@primno/dpapi@2.0.1`; nếu lỗi load trên Node `v26.2.0` (`ABI 147`), fallback sang PowerShell `System.Security.Cryptography.ProtectedData` truyền dữ liệu qua `stdin` (không qua CLI args).

## Các phương án đã cân nhắc

1. **Lưu API key plain trong SQLite:** Loại bỏ vì vi phạm nguyên tắc an toàn khi backup/copy `.db`.
2. **Gọi PowerShell DPAPI trực tiếp cho mỗi lần đọc/ghi key:** Quá chậm (tốn hàng trăm ms spawn shell mỗi lượt); chỉ phù hợp làm fallback 1 lần lúc server khởi động.
3. **Keyfile thuần + khóa quyền Windows ACL (`icacls`):** Yếu hơn DPAPI vì plaintext key vẫn có thể bị đọc nếu backup/copy `%LOCALAPPDATA%` hoặc dưới quyền admin/malware.

## Hệ quả

- **Tích cực:** Copy/backup `.db` sạch 100% secrets; AEAD `authTag` phát hiện file hỏng/bị sửa; giải mã DPAPI chỉ chạy đúng 1 lần khi server boot nên mọi lượt gọi AI in-process nhanh ở mức microsecond; UX không cần master password.
- **Chi phí / Lưu ý:** Khi chuyển sang máy Windows khác hoặc cài lại Windows, DPAPI không giải mã được `master.key` cũ — ứng dụng xử lý graceful degradation bằng trạng thái `secret_status: 'needs_reentry'` để người dùng nhập lại key thay vì crash.
- **Kiểm chứng bắt buộc:** Phải smoke test load thật `@primno/dpapi@2.0.1` trên Node `v26.2.0` ở Phase 1.
