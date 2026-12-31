# novel-studio

Ứng dụng desktop dịch tiểu thuyết **local-first trên Windows** (loopback `127.0.0.1` + SQLite), kết hợp **Book Bible**, **Pipeline dịch 4 bước**, **Bàn biên tập song ngữ 1–1**, và **Import/Export offline**.

## Tính năng chính

- **Import đa định dạng & tách chương tự động:** hỗ trợ `Paste`, `TXT`, `EPUB`, `DOCX`, `PDF` (kiểm tra text layer), tách chương đa ngôn ngữ kèm bước Preview bắt buộc trước khi lưu.
- **Book Bible & Quy tắc xưng hô:** quản lý thuật ngữ, nhân vật, chiêu thức, địa danh và cặp xưng hô. Các mục `locked` tuyệt đối không bị AI ghi đè; hỗ trợ Import/Export JSON & CSV.
- **Pipeline 4 bước & Batch Engine:** `extract → translate → qa → save` với chế độ chạy tuần tự / song song, giới hạn đồng thời theo provider, theo dõi tiến trình realtime qua SSE và retry riêng chương lỗi.
- **Hỗ trợ nhiều AI Provider:**
  - **Antigravity CLI (`agy.exe`)** chạy local qua `stdin` / `stream-json`.
  - **BYOK HTTP APIs:** Gemini, OpenAI-compatible, Anthropic.
  - Định tuyến model riêng cho từng bước (`extract`, `translate`, `qa`).
- **Bàn biên tập song ngữ Editorial (Sáng / Tối):** đối chiếu nguyên tác – bản dịch 1–1, dùng chung font **Noto Serif**, chỉnh sửa trực tiếp không đổi format, tắt gạch chân đỏ chính tả, tự động lưu (`600ms`), lịch sử chỉnh sửa (`edit_history`), QA Flags và **Đồng bộ về Book Bible**.
- **Export offline & Backup:** xuất `TXT`, `EPUB 3`, `DOCX`, `PDF` (font offline SIL OFL tiếng Việt Unicode NFC); sao lưu SQLite an toàn bằng `VACUUM INTO` và tự động checkpoint WAL khi đóng app.
- **Bảo mật BYOK API keys:** mã hóa 2 lớp bằng `AES-256-GCM` + Windows DPAPI (`@primno/dpapi`), không log hay trả raw key ra API/SSE.

## Yêu cầu môi trường

- **Hệ điều hành:** Windows 10 / 11 (có sẵn Microsoft Edge WebView2 Runtime).
- **Runtime phát triển:** Node.js `>= 22` và `pnpm` (khuyến nghị `pnpm 10+`).
- **Build Desktop shell `.exe` (tùy chọn):** Python `3.11+` và `uv`.
- **AI Provider (chọn ít nhất 1):** `agy.exe` (Antigravity CLI) hoặc API key của Gemini / OpenAI-compatible / Anthropic.

## Cách mở & sử dụng app

### Mở app hằng ngày (cửa sổ desktop riêng, không hiện terminal)

1. Double-click `Start-Novel-Studio.bat` ở thư mục gốc, **hoặc** mở trực tiếp `dist\NovelStudio\NovelStudio.exe`.
2. Có thể chuột phải vào `dist\NovelStudio\NovelStudio.exe` → **Send to → Desktop (create shortcut)** hoặc **Pin to taskbar** *(chỉ tạo shortcut, không di chuyển rời file `.exe` khỏi thư mục `dist\NovelStudio\`)*.
3. Ở màn hình chính, bấm **Tiếp tục: Chương N** để quay lại chương đang dịch gần nhất.

### Tắt app an toàn

- Bấm nút **X** đóng cửa sổ như ứng dụng Windows bình thường. App sẽ tự gọi `/api/system/shutdown`, thực hiện `PRAGMA wal_checkpoint(TRUNCATE)` và tắt sạch server ngầm (nếu đang có batch chạy, app sẽ hỏi xác nhận trước khi thoát).
- Nếu app bị treo và phải dùng Task Manager `End Task`, chạy `Stop-Novel-Studio.bat` để tắt sạch server ngầm tại cổng `4310`.

## Phát triển & Build

```bash
# Cài đặt dependencies
pnpm install

# Chạy dev (Vite http://127.0.0.1:5173 proxy /api -> Fastify http://127.0.0.1:4310)
pnpm dev

# Kiểm tra kiểu dữ liệu, test và build
pnpm typecheck
pnpm test
pnpm build
```

### Build lại Desktop shell (`dist\NovelStudio\NovelStudio.exe`)

```bash
cd apps/desktop-shell
uv run pyinstaller --noconfirm --distpath ../../dist --workpath ../../build ../../packaging/NovelStudio.spec
```

*(Nếu chỉ sửa giao diện `apps/web`, chỉ cần chạy `pnpm --filter @novel-studio/web build` rồi nhấn `Ctrl+R` / `F5` trong cửa sổ app — không cần rebuild `.exe`.)*

## Phím tắt bàn biên tập

| Phím tắt | Hành động |
| --- | --- |
| `↓` / `↑` hoặc `J` / `K` | Chuyển đoạn tiếp theo / trước đó (tự cuộn vào tầm nhìn). Khi đang gõ, `↓` / `↑` ở dòng cuối / đầu tự flush lưu và nhảy sang ô dịch kế tiếp / trước đó |
| `Alt+↓` / `Alt+↑` | Nhảy tức thì sang đoạn dưới / trên từ bất kỳ dòng nào (giữ focus nếu đang gõ) |
| `E` | Focus vào ô dịch của đoạn đang chọn |
| `Ctrl+S` | Lưu ngay đoạn đang sửa |
| `Escape` | Hủy chỉnh sửa chưa lưu và thoát focus / đóng modal |
| `Alt+N` | Nhảy tới đoạn có QA Flag chưa xử lý kế tiếp |
| `Ctrl+Shift+B` | Mở modal **Đồng bộ về Book Bible** |
| `Ctrl+Enter` | Duyệt chương hiện tại (`approved`) |

## Cấu trúc thư mục

```text
novel-studio/
├── packages/shared/       # Types, Zod schemas, error codes, text utils, genre presets
├── apps/server/           # Fastify API + SSE, SQLite WAL/FTS5, providers, IO, pipeline, offline fonts
├── apps/web/              # React 19 + Vite 6 + Tailwind v4 UI Editorial
├── apps/desktop-shell/    # Thin Python pywebview shell (Edge WebView2)
├── packaging/             # PyInstaller spec & app icon
├── docs/                  # Tài liệu thiết kế, ADRs, Research
│   ├── design/README.md   # Chỉ mục 8 tài liệu thiết kế (01 -> 08)
│   ├── adr/               # Architecture Decision Records
│   └── research/          # Kết quả kiểm chứng agy.exe, SQLite & IO trên Windows
├── GLOSSARY.md            # Thuật ngữ domain thống nhất
├── AGENTS.md              # Hướng dẫn handoff cho các phiên làm việc tiếp theo
├── Start-Novel-Studio.bat # Launcher mở NovelStudio.exe
└── Stop-Novel-Studio.bat  # Tắt sạch server ngầm tại cổng 4310 (cứu hộ)
```

## Dữ liệu cục bộ & sao lưu

- Toàn bộ dữ liệu truyện, chương, Book Bible và cấu hình nằm tại `data/novel-studio.db` (đã nằm trong `.gitignore`, **không** được commit lên Git).
- Bản sao lưu tự động/thủ công được lưu tại `data/backups/`.
- Khi chuyển sang máy Windows khác, copy `data/novel-studio.db` (hoặc bản backup mới nhất) và nhập lại BYOK API keys (DPAPI gắn với user/máy Windows cũ).

## Tài liệu liên quan

- [docs/design/README.md](./docs/design/README.md) — chỉ mục toàn bộ thiết kế hệ thống.
- [docs/research/01-agy-cli-protocol-windows.md](./docs/research/01-agy-cli-protocol-windows.md) — giao thức `agy.exe 1.6.4` đã kiểm chứng.
- [GLOSSARY.md](./GLOSSARY.md) — từ điển thuật ngữ domain.
