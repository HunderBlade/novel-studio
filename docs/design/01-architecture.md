# 01 — Kiến trúc tổng thể & Ranh giới Monorepo

> **Trạng thái:** Đã triển khai & kiểm chứng.  
> **Liên quan:** [02-data-model.md](./02-data-model.md), [ADR-0001](../adr/0001-sqlite-better-sqlite3-raw-repository.md), [GLOSSARY.md](../../GLOSSARY.md).

---

## 1. Nguyên tắc kiến trúc cốt lõi

1. **Local-first cá nhân (Windows):** Chỉ chạy trên loopback `127.0.0.1` (tuyệt đối không bind `0.0.0.0` mặc định). Không có đăng nhập, phân quyền, billing hay cloud sync.
2. **Single-file SQLite + tách rời bí mật:** Toàn bộ dữ liệu nghiệp vụ nằm trong `data/novel-studio.db` (WAL mode). Khóa API BYOK **không** lưu trong SQLite mà tách sang `data/secrets.enc.json` (bọc master key bằng Windows DPAPI) để sao lưu/chuyển `.db` an toàn.
3. **Zero ORM magic & interface mỏng:** Truy cập SQLite đi qua `DbClient` wrapper + Raw Typed Repositories validated bằng Zod schema từ `@novel-studio/shared`.
4. **An toàn dữ liệu trên Windows:** Ghi nguyên tử (`.tmp` → flush → close handle → rename) cho mọi file xuất khẩu, backup và secrets; dùng `path.join` / `path.resolve` cho đường dẫn Unicode và khoảng trắng; UTF-8 xuyên suốt.
5. **Untrusted input isolation:** Dữ liệu truyện nguyên tác và output AI luôn được coi là dữ liệu không tin cậy; frontend chỉ render qua React JSX escape mặc định (cấm `dangerouslySetInnerHTML`).

---

## 2. Sơ đồ kiến trúc tổng thể

```mermaid
flowchart TB
    UI["Browser UI (apps/web)\nReact + Vite + Tailwind CSS\nEditorial Light / Dark"]

    subgraph Server["Fastify Server (apps/server) — 127.0.0.1"]
        REST["REST API Routes\n(/api/* + Zod Validation)"]
        SSE["SSE Event Stream\n(/api/runs/:runId/events)"]
        Pipe["Pipeline & Batch Engine\n(extract / translate / qa)"]
        Prov["AI Provider Layer\n(Per-Step Routing)"]
        IO["IO Engine\n(Splitter / Importers / Exporters)"]
        Backup["Backup & Migration Service\n(VACUUM INTO + Rotation)"]
        Sec["Secret Store\n(AES-256-GCM + DPAPI)"]
        DBLayer["DbClient & Raw Typed Repos\n(better-sqlite3 + FTS5)"]
    end

    subgraph Local["Local Storage (data/ — gitignored)"]
        SQLite[("novel-studio.db\n(+ -wal / -shm)")]
        Secrets["secrets.enc.json"]
        Backups["backups/\n(tối đa 10 bản)"]
        Exports["exports/ & tmp/"]
    end

    subgraph External["AI Sources"]
        Agy["agy.exe (Child Process)\nstdin -> stream-json"]
        APIs["BYOK HTTPS APIs\nGemini / OpenAI-compat / Anthropic"]
    end

    UI -->|"HTTP JSON"| REST
    UI <-->|"Server-Sent Events"| SSE
    REST --> DBLayer
    REST --> IO
    REST --> Backup
    REST --> Pipe
    REST --> Sec
    Pipe --> SSE
    Pipe --> DBLayer
    Pipe --> Prov
    Prov --> Sec
    Prov --> Agy
    Prov --> APIs
    DBLayer --> SQLite
    Backup --> Backups
    Backup --> SQLite
    IO --> Exports
    Sec --> Secrets
```

---

## 3. Ranh giới Monorepo (`pnpm` workspace)

```text
novel-studio/
├── packages/
│   └── shared/                 # @novel-studio/shared
│       └── src/
│           ├── schemas/        # Zod schemas cho domain entities & API DTOs
│           ├── types/          # Domain enums, discriminated unions, SSE contracts
│           ├── errors/         # Error codes ổn định (AX) + message template (UX)
│           └── utils/          # Pure helpers: foldVietnameseText, maskApiKey, marker regex
├── apps/
│   ├── server/                 # @novel-studio/server
│   │   └── src/
│   │       ├── db/             # DbClient wrapper, migrations/*.sql, repositories/
│   │       ├── security/       # DPAPI master key + AES-256-GCM secret store
│   │       ├── providers/      # AIProvider interface + 4 adapters + step router
│   │       ├── pipeline/       # extract, translate, qa, batchQueue, alignmentValidator
│   │       ├── io/             # chapterSplitter, importers/, exporters/, font assets
│   │       ├── backup/         # VACUUM INTO backup/restore + rotation
│   │       ├── routes/         # Fastify REST routes + SSE broadcaster
│   │       └── app.ts          # Server factory (API + static SPA serving ở prod)
│   └── web/                    # @novel-studio/web
│       └── src/
│           ├── pages/          # Projects, ChapterList, ImportPreview, Editor, BookBible, Pipeline, Settings
│           ├── components/     # BilingualEditor, BiblePanel, QAFlagBadge, BatchMonitor...
│           ├── lib/            # Typed API client, SSE hook, keyboard shortcuts
│           └── styles/         # Editorial Light/Dark design tokens
├── data/                       # Runtime data (gitignored)
└── docs/                       # design/, adr/, research/
```

### Quy tắc phụ thuộc cứng (Dependency Rules)

| Package | Được phép import | **Không** được phép import |
|---|---|---|
| `packages/shared` | `zod` (và pure JS utils không gắn runtime) | `node:fs`, `better-sqlite3`, `fastify`, `react`, DOM APIs |
| `apps/server` | `@novel-studio/shared`, Node built-ins, server deps | `apps/web`, `react` |
| `apps/web` | `@novel-studio/shared`, browser/UI deps | `apps/server`, `better-sqlite3`, `node:*` |

---

## 4. Hai chế độ vận hành (Dev vs Single-Port Production)

| Chế độ | Cách chạy | Port & Routing | Static UI |
|---|---|---|---|
| **Development** | `pnpm dev` chạy song song Vite + Fastify | Vite `http://127.0.0.1:5173` proxy `/api/*` → Fastify `http://127.0.0.1:4310` | Vite HMR |
| **Production (Local)** | Build `apps/web/dist` + chạy `apps/server/dist` (kèm 1-click launcher Windows) | **Single-port:** `http://127.0.0.1:<PORT>` (mặc định `4310`) | Fastify serve `apps/web/dist` + SPA fallback (`index.html`) cho mọi route không bắt đầu bằng `/api/` |

**Chính sách SSE trong Dev:** Proxy `/api` của Vite phải giữ kết nối streaming (`changeOrigin`, tắt buffering) để SSE đẩy `paragraph_delta` realtime không bị gom cục.

---

## 5. Cấu trúc thư mục `data/` (gitignored)

```text
data/
├── novel-studio.db             # SQLite DB chính
├── novel-studio.db-wal         # WAL file (runtime)
├── novel-studio.db-shm         # Shared memory index (runtime)
├── secrets.enc.json            # BYOK API keys đã mã hóa AES-256-GCM (tách khỏi .db)
├── backups/
│   └── novel-studio-YYYYMMDD-HHmmss.db   # Xoay vòng tối đa 10 bản
├── exports/                    # File TXT/EPUB/DOCX/PDF đã xuất (tự dọn hoặc giữ tạm)
└── tmp/                        # Upload tạm & file --json-schema tạm cho agy.exe
```

**Dọn rác `data/tmp/`:**
- File `--json-schema` tạm của `agy.exe` luôn đặt trong `data/tmp/` và xóa trong khối `finally` sau khi tiến trình `close`.
- Khi server khởi động (`startup sweep`), xóa mọi file mồ côi trong `data/tmp/` cũ hơn 1 giờ (hoặc sau crash).
- `.gitignore` ngay từ Phase 0 phải chặn: `data/`, `*.db`, `*.db-wal`, `*.db-shm`, `.env*`, `tmp/`.
