import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ChapterJob, PipelineRun } from '@novel-studio/shared';
import { useUiStore } from '../store/uiStore';

export function useRunStream(runId: string | undefined, projectId?: string) {
  const queryClient = useQueryClient();
  const appendStreamDelta = useUiStore((s) => s.appendStreamDelta);
  const clearStreamBuffer = useUiStore((s) => s.clearStreamBuffer);
  const [run, setRun] = useState<PipelineRun | null>(null);
  const [jobs, setJobs] = useState<ChapterJob[]>([]);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!runId) return;
    const es = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`);

    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);

    es.addEventListener('run_snapshot', (e) => {
      const data = JSON.parse((e as MessageEvent<string>).data) as {
        run: PipelineRun;
        jobs: ChapterJob[];
      };
      setRun(data.run);
      setJobs(data.jobs);
      if (['completed', 'partial_failed', 'cancelled'].includes(data.run.status)) {
        es.close();
        setConnected(false);
      }
    });

    es.addEventListener('job_started', (e) => {
      const data = JSON.parse((e as MessageEvent<string>).data) as { jobId: string; attempt: number };
      setJobs((prev) =>
        prev.map((j) => (j.id === data.jobId ? { ...j, status: 'running', attemptCount: data.attempt } : j)),
      );
    });

    es.addEventListener('step_changed', (e) => {
      const data = JSON.parse((e as MessageEvent<string>).data) as {
        jobId: string;
        step: ChapterJob['currentStep'];
      };
      setJobs((prev) => prev.map((j) => (j.id === data.jobId ? { ...j, currentStep: data.step } : j)));
    });

    es.addEventListener('paragraph_delta', (e) => {
      const data = JSON.parse((e as MessageEvent<string>).data) as {
        jobId: string;
        deltaText: string;
      };
      appendStreamDelta(data.jobId, data.deltaText);
    });

    es.addEventListener('chapter_completed', (e) => {
      const data = JSON.parse((e as MessageEvent<string>).data) as {
        jobId: string;
        chapterId: string;
        usage: ChapterJob['tokenUsage'];
      };
      clearStreamBuffer(data.jobId);
      setJobs((prev) =>
        prev.map((j) => (j.id === data.jobId ? { ...j, status: 'completed', tokenUsage: data.usage } : j)),
      );
      if (projectId) void queryClient.invalidateQueries({ queryKey: ['chapters', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['chapter', data.chapterId] });
    });

    es.addEventListener('chapter_failed', (e) => {
      const data = JSON.parse((e as MessageEvent<string>).data) as {
        jobId: string;
        errorCode: string;
        errorMessage: string;
      };
      clearStreamBuffer(data.jobId);
      setJobs((prev) =>
        prev.map((j) =>
          j.id === data.jobId
            ? { ...j, status: 'failed', errorCode: data.errorCode, errorMessage: data.errorMessage }
            : j,
        ),
      );
    });

    es.addEventListener('bible_pending_added', () => {
      if (projectId) {
        void queryClient.invalidateQueries({ queryKey: ['bible', projectId] });
        void queryClient.invalidateQueries({ queryKey: ['projects'] });
      }
    });

    es.addEventListener('run_completed', (e) => {
      const data = JSON.parse((e as MessageEvent<string>).data) as {
        status: PipelineRun['status'];
        completedChapters: number;
        failedChapters: number;
      };
      setRun((prev) =>
        prev
          ? {
              ...prev,
              status: data.status,
              completedChapters: data.completedChapters,
              failedChapters: data.failedChapters,
            }
          : prev,
      );
      if (projectId) {
        void queryClient.invalidateQueries({ queryKey: ['runs', projectId] });
        void queryClient.invalidateQueries({ queryKey: ['chapters', projectId] });
      }
      es.close();
      setConnected(false);
    });

    es.addEventListener('run_cancelled', (e) => {
      const data = JSON.parse((e as MessageEvent<string>).data) as {
        completedChapters: number;
        cancelledChapters: number;
      };
      setRun((prev) =>
        prev
          ? {
              ...prev,
              status: 'cancelled',
              completedChapters: data.completedChapters,
              failedChapters: data.cancelledChapters,
            }
          : prev,
      );
      if (projectId) void queryClient.invalidateQueries({ queryKey: ['runs', projectId] });
      es.close();
      setConnected(false);
    });

    return () => {
      es.close();
      setConnected(false);
    };
  }, [runId, projectId, queryClient, appendStreamDelta, clearStreamBuffer]);

  return { run, jobs, connected };
}
