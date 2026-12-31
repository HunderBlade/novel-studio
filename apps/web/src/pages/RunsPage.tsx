import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Square } from 'lucide-react';
import type { PipelineRun } from '@novel-studio/shared';
import { apiFetch } from '../lib/api';
import { useRunStream } from '../lib/useRunStream';
import { useUiStore } from '../store/uiStore';

export function RunsPage() {
  const { projectId, runId } = useParams<{ projectId: string; runId?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const streamingBuffers = useUiStore((s) => s.streamingBuffers);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const runsQuery = useQuery({
    queryKey: ['runs', projectId],
    queryFn: () => apiFetch<{ runs: PipelineRun[] }>(`/api/projects/${projectId}/runs`),
    enabled: Boolean(projectId),
  });

  const activeRunId = runId ?? runsQuery.data?.runs[0]?.id;
  const { run, jobs, connected } = useRunStream(activeRunId, projectId);

  const cancelRunMutation = useMutation({
    mutationFn: () => apiFetch(`/api/runs/${activeRunId}/cancel`, { method: 'POST' }),
  });

  const cancelJobMutation = useMutation({
    mutationFn: (jobId: string) =>
      apiFetch(`/api/runs/${activeRunId}/jobs/${jobId}/cancel`, { method: 'POST' }),
  });

  const retryFailedMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ run: PipelineRun }>(`/api/runs/${activeRunId}/retry-failed`, { method: 'POST' }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['runs', projectId] });
      navigate(`/projects/${projectId}/runs/${res.run.id}`);
    },
  });

  const pct =
    run && run.totalChapters > 0
      ? Math.round(((run.completedChapters + run.failedChapters) / run.totalChapters) * 100)
      : 0;

  const liveJob = jobs.find((j) => j.id === selectedJobId) ?? jobs.find((j) => j.status === 'running');
  const liveText = liveJob ? streamingBuffers[liveJob.id] ?? '' : '';

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Theo dõi phiên dịch (Batch Monitor)</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            SSE realtime: {connected ? 'Đang kết nối' : 'Ngắt / đã hoàn tất'}
          </p>
        </div>
        {run && (
          <div className="flex gap-2">
            {(run.status === 'running' || run.status === 'queued') && (
              <button type="button" className="btn btn-danger" onClick={() => cancelRunMutation.mutate()}>
                <Square className="w-3.5 h-3.5" /> Hủy phiên
              </button>
            )}
            {run.failedChapters > 0 && run.status !== 'running' && (
              <button type="button" className="btn btn-primary" onClick={() => retryFailedMutation.mutate()}>
                <RotateCcw className="w-3.5 h-3.5" /> Chạy lại chương lỗi
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 card p-3 flex flex-col gap-1.5 max-h-[600px] overflow-y-auto">
          <div className="px-2 py-1 text-xs font-semibold uppercase text-[var(--text-secondary)]">
            Lịch sử phiên dịch
          </div>
          {(runsQuery.data?.runs ?? []).length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] p-2">Chưa có phiên dịch nào.</p>
          ) : (
            (runsQuery.data?.runs ?? []).map((r) => (
              <Link
                key={r.id}
                to={`/projects/${projectId}/runs/${r.id}`}
                className={`p-2.5 rounded-md border text-xs flex flex-col gap-1 ${
                  r.id === activeRunId
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <div className="flex justify-between items-center">
                  <span className="font-mono-code">{r.mode}</span>
                  <span className={`badge ${r.status === 'completed' ? 'badge-approved' : r.status === 'partial_failed' ? 'badge-failed' : ''}`}>
                    {r.status}
                  </span>
                </div>
                <div className="text-[var(--text-secondary)]">
                  {r.completedChapters}/{r.totalChapters} hoàn tất · {r.failedChapters} lỗi
                </div>
              </Link>
            ))
          )}
        </div>

        <div className="lg:col-span-8 flex flex-col gap-4">
          {run ? (
            <>
              <div className="card p-4">
                <div className="flex justify-between text-sm mb-2">
                  <span>Tiến độ: {run.completedChapters}/{run.totalChapters} xong · {run.failedChapters} lỗi</span>
                  <span className="font-mono-code">{pct}%</span>
                </div>
                <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${pct}%` }} />
                </div>
              </div>

              <div className="card overflow-hidden">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border)] text-xs uppercase text-[var(--text-secondary)]">
                      <th className="p-3">Chương</th>
                      <th className="p-3">Bước</th>
                      <th className="p-3">Trạng thái</th>
                      <th className="p-3">Token</th>
                      <th className="p-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map((j) => (
                      <tr
                        key={j.id}
                        className="border-b border-[var(--border)] cursor-pointer hover:bg-[var(--bg-subtle)]"
                        onClick={() => setSelectedJobId(j.id)}
                      >
                        <td className="p-3">
                          <Link
                            to={`/projects/${projectId}/editor/${j.chapterId}`}
                            className="font-editorial hover:text-[var(--accent)]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {j.chapterIndex ? `#${j.chapterIndex} ` : ''}{j.chapterTitle || j.chapterId}
                          </Link>
                          {j.errorMessage && (
                            <div className="text-xs text-[var(--error-fg)] mt-0.5">
                              [{j.errorCode}] {j.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="p-3 font-mono-code text-xs">{j.currentStep ?? '-'}</td>
                        <td className="p-3">
                          <span className={`badge ${j.status === 'completed' ? 'badge-approved' : j.status === 'failed' ? 'badge-failed' : j.status === 'running' ? 'badge-review' : ''}`}>
                            {j.status}
                          </span>
                        </td>
                        <td className="p-3 font-mono-code text-xs text-[var(--text-secondary)]">
                          {j.tokenUsage.totalTokens}
                        </td>
                        <td className="p-3 text-right">
                          {j.status === 'running' && (
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={(e) => {
                                e.stopPropagation();
                                cancelJobMutation.mutate(j.id);
                              }}
                            >
                              Hủy
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {liveJob && (
                <div className="card p-4">
                  <div className="text-xs font-semibold uppercase text-[var(--text-secondary)] mb-2">
                    Live Streaming Preview — {liveJob.chapterTitle || liveJob.chapterId}
                  </div>
                  <pre className="font-editorial text-sm whitespace-pre-wrap max-h-60 overflow-y-auto text-[var(--text-primary)] m-0">
                    {liveText || '(Đang chờ output...)'}
                  </pre>
                </div>
              )}
            </>
          ) : (
            <div className="card p-8 text-center text-[var(--text-secondary)]">
              Chọn các chương ở màn hình Danh sách chương để bắt đầu dịch.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
