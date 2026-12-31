export const CHAPTER_STATUSES = [
  'raw',
  'extracting',
  'translating',
  'qa',
  'review',
  'approved',
  'failed',
] as const;
export type ChapterStatus = (typeof CHAPTER_STATUSES)[number];

export const BIBLE_STATUSES = ['pending', 'approved', 'locked'] as const;
export type BibleStatus = (typeof BIBLE_STATUSES)[number];

export const BIBLE_CATEGORIES = [
  'character',
  'location',
  'sect',
  'realm',
  'skill',
  'item',
  'term',
  'other',
] as const;
export type BibleCategory = (typeof BIBLE_CATEGORIES)[number];

export const BIBLE_ORIGINS = ['ai', 'user', 'import'] as const;
export type BibleOrigin = (typeof BIBLE_ORIGINS)[number];

export const PROVIDER_KINDS = ['agy_cli', 'gemini', 'openai_compat', 'anthropic'] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export const SECRET_STATUSES = ['configured', 'missing', 'needs_reentry', 'not_required'] as const;
export type SecretStatus = (typeof SECRET_STATUSES)[number];

export const PIPELINE_RUN_MODES = ['sequential', 'parallel'] as const;
export type PipelineRunMode = (typeof PIPELINE_RUN_MODES)[number];

export const PIPELINE_RUN_STATUSES = [
  'queued',
  'running',
  'completed',
  'partial_failed',
  'cancelled',
] as const;
export type PipelineRunStatus = (typeof PIPELINE_RUN_STATUSES)[number];

export const CHAPTER_JOB_STATUSES = [
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const;
export type ChapterJobStatus = (typeof CHAPTER_JOB_STATUSES)[number];

export const PIPELINE_STEPS = ['extract', 'translate', 'qa'] as const;
export type PipelineStep = (typeof PIPELINE_STEPS)[number];

export const QA_FLAG_TYPES = [
  'term_mismatch',
  'pronoun_drift',
  'omission',
  'awkward_style',
  'untranslated',
] as const;
export type QAFlagType = (typeof QA_FLAG_TYPES)[number];

export const QA_FLAG_SEVERITIES = ['info', 'warning', 'error'] as const;
export type QAFlagSeverity = (typeof QA_FLAG_SEVERITIES)[number];

export const GENRE_PRESETS = [
  'tien_hiep',
  'huyen_huyen',
  'do_thi',
  'light_novel',
  'phuong_tay',
] as const;
export type GenrePreset = (typeof GENRE_PRESETS)[number];

export const SEGMENTATION_MODES = ['auto', 'blank_line', 'single_newline'] as const;
export type SegmentationMode = (typeof SEGMENTATION_MODES)[number];

export const EXPORT_FORMATS = ['txt', 'epub', 'docx', 'pdf'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const CONFLICT_MODES = ['skip', 'overwrite_unlocked', 'keep_locked'] as const;
export type ConflictMode = (typeof CONFLICT_MODES)[number];

export const EFFORT_LEVELS = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

export const EXPORT_TITLE_MODES = ['translated_only', 'bilingual'] as const;
export type ExportTitleMode = (typeof EXPORT_TITLE_MODES)[number];

export const EXPORT_RAW_STRATEGIES = ['skip_raw', 'include_source_fallback'] as const;
export type ExportRawStrategy = (typeof EXPORT_RAW_STRATEGIES)[number];
