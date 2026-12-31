import { useEffect } from 'react';
import { Link, NavLink, Outlet, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  FileUp,
  Library,
  ListOrdered,
  Moon,
  PlayCircle,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { Project } from '@novel-studio/shared';
import { apiFetch } from '../lib/api';
import { confirmAction } from '../store/confirmStore';
import { useUiStore } from '../store/uiStore';
import { ConfirmDialog } from './ConfirmDialog';

interface ProjectSummary extends Project {
  totalChapters: number;
  translatedChapters: number;
  approvedChapters: number;
  pendingBibleCount: number;
}

export function AppShell() {
  const { projectId } = useParams();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiFetch<{ projects: ProjectSummary[] }>('/api/projects'),
  });

  const currentProject = projectsQuery.data?.projects.find((p) => p.id === projectId);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        toggleTheme();
      }
    };
    const onRequestClose = () => {
      void (async () => {
        const ok = await confirmAction({
          title: 'Đang có phiên dịch chạy dở',
          message:
            'Đóng ứng dụng lúc này sẽ dừng phiên dịch đang chạy và gộp dữ liệu SQLite an toàn. Bạn có muốn tiếp tục đóng không?',
          confirmLabel: 'Dừng & Đóng ứng dụng',
          cancelLabel: 'Ở lại',
          danger: true,
        });
        if (ok) {
          const w = window as unknown as {
            pywebview?: { api?: { confirm_close?: () => void } };
          };
          w.pywebview?.api?.confirm_close?.();
        }
      })();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('novel-studio:request-close', onRequestClose);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('novel-studio:request-close', onRequestClose);
    };
  }, [toggleTheme]);

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center justify-between gap-2 px-3 py-2 rounded-md text-[13.5px] font-medium transition-colors ${
      isActive
        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
    }`;

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <aside className="w-[240px] shrink-0 border-r border-[var(--border)] bg-[var(--bg-subtle)] flex flex-col justify-between p-3 sticky top-0 h-screen">
        <div className="flex flex-col gap-4">
          <Link to="/" className="flex items-center gap-2 px-2 py-1.5 font-bold text-[16px] tracking-tight text-[var(--accent)]">
            <BookOpen className="w-5 h-5" />
            <span>novel-studio</span>
          </Link>

          <nav className="flex flex-col gap-1">
            <NavLink to="/" end className={navClass}>
              <span className="flex items-center gap-2">
                <Library className="w-4 h-4" />
                Bộ truyện
              </span>
            </NavLink>

            {projectId && (
              <>
                <div className="px-3 pt-3 pb-1 text-[11px] uppercase tracking-wider text-[var(--text-secondary)] font-semibold truncate">
                  {currentProject?.title ?? 'Dự án đang mở'}
                </div>
                <NavLink to={`/projects/${projectId}/chapters`} className={navClass}>
                  <span className="flex items-center gap-2">
                    <ListOrdered className="w-4 h-4" />
                    Danh sách chương
                  </span>
                </NavLink>
                <NavLink to={`/projects/${projectId}/import`} className={navClass}>
                  <span className="flex items-center gap-2">
                    <FileUp className="w-4 h-4" />
                    Nhập truyện
                  </span>
                </NavLink>
                <NavLink to={`/projects/${projectId}/bible`} className={navClass}>
                  <span className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4" />
                    Sổ tay truyện
                  </span>
                  {currentProject && currentProject.pendingBibleCount > 0 && (
                    <span className="badge badge-pending">{currentProject.pendingBibleCount}</span>
                  )}
                </NavLink>
                <NavLink to={`/projects/${projectId}/prompts`} className={navClass}>
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4" />
                    Văn phong & Prompt
                  </span>
                </NavLink>
                <NavLink to={`/projects/${projectId}/runs`} className={navClass}>
                  <span className="flex items-center gap-2">
                    <PlayCircle className="w-4 h-4" />
                    Phiên dịch (Batch)
                  </span>
                </NavLink>
              </>
            )}
          </nav>
        </div>

        <div className="flex flex-col gap-1 pt-3 border-t border-[var(--border)]">
          <NavLink to="/settings" className={navClass}>
            <span className="flex items-center gap-2">
              <Settings className="w-4 h-4" />
              Cài đặt & AI
            </span>
          </NavLink>
          <button
            type="button"
            onClick={toggleTheme}
            className="flex items-center gap-2 px-3 py-2 rounded-md text-[13.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer text-left"
          >
            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            <span>{theme === 'light' ? 'Chế độ Tối' : 'Chế độ Sáng'}</span>
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 flex flex-col">
        {projectsQuery.isError && (
          <div className="bg-[var(--error-bg)] border-b border-[var(--error-fg)] text-[var(--error-fg)] px-4 py-2.5 text-sm flex flex-wrap items-center justify-between gap-2">
            <span>
              Mất kết nối tới server local — dữ liệu của bạn vẫn an toàn trong <code className="font-mono-code">data/novel-studio.db</code>. Chạy lại <code className="font-mono-code">Start-Novel-Studio.bat</code> để kết nối lại.
            </span>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => void projectsQuery.refetch()}>
              Thử kết nối lại
            </button>
          </div>
        )}
        <div className="flex-1 min-w-0">
          <Outlet />
        </div>
      </main>
      <ConfirmDialog />
    </div>
  );
}
