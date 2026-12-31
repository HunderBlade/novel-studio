import type { ChapterJob, PipelineRun, TokenUsage } from './domain.js';
import type { ChapterStatus, PipelineRunStatus, PipelineStep } from '../types/enums.js';

export type SSEEventPayload =
  | {
      event: 'run_snapshot';
      data: { run: PipelineRun; jobs: ChapterJob[] };
    }
  | {
      event: 'job_started';
      data: { jobId: string; chapterId: string; attempt: number };
    }
  | {
      event: 'step_changed';
      data: { jobId: string; chapterId: string; step: PipelineStep };
    }
  | {
      event: 'paragraph_delta';
      data: { jobId: string; chapterId: string; chunkIndex: number; deltaText: string };
    }
  | {
      event: 'chapter_completed';
      data: {
        jobId: string;
        chapterId: string;
        chapterStatus: ChapterStatus;
        qaFlagCount: number;
        usage: TokenUsage;
      };
    }
  | {
      event: 'chapter_failed';
      data: {
        jobId: string;
        chapterId: string;
        errorCode: string;
        errorMessage: string;
        retryable: boolean;
      };
    }
  | {
      event: 'bible_pending_added';
      data: { projectId: string; addedEntries: number; addedPronouns: number };
    }
  | {
      event: 'run_completed';
      data: {
        runId: string;
        status: PipelineRunStatus;
        completedChapters: number;
        failedChapters: number;
      };
    }
  | {
      event: 'run_cancelled';
      data: { runId: string; completedChapters: number; cancelledChapters: number };
    };
