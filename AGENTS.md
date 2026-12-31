# AGENTS.md — Handoff cho các phiên làm việc tiếp theo

## Trạng thái hiện tại
- **Hoàn thành triển khai Phase 0 → Phase 6 (MVP hoàn chỉnh, đã qua typecheck/test/build và live smoke test).**
- Bộ tài liệu thiết kế nằm tại [docs/design/README.md](./docs/design/README.md).
- Mã nguồn monorepo `pnpm`: `packages/shared`, `apps/server`, `apps/web`, fonts offline SIL OFL tại `apps/server/assets/fonts/`, launcher Windows tại [Start-Novel-Studio.bat](./Start-Novel-Studio.bat).

## Thứ tự đọc bắt buộc khi quay lại dự án
1. [docs/design/README.md](./docs/design/README.md) — chỉ mục toàn bộ 8 tài liệu thiết kế (`01` → `08`), ADRs và Research.
2. [docs/research/01-agy-cli-protocol-windows.md](./docs/research/01-agy-cli-protocol-windows.md) — giao thức `agy.exe 1.6.4` đã kiểm chứng (bỏ `-p` khi truyền prompt qua `stdin`).
3. [GLOSSARY.md](./GLOSSARY.md) — thuật ngữ domain thống nhất dùng trong code, DB, UI và prompt.

## Ràng buộc cốt lõi không được tự ý bỏ qua
- **Local-first cá nhân:** chạy trên `localhost` + SQLite, không thêm đăng nhập/billing nếu người dùng không yêu cầu.
- **Không làm Story Studio:** chỉ làm phần Dịch truyện (Book Bible + Pipeline 4 bước + Bàn biên tập song ngữ + Import/Export).
- **Bảo mật BYOK API keys:** không log/expose raw key ra stdout, stderr, SSE hoặc API response (chỉ trả masked key).
- **Bảo vệ Book Bible:** mục `locked` AI tuyệt đối không ghi đè; mục `pending` không được chặn batch.
- **Antigravity CLI (`agy.exe`):** truyền prompt qua `stdin`, parse `stream-json` theo dòng UTF-8, kill cả process tree (`taskkill /PID <pid> /T /F`) khi cancel job trên Windows.
- **Kiểm chứng thật:** khi triển khai Phase 1+, luôn chạy test thật và verify `agy.exe`, không giả lập kết quả pass.

## Chạy ứng dụng
- Desktop Native App (giống `ObyG`): double-click `dist\NovelStudio\NovelStudio.exe` hoặc [Start-Novel-Studio.bat](./Start-Novel-Studio.bat) (cửa sổ Edge WebView2 native, tự khởi động/tắt sạch Node server & checkpoint WAL).
- Rebuild Desktop shell: `cd apps/desktop-shell && uv run pyinstaller --noconfirm --distpath ../../dist --workpath ../../build ../../packaging/NovelStudio.spec`.
- Development: `pnpm dev` (Vite `http://127.0.0.1:5173` proxy `/api` → Fastify `http://127.0.0.1:4310`).
- Kiểm tra: `pnpm typecheck`, `pnpm test`, `pnpm build`.
- Bất biến UI: không dùng `window.confirm` / `alert` / `prompt` (dùng `confirmAction()` + `<ConfirmDialog />`).
