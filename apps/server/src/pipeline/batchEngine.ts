import {
  extractOutputSchema,
  qaOutputSchema,
  type BibleEntry,
  type ChapterJob,
  type Paragraph,
  type PipelineRunMode,
  type PipelineRunOptions,
  type PipelineStep,
  type Project,
  type PronounRule,
  type QAFlag,
  type StepRouteConfig,
  type StepRoutingMap,
  type TokenUsage,
} from '@novel-studio/shared';
import type { BibleRepo } from '../db/repositories/bibleRepo.js';
import type { ChapterRepo } from '../db/repositories/chapterRepo.js';
import type { PipelineRepo } from '../db/repositories/pipelineRepo.js';
import type { ProjectRepo } from '../db/repositories/projectRepo.js';
import type { PronounRepo } from '../db/repositories/pronounRepo.js';
import type { ProviderRepo } from '../db/repositories/providerRepo.js';
import type { SettingsRepo } from '../db/repositories/settingsRepo.js';
import { ProviderConcurrencyManager } from '../providers/concurrency.js';
import { ProviderError } from '../providers/errors.js';
import type { ProviderFactory } from '../providers/factory.js';
import type { AIProvider } from '../providers/types.js';
import { AppError } from '../utils/errors.js';
import { parseAndValidateAlignment } from './alignmentValidator.js';
import { filterBookBibleForText, splitParagraphsIntoChunks } from './contextBudget.js';
import {
  formatStyleProfile,
  renderPromptTemplate,
  resolvePromptTemplate,
  resolveStepRoute,
  resolveStyleProfile,
} from './promptResolver.js';
import type { SseHub } from './sseHub.js';

const EXTRACT_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    bibleEntries: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          category: { type: 'string', enum: ['character', 'location', 'sect', 'realm', 'skill', 'item', 'term', 'other'] },
          sourceTerm: { type: 'string' },
          suggestedTargetTerm: { type: 'string' },
          aliases: { type: 'array', items: { type: 'string' } },
          notes: { type: 'string' },
        },
        required: ['category', 'sourceTerm', 'suggestedTargetTerm'],
      },
    },
    pronounRules: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          speaker: { type: 'string' },
          listener: { type: 'string' },
          speakerSelf: { type: 'string' },
          listenerAddress: { type: 'string' },
          contextKey: { type: 'string' },
          contextNote: { type: 'string' },
        },
        required: ['speaker', 'listener', 'speakerSelf', 'listenerAddress'],
      },
    },
  },
  required: ['bibleEntries', 'pronounRules'],
};

const QA_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    flags: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          marker: { type: 'string' },
          flagType: { type: 'string', enum: ['term_mismatch', 'pronoun_drift', 'omission', 'awkward_style', 'untranslated'] },
          severity: { type: 'string', enum: ['info', 'warning', 'error'] },
          message: { type: 'string' },
          suggestedFix: { type: 'string' },
        },
        required: ['marker', 'flagType', 'severity', 'message'],
      },
    },
  },
  required: ['flags'],
};

function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    thinkingTokens: (a.thinkingTokens ?? 0) + (b.thinkingTokens ?? 0),
    cacheReadTokens: (a.cacheReadTokens ?? 0) + (b.cacheReadTokens ?? 0),
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

function formatParagraphBlock(paragraphs: Paragraph[], useTarget = false): string {
  return paragraphs
    .map((p) => `[${p.marker}] ${useTarget ? p.translatedText : p.sourceText}`)
    .join('\n\n');
}

interface ActiveRunControl {
  runController: AbortController;
  jobControllers: Map<string, AbortController>;
  cancelledByUser: boolean;
}

export class BatchEngine {
  private readonly activeRuns = new Map<string, ActiveRunControl>();
  private readonly concurrencyManager = new ProviderConcurrencyManager();

  constructor(
    private readonly deps: {
      projectRepo: ProjectRepo;
      chapterRepo: ChapterRepo;
      bibleRepo: BibleRepo;
      pronounRepo: PronounRepo;
      providerRepo: ProviderRepo;
      pipelineRepo: PipelineRepo;
      settingsRepo: SettingsRepo;
      providerFactory: ProviderFactory;
      sseHub: SseHub;
      onChapterPersisted?: () => void;
      customProviderResolver?: (step: PipelineStep, project: Project, runOptions: PipelineRunOptions) => {
        provider: AIProvider;
        route: StepRouteConfig;
        concurrencyLimit: number;
      };
    },
  ) {}

  hasActiveRuns(): boolean {
    return this.activeRuns.size > 0;
  }

  private resolveStepProvider(
    step: PipelineStep,
    project: Project,
    options: PipelineRunOptions,
  ): { provider: AIProvider; route: StepRouteConfig; concurrencyLimit: number } {
    if (this.deps.customProviderResolver) {
      return this.deps.customProviderResolver(step, project, options);
    }

    const globalRouting = this.deps.settingsRepo.get<StepRoutingMap>('global_step_routing', {});
    const route = resolveStepRoute(step, globalRouting, project.stepRoutingOverride, options.stepOverrides);
    if (!route) {
      const enabled = this.deps.providerRepo.listPublic().find((p) => p.isEnabled);
      if (!enabled) {
        throw new AppError('PROVIDER_AUTH_FAILED', {
          message: `Chưa cấu hình nguồn AI cho bước "${step}". Vào Cài đặt AI để thêm provider.`,
        });
      }
      const internal = this.deps.providerRepo.getInternal(enabled.id);
      if (!internal) throw new AppError('NOT_FOUND');
      return {
        provider: this.deps.providerFactory.create(internal),
        route: { providerConfigId: internal.id, model: internal.defaultModel || 'gemini-4-neon-low' },
        concurrencyLimit: internal.concurrencyLimit,
      };
    }

    const record = this.deps.providerRepo.getInternal(route.providerConfigId);
    if (!record) {
      throw new AppError('NOT_FOUND', { message: `Không tìm thấy provider đã gán cho bước "${step}".` });
    }
    return {
      provider: this.deps.providerFactory.create(record),
      route,
      concurrencyLimit: record.concurrencyLimit,
    };
  }

  startRun(
    projectId: string,
    mode: PipelineRunMode,
    options: PipelineRunOptions,
    chapterIds: string[],
  ) {
    const project = this.deps.projectRepo.getById(projectId);
    if (!project) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy bộ truyện.' });

    const effectiveOptions: PipelineRunOptions = {
      ...options,
      concurrency: mode === 'sequential' ? 1 : Math.min(10, Math.max(2, options.concurrency)),
    };

    const created = this.deps.pipelineRepo.createRun(projectId, mode, effectiveOptions, chapterIds);
    const control: ActiveRunControl = {
      runController: new AbortController(),
      jobControllers: new Map(),
      cancelledByUser: false,
    };
    this.activeRuns.set(created.run.id, control);

    queueMicrotask(() => {
      void this.executeRun(created.run.id, project, created.jobs, mode, effectiveOptions, control);
    });

    return created;
  }

  cancelRun(runId: string): void {
    const control = this.activeRuns.get(runId);
    if (!control) return;
    control.cancelledByUser = true;
    control.runController.abort();
    for (const c of control.jobControllers.values()) {
      c.abort();
    }
  }

  cancelJob(runId: string, jobId: string): void {
    const control = this.activeRuns.get(runId);
    const jobCtrl = control?.jobControllers.get(jobId);
    jobCtrl?.abort();
  }

  private async executeRun(
    runId: string,
    project: Project,
    jobs: ChapterJob[],
    mode: PipelineRunMode,
    options: PipelineRunOptions,
    control: ActiveRunControl,
  ): Promise<void> {
    const startedAt = new Date().toISOString();
    this.deps.pipelineRepo.updateRunStatus(runId, 'running', { startedAt });

    let completed = 0;
    let failed = 0;
    let cancelled = 0;
    let cursor = 0;
    const workerCount = mode === 'sequential' ? 1 : Math.min(options.concurrency, jobs.length || 1);

    const runWorker = async () => {
      while (cursor < jobs.length) {
        const myIndex = cursor++;
        const job = jobs[myIndex];

        if (control.runController.signal.aborted) {
          this.deps.pipelineRepo.updateJob(job.id, {
            status: 'cancelled',
            finishedAt: new Date().toISOString(),
          });
          cancelled++;
          continue;
        }

        const jobController = new AbortController();
        const linkAbort = () => jobController.abort();
        control.runController.signal.addEventListener('abort', linkAbort, { once: true });
        control.jobControllers.set(job.id, jobController);

        try {
          await this.executeJob(runId, project, job, options, jobController.signal);
          completed++;
        } catch (err) {
          const isAbort =
            jobController.signal.aborted ||
            (err instanceof AppError && err.code === 'PROVIDER_ABORTED');
          const finishedAt = new Date().toISOString();

          if (isAbort) {
            this.deps.pipelineRepo.updateJob(job.id, {
              status: 'cancelled',
              errorCode: 'PROVIDER_ABORTED',
              errorMessage: 'Tác vụ đã được hủy theo yêu cầu.',
              finishedAt,
            });
            const ch = this.deps.chapterRepo.getById(job.chapterId);
            if (ch && ['extracting', 'translating', 'qa'].includes(ch.status)) {
              this.deps.chapterRepo.updateChapter(ch.id, { status: 'failed' });
            }
            cancelled++;
          } else {
            const errorCode = err instanceof AppError ? err.code : 'INTERNAL_ERROR';
            const errorMessage = err instanceof Error ? err.message : 'Lỗi không xác định.';
            const retryable = err instanceof AppError ? err.retryable : false;

            this.deps.pipelineRepo.updateJob(job.id, {
              status: 'failed',
              errorCode,
              errorMessage,
              finishedAt,
            });
            this.deps.chapterRepo.updateChapter(job.chapterId, { status: 'failed' });
            this.deps.sseHub.publish(runId, {
              event: 'chapter_failed',
              data: { jobId: job.id, chapterId: job.chapterId, errorCode, errorMessage, retryable },
            });
            failed++;
          }
        } finally {
          control.runController.signal.removeEventListener('abort', linkAbort);
          control.jobControllers.delete(job.id);
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

    const finishedAt = new Date().toISOString();
    const finalStatus = control.cancelledByUser
      ? 'cancelled'
      : failed > 0 || cancelled > 0
        ? 'partial_failed'
        : 'completed';

    this.deps.pipelineRepo.updateRunStatus(runId, finalStatus, {
      completedChapters: completed,
      failedChapters: failed + cancelled,
      finishedAt,
    });

    if (finalStatus === 'cancelled') {
      this.deps.sseHub.publish(runId, {
        event: 'run_cancelled',
        data: { runId, completedChapters: completed, cancelledChapters: cancelled },
      });
    } else {
      this.deps.sseHub.publish(runId, {
        event: 'run_completed',
        data: { runId, status: finalStatus, completedChapters: completed, failedChapters: failed + cancelled },
      });
    }

    this.activeRuns.delete(runId);
  }

  private async executeJob(
    runId: string,
    project: Project,
    job: ChapterJob,
    options: PipelineRunOptions,
    signal: AbortSignal,
  ): Promise<void> {
    const chapter = this.deps.chapterRepo.getById(job.chapterId);
    if (!chapter) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy chương.' });
    const paragraphs = this.deps.chapterRepo.getParagraphs(chapter.id);
    if (paragraphs.length === 0) {
      throw new AppError('VALIDATION_ERROR', { message: 'Chương không có đoạn văn nào để dịch.' });
    }

    const attempt = job.attemptCount + 1;
    this.deps.pipelineRepo.updateJob(job.id, {
      status: 'running',
      attemptCount: attempt,
      startedAt: new Date().toISOString(),
    });
    this.deps.sseHub.publish(runId, {
      event: 'job_started',
      data: { jobId: job.id, chapterId: chapter.id, attempt },
    });

    let totalUsage: TokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    const styleProfile = formatStyleProfile(resolveStyleProfile(project));

    const stepsToRun: PipelineStep[] = options.onlyStep
      ? [options.onlyStep]
      : [
          ...(options.runExtract ? (['extract'] as const) : []),
          'translate',
          ...(options.runQa ? (['qa'] as const) : []),
        ];

    for (const step of stepsToRun) {
      if (signal.aborted) throw new ProviderError('PROVIDER_ABORTED');

      this.deps.pipelineRepo.updateJob(job.id, { currentStep: step });
      this.deps.sseHub.publish(runId, {
        event: 'step_changed',
        data: { jobId: job.id, chapterId: chapter.id, step },
      });

      const allEntries = this.deps.bibleRepo.list(project.id);
      const allPronouns = this.deps.pronounRepo.list(project.id);
      const sourceBlock = formatParagraphBlock(paragraphs, false);

      if (step === 'extract') {
        this.deps.chapterRepo.updateChapter(chapter.id, { status: 'extracting' });
        const { provider, route, concurrencyLimit } = this.resolveStepProvider('extract', project, options);
        const filtered = filterBookBibleForText(sourceBlock, allEntries, allPronouns, 3000);
        const { template } = resolvePromptTemplate('extract', project);
        const prompt = renderPromptTemplate(template, {
          source_lang: project.sourceLang,
          target_lang: project.targetLang,
          style_profile: styleProfile,
          book_bible: filtered.bibleText,
          pronoun_rules: filtered.pronounText,
          chapter_title: chapter.titleSource,
          chapter_content: sourceBlock,
        });

        const res = await this.concurrencyManager.run(
          provider.configId,
          concurrencyLimit,
          () =>
            provider.generateStructured(
              {
                systemPrompt: 'Trích xuất thuật ngữ và quy tắc xưng hô theo đúng schema JSON.',
                userPrompt: prompt,
                model: route.model,
                effort: route.effort,
                temperature: route.temperature ?? 0.2,
                timeoutMs: route.timeoutMs,
                schemaName: 'extract_bible',
                jsonSchema: EXTRACT_JSON_SCHEMA,
              },
              extractOutputSchema,
              signal,
            ),
          signal,
        );
        totalUsage = addUsage(totalUsage, res.usage);

        const entryStats = this.deps.bibleRepo.upsertFromAiExtract(
          project.id,
          chapter.chapterIndex,
          res.data.bibleEntries,
        );
        const pronounStats = this.deps.pronounRepo.upsertFromAiExtract(
          project.id,
          res.data.pronounRules,
        );
        if (entryStats.added > 0 || pronounStats.added > 0) {
          this.deps.sseHub.publish(runId, {
            event: 'bible_pending_added',
            data: {
              projectId: project.id,
              addedEntries: entryStats.added,
              addedPronouns: pronounStats.added,
            },
          });
        }
      } else if (step === 'translate') {
        this.deps.chapterRepo.updateChapter(chapter.id, { status: 'translating' });
        const { provider, route, concurrencyLimit } = this.resolveStepProvider('translate', project, options);
        const prevChapter = this.deps.chapterRepo.getPreviousChapter(project.id, chapter.chapterIndex);
        const prevTailInitial = prevChapter
          ? this.deps.chapterRepo
              .getParagraphs(prevChapter.id)
              .slice(-3)
              .map((p) => p.translatedText || p.sourceText)
              .join('\n')
          : '';

        const chunks = splitParagraphsIntoChunks(paragraphs, project.sourceLang);
        const mergedTranslations = new Map<string, string>();
        const omissionFlags: Array<{
          paragraphId: string;
          flagType: QAFlag['flagType'];
          severity: QAFlag['severity'];
          message: string;
          suggestedFix: string;
        }> = [];
        let chapterSummary: string | null = null;
        let prevTail = prevTailInitial;

        const { template } = resolvePromptTemplate('translate', project);

        for (const chunk of chunks) {
          if (signal.aborted) throw new ProviderError('PROVIDER_ABORTED');
          const chunkSource = formatParagraphBlock(chunk.paragraphs, false);
          const filtered = filterBookBibleForText(chunkSource, allEntries, allPronouns, 4000);
          const prompt = renderPromptTemplate(template, {
            source_lang: project.sourceLang,
            target_lang: project.targetLang,
            style_profile: styleProfile,
            book_bible: filtered.bibleText,
            pronoun_rules: filtered.pronounText,
            previous_summary: prevChapter?.summary || '(chưa có)',
            previous_tail: prevTail || '(chưa có)',
            chapter_title: chapter.titleSource,
            chapter_content: chunkSource,
          });

          const res = await this.concurrencyManager.run(
            provider.configId,
            concurrencyLimit,
            () =>
              provider.streamText(
                {
                  systemPrompt: 'Giữ nguyên marker [P001], [P002]... ở đầu mỗi đoạn. Không gộp hoặc bỏ sót đoạn.',
                  userPrompt: prompt,
                  model: route.model,
                  effort: route.effort,
                  temperature: route.temperature ?? 0.5,
                  timeoutMs: route.timeoutMs,
                },
                (delta) => {
                  this.deps.sseHub.publish(runId, {
                    event: 'paragraph_delta',
                    data: { jobId: job.id, chapterId: chapter.id, chunkIndex: chunk.index, deltaText: delta },
                  });
                },
                signal,
              ),
            signal,
          );
          totalUsage = addUsage(totalUsage, res.usage);

          let alignment = parseAndValidateAlignment(res.text, chunk.paragraphs);
          if (alignment.summary) chapterSummary = alignment.summary;

          const badMarkers = Array.from(new Set([...alignment.missingMarkers, ...alignment.emptyMarkers]));
          const mismatchRatio = badMarkers.length / Math.max(1, chunk.paragraphs.length);

          if (mismatchRatio > 0.4) {
            const retryRes = await this.concurrencyManager.run(
              provider.configId,
              concurrencyLimit,
              () =>
                provider.generateText(
                  {
                    systemPrompt: 'BẮT BUỘC giữ chính xác từng marker [Pxxx] cho mọi đoạn. Không gộp, không tách.',
                    userPrompt: prompt,
                    model: route.model,
                    effort: route.effort,
                    temperature: route.temperature ?? 0.3,
                    timeoutMs: route.timeoutMs,
                  },
                  signal,
                ),
              signal,
            );
            totalUsage = addUsage(totalUsage, retryRes.usage);
            alignment = parseAndValidateAlignment(retryRes.text, chunk.paragraphs);
            if (alignment.summary) chapterSummary = alignment.summary;
          } else if (badMarkers.length > 0) {
            for (let retryAttempt = 0; retryAttempt < 2; retryAttempt++) {
              const stillBad = chunk.paragraphs.filter((p) => {
                const val = alignment.translations.get(p.marker);
                return !val || (!val.trim() && p.sourceText.trim());
              });
              if (stillBad.length === 0) break;

              const retryPrompt =
                `Dịch lại đúng các đoạn còn thiếu/lỗi sau và giữ nguyên marker [Pxxx]:\n\n` +
                formatParagraphBlock(stillBad, false);
              const partialRes = await this.concurrencyManager.run(
                provider.configId,
                concurrencyLimit,
                () =>
                  provider.generateText(
                    {
                      systemPrompt: 'Chỉ trả về đúng các đoạn có marker yêu cầu.',
                      userPrompt: retryPrompt,
                      model: route.model,
                      effort: route.effort,
                      temperature: route.temperature ?? 0.3,
                      timeoutMs: route.timeoutMs,
                    },
                    signal,
                  ),
                signal,
              );
              totalUsage = addUsage(totalUsage, partialRes.usage);
              const partialAlign = parseAndValidateAlignment(partialRes.text, stillBad);
              for (const [m, t] of partialAlign.translations.entries()) {
                if (t.trim()) alignment.translations.set(m, t);
              }
            }
          }

          for (const p of chunk.paragraphs) {
            const text = alignment.translations.get(p.marker);
            if (text && text.trim()) {
              mergedTranslations.set(p.marker, text);
            } else if (p.sourceText.trim()) {
              omissionFlags.push({
                paragraphId: p.id,
                flagType: 'omission',
                severity: 'error',
                message: `Thiếu bản dịch cho đoạn [${p.marker}] sau bounded retry.`,
                suggestedFix: '',
              });
            }
          }

          const lastTwo = chunk.paragraphs
            .slice(-2)
            .map((p) => mergedTranslations.get(p.marker) ?? p.sourceText);
          prevTail = lastTwo.join('\n');
        }

        this.deps.chapterRepo.applyAiTranslations(chapter.id, mergedTranslations, {
          overwriteUserEdits: options.overwriteUserEdits,
        });
        if (chapterSummary) {
          this.deps.chapterRepo.updateChapter(chapter.id, { summary: chapterSummary });
        }
        if (omissionFlags.length > 0 && !options.runQa) {
          this.deps.chapterRepo.replaceUnresolvedFlags(chapter.id, omissionFlags);
        }
      } else if (step === 'qa') {
        this.deps.chapterRepo.updateChapter(chapter.id, { status: 'qa' });
        const { provider, route, concurrencyLimit } = this.resolveStepProvider('qa', project, options);
        const latestParagraphs = this.deps.chapterRepo.getParagraphs(chapter.id);
        const markerToId = new Map(latestParagraphs.map((p) => [p.marker, p.id]));
        const latestSource = formatParagraphBlock(latestParagraphs, false);
        const latestTarget = formatParagraphBlock(latestParagraphs, true);
        const filtered = filterBookBibleForText(latestSource, allEntries, allPronouns, 3500);
        const { template } = resolvePromptTemplate('qa', project);
        const prompt = renderPromptTemplate(template, {
          source_lang: project.sourceLang,
          target_lang: project.targetLang,
          style_profile: styleProfile,
          book_bible: filtered.bibleText,
          pronoun_rules: filtered.pronounText,
          chapter_title: chapter.titleSource,
          chapter_content: latestSource,
          translated_content: latestTarget,
        });

        const res = await this.concurrencyManager.run(
          provider.configId,
          concurrencyLimit,
          () =>
            provider.generateStructured(
              {
                systemPrompt: 'Đối chiếu song ngữ và trả về danh sách qa flags đúng schema JSON.',
                userPrompt: prompt,
                model: route.model,
                effort: route.effort,
                temperature: route.temperature ?? 0.2,
                timeoutMs: route.timeoutMs,
                schemaName: 'qa_flags',
                jsonSchema: QA_JSON_SCHEMA,
              },
              qaOutputSchema,
              signal,
            ),
          signal,
        );
        totalUsage = addUsage(totalUsage, res.usage);

        const validFlags = res.data.flags
          .map((f) => {
            const paragraphId = markerToId.get(f.marker);
            if (!paragraphId) return null;
            return {
              paragraphId,
              flagType: f.flagType,
              severity: f.severity,
              message: f.message,
              suggestedFix: f.suggestedFix,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        this.deps.chapterRepo.replaceUnresolvedFlags(chapter.id, validFlags);
      }
    }

    this.deps.chapterRepo.updateChapter(chapter.id, { status: 'review' });
    this.deps.onChapterPersisted?.();
    const qaFlagCount = this.deps.chapterRepo
      .getFlags(chapter.id)
      .filter((f) => !f.resolved).length;

    this.deps.pipelineRepo.updateJob(job.id, {
      status: 'completed',
      tokenUsage: totalUsage,
      finishedAt: new Date().toISOString(),
    });
    this.deps.sseHub.publish(runId, {
      event: 'chapter_completed',
      data: {
        jobId: job.id,
        chapterId: chapter.id,
        chapterStatus: 'review',
        qaFlagCount,
        usage: totalUsage,
      },
    });
  }
}
