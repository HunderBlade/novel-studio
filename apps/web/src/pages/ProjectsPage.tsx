import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { GENRE_PRESET_LABELS, GENRE_PRESETS, type GenrePreset, type Project } from '@novel-studio/shared';
import { apiFetch } from '../lib/api';
import { confirmAction } from '../store/confirmStore';

interface ProjectSummary extends Project {
  totalChapters: number;
  translatedChapters: number;
  approvedChapters: number;
  pendingBibleCount: number;
  lastActiveChapterId: string | null;
  lastActiveChapterIndex: number | null;
  lastActiveChapterTitle: string | null;
}

export function ProjectsPage() {
  const queryClient = useQueryClient();
  const [openCreate, setOpenCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [sourceLang, setSourceLang] = useState('zh');
  const [genrePreset, setGenrePreset] = useState<GenrePreset>('tien_hiep');
  const [errorMsg, setErrorMsg] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiFetch<{ projects: ProjectSummary[] }>('/api/projects'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ project: Project }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ title, author, sourceLang, genrePreset }),
      }),
    onSuccess: () => {
      setTitle('');
      setAuthor('');
      setErrorMsg('');
      setOpenCreate(false);
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/projects/${id}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['projects'] }),
  });

  const projects = data?.projects ?? [];

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Thư viện bộ truyện</h1>
          <p className="text-[var(--text-secondary)] text-sm mt-1">
            Quản lý các tác phẩm dịch dài kỳ cục bộ với Book Bible và Pipeline 4 bước.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setOpenCreate(true)}>
          <Plus className="w-4 h-4" />
          Tạo bộ truyện mới
        </button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="card p-5 h-40 animate-pulse bg-[var(--bg-subtle)]" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="card p-12 text-center">
          <p className="text-[var(--text-secondary)] mb-4">
            Chưa có bộ truyện nào. Tạo dự án đầu tiên hoặc kiểm tra cấu hình nguồn AI.
          </p>
          <div className="flex justify-center gap-3">
            <button type="button" className="btn btn-primary" onClick={() => setOpenCreate(true)}>
              Tạo bộ truyện đầu tiên
            </button>
            <Link to="/settings" className="btn">
              Kiểm tra Cài đặt AI
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => {
            const pct = p.totalChapters > 0 ? Math.round((p.translatedChapters / p.totalChapters) * 100) : 0;
            return (
              <div key={p.id} className="card p-5 flex flex-col justify-between gap-4 hover:border-[var(--accent)] transition-colors">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to={`/projects/${p.id}/chapters`}
                      className="font-editorial text-lg font-semibold hover:text-[var(--accent)] leading-snug"
                    >
                      {p.title}
                    </Link>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger shrink-0"
                      title="Xóa bộ truyện"
                      onClick={() => {
                        void (async () => {
                          const ok = await confirmAction({
                            title: 'Xóa bộ truyện',
                            message: `Xóa bộ truyện "${p.title}" và toàn bộ chương liên quan?`,
                            confirmLabel: 'Xóa',
                            danger: true,
                          });
                          if (ok) deleteMutation.mutate(p.id);
                        })();
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {p.author && <p className="text-xs text-[var(--text-secondary)] mt-1">{p.author}</p>}
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    <span className="badge">{GENRE_PRESET_LABELS[p.genrePreset]}</span>
                    <span className="badge font-mono-code">{p.sourceLang} → {p.targetLang}</span>
                    {p.pendingBibleCount > 0 && (
                      <span className="badge badge-pending">{p.pendingBibleCount} chờ duyệt</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-2.5">
                  <div>
                    <div className="flex justify-between text-xs text-[var(--text-secondary)] mb-1.5">
                      <span>{p.translatedChapters}/{p.totalChapters} chương đã dịch</span>
                      <span>{p.approvedChapters} đã duyệt</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                      <div className="h-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  {p.lastActiveChapterId && (
                    <Link
                      to={`/projects/${p.id}/editor/${p.lastActiveChapterId}`}
                      className="btn btn-sm w-full justify-center"
                    >
                      Tiếp tục: Chương {p.lastActiveChapterIndex}
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {openCreate && (
        <div className="fixed inset-0 bg-black/45 z-50 flex items-center justify-center p-4">
          <div className="card w-full max-w-md p-6 flex flex-col gap-4">
            <h2 className="text-lg font-semibold">Tạo bộ truyện mới</h2>
            {errorMsg && <div className="badge badge-error rounded-md px-3 py-2">{errorMsg}</div>}
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-[var(--text-secondary)] font-medium">Tên truyện</span>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Đấu Phá Thương Khung" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-[var(--text-secondary)] font-medium">Tác giả</span>
              <input className="input" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Tùy chọn" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-[var(--text-secondary)] font-medium">Ngôn ngữ gốc</span>
                <select className="select" value={sourceLang} onChange={(e) => setSourceLang(e.target.value)}>
                  <option value="zh">Trung (zh)</option>
                  <option value="ja">Nhật (ja)</option>
                  <option value="ko">Hàn (ko)</option>
                  <option value="en">Anh (en)</option>
                  <option value="de">Đức (de)</option>
                  <option value="vi">Việt (vi)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-[var(--text-secondary)] font-medium">Thể loại preset</span>
                <select className="select" value={genrePreset} onChange={(e) => setGenrePreset(e.target.value as GenrePreset)}>
                  {GENRE_PRESETS.map((g) => (
                    <option key={g} value={g}>{GENRE_PRESET_LABELS[g]}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn" onClick={() => setOpenCreate(false)}>Hủy</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!title.trim() || createMutation.isPending}
                onClick={() => createMutation.mutate()}
              >
                {createMutation.isPending ? 'Đang tạo...' : 'Tạo bộ truyện'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
