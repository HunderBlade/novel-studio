# 02 — Thiết kế Data Model, SQLite DDL, FTS5 & Domain Invariants

> **Trạng thái:** Đã triển khai & kiểm chứng.  
> **Liên quan:** [01-architecture.md](./01-architecture.md), [ADR-0001](../adr/0001-sqlite-better-sqlite3-raw-repository.md), [Research 02](../research/02-sqlite-and-io-libraries-windows.md).

---

## 1. Runtime PRAGMAs & Quy ước chung

Mỗi lần mở kết nối SQLite qua `DbClient`, bắt buộc thực thi ngay:

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
```

| Quy ước | Chuẩn áp dụng |
|---|---|
| Primary key (`id`) | `TEXT` ULID (26 ký tự Crockford Base32, sortable theo thời gian, URL-safe). |
| Timestamps | `TEXT` ISO-8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`). |
| Boolean | `INTEGER NOT NULL DEFAULT 0 CHECK (col IN (0, 1))`. |
| JSON columns | `TEXT NOT NULL` (đã validate bằng Zod ở tầng Repository trước khi ghi và khi đọc). |
| Xóa dữ liệu | **Hard-delete** với `ON DELETE CASCADE` (không dùng soft-delete `deleted_at`). UI luôn hiển thị xác nhận trước khi xóa `Project` / `Chapter`. |
| Chuẩn hóa tìm kiếm tiếng Việt | Hàm `foldVietnameseText(input)` trong `@novel-studio/shared`: `input.trim().replace(/\s+/g, ' ').replace(/[đĐ]/g, 'd').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()`. |

---

## 2. Sơ đồ quan hệ dữ liệu (ER Diagram)

```mermaid
erDiagram
    PROJECTS ||--o{ CHAPTERS : contains
    PROJECTS ||--o{ BIBLE_ENTRIES : owns
    PROJECTS ||--o{ PRONOUN_RULES : owns
    PROJECTS ||--o{ PIPELINE_RUNS : executes
    CHAPTERS ||--o{ PARAGRAPHS : segments
    CHAPTERS ||--o{ QA_FLAGS : has
    CHAPTERS ||--o{ CHAPTER_JOBS : tracked_by
    PARAGRAPHS ||--o{ QA_FLAGS : flagged_on
    PARAGRAPHS ||--o{ EDIT_HISTORY : logs
    PIPELINE_RUNS ||--o{ CHAPTER_JOBS : contains

    PROJECTS {
        text id PK
        text title
        text source_lang
        text target_lang
        text genre_preset
        text style_profile_override_json
        text prompt_overrides_json
        text step_routing_override_json
    }
    CHAPTERS {
        text id PK
        text project_id FK
        int chapter_index
        text title_source
        text title_translated
        text status
        text summary
    }
    PARAGRAPHS {
        text id PK
        text chapter_id FK
        int seq
        text marker
        text source_text
        text translated_text
        int is_edited_by_user
    }
    BIBLE_ENTRIES {
        text id PK
        text project_id FK
        text category
        text source_term
        text source_term_folded
        text target_term
        text status
        text origin
    }
    PRONOUN_RULES {
        text id PK
        text project_id FK
        text speaker_folded
        text listener_folded
        text context_key
        text speaker_self
        text listener_address
        text status
    }
    PIPELINE_RUNS {
        text id PK
        text project_id FK
        text mode
        text status
        int total_chapters
        int completed_chapters
        int failed_chapters
    }
    CHAPTER_JOBS {
        text id PK
        text run_id FK
        text chapter_id FK
        text current_step
        text status
        int attempt_count
        text error_code
    }
    QA_FLAGS {
        text id PK
        text chapter_id FK
        text paragraph_id FK
        text flag_type
        text severity
        int resolved
    }
    EDIT_HISTORY {
        text id PK
        text paragraph_id FK
        text previous_text
        text new_text
    }
    PROVIDER_CONFIGS {
        text id PK
        text kind
        text label
        text secret_ref
        text api_key_masked
        text default_model
    }
```

---

## 3. SQLite DDL chính (`0001_init.sql`)

```sql
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  source_lang TEXT NOT NULL,
  target_lang TEXT NOT NULL DEFAULT 'vi',
  genre_preset TEXT NOT NULL CHECK (genre_preset IN (
    'tien_hiep', 'huyen_huyen', 'do_thi', 'light_novel', 'phuong_tay'
  )),
  style_profile_override_json TEXT NOT NULL DEFAULT '{}',
  prompt_overrides_json TEXT NOT NULL DEFAULT '{}',
  step_routing_override_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE chapters (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  chapter_index INTEGER NOT NULL CHECK (chapter_index >= 1),
  title_source TEXT NOT NULL,
  title_translated TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'raw' CHECK (status IN (
    'raw', 'extracting', 'translating', 'qa', 'review', 'approved', 'failed'
  )),
  summary TEXT NOT NULL DEFAULT '',
  word_count_source INTEGER NOT NULL DEFAULT 0 CHECK (word_count_source >= 0),
  word_count_translated INTEGER NOT NULL DEFAULT 0 CHECK (word_count_translated >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, chapter_index)
);

CREATE TABLE paragraphs (
  id TEXT PRIMARY KEY,
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL CHECK (seq >= 1),
  marker TEXT NOT NULL,
  source_text TEXT NOT NULL,
  translated_text TEXT NOT NULL DEFAULT '',
  source_folded TEXT NOT NULL,
  translated_folded TEXT NOT NULL DEFAULT '',
  is_edited_by_user INTEGER NOT NULL DEFAULT 0 CHECK (is_edited_by_user IN (0, 1)),
  updated_at TEXT NOT NULL,
  UNIQUE (chapter_id, seq),
  UNIQUE (chapter_id, marker)
);

CREATE TABLE bible_entries (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN (
    'character', 'location', 'sect', 'realm', 'skill', 'item', 'term', 'other'
  )),
  source_term TEXT NOT NULL,
  source_term_folded TEXT NOT NULL,
  target_term TEXT NOT NULL,
  target_term_folded TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'approved', 'locked'
  )),
  origin TEXT NOT NULL CHECK (origin IN ('ai', 'user', 'import')),
  first_chapter_index INTEGER,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, source_term_folded)
);

CREATE TABLE pronoun_rules (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  speaker TEXT NOT NULL,
  speaker_folded TEXT NOT NULL,
  listener TEXT NOT NULL,
  listener_folded TEXT NOT NULL,
  context_key TEXT NOT NULL DEFAULT 'default',
  speaker_self TEXT NOT NULL,
  listener_address TEXT NOT NULL,
  context_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'approved', 'locked'
  )),
  origin TEXT NOT NULL CHECK (origin IN ('ai', 'user', 'import')),
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, speaker_folded, listener_folded, context_key)
);

CREATE TABLE provider_configs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN (
    'agy_cli', 'gemini', 'openai_compat', 'anthropic'
  )),
  label TEXT NOT NULL,
  base_url TEXT NOT NULL DEFAULT '',
  secret_ref TEXT,
  api_key_masked TEXT,
  binary_path TEXT,
  default_model TEXT NOT NULL DEFAULT '',
  concurrency_limit INTEGER NOT NULL DEFAULT 3 CHECK (concurrency_limit BETWEEN 1 AND 10),
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  updated_at TEXT NOT NULL
);

CREATE TABLE pipeline_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('sequential', 'parallel')),
  options_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'running', 'completed', 'partial_failed', 'cancelled'
  )),
  total_chapters INTEGER NOT NULL CHECK (total_chapters >= 0),
  completed_chapters INTEGER NOT NULL DEFAULT 0 CHECK (completed_chapters >= 0),
  failed_chapters INTEGER NOT NULL DEFAULT 0 CHECK (failed_chapters >= 0),
  started_at TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE chapter_jobs (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES pipeline_runs(id) ON DELETE CASCADE,
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  current_step TEXT CHECK (current_step IN ('extract', 'translate', 'qa')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'running', 'completed', 'failed', 'cancelled'
  )),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  error_code TEXT,
  error_message TEXT,
  token_usage_json TEXT NOT NULL DEFAULT '{}',
  started_at TEXT,
  finished_at TEXT,
  UNIQUE (run_id, chapter_id)
);

CREATE TABLE qa_flags (
  id TEXT PRIMARY KEY,
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  paragraph_id TEXT NOT NULL REFERENCES paragraphs(id) ON DELETE CASCADE,
  flag_type TEXT NOT NULL CHECK (flag_type IN (
    'term_mismatch', 'pronoun_drift', 'omission', 'awkward_style', 'untranslated'
  )),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'error')),
  message TEXT NOT NULL,
  suggested_fix TEXT NOT NULL DEFAULT '',
  resolved INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE edit_history (
  id TEXT PRIMARY KEY,
  paragraph_id TEXT NOT NULL REFERENCES paragraphs(id) ON DELETE CASCADE,
  previous_text TEXT NOT NULL,
  new_text TEXT NOT NULL,
  edited_at TEXT NOT NULL
);

-- Indexes cho các truy vấn nóng
CREATE INDEX idx_chapters_project_status ON chapters (project_id, status, chapter_index);
CREATE INDEX idx_paragraphs_chapter_seq ON paragraphs (chapter_id, seq);
CREATE INDEX idx_bible_entries_project_filter ON bible_entries (project_id, status, category);
CREATE INDEX idx_pronoun_rules_project_status ON pronoun_rules (project_id, status);
CREATE INDEX idx_pipeline_runs_project_created ON pipeline_runs (project_id, created_at DESC);
CREATE INDEX idx_chapter_jobs_run_status ON chapter_jobs (run_id, status);
CREATE INDEX idx_chapter_jobs_chapter ON chapter_jobs (chapter_id);
CREATE INDEX idx_qa_flags_chapter_resolved ON qa_flags (chapter_id, resolved);
CREATE INDEX idx_qa_flags_paragraph ON qa_flags (paragraph_id);
CREATE INDEX idx_edit_history_paragraph_time ON edit_history (paragraph_id, edited_at DESC);
```

### Quy ước `app_settings` keys

- `global_step_routing`: cấu hình mặc định `{ extract, translate, qa }` trỏ tới `{ providerConfigId, model, effort?, temperature? }`.
- `ui_preferences`: theme (`light` | `dark` | `system`), font đọc truyện, cỡ chữ bàn biên tập.
- `backup_policy`: số bản giữ lại (mặc định `10`), auto-backup trước migration.
- `default_concurrency`: mặc định theo loại provider (`agy_cli`: `1–3`, BYOK API: `5–10`).

> **Bảo mật:** `provider_configs` **tuyệt đối không** có cột `api_key` thô. Cột `secret_ref` chỉ là mã định danh trỏ sang `data/secrets.enc.json`, còn `api_key_masked` chỉ lưu chuỗi ẩn để hiển thị (ví dụ `sk-...a1b2`).

---

## 4. Tìm kiếm toàn văn FTS5 (`0002_fts.sql`)

Theo kết quả kiểm chứng trong [Research 02](../research/02-sqlite-and-io-libraries-windows.md), SQLite FTS5 `unicode61 remove_diacritics 2` **không** gấp chữ `đ`/`Đ` (`U+0111`/`U+0110`) thành `d`. Vì vậy toàn bộ dữ liệu đưa vào FTS5 phải đi qua `foldVietnameseText()`.

```sql
CREATE VIRTUAL TABLE paragraphs_fts USING fts5(
  paragraph_id UNINDEXED,
  project_id UNINDEXED,
  chapter_id UNINDEXED,
  source_folded,
  translated_folded,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE bible_entries_fts USING fts5(
  entry_id UNINDEXED,
  project_id UNINDEXED,
  source_term_folded,
  target_term_folded,
  aliases_folded,
  notes_folded,
  tokenize = 'unicode61 remove_diacritics 2'
);
```

- **Quy tắc đồng bộ:** Tầng Repository cập nhật `paragraphs_fts` / `bible_entries_fts` **bên trong cùng một SQLite transaction** với mỗi lệnh `INSERT` / `UPDATE` / `DELETE` trên bảng gốc (kể cả khi `ON DELETE CASCADE` xóa `Project` hoặc `Chapter`, Repository phải chủ động xóa bản ghi FTS theo `project_id` hoặc `chapter_id` vì SQLite FK cascade không tự kích hoạt trigger trên bảng ảo FTS5).
- **Truy vấn:** Luôn gấp từ khóa tìm kiếm bằng `foldVietnameseText(query)` trước khi `MATCH` để đảm bảo tìm `"duong lam"` khớp `"Đường Lâm"`, `"tieu viem"` khớp `"Tiêu Viêm"`.

---

## 5. Bất biến Domain (Domain Invariants)

1. **Luật khóa Book Bible bất khả xâm phạm:**
   - `locked`: AI `extract`, AI `qa`, và import `overwrite_unlocked` **tuyệt đối không** sửa hoặc ghi đè.
   - `pending`: mục mới do AI đề xuất — **không được chặn batch**.
   - `approved` và `locked`: tập dữ liệu chuẩn được đưa vào prompt dịch và QA.
2. **`PronounRule` có hướng (Directed):** Quan hệ `A → B` độc lập với `B → A`. Khóa duy nhất theo `(project_id, speaker_folded, listener_folded, context_key)`. `context_key` mặc định `'default'` (đã chuẩn hóa lowercase/slug) cho phép tách quy tắc khi hoàn cảnh thay đổi (ví dụ `default` vs `public` vs `angry`). UI có thao tác tạo nhanh cặp đối ứng `B → A`.
3. **`BibleEntry` duy nhất theo `source_term_folded`:** Mỗi `Project` chỉ có 1 bản ghi cho mỗi thuật ngữ gốc chuẩn hóa; bí danh/viết tắt đưa vào `aliases_json`. Khi `extract` gặp `source_term_folded` đã `approved`, chỉ được nối thêm alias/note chưa có, không sửa `target_term`.
4. **Vòng đời `Paragraph` & bất biến `marker` (`P001`..):**
   - Chương ở trạng thái `raw` (chưa dịch): cho phép sửa/tách/gộp nguyên tác tự do và rebuild danh sách `paragraphs`.
   - Chương đã có bản dịch (`review`, `approved`, hoặc `failed` đã sinh bản dịch): **cấm** tách/gộp làm lệch `marker`; chỉ cho phép (a) sửa text từng đoạn tại chỗ giữ nguyên `marker`, hoặc (b) chạy thao tác tường minh **"Thay thế nguyên tác chương"** (yêu cầu xác nhận xóa bản dịch, `edit_history` và `qa_flags` của chương đó).
5. **Bảo vệ bản biên tập tay (`is_edited_by_user = 1`):** Mọi thao tác sửa thủ công của người dùng trên Bàn biên tập đều ghi 1 dòng `edit_history` và đặt `is_edited_by_user = 1`. Lệnh dịch lại (`re-translate`) phải cảnh báo rõ khi chương có đoạn `is_edited_by_user = 1`.
6. **Kế thừa sparse override 4 tầng cho `StyleProfile`, `PromptTemplate`, và `step_routing`:**
   - Thứ tự ưu tiên: `PipelineRun Override > Project Override > Genre Preset (5 thể loại) > System Default`.
   - DB chỉ lưu phần người dùng thực sự ghi đè (`{}` nếu chưa sửa). Truyện chưa ghi đè tự động hưởng bản cải tiến prompt hệ thống.

---

## 6. Chiến lược Migration, Backup & Restore

### 6.1. Migration Runner (khi server khởi động)

1. Mở `DbClient` và chạy PRAGMAs bắt buộc.
2. Đảm bảo bảng `schema_migrations` tồn tại.
3. Đọc danh sách file `migrations/NNNN_*.sql` theo thứ tự số tăng dần; xác định các migration chưa áp dụng.
4. Nếu có migration mới **và** DB đã có dữ liệu trước đó: tự động chạy 1 bản backup `VACUUM INTO` gắn nhãn trước khi nâng cấp.
5. Áp dụng từng migration bên trong một SQLite transaction và ghi nhận vào `schema_migrations`.

### 6.2. WAL Checkpoint tự động
- Sau mỗi chương dịch hoàn tất trong pipeline: gọi `PRAGMA wal_checkpoint(PASSIVE)` để đẩy dữ liệu mới vào `novel-studio.db`, tránh file `-wal` phình lớn.
- Khi server tắt sạch (`onClose` / `POST /api/system/shutdown`): gọi `PRAGMA wal_checkpoint(TRUNCATE)` trước khi đóng handle SQLite để toàn bộ dữ liệu nằm gọn trong `novel-studio.db`.

### 6.3. Backup trực tuyến (`VACUUM INTO` + Atomic Rename)

- **Cách tạo:** Chạy `VACUUM INTO ?` ra `data/backups/novel-studio-YYYYMMDD-HHmmss.db.tmp` → xác minh `PRAGMA integrity_check` trên file tạm (tùy chọn) → đóng handle → `fs.renameSync` sang `.db` đích.
- **Ưu điểm:** Không cần dừng server, tương thích WAL mode, không chứa BYOK API keys (nằm riêng ở `data/secrets.enc.json`).
- **Xoay vòng:** Giữ tối đa **10 bản** backup gần nhất (xóa các bản cũ nhất theo timestamp sau khi backup mới thành công).

### 6.4. Restore an toàn

1. Từ chối hoặc yêu cầu xác nhận dừng mọi `PipelineRun` đang ở trạng thái `running` / `queued`.
2. Tự động tạo **1 bản pre-restore backup** từ DB hiện tại (nếu DB hiện tại đang hợp lệ).
3. Kiểm tra file nguồn restore là SQLite hợp lệ (`PRAGMA integrity_check`).
4. Đóng toàn bộ handle SQLite của `DbClient`.
5. Xóa/đổi tên cặp `-wal` và `-shm` cũ, copy/replace file DB đích theo cách an toàn trên Windows.
6. Mở lại `DbClient`, chạy PRAGMAs, chạy migration nếu bản backup ở schema version cũ hơn, và broadcast thông báo refresh tới UI.
