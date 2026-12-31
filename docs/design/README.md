# Bộ Tài Liệu System Design — `novel-studio`

> **Trạng thái:** Đã hoàn tất triển khai MVP (Phase 0 → Phase 6) và đóng gói native desktop app (`dist\NovelStudio\NovelStudio.exe`).

---

## 1. Chỉ mục tài liệu thiết kế (Single Source of Truth)

| # | Tài liệu | Nội dung cốt lõi |
|---|---|---|
| 01 | [01-architecture.md](./01-architecture.md) | Kiến trúc loopback local-first, Mermaid diagram, ranh giới `pnpm` monorepo, chế độ Dev vs Single-port Production, cấu trúc `data/`. |
| 02 | [02-data-model.md](./02-data-model.md) | SQLite PRAGMAs, ER diagram, DDL đầy đủ (`0001_init.sql`), FTS5 tiếng Việt (`0002_fts.sql` + `*_folded`), 6 domain invariants, Migration & Backup `VACUUM INTO`. |
| 03 | [03-providers-security.md](./03-providers-security.md) | Interface `AIProvider`, 4 adapters (`agy_cli` bỏ `-p`, 3 HTTP adapters native `fetch` + shared SSE), 10 mã lỗi AX/UX, semaphore theo provider, secret store 2 lớp `AES-256-GCM` + DPAPI. |
| 04 | [04-pipeline-prompts.md](./04-pipeline-prompts.md) | State machine `Chapter`/`ChapterJob`, Pipeline 4 bước, Context Budget 2 tầng, chunking chương dài, 5 presets, 10 biến prompt, Alignment Validator & Batch 2 chế độ. |
| 05 | [05-api-sse.md](./05-api-sse.md) | 7 nhóm REST endpoints + error envelope, 9 SSE events (`run_snapshot` catch-up + heartbeat `15s`), crash recovery khi boot, kiến trúc FE state (`TanStack Query` + `Zustand` + debounce `600ms`). |
| 06 | [06-import-export.md](./06-import-export.md) | Import `Paste`/`TXT`/`EPUB`/`DOCX`/`PDF` (text-layer check), Auto Chapter Splitter đa ngôn ngữ + Preview bắt buộc, Export atomic (EPUB 3 custom, PDFKit + font OFL NFC), Book Bible JSON/CSV. |
| 07 | [07-ui-ux-editorial.md](./07-ui-ux-editorial.md) | Design System Editorial Sáng/Tối, typography tiếng Việt, 8 Screen Specs, bảng phím tắt, empty/loading/error states. |
| 08 | [08-testing-ops-packaging.md](./08-testing-ops-packaging.md) | Test Pyramid, Pino logging redaction & rotation, `/api/diagnostics`, single-port server & 1-click Windows launcher. |

## 2. Tài liệu hỗ trợ (ADRs & Research)

- **ADRs:**
  - [ADR-0001 — `better-sqlite3` & Raw Typed Repository](../adr/0001-sqlite-better-sqlite3-raw-repository.md)
  - [ADR-0002 — Mã hóa BYOK API Keys bằng AES-256-GCM + Windows DPAPI](../adr/0002-byok-secrets-aes-gcm-dpapi.md)
  - [ADR-0003 — Native Desktop App Shell bằng `pywebview` (Edge WebView2)](../adr/0003-desktop-standalone-app-shell.md)
- **Research (đã kiểm chứng thực tế trên máy đích & nguồn chính thức):**
  - [01-agy-cli-protocol-windows.md](../research/01-agy-cli-protocol-windows.md)
  - [02-sqlite-and-io-libraries-windows.md](../research/02-sqlite-and-io-libraries-windows.md)
- **Thuật ngữ domain:**
  - [GLOSSARY.md](../../GLOSSARY.md)

---

## 3. Ánh xạ nhanh theo Phase triển khai

| Phase | Đọc kỹ tài liệu |
|---|---|
| **Phase 0 — Scaffold Monorepo, Shared Types & SQLite** | `01-architecture.md`, `02-data-model.md`, `ADR-0001` |
| **Phase 1 — AI Provider Layer & BYOK Secret Store** | `03-providers-security.md`, `ADR-0002`, `Research 01` |
| **Phase 2 — Project, Chapter, Import & Splitter** | `02-data-model.md`, `05-api-sse.md`, `06-import-export.md` |
| **Phase 3 — Book Bible, Presets & Prompt Editor** | `02-data-model.md`, `04-pipeline-prompts.md`, `06-import-export.md` |
| **Phase 4 — Pipeline 4 bước, Batch Engine & SSE** | `04-pipeline-prompts.md`, `05-api-sse.md` |
| **Phase 5 — Bàn biên tập song ngữ & UI Editorial** | `07-ui-ux-editorial.md`, `05-api-sse.md` |
| **Phase 6 — Export, Diagnostics, Tests & Launcher** | `06-import-export.md`, `08-testing-ops-packaging.md` |
