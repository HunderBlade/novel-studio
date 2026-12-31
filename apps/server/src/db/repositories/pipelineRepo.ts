import { ulid } from 'ulid';
import type {
  ChapterJob,
  ChapterJobStatus,
  PipelineRun,
  PipelineRunMode,
  PipelineRunOptions,
  PipelineRunStatus,
  PipelineStep,
  TokenUsage,
} from '@novel-studio/shared';
import type { DbClient } from '../client.js';
import { AppError } from '../../utils/errors.js';

interface RunRow {
  id: string;
  project_id: string;
  mode: PipelineRunMode;
  options_json: string;
  status: PipelineRunStatus;
  total_chapters: number;
  completed_chapters: number;
  failed_chapters: number;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

interface JobRow {
  id: string;
  run_id: string;
  chapter_id: string;
  chapter_index?: number;
  chapter_title?: string;
  current_step: PipelineStep | null;
  status: ChapterJobStatus;
  attempt_count: number;
  error_code: string | null;
  error_message: string | null;
  token_usage_json: string;
  started_at: string | null;
  finished_at: string | null;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class PipelineRepo {
  constructor(private readonly db: DbClient) {}

  private toRun(row: RunRow): PipelineRun {
    return {
      id: row.id,
      projectId: row.project_id,
      mode: row.mode,
      options: parseJson<PipelineRunOptions>(row.options_json, {
        runExtract: true,
        runQa: true,
        concurrency: 1,
        overwriteUserEdits: false,
      }),
      status: row.status,
      totalChapters: row.total_chapters,
      completedChapters: row.completed_chapters,
      failedChapters: row.failed_chapters,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      createdAt: row.created_at,
    };
  }

  private toJob(row: JobRow): ChapterJob {
    return {
      id: row.id,
      runId: row.run_id,
      chapterId: row.chapter_id,
      chapterIndex: row.chapter_index,
      chapterTitle: row.chapter_title,
      currentStep: row.current_step,
      status: row.status,
      attemptCount: row.attempt_count,
      errorCode: row.error_code,
      errorMessage: row.error_message,
      tokenUsage: parseJson<TokenUsage>(row.token_usage_json, {
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
      }),
      startedAt: row.started_at,
      finishedAt: row.finished_at,
    };
  }

  createRun(
    projectId: string,
    mode: PipelineRunMode,
    options: PipelineRunOptions,
    chapterIds: string[],
  ): { run: PipelineRun; jobs: ChapterJob[] } {
    const runId = ulid();
    const now = new Date().toISOString();
    const uniqueChapterIds = Array.from(new Set(chapterIds));

    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO pipeline_runs
         (id, project_id, mode, options_json, status, total_chapters, completed_chapters, failed_chapters, started_at, finished_at, created_at)
         VALUES (?, ?, ?, ?, 'queued', ?, 0, 0, NULL, NULL, ?)`,
        [runId, projectId, mode, JSON.stringify(options), uniqueChapterIds.length, now],
      );

      for (const chapterId of uniqueChapterIds) {
        this.db.run(
          `INSERT INTO chapter_jobs
           (id, run_id, chapter_id, current_step, status, attempt_count, error_code, error_message, token_usage_json, started_at, finished_at)
           VALUES (?, ?, ?, NULL, 'queued', 0, NULL, NULL, '{}', NULL, NULL)`,
          [ulid(), runId, chapterId],
        );
      }
    });

    const created = this.getRunWithJobs(runId);
    if (!created) throw new AppError('INTERNAL_ERROR');
    return created;
  }

  listRunsByProject(projectId: string): PipelineRun[] {
    const rows = this.db.all<RunRow>(
      `SELECT * FROM pipeline_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 50`,
      [projectId],
    );
    return rows.map((r) => this.toRun(r));
  }

  getRunWithJobs(runId: string): { run: PipelineRun; jobs: ChapterJob[] } | null {
    const runRow = this.db.get<RunRow>(`SELECT * FROM pipeline_runs WHERE id = ?`, [runId]);
    if (!runRow) return null;
    const jobRows = this.db.all<JobRow>(
      `SELECT j.*, c.chapter_index AS chapter_index, c.title_source AS chapter_title
       FROM chapter_jobs j
       LEFT JOIN chapters c ON c.id = j.chapter_id
       WHERE j.run_id = ?
       ORDER BY c.chapter_index ASC, j.id ASC`,
      [runId],
    );
    return {
      run: this.toRun(runRow),
      jobs: jobRows.map((j) => this.toJob(j)),
    };
  }

  updateRunStatus(
    runId: string,
    status: PipelineRunStatus,
    extra?: { completedChapters?: number; failedChapters?: number; startedAt?: string; finishedAt?: string },
  ): void {
    const row = this.db.get<RunRow>(`SELECT * FROM pipeline_runs WHERE id = ?`, [runId]);
    if (!row) return;
    this.db.run(
      `UPDATE pipeline_runs
       SET status = ?, completed_chapters = ?, failed_chapters = ?, started_at = ?, finished_at = ?
       WHERE id = ?`,
      [
        status,
        extra?.completedChapters ?? row.completed_chapters,
        extra?.failedChapters ?? row.failed_chapters,
        extra?.startedAt ?? row.started_at,
        extra?.finishedAt ?? row.finished_at,
        runId,
      ],
    );
  }

  updateJob(
    jobId: string,
    patch: {
      currentStep?: PipelineStep | null;
      status?: ChapterJobStatus;
      attemptCount?: number;
      errorCode?: string | null;
      errorMessage?: string | null;
      tokenUsage?: TokenUsage;
      startedAt?: string | null;
      finishedAt?: string | null;
    },
  ): void {
    const row = this.db.get<JobRow>(`SELECT * FROM chapter_jobs WHERE id = ?`, [jobId]);
    if (!row) return;
    this.db.run(
      `UPDATE chapter_jobs
       SET current_step = ?, status = ?, attempt_count = ?, error_code = ?, error_message = ?,
           token_usage_json = ?, started_at = ?, finished_at = ?
       WHERE id = ?`,
      [
        patch.currentStep !== undefined ? patch.currentStep : row.current_step,
        patch.status ?? row.status,
        patch.attemptCount ?? row.attempt_count,
        patch.errorCode !== undefined ? patch.errorCode : row.error_code,
        patch.errorMessage !== undefined ? patch.errorMessage : row.error_message,
        patch.tokenUsage ? JSON.stringify(patch.tokenUsage) : row.token_usage_json,
        patch.startedAt !== undefined ? patch.startedAt : row.started_at,
        patch.finishedAt !== undefined ? patch.finishedAt : row.finished_at,
        jobId,
      ],
    );
  }

  recoverInterruptedRuns(): { recoveredRuns: number; recoveredJobs: number } {
    const now = new Date().toISOString();
    let recoveredRuns = 0;
    let recoveredJobs = 0;

    this.db.transaction(() => {
      const jobRes = this.db.run(
        `UPDATE chapter_jobs
         SET status = 'failed', error_code = 'SERVER_INTERRUPTED',
             error_message = 'Tiến trình bị gián đoạn do server khởi động lại.',
             finished_at = ?
         WHERE status IN ('queued', 'running')`,
        [now],
      );
      recoveredJobs = jobRes.changes;

      const stuckRuns = this.db.all<RunRow>(
        `SELECT * FROM pipeline_runs WHERE status IN ('queued', 'running')`,
      );
      for (const run of stuckRuns) {
        const counts = this.db.get<{ completed: number; failed: number }>(
          `SELECT
            SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN status IN ('failed', 'cancelled') THEN 1 ELSE 0 END) AS failed
           FROM chapter_jobs WHERE run_id = ?`,
          [run.id],
        );
        this.db.run(
          `UPDATE pipeline_runs
           SET status = 'partial_failed', completed_chapters = ?, failed_chapters = ?, finished_at = ?
           WHERE id = ?`,
          [counts?.completed ?? 0, counts?.failed ?? 0, now, run.id],
        );
        recoveredRuns++;
      }

      const stuckChapters = this.db.all<{ id: string }>(
        `SELECT id FROM chapters WHERE status IN ('extracting', 'translating', 'qa')`,
      );
      for (const ch of stuckChapters) {
        const translated = this.db.get<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM paragraphs WHERE chapter_id = ? AND translated_text != ''`,
          [ch.id],
        );
        const nextStatus = (translated?.cnt ?? 0) > 0 ? 'failed' : 'raw';
        this.db.run(`UPDATE chapters SET status = ?, updated_at = ? WHERE id = ?`, [
          nextStatus,
          now,
          ch.id,
        ]);
      }
    });

    return { recoveredRuns, recoveredJobs };
  }
}
