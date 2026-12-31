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
