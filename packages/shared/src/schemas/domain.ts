import { z } from 'zod';
import {
  BIBLE_CATEGORIES,
  BIBLE_ORIGINS,
  BIBLE_STATUSES,
  CHAPTER_JOB_STATUSES,
  CHAPTER_STATUSES,
  CONFLICT_MODES,
  EFFORT_LEVELS,
  EXPORT_FORMATS,
  EXPORT_RAW_STRATEGIES,
  EXPORT_TITLE_MODES,
  GENRE_PRESETS,
  PIPELINE_RUN_MODES,
  PIPELINE_RUN_STATUSES,
  PIPELINE_STEPS,
  PROVIDER_KINDS,
  QA_FLAG_SEVERITIES,
  QA_FLAG_TYPES,
  SECRET_STATUSES,
  SEGMENTATION_MODES,
} from '../types/enums.js';

export const styleProfileSchema = z.object({
  hanVietLevel: z.enum(['high', 'medium_high', 'low', 'very_low']),
  sentenceRhythm: z.string(),
  narrativeVoice: z.string(),
  dialogueStyle: z.string(),
  customNotes: z.string(),
  samplePair: z
    .object({
      source: z.string(),
      target: z.string(),
    })
    .optional(),
});

export const styleProfileOverrideSchema = styleProfileSchema.partial();

export const promptOverridesSchema = z.object({
  extract: z.string().optional(),
  translate: z.string().optional(),
  qa: z.string().optional(),
});

export const stepRouteConfigSchema = z.object({
  providerConfigId: z.string().min(1),
  model: z.string().min(1),
  effort: z.enum(EFFORT_LEVELS).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().positive().max(65536).optional(),
  timeoutMs: z.number().int().positive().max(600000).optional(),
});
export type StepRouteConfig = z.infer<typeof stepRouteConfigSchema>;

export const stepRoutingMapSchema = z.object({
  extract: stepRouteConfigSchema.optional(),
  translate: stepRouteConfigSchema.optional(),
  qa: stepRouteConfigSchema.optional(),
});
export type StepRoutingMap = z.infer<typeof stepRoutingMapSchema>;

export const createProjectSchema = z.object({
  title: z.string().trim().min(1).max(200),
  author: z.string().trim().max(200).default(''),
  sourceLang: z.string().trim().min(1).max(32),
  targetLang: z.string().trim().min(1).max(32).default('vi'),
  genrePreset: z.enum(GENRE_PRESETS).default('tien_hiep'),
});

export const updateProjectSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  author: z.string().trim().max(200).optional(),
  sourceLang: z.string().trim().min(1).max(32).optional(),
  targetLang: z.string().trim().min(1).max(32).optional(),
  genrePreset: z.enum(GENRE_PRESETS).optional(),
  styleProfileOverride: styleProfileOverrideSchema.optional(),
  promptOverrides: promptOverridesSchema.optional(),
  stepRoutingOverride: stepRoutingMapSchema.optional(),
});

export const projectSchema = z.object({
  id: z.string(),
  title: z.string(),
  author: z.string(),
  sourceLang: z.string(),
  targetLang: z.string(),
  genrePreset: z.enum(GENRE_PRESETS),
  styleProfileOverride: styleProfileOverrideSchema,
  promptOverrides: promptOverridesSchema,
  stepRoutingOverride: stepRoutingMapSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof projectSchema>;

export const chapterSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  chapterIndex: z.number().int().min(1),
  titleSource: z.string(),
  titleTranslated: z.string(),
  status: z.enum(CHAPTER_STATUSES),
  summary: z.string(),
  wordCountSource: z.number().int().min(0),
  wordCountTranslated: z.number().int().min(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Chapter = z.infer<typeof chapterSchema>;

export const paragraphSchema = z.object({
  id: z.string(),
  chapterId: z.string(),
  seq: z.number().int().min(1),
  marker: z.string(),
  sourceText: z.string(),
  translatedText: z.string(),
  isEditedByUser: z.boolean(),
  updatedAt: z.string(),
});
export type Paragraph = z.infer<typeof paragraphSchema>;

export const qaFlagSchema = z.object({
  id: z.string(),
  chapterId: z.string(),
  paragraphId: z.string(),
  flagType: z.enum(QA_FLAG_TYPES),
  severity: z.enum(QA_FLAG_SEVERITIES),
  message: z.string(),
  suggestedFix: z.string(),
  resolved: z.boolean(),
  createdAt: z.string(),
});
export type QAFlag = z.infer<typeof qaFlagSchema>;

export const editHistorySchema = z.object({
  id: z.string(),
  paragraphId: z.string(),
  previousText: z.string(),
  newText: z.string(),
  editedAt: z.string(),
});
export type EditHistory = z.infer<typeof editHistorySchema>;

export const bibleEntrySchema = z.object({
  id: z.string(),
  projectId: z.string(),
  category: z.enum(BIBLE_CATEGORIES),
  sourceTerm: z.string(),
  targetTerm: z.string(),
  aliases: z.array(z.string()),
  notes: z.string(),
  status: z.enum(BIBLE_STATUSES),
  origin: z.enum(BIBLE_ORIGINS),
  firstChapterIndex: z.number().int().nullable(),
  updatedAt: z.string(),
});
export type BibleEntry = z.infer<typeof bibleEntrySchema>;

export const createBibleEntrySchema = z.object({
  category: z.enum(BIBLE_CATEGORIES).default('term'),
  sourceTerm: z.string().trim().min(1).max(200),
  targetTerm: z.string().trim().min(1).max(300),
  aliases: z.array(z.string().trim().min(1)).default([]),
  notes: z.string().max(2000).default(''),
  status: z.enum(BIBLE_STATUSES).default('locked'),
  firstChapterIndex: z.number().int().min(1).nullable().optional(),
});

export const updateBibleEntrySchema = z.object({
  category: z.enum(BIBLE_CATEGORIES).optional(),
  sourceTerm: z.string().trim().min(1).max(200).optional(),
  targetTerm: z.string().trim().min(1).max(300).optional(),
  aliases: z.array(z.string().trim().min(1)).optional(),
  notes: z.string().max(2000).optional(),
  status: z.enum(BIBLE_STATUSES).optional(),
});

export const pronounRuleSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  speaker: z.string(),
  listener: z.string(),
  contextKey: z.string(),
  speakerSelf: z.string(),
  listenerAddress: z.string(),
  contextNote: z.string(),
  status: z.enum(BIBLE_STATUSES),
  origin: z.enum(BIBLE_ORIGINS),
  updatedAt: z.string(),
});
export type PronounRule = z.infer<typeof pronounRuleSchema>;

export const createPronounRuleSchema = z.object({
  speaker: z.string().trim().min(1).max(120),
  listener: z.string().trim().min(1).max(120),
  contextKey: z.string().trim().max(80).default('default'),
  speakerSelf: z.string().trim().min(1).max(120),
  listenerAddress: z.string().trim().min(1).max(120),
  contextNote: z.string().max(1000).default(''),
  status: z.enum(BIBLE_STATUSES).default('locked'),
  createReverse: z.boolean().optional(),
  reverseSpeakerSelf: z.string().trim().max(120).optional(),
  reverseListenerAddress: z.string().trim().max(120).optional(),
});

export const updatePronounRuleSchema = z.object({
  speaker: z.string().trim().min(1).max(120).optional(),
  listener: z.string().trim().min(1).max(120).optional(),
  contextKey: z.string().trim().max(80).optional(),
  speakerSelf: z.string().trim().min(1).max(120).optional(),
  listenerAddress: z.string().trim().min(1).max(120).optional(),
  contextNote: z.string().max(1000).optional(),
  status: z.enum(BIBLE_STATUSES).optional(),
});

export const providerConfigPublicSchema = z.object({
  id: z.string(),
  kind: z.enum(PROVIDER_KINDS),
  label: z.string(),
  baseUrl: z.string(),
  apiKeyMasked: z.string().nullable(),
  secretStatus: z.enum(SECRET_STATUSES),
  binaryPath: z.string().nullable(),
  defaultModel: z.string(),
  concurrencyLimit: z.number().int().min(1).max(10),
  isEnabled: z.boolean(),
  updatedAt: z.string(),
});
export type ProviderConfigPublic = z.infer<typeof providerConfigPublicSchema>;

export const createProviderConfigSchema = z.object({
  kind: z.enum(PROVIDER_KINDS),
  label: z.string().trim().min(1).max(120),
  baseUrl: z.string().trim().max(500).default(''),
  apiKey: z.string().optional(),
  binaryPath: z.string().trim().max(500).nullable().optional(),
  defaultModel: z.string().trim().max(200).default(''),
  concurrencyLimit: z.number().int().min(1).max(10).default(3),
  isEnabled: z.boolean().default(true),
});

export const updateProviderConfigSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  baseUrl: z.string().trim().max(500).optional(),
  apiKey: z.string().optional(),
  clearApiKey: z.boolean().optional(),
  binaryPath: z.string().trim().max(500).nullable().optional(),
  defaultModel: z.string().trim().max(200).optional(),
  concurrencyLimit: z.number().int().min(1).max(10).optional(),
  isEnabled: z.boolean().optional(),
});

export const tokenUsageSchema = z.object({
  inputTokens: z.number().int().min(0).default(0),
  outputTokens: z.number().int().min(0).default(0),
  thinkingTokens: z.number().int().min(0).optional(),
  cacheReadTokens: z.number().int().min(0).optional(),
  totalTokens: z.number().int().min(0).default(0),
});
export type TokenUsage = z.infer<typeof tokenUsageSchema>;

export const pipelineRunOptionsSchema = z.object({
  runExtract: z.boolean().default(true),
  runQa: z.boolean().default(true),
  concurrency: z.number().int().min(1).max(10).default(1),
  overwriteUserEdits: z.boolean().default(false),
  onlyStep: z.enum(PIPELINE_STEPS).optional(),
  stepOverrides: stepRoutingMapSchema.optional(),
});
export type PipelineRunOptions = z.infer<typeof pipelineRunOptionsSchema>;

export const startPipelineRunSchema = z.object({
  chapterIds: z.array(z.string().min(1)).min(1),
  mode: z.enum(PIPELINE_RUN_MODES).default('sequential'),
  concurrency: z.number().int().min(1).max(10).default(1),
  runExtract: z.boolean().default(true),
  runQa: z.boolean().default(true),
  overwriteUserEdits: z.boolean().default(false),
  onlyStep: z.enum(PIPELINE_STEPS).optional(),
  stepOverrides: stepRoutingMapSchema.optional(),
});

export const pipelineRunSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  mode: z.enum(PIPELINE_RUN_MODES),
  options: pipelineRunOptionsSchema,
  status: z.enum(PIPELINE_RUN_STATUSES),
  totalChapters: z.number().int().min(0),
  completedChapters: z.number().int().min(0),
  failedChapters: z.number().int().min(0),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type PipelineRun = z.infer<typeof pipelineRunSchema>;

export const chapterJobSchema = z.object({
  id: z.string(),
  runId: z.string(),
  chapterId: z.string(),
  chapterIndex: z.number().int().optional(),
  chapterTitle: z.string().optional(),
  currentStep: z.enum(PIPELINE_STEPS).nullable(),
  status: z.enum(CHAPTER_JOB_STATUSES),
  attemptCount: z.number().int().min(0),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  tokenUsage: tokenUsageSchema,
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
});
export type ChapterJob = z.infer<typeof chapterJobSchema>;

export const extractOutputSchema = z.object({
  bibleEntries: z
    .array(
      z.object({
        category: z.enum(BIBLE_CATEGORIES),
        sourceTerm: z.string().min(1),
        suggestedTargetTerm: z.string().min(1),
        aliases: z.array(z.string()).default([]),
        notes: z.string().default(''),
      }),
    )
    .default([]),
  pronounRules: z
    .array(
      z.object({
        speaker: z.string().min(1),
        listener: z.string().min(1),
        speakerSelf: z.string().min(1),
        listenerAddress: z.string().min(1),
        contextKey: z.string().default('default'),
        contextNote: z.string().default(''),
      }),
    )
    .default([]),
});
export type ExtractOutput = z.infer<typeof extractOutputSchema>;

export const qaOutputSchema = z.object({
  flags: z
    .array(
      z.object({
        marker: z.string().min(1),
        flagType: z.enum(QA_FLAG_TYPES),
        severity: z.enum(QA_FLAG_SEVERITIES),
        message: z.string().min(1),
        suggestedFix: z.string().default(''),
      }),
    )
    .default([]),
});
export type QAOutput = z.infer<typeof qaOutputSchema>;

export const bibleExportBundleSchema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  projectTitle: z.string(),
  bibleEntries: z.array(
    z.object({
      category: z.enum(BIBLE_CATEGORIES),
      sourceTerm: z.string().min(1),
      targetTerm: z.string().min(1),
      aliases: z.array(z.string()).default([]),
      notes: z.string().default(''),
      status: z.enum(BIBLE_STATUSES).default('pending'),
    }),
  ),
  pronounRules: z.array(
    z.object({
      speaker: z.string().min(1),
      listener: z.string().min(1),
      contextKey: z.string().default('default'),
      speakerSelf: z.string().min(1),
      listenerAddress: z.string().min(1),
      contextNote: z.string().default(''),
      status: z.enum(BIBLE_STATUSES).default('pending'),
    }),
  ),
});
export type BibleExportBundle = z.infer<typeof bibleExportBundleSchema>;

export const importCommitSchema = z.object({
  startIndex: z.number().int().min(1).default(1),
  segmentationMode: z.enum(SEGMENTATION_MODES).default('auto'),
  chapters: z
    .array(
      z.object({
        titleSource: z.string().trim().min(1).max(300),
        paragraphs: z.array(z.string().min(1)).min(1),
        included: z.boolean().default(true),
      }),
    )
    .min(1),
});

export const bibleImportCommitSchema = z.object({
  previewId: z.string().min(1),
  conflictMode: z.enum(CONFLICT_MODES).default('overwrite_unlocked'),
});

export const exportRequestSchema = z.object({
  format: z.enum(EXPORT_FORMATS),
  chapterIds: z.array(z.string().min(1)).optional(),
  titleMode: z.enum(EXPORT_TITLE_MODES).default('translated_only'),
  includeToc: z.boolean().default(true),
  rawStrategy: z.enum(EXPORT_RAW_STRATEGIES).default('skip_raw'),
  includeBom: z.boolean().default(false),
});
