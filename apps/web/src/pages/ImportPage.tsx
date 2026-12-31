import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Merge } from 'lucide-react';
import type { SegmentationMode } from '@novel-studio/shared';
import { apiFetch } from '../lib/api';

interface PreviewChapter {
  titleSource: string;
  paragraphs: string[];
  included: boolean;
}

interface PreviewResponse {
  previewId: string;
  fileName: string;
  kind: 'paste' | 'txt' | 'epub' | 'docx' | 'pdf';
  detectedEncoding: string;
  candidates: string[];
  segmentationMode: SegmentationMode;
  chapters: Array<{ titleSource: string; paragraphs: string[] }>;
  startIndex: number;
}

export function ImportPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'paste' | 'file'>('paste');
  const [pasteText, setPasteText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [chapters, setChapters] = useState<PreviewChapter[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [startIndex, setStartIndex] = useState(1);
  const [errorMsg, setErrorMsg] = useState('');

  const previewMutation = useMutation({
    mutationFn: async () => {
      if (tab === 'file') {
        if (!file) throw new Error('Chưa chọn tệp để tải lên.');
        const form = new FormData();
        form.append('file', file);
        return apiFetch<PreviewResponse>(`/api/projects/${projectId}/import/preview`, {
          method: 'POST',
          body: form,
        });
      }
      return apiFetch<PreviewResponse>(`/api/projects/${projectId}/import/preview`, {
        method: 'POST',
        body: JSON.stringify({ text: pasteText, segmentationMode: 'auto' }),
      });
    },
    onSuccess: (res) => {
      setPreview(res);
      setStartIndex(res.startIndex);
      setChapters(res.chapters.map((c) => ({ ...c, included: true })));
      setActiveIdx(0);
      setErrorMsg('');
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const reparseMutation = useMutation({
    mutationFn: (opts: { encoding?: string; segmentationMode?: SegmentationMode }) =>
      apiFetch<{
        previewId: string;
        detectedEncoding: string;
        segmentationMode: SegmentationMode;
        chapters: Array<{ titleSource: string; paragraphs: string[] }>;
      }>(`/api/import/previews/${preview!.previewId}/reparse`, {
        method: 'POST',
        body: JSON.stringify(opts),
      }),
    onSuccess: (res) => {
      setPreview((prev) =>
        prev ? { ...prev, detectedEncoding: res.detectedEncoding, segmentationMode: res.segmentationMode } : prev,
      );
      setChapters(res.chapters.map((c) => ({ ...c, included: true })));
      setActiveIdx(0);
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const commitMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ importedCount: number }>(`/api/import/previews/${preview!.previewId}/commit`, {
        method: 'POST',
        body: JSON.stringify({
          startIndex,
          segmentationMode: preview!.segmentationMode,
          chapters,
        }),
      }),
    onSuccess: () => navigate(`/projects/${projectId}/chapters`),
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const mergeWithPrev = (idx: number) => {
    if (idx <= 0) return;
    setChapters((prev) => {
      const next = [...prev];
      const merged: PreviewChapter = {
        titleSource: next[idx - 1].titleSource,
        paragraphs: [...next[idx - 1].paragraphs, next[idx].titleSource, ...next[idx].paragraphs],
        included: next[idx - 1].included,
      };
      next.splice(idx - 1, 2, merged);
      return next;
    });
    setActiveIdx(Math.max(0, idx - 1));
  };

  const splitAtParagraph = (chIdx: number, pIdx: number) => {
    if (pIdx <= 0) return;
    setChapters((prev) => {
      const target = prev[chIdx];
      const firstPart: PreviewChapter = {
        ...target,
        paragraphs: target.paragraphs.slice(0, pIdx),
      };
      const secondPart: PreviewChapter = {
        titleSource: target.paragraphs[pIdx].slice(0, 80),
        paragraphs: target.paragraphs.slice(pIdx),
        included: true,
      };
      const next = [...prev];
      next.splice(chIdx, 1, firstPart, secondPart);
      return next;
    });
  };

  const activeChapter = chapters[activeIdx];
  const includedCount = chapters.filter((c) => c.included).length;

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <h1 className="text-2xl font-bold tracking-tight mb-2">Nhập nguyên tác & Xem trước tách chương</h1>
      <p className="text-sm text-[var(--text-secondary)] mb-6">
        Hỗ trợ dán văn bản trực tiếp hoặc tải tệp TXT, EPUB, DOCX, PDF (có text layer). Mọi dữ liệu đều được xem trước trước khi lưu vào DB.
      </p>

      {errorMsg && <div className="card p-3 mb-4 border-[var(--error-fg)] bg-[var(--error-bg)] text-[var(--error-fg)] text-sm">{errorMsg}</div>}

      {!preview ? (
        <div className="card p-6 flex flex-col gap-4">
          <div className="flex gap-2">
            <button type="button" className={`btn ${tab === 'paste' ? 'btn-primary' : ''}`} onClick={() => setTab('paste')}>
              Dán văn bản
            </button>
            <button type="button" className={`btn ${tab === 'file' ? 'btn-primary' : ''}`} onClick={() => setTab('file')}>
              Tải tệp lên
            </button>
          </div>

          {tab === 'paste' ? (
            <textarea
              className="textarea font-editorial min-h-[280px]"
              placeholder="Dán 1 chương hoặc nhiều chương tại đây..."
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
            />
          ) : (
            <div className="border-2 border-dashed border-[var(--border)] rounded-lg p-10 text-center">
              <input
                type="file"
                accept=".txt,.md,.epub,.docx,.pdf"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <p className="text-xs text-[var(--text-secondary)] mt-3">
                Giới hạn 50 MB · PDF ảnh scan sẽ bị từ chối rõ ràng (không OCR).
              </p>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              className="btn btn-primary"
              disabled={previewMutation.isPending || (tab === 'paste' ? !pasteText.trim() : !file)}
              onClick={() => previewMutation.mutate()}
            >
              {previewMutation.isPending ? 'Đang phân tích...' : 'Phân tích & Xem trước'}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-mono-code text-xs badge">{preview.fileName}</span>
              {preview.kind === 'txt' && (
                <label className="flex items-center gap-1.5">
                  <span className="text-[var(--text-secondary)]">Encoding:</span>
                  <select
                    className="select w-36"
                    value={preview.detectedEncoding}
                    onChange={(e) => reparseMutation.mutate({ encoding: e.target.value })}
                  >
                    {preview.candidates.map((enc) => (
                      <option key={enc} value={enc}>{enc}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex items-center gap-1.5">
                <span className="text-[var(--text-secondary)]">Tách đoạn:</span>
                <select
                  className="select w-40"
                  value={preview.segmentationMode}
                  onChange={(e) => reparseMutation.mutate({ segmentationMode: e.target.value as SegmentationMode })}
                >
                  <option value="auto">Tự động</option>
                  <option value="blank_line">Theo dòng trống</option>
                  <option value="single_newline">Mỗi dòng 1 đoạn</option>
                </select>
              </label>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setPreview(null)}>
              Chọn nguồn khác
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 card overflow-hidden max-h-[520px] overflow-y-auto">
              <div className="p-3 bg-[var(--bg-subtle)] border-b border-[var(--border)] text-xs font-semibold uppercase text-[var(--text-secondary)]">
                Chương phát hiện ({includedCount}/{chapters.length})
              </div>
              {chapters.map((ch, idx) => (
                <div
                  key={idx}
                  className={`p-3 border-b border-[var(--border)] flex items-start gap-2 cursor-pointer ${
                    idx === activeIdx ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]'
                  }`}
                  onClick={() => setActiveIdx(idx)}
                >
                  <input
                    type="checkbox"
                    checked={ch.included}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() =>
                      setChapters((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, included: !item.included } : item)),
                      )
                    }
                  />
                  <div className="flex-1 min-w-0">
                    <input
                      className="input text-xs py-1"
                      value={ch.titleSource}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        setChapters((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, titleSource: e.target.value } : item)),
                        )
                      }
                    />
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] mt-1">
                      <span>{ch.paragraphs.length} đoạn</span>
                      {idx > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm py-0.5 px-1.5"
                          onClick={(e) => {
                            e.stopPropagation();
                            mergeWithPrev(idx);
                          }}
                        >
                          <Merge className="w-3 h-3" />
                          Gộp trên
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="lg:col-span-7 card p-4 max-h-[520px] overflow-y-auto">
              {activeChapter ? (
                <div className="flex flex-col gap-3">
                  <h3 className="font-editorial font-semibold text-base">{activeChapter.titleSource}</h3>
                  {activeChapter.paragraphs.map((p, pIdx) => (
                    <div key={pIdx} className="group flex items-start gap-2 text-sm border-b border-[var(--border)] pb-2">
                      <span className="font-mono-code text-[11px] text-[var(--text-secondary)] shrink-0 mt-1">
                        P{String(pIdx + 1).padStart(3, '0')}
                      </span>
                      <p className="font-editorial flex-1 leading-relaxed">{p}</p>
                      {pIdx > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm opacity-0 group-hover:opacity-100 shrink-0"
                          onClick={() => splitAtParagraph(activeIdx, pIdx)}
                        >
                          Tách từ đây
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[var(--text-secondary)] text-sm">Chọn một chương bên trái để xem nội dung.</p>
              )}
            </div>
          </div>

          <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm">
              <span className="text-[var(--text-secondary)]">Đánh số chương bắt đầu từ:</span>
              <input
                type="number"
                min={1}
                className="input w-24"
                value={startIndex}
                onChange={(e) => setStartIndex(Math.max(1, Number(e.target.value)))}
              />
            </label>
            <button
              type="button"
              className="btn btn-primary"
              disabled={includedCount === 0 || commitMutation.isPending}
              onClick={() => commitMutation.mutate()}
            >
              {commitMutation.isPending ? 'Đang nhập...' : `Xác nhận nhập ${includedCount} chương`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
