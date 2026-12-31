import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileUp, Play, Trash2 } from 'lucide-react';
import type { Chapter, ChapterStatus, ExportFormat, ExportRawStrategy, ExportTitleMode, PipelineRunMode } from '@novel-studio/shared';
import { apiFetch } from '../lib/api';
import { confirmAction } from '../store/confirmStore';

interface ChapterItem extends Chapter {
  qaFlagCount: number;
  editedCount: number;
}

const STATUS_LABELS: Record<ChapterStatus, string> = {
  raw: 'Chưa dịch',
  extracting: 'Đang phân tích',
  translating: 'Đang dịch',
  qa: 'Đang QA',
  review: 'Chờ duyệt',
  approved: 'Đã duyệt',
  failed: 'Lỗi',
};

export function ChaptersPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchOpen, setBatchOpen] = useState(false);
  const [mode, setMode] = useState<PipelineRunMode>('sequential');
  const [concurrency, setConcurrency] = useState(2);
  const [runExtract, setRunExtract] = useState(true);
  const [runQa, setRunQa] = useState(true);
  const [overwriteUserEdits, setOverwriteUserEdits] = useState(false);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('epub');
  const [titleMode, setTitleMode] = useState<ExportTitleMode>('translated_only');
  const [includeToc, setIncludeToc] = useState(true);
  const [rawStrategy, setRawStrategy] = useState<ExportRawStrategy>('skip_raw');
  const [exportResult, setExportResult] = useState<{ fileName: string; downloadUrl: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['chapters', projectId, statusFilter, search],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set('status', statusFilter);
      if (search.trim()) qs.set('q', search.trim());
      return apiFetch<{ chapters: ChapterItem[] }>(`/api/projects/${projectId}/chapters?${qs.toString()}`);
    },
    enabled: Boolean(projectId),
  });

  const chapters = data?.chapters ?? [];

  const startRunMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ run: { id: string } }>(`/api/projects/${projectId}/runs`, {
        method: 'POST',
        body: JSON.stringify({
          chapterIds: selectedIds,
          mode,
          concurrency: mode === 'sequential' ? 1 : concurrency,
          runExtract,
          runQa,
          overwriteUserEdits,
        }),
      }),
    onSuccess: (res) => {
      setBatchOpen(false);
      navigate(`/projects/${projectId}/runs/${res.run.id}`);
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const exportMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ fileName: string; downloadUrl: string }>(`/api/projects/${projectId}/export`, {
        method: 'POST',
        body: JSON.stringify({
          format: exportFormat,
          chapterIds: selectedIds.length > 0 ? selectedIds : undefined,
          titleMode,
          includeToc,
          rawStrategy,
        }),
      }),
    onSuccess: (res) => {
      setExportResult(res);
      setErrorMsg('');
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const deleteChapterMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/chapters/${id}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['chapters', projectId] }),
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === chapters.length) setSelectedIds([]);
    else setSelectedIds(chapters.map((c) => c.id));
  };

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Danh sách chương</h1>
        <div className="flex items-center gap-2">
          <Link to={`/projects/${projectId}/import`} className="btn">
            <FileUp className="w-4 h-4" />
            Nhập chương
          </Link>
          <button type="button" className="btn" onClick={() => { setExportResult(null); setExportOpen(true); }}>
            <Download className="w-4 h-4" />
            Xuất sách
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={selectedIds.length === 0}
            onClick={() => { setErrorMsg(''); setBatchOpen(true); }}
          >
            <Play className="w-4 h-4" />
            Dịch đã chọn ({selectedIds.length})
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 mb-4">
        <input
          className="input max-w-xs"
          placeholder="Tìm theo tiêu đề hoặc nội dung (FTS5)..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select max-w-[180px]" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>

      <div className="card overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-[var(--text-secondary)]">Đang tải danh sách chương...</div>
        ) : chapters.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-[var(--text-secondary)] mb-4">Chưa có chương nào trong bộ truyện này.</p>
            <Link to={`/projects/${projectId}/import`} className="btn btn-primary">
              Nhập nguyên tác đầu tiên
            </Link>
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border)] text-xs uppercase text-[var(--text-secondary)]">
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    checked={chapters.length > 0 && selectedIds.length === chapters.length}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th className="p-3 w-16">#</th>
                <th className="p-3">Tiêu đề</th>
                <th className="p-3 w-32">Trạng thái</th>
                <th className="p-3 w-28">Số từ (Gốc/Dịch)</th>
                <th className="p-3 w-28">QA / Sửa tay</th>
                <th className="p-3 w-28 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {chapters.map((ch) => (
                <tr key={ch.id} className="border-b border-[var(--border)] hover:bg-[var(--bg-subtle)]">
                  <td className="p-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(ch.id)}
                      onChange={() => toggleSelect(ch.id)}
                    />
                  </td>
                  <td className="p-3 font-mono-code text-[var(--text-secondary)]">{ch.chapterIndex}</td>
                  <td className="p-3">
                    <Link
                      to={`/projects/${projectId}/editor/${ch.id}`}
                      className="font-editorial font-medium hover:text-[var(--accent)]"
                    >
                      {ch.titleTranslated || ch.titleSource}
                    </Link>
                    {ch.titleTranslated && (
                      <div className="text-xs text-[var(--text-secondary)] truncate max-w-md">{ch.titleSource}</div>
                    )}
                  </td>
                  <td className="p-3">
                    <span
                      className={`badge ${
                        ch.status === 'approved'
                          ? 'badge-approved'
                          : ch.status === 'review'
                            ? 'badge-review'
                            : ch.status === 'failed'
                              ? 'badge-failed'
                              : ''
                      }`}
                    >
                      {STATUS_LABELS[ch.status]}
                    </span>
                  </td>
                  <td className="p-3 font-mono-code text-xs text-[var(--text-secondary)]">
                    {ch.wordCountSource} / {ch.wordCountTranslated}
                  </td>
                  <td className="p-3">
                    <div className="flex gap-1">
                      {ch.qaFlagCount > 0 && <span className="badge badge-error">{ch.qaFlagCount} QA</span>}
                      {ch.editedCount > 0 && <span className="badge badge-approved">{ch.editedCount} sửa</span>}
                    </div>
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <Link to={`/projects/${projectId}/editor/${ch.id}`} className="btn btn-sm">
                        Biên tập
                      </Link>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => {
                          void (async () => {
                            const ok = await confirmAction({
                              title: 'Xóa chương',
                              message: `Xóa chương "${ch.titleSource}"?`,
                              confirmLabel: 'Xóa',
                              danger: true,
                            });
                            if (ok) deleteChapterMutation.mutate(ch.id);
                          })();
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {batchOpen && (
        <div className="fixed inset-0 bg-black/45 z-50 flex items-center justify-center p-4">
          <div className="card w-full max-w-md p-6 flex flex-col gap-4">
            <h2 className="text-lg font-semibold">Khởi chạy phiên dịch ({selectedIds.length} chương)</h2>
            {errorMsg && <div className="badge badge-error rounded-md px-3 py-2">{errorMsg}</div>}
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-[var(--text-secondary)] font-medium">Chế độ chạy</span>
              <select className="select" value={mode} onChange={(e) => setMode(e.target.value as PipelineRunMode)}>
                <option value="sequential">Tuần tự (1 luồng — giữ rolling summary & mạch truyện)</option>
                <option value="parallel">Song song (2–10 luồng — dùng Book Bible hiện có)</option>
              </select>
            </label>
            {mode === 'parallel' && (
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-[var(--text-secondary)] font-medium">Số luồng song song (2–10)</span>
                <input
                  type="number"
                  min={2}
                  max={10}
                  className="input"
                  value={concurrency}
                  onChange={(e) => setConcurrency(Number(e.target.value))}
                />
                <span className="text-xs text-[var(--pending-fg)]">
                  Gợi ý: với truyện mới nên chạy tuần tự 1–3 chương đầu để khóa Book Bible trước.
                </span>
              </label>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={runExtract} onChange={(e) => setRunExtract(e.target.checked)} />
              Bật bước Phân tích & trích xuất Book Bible (extract)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={runQa} onChange={(e) => setRunQa(e.target.checked)} />
              Bật bước Tự kiểm tra chất lượng (qa)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={overwriteUserEdits}
                onChange={(e) => setOverwriteUserEdits(e.target.checked)}
              />
              Ghi đè cả đoạn đã sửa tay (sẽ lưu bản cũ vào edit_history)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn" onClick={() => setBatchOpen(false)}>Hủy</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={startRunMutation.isPending}
                onClick={() => startRunMutation.mutate()}
              >
                {startRunMutation.isPending ? 'Đang khởi chạy...' : 'Bắt đầu dịch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {exportOpen && (
        <div className="fixed inset-0 bg-black/45 z-50 flex items-center justify-center p-4">
          <div className="card w-full max-w-md p-6 flex flex-col gap-4">
            <h2 className="text-lg font-semibold">
              Xuất bản dịch {selectedIds.length > 0 ? `(${selectedIds.length} chương đã chọn)` : '(toàn bộ truyện)'}
            </h2>
            {errorMsg && <div className="badge badge-error rounded-md px-3 py-2">{errorMsg}</div>}
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-[var(--text-secondary)] font-medium">Định dạng</span>
                <select className="select" value={exportFormat} onChange={(e) => setExportFormat(e.target.value as ExportFormat)}>
                  <option value="epub">EPUB 3</option>
                  <option value="pdf">PDF (Unicode tiếng Việt)</option>
                  <option value="docx">DOCX (Word)</option>
                  <option value="txt">TXT (UTF-8)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-[var(--text-secondary)] font-medium">Tiêu đề chương</span>
                <select className="select" value={titleMode} onChange={(e) => setTitleMode(e.target.value as ExportTitleMode)}>
                  <option value="translated_only">Chỉ tiếng Việt</option>
                  <option value="bilingual">Song ngữ</option>
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-[var(--text-secondary)] font-medium">Chương chưa dịch</span>
              <select className="select" value={rawStrategy} onChange={(e) => setRawStrategy(e.target.value as ExportRawStrategy)}>
                <option value="skip_raw">Bỏ qua chương chưa dịch</option>
                <option value="include_source_fallback">Kèm nguyên tác tạm</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={includeToc} onChange={(e) => setIncludeToc(e.target.checked)} />
              Tạo mục lục tự động (TOC)
            </label>
            {exportResult && (
              <div className="p-3 rounded-md bg-[var(--approved-bg)] text-[var(--approved-fg)] text-sm flex items-center justify-between">
                <span className="truncate font-mono-code text-xs">{exportResult.fileName}</span>
                <a className="btn btn-sm btn-primary ml-2 shrink-0" href={exportResult.downloadUrl}>
                  Tải về
                </a>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn" onClick={() => setExportOpen(false)}>Đóng</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={exportMutation.isPending}
                onClick={() => exportMutation.mutate()}
              >
                {exportMutation.isPending ? 'Đang xuất...' : 'Xuất tệp'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
