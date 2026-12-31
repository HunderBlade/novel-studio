import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, BookPlus, Check, CheckCircle2, History, Lock, Pencil, Play, ShieldAlert, Trash2 } from 'lucide-react';
import {
  BIBLE_CATEGORIES,
  type BibleCategory,
  type BibleEntry,
  type BibleStatus,
  type Chapter,
  type EditHistory,
  type Paragraph,
  type PronounRule,
  type QAFlag,
} from '@novel-studio/shared';
import { apiFetch } from '../lib/api';
import { confirmAction } from '../store/confirmStore';
import { useUiStore } from '../store/uiStore';

interface ChapterDetailResponse {
  chapter: Chapter;
  paragraphs: Paragraph[];
  qaFlags: QAFlag[];
  prevChapterId: string | null;
  nextChapterId: string | null;
}

const FLAG_LABELS: Record<QAFlag['flagType'], string> = {
  term_mismatch: 'Lệch thuật ngữ',
  pronoun_drift: 'Loạn xưng hô',
  omission: 'Sót ý',
  awkward_style: 'Văn phong cứng',
  untranslated: 'Chưa dịch',
};

function isCaretAtVisualEdge(el: HTMLTextAreaElement, edge: 'top' | 'bottom'): boolean {
  if (el.selectionStart !== el.selectionEnd) return false;
  if (edge === 'top' && el.selectionStart === 0) return true;
  if (edge === 'bottom' && el.selectionStart === el.value.length) return true;

  const style = window.getComputedStyle(el);
  const lineHeight = parseFloat(style.lineHeight) || (parseFloat(style.fontSize) || 16) * 1.625;
  if (el.scrollHeight <= lineHeight * 1.6) return true;

  const mirror = document.createElement('div');
  mirror.style.position = 'fixed';
  mirror.style.visibility = 'hidden';
  mirror.style.pointerEvents = 'none';
  mirror.style.top = '-9999px';
  mirror.style.left = '-9999px';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.overflowWrap = 'break-word';
  mirror.style.wordBreak = 'break-word';
  mirror.style.boxSizing = 'border-box';
  mirror.style.width = `${el.clientWidth}px`;
  mirror.style.font = style.font;
  mirror.style.lineHeight = style.lineHeight;
  mirror.style.letterSpacing = style.letterSpacing;
  mirror.style.padding = style.padding;

  const marker = document.createElement('span');
  marker.textContent = '\u200b';

  mirror.appendChild(document.createTextNode(el.value.slice(0, el.selectionStart)));
  mirror.appendChild(marker);
  mirror.appendChild(document.createTextNode(el.value.slice(el.selectionStart)));
  document.body.appendChild(mirror);

  const markerTop = marker.offsetTop;
  const totalHeight = mirror.scrollHeight;
  mirror.remove();

  return edge === 'top' ? markerTop < lineHeight * 0.5 : markerTop >= totalHeight - lineHeight * 1.5;
}

interface InlineParagraphEditorProps {
  value: string;
  fontSize: number;
  placeholder: string;
  registerRef: (el: HTMLTextAreaElement | null) => void;
  onFocus: () => void;
  onChange: (value: string) => void;
  onBlur: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
}

function InlineParagraphEditor({
  value,
  fontSize,
  placeholder,
  registerRef,
  onFocus,
  onChange,
  onBlur,
  onKeyDown,
}: InlineParagraphEditorProps) {
  const innerRef = useRef<HTMLTextAreaElement | null>(null);

  const syncHeight = useCallback(() => {
    const el = innerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(28, el.scrollHeight)}px`;
  }, []);

  useLayoutEffect(() => {
    syncHeight();
  }, [value, fontSize, syncHeight]);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      syncHeight();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [syncHeight]);

  return (
    <textarea
      ref={(el) => {
        innerRef.current = el;
        registerRef(el);
      }}
      rows={1}
      spellCheck={false}
      className="editor-inline-textarea"
      style={{ fontSize: `${fontSize}px` }}
      value={value}
      placeholder={placeholder}
      onClick={(e) => e.stopPropagation()}
      onFocus={onFocus}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    />
  );
}

export function EditorPage() {
  const { projectId, chapterId } = useParams<{ projectId: string; chapterId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const qaFilterOnly = useUiStore((s) => s.qaFilterOnly);
  const setQaFilterOnly = useUiStore((s) => s.setQaFilterOnly);
  const editorFontSize = useUiStore((s) => s.editorFontSize);

  const [activeIndex, setActiveIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerTab, setDrawerTab] = useState<'bible' | 'history'>('bible');
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncKind, setSyncKind] = useState<'entry' | 'pronoun'>('entry');
  const [syncSource, setSyncSource] = useState('');
  const [syncTarget, setSyncTarget] = useState('');
  const [syncCategory, setSyncCategory] = useState<BibleCategory>('character');
  const [proSpeaker, setProSpeaker] = useState('');
  const [proListener, setProListener] = useState('');
  const [proSelf, setProSelf] = useState('');
  const [proAddr, setProAddr] = useState('');
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [entryDraft, setEntryDraft] = useState<{
    sourceTerm: string;
    targetTerm: string;
    category: BibleCategory;
    aliases: string;
    notes: string;
    status: BibleStatus;
  }>({ sourceTerm: '', targetTerm: '', category: 'term', aliases: '', notes: '', status: 'pending' });
  const [editingPronounId, setEditingPronounId] = useState<string | null>(null);
  const [pronounDraft, setPronounDraft] = useState<{
    speakerSelf: string;
    listenerAddress: string;
    contextNote: string;
    status: BibleStatus;
  }>({ speakerSelf: '', listenerAddress: '', contextNote: '', status: 'pending' });
  const [toast, setToast] = useState('');
  const draftsRef = useRef<Record<string, string>>({});
  const timersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const textareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  useEffect(() => {
    draftsRef.current = {};
    setDrafts({});
    Object.values(timersRef.current).forEach(clearTimeout);
    timersRef.current = {};
  }, [chapterId]);

  useEffect(() => {
    return () => {
      Object.values(timersRef.current).forEach(clearTimeout);
      timersRef.current = {};
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2400);
  }, []);

  const detailQuery = useQuery({
    queryKey: ['chapter', chapterId],
    queryFn: () => apiFetch<ChapterDetailResponse>(`/api/chapters/${chapterId}`),
    enabled: Boolean(chapterId),
  });

  const bibleQuery = useQuery({
    queryKey: ['bible', projectId],
    queryFn: () => apiFetch<{ entries: BibleEntry[] }>(`/api/projects/${projectId}/bible`),
    enabled: Boolean(projectId),
  });

  const pronounQuery = useQuery({
    queryKey: ['pronouns', projectId],
    queryFn: () => apiFetch<{ rules: PronounRule[] }>(`/api/projects/${projectId}/pronouns`),
    enabled: Boolean(projectId),
  });

  const paragraphs = detailQuery.data?.paragraphs ?? [];
  const qaFlags = detailQuery.data?.qaFlags ?? [];
  const chapter = detailQuery.data?.chapter;

  const visibleParagraphs = qaFilterOnly
    ? paragraphs.filter((p) => qaFlags.some((f) => f.paragraphId === p.id && !f.resolved))
    : paragraphs;

  const activeParagraph = visibleParagraphs[activeIndex];

  const historyQuery = useQuery({
    queryKey: ['history', activeParagraph?.id],
    queryFn: () => apiFetch<{ history: EditHistory[] }>(`/api/paragraphs/${activeParagraph!.id}/history`),
    enabled: Boolean(activeParagraph?.id && drawerOpen && drawerTab === 'history'),
  });

  const saveParagraphMutation = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      apiFetch<{ paragraph: Paragraph }>(`/api/paragraphs/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ translatedText: text }),
      }),
    onMutate: () => setSaveState('saving'),
    onSuccess: (data, variables) => {
      queryClient.setQueryData<ChapterDetailResponse>(['chapter', chapterId], (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          paragraphs: prev.paragraphs.map((p) => (p.id === data.paragraph.id ? data.paragraph : p)),
        };
      });
      if (draftsRef.current[variables.id] === variables.text) {
        delete draftsRef.current[variables.id];
      }
      setDrafts((prev) => {
        if (prev[variables.id] !== variables.text) return prev;
        const next = { ...prev };
        delete next[variables.id];
        return next;
      });
      setSaveState('saved');
      void queryClient.invalidateQueries({ queryKey: ['chapter', chapterId] });
      void queryClient.invalidateQueries({ queryKey: ['history', variables.id] });
    },
    onError: () => setSaveState('error'),
  });

  const flushDraft = useCallback(
    (id: string) => {
      const timer = timersRef.current[id];
      if (timer) {
        clearTimeout(timer);
        delete timersRef.current[id];
      }
      const text = draftsRef.current[id];
      if (text === undefined) return;
      const orig = paragraphs.find((p) => p.id === id);
      if (orig && text !== orig.translatedText) {
        saveParagraphMutation.mutate({ id, text });
      }
    },
    [paragraphs, saveParagraphMutation],
  );

  const cancelDraft = useCallback((id: string) => {
    const timer = timersRef.current[id];
    if (timer) {
      clearTimeout(timer);
      delete timersRef.current[id];
    }
    delete draftsRef.current[id];
    setDrafts((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const scheduleSave = (id: string, text: string) => {
    draftsRef.current[id] = text;
    setDrafts((prev) => ({ ...prev, [id]: text }));
    setSaveState('saving');
    const prevTimer = timersRef.current[id];
    if (prevTimer) clearTimeout(prevTimer);
    timersRef.current[id] = setTimeout(() => {
      delete timersRef.current[id];
      saveParagraphMutation.mutate({ id, text });
    }, 600);
  };

  const approveMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/chapters/${chapterId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'approved' }),
      }),
    onSuccess: () => {
      showToast('Đã duyệt chương.');
      void queryClient.invalidateQueries({ queryKey: ['chapter', chapterId] });
      if (detailQuery.data?.nextChapterId) {
        navigate(`/projects/${projectId}/editor/${detailQuery.data.nextChapterId}`);
      }
    },
  });

  const runChapterMutation = useMutation({
    mutationFn: (onlyStep?: 'qa' | 'translate') =>
      apiFetch<{ run: { id: string } }>(`/api/projects/${projectId}/runs`, {
        method: 'POST',
        body: JSON.stringify({
          chapterIds: [chapterId],
          mode: 'sequential',
          concurrency: 1,
          runExtract: onlyStep ? false : true,
          runQa: onlyStep === 'translate' ? false : true,
          overwriteUserEdits: false,
          onlyStep,
        }),
      }),
    onSuccess: (res) => navigate(`/projects/${projectId}/runs/${res.run.id}`),
  });

  const updateFlagMutation = useMutation({
    mutationFn: ({ flagId, resolved, applyFix }: { flagId: string; resolved?: boolean; applyFix?: boolean }) =>
      apiFetch(`/api/qa-flags/${flagId}`, {
        method: 'PATCH',
        body: JSON.stringify({ resolved, applyFix }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['chapter', chapterId] });
      showToast('Đã cập nhật cảnh báo QA.');
    },
  });

  const restoreHistoryMutation = useMutation({
    mutationFn: ({ paragraphId, historyId }: { paragraphId: string; historyId: string }) =>
      apiFetch(`/api/paragraphs/${paragraphId}/restore-history`, {
        method: 'POST',
        body: JSON.stringify({ historyId }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['chapter', chapterId] });
      void queryClient.invalidateQueries({ queryKey: ['history', activeParagraph?.id] });
      showToast('Đã khôi phục phiên bản trước.');
    },
  });

  const syncBibleMutation = useMutation({
    mutationFn: () => {
      if (syncKind === 'entry') {
        return apiFetch(`/api/projects/${projectId}/bible`, {
          method: 'POST',
          body: JSON.stringify({
            category: syncCategory,
            sourceTerm: syncSource,
            targetTerm: syncTarget,
            status: 'locked',
          }),
        });
      }
      return apiFetch(`/api/projects/${projectId}/pronouns`, {
        method: 'POST',
        body: JSON.stringify({
          speaker: proSpeaker,
          listener: proListener,
          speakerSelf: proSelf,
          listenerAddress: proAddr,
          status: 'locked',
        }),
      });
    },
    onSuccess: () => {
      setSyncOpen(false);
      setDrawerOpen(true);
      setDrawerTab('bible');
      void queryClient.invalidateQueries({ queryKey: ['bible', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['pronouns', projectId] });
      showToast('Đã thêm và khóa vào Book Bible.');
    },
    onError: (err: Error) => showToast(err.message),
  });

  const updateBibleEntryMutation = useMutation({
    mutationFn: ({
      entryId,
      patch,
    }: {
      entryId: string;
      patch: {
        sourceTerm?: string;
        targetTerm?: string;
        category?: BibleCategory;
        aliases?: string[];
        notes?: string;
        status?: BibleStatus;
      };
    }) =>
      apiFetch(`/api/bible/${entryId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      setEditingEntryId(null);
      void queryClient.invalidateQueries({ queryKey: ['bible', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      showToast('Đã cập nhật thuật ngữ.');
    },
    onError: (err: Error) => showToast(err.message),
  });

  const deleteBibleEntryMutation = useMutation({
    mutationFn: (entryId: string) => apiFetch(`/api/bible/${entryId}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bible', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      showToast('Đã xóa thuật ngữ.');
    },
    onError: (err: Error) => showToast(err.message),
  });

  const updatePronounMutation = useMutation({
    mutationFn: ({
      ruleId,
      patch,
    }: {
      ruleId: string;
      patch: {
        speakerSelf?: string;
        listenerAddress?: string;
        contextNote?: string;
        status?: BibleStatus;
      };
    }) =>
      apiFetch(`/api/pronouns/${ruleId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      setEditingPronounId(null);
      void queryClient.invalidateQueries({ queryKey: ['pronouns', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      showToast('Đã cập nhật quy tắc xưng hô.');
    },
    onError: (err: Error) => showToast(err.message),
  });

  const openSyncModal = useCallback(() => {
    const sel = window.getSelection()?.toString().trim() ?? '';
    setSyncSource(sel);
    setSyncTarget('');
    setSyncOpen(true);
  }, []);

  const moveToParagraph = useCallback(
    (nextIdx: number, focusTextarea: boolean, caretEdge: 'start' | 'end' = 'start') => {
      if (visibleParagraphs.length === 0) return;
      const clamped = Math.max(0, Math.min(visibleParagraphs.length - 1, nextIdx));
      const target = visibleParagraphs[clamped];
      if (!target) return;
      setActiveIndex(clamped);
      rowRefs.current.get(target.id)?.scrollIntoView({ block: 'nearest' });
      if (focusTextarea) {
        const ta = textareaRefs.current.get(target.id);
        if (ta) {
          ta.focus();
          const pos = caretEdge === 'end' ? ta.value.length : 0;
          ta.setSelectionRange(pos, pos);
        }
      }
    },
    [visibleParagraphs],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName ?? '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        openSyncModal();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        approveMutation.mutate();
        return;
      }
      if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        const isParagraphTa = Boolean(
          document.activeElement?.classList.contains('editor-inline-textarea'),
        );
        if (isParagraphTa && activeParagraph) {
          flushDraft(activeParagraph.id);
        }
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        moveToParagraph(
          activeIndex + delta,
          isParagraphTa,
          e.key === 'ArrowDown' ? 'start' : 'end',
        );
        return;
      }
      if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        for (let i = 1; i <= visibleParagraphs.length; i++) {
          const nextIdx = (activeIndex + i) % Math.max(1, visibleParagraphs.length);
          const candidate = visibleParagraphs[nextIdx];
          if (candidate && qaFlags.some((f) => f.paragraphId === candidate.id && !f.resolved)) {
            moveToParagraph(nextIdx, false);
            return;
          }
        }
        showToast('Không còn QA Flag chưa xử lý.');
        return;
      }
      if (e.key === 'Escape') {
        setSyncOpen(false);
        return;
      }
      if (typing) return;
      const noMods = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
      if ((noMods && e.key === 'ArrowDown') || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        moveToParagraph(activeIndex + 1, false);
      } else if ((noMods && e.key === 'ArrowUp') || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        moveToParagraph(activeIndex - 1, false);
      } else if (e.key.toLowerCase() === 'e' && activeParagraph) {
        e.preventDefault();
        textareaRefs.current.get(activeParagraph.id)?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, activeParagraph, approveMutation, flushDraft, moveToParagraph, openSyncModal, qaFlags, showToast, visibleParagraphs]);

  if (detailQuery.isLoading) {
    return <div className="p-8 text-[var(--text-secondary)]">Đang tải bàn biên tập...</div>;
  }
  if (!chapter) {
    return <div className="p-8 text-[var(--error-fg)]">Không tìm thấy chương.</div>;
  }

  const editedCount = paragraphs.filter((p) => p.isEditedByUser).length;
  const openFlagCount = qaFlags.filter((f) => !f.resolved).length;

  return (
    <div className="flex flex-col min-h-screen">
      <header className="sticky top-0 z-20 min-h-[54px] px-4 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link to={`/projects/${projectId}/chapters`} className="btn btn-sm">
            <ArrowLeft className="w-3.5 h-3.5" />
          </Link>
          <span className="font-editorial font-semibold text-base truncate max-w-sm">
            {chapter.titleTranslated || chapter.titleSource}
          </span>
          <span className={`badge ${chapter.status === 'approved' ? 'badge-approved' : chapter.status === 'review' ? 'badge-review' : ''}`}>
            {chapter.status}
          </span>
          <span className="text-xs text-[var(--text-secondary)]">
            {saveState === 'saving' ? 'Đang lưu...' : saveState === 'error' ? 'Lỗi lưu' : 'Đã lưu'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {detailQuery.data?.prevChapterId && (
            <Link to={`/projects/${projectId}/editor/${detailQuery.data.prevChapterId}`} className="btn btn-sm">
              <ArrowLeft className="w-3.5 h-3.5" />
            </Link>
          )}
          {detailQuery.data?.nextChapterId && (
            <Link to={`/projects/${projectId}/editor/${detailQuery.data.nextChapterId}`} className="btn btn-sm">
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
          <button
            type="button"
            className={`btn btn-sm ${qaFilterOnly ? 'btn-primary' : ''}`}
            onClick={() => { setQaFilterOnly(!qaFilterOnly); setActiveIndex(0); }}
          >
            QA Flag ({openFlagCount})
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => runChapterMutation.mutate('qa')}
          >
            Chạy QA lại
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              void (async () => {
                if (editedCount > 0) {
                  const ok = await confirmAction({
                    title: 'Dịch lại chương',
                    message: `Chương có ${editedCount} đoạn đã sửa tay (mặc định sẽ được giữ nguyên). Tiếp tục dịch lại?`,
                    confirmLabel: 'Tiếp tục dịch lại',
                  });
                  if (!ok) return;
                }
                runChapterMutation.mutate('translate');
              })();
            }}
          >
            <Play className="w-3.5 h-3.5" />
            Dịch lại
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setDrawerOpen((v) => !v)}>
            {drawerOpen ? 'Ẩn Sổ tay' : 'Hiện Sổ tay'}
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => approveMutation.mutate()}>
            <CheckCircle2 className="w-3.5 h-3.5" />
            Duyệt (Ctrl+Enter)
          </button>
        </div>
      </header>

      <div className={`flex-1 grid ${drawerOpen ? 'grid-cols-1 xl:grid-cols-[1fr_340px]' : 'grid-cols-1'}`}>
        <div className="p-5 pb-20 max-w-6xl w-full mx-auto">
          <div className="grid grid-cols-2 gap-5 px-3 py-2 text-xs uppercase font-semibold tracking-wider text-[var(--text-secondary)] border-b border-[var(--border)]">
            <div>Nguyên tác ({paragraphs.length} đoạn)</div>
            <div>Bản dịch — Nhấn để sửa trực tiếp</div>
          </div>

          {visibleParagraphs.length === 0 ? (
            <div className="p-8 text-center text-[var(--text-secondary)] card mt-4">
              Không còn cảnh báo QA chưa xử lý.
            </div>
          ) : (
            visibleParagraphs.map((p, idx) => {
              const pFlags = qaFlags.filter((f) => f.paragraphId === p.id);
              const openErr = pFlags.some((f) => !f.resolved && f.severity === 'error');
              const openWarn = pFlags.some((f) => !f.resolved && f.severity === 'warning');
              const borderClass = openErr
                ? 'border-l-[var(--error-fg)]'
                : openWarn
                  ? 'border-l-[var(--pending-fg)]'
                  : 'border-l-transparent';

              return (
                <div
                  key={p.id}
                  ref={(el) => {
                    if (el) {
                      rowRefs.current.set(p.id, el);
                    } else {
                      rowRefs.current.delete(p.id);
                    }
                  }}
                  onClick={() => setActiveIndex(idx)}
                  className={`grid grid-cols-1 md:grid-cols-2 gap-5 px-4 py-4 border-b border-[var(--border)] border-l-[3px] ${borderClass} ${
                    idx === activeIndex ? 'bg-[var(--bg-subtle)]' : 'bg-[var(--bg-surface)]'
                  }`}
                >
                  <div className="font-editorial text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed" style={{ fontSize: `${editorFontSize - 1}px` }}>
                    {p.sourceText}
                  </div>
                  <div>
                    <InlineParagraphEditor
                      value={drafts[p.id] ?? p.translatedText}
                      fontSize={editorFontSize}
                      placeholder="(Chưa có bản dịch)"
                      registerRef={(el) => {
                        if (el) {
                          textareaRefs.current.set(p.id, el);
                        } else {
                          textareaRefs.current.delete(p.id);
                        }
                      }}
                      onFocus={() => setActiveIndex(idx)}
                      onChange={(val) => scheduleSave(p.id, val)}
                      onBlur={() => flushDraft(p.id)}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                          e.preventDefault();
                          flushDraft(p.id);
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          cancelDraft(p.id);
                          e.currentTarget.blur();
                        } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
                          if (
                            e.key === 'ArrowDown' &&
                            idx < visibleParagraphs.length - 1 &&
                            isCaretAtVisualEdge(e.currentTarget, 'bottom')
                          ) {
                            e.preventDefault();
                            flushDraft(p.id);
                            moveToParagraph(idx + 1, true, 'start');
                          } else if (
                            e.key === 'ArrowUp' &&
                            idx > 0 &&
                            isCaretAtVisualEdge(e.currentTarget, 'top')
                          ) {
                            e.preventDefault();
                            flushDraft(p.id);
                            moveToParagraph(idx - 1, true, 'end');
                          }
                        }
                      }}
                    />
                  </div>

                  <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-2 -mt-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono-code text-[11px] text-[var(--text-secondary)]">[{p.marker}]</span>
                      {p.isEditedByUser && <span className="badge badge-approved">Đã sửa tay</span>}
                      {pFlags.some((f) => !f.resolved) && (
                        <span className="badge badge-error">
                          <ShieldAlert className="w-3 h-3" />
                          {pFlags.filter((f) => !f.resolved).length} QA
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveIndex(idx);
                          setDrawerOpen(true);
                          setDrawerTab('history');
                        }}
                      >
                        <History className="w-3 h-3" />
                        Lịch sử
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveIndex(idx);
                          openSyncModal();
                        }}
                      >
                        <BookPlus className="w-3 h-3" />
                        Đồng bộ Book Bible
                      </button>
                    </div>
                  </div>

                  {pFlags.map((flag) => (
                    <div
                      key={flag.id}
                      className={`md:col-span-2 p-3 rounded-lg border border-[var(--border)] text-xs flex flex-col gap-1.5 ${
                        flag.resolved
                          ? 'opacity-55 bg-[var(--bg-subtle)]'
                          : flag.severity === 'error'
                            ? 'bg-[var(--error-bg)]'
                            : 'bg-[var(--pending-bg)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong>
                          {FLAG_LABELS[flag.flagType]}: {flag.message}
                        </strong>
                        <div className="flex gap-1.5">
                          {!flag.resolved && flag.suggestedFix && (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateFlagMutation.mutate({ flagId: flag.id, applyFix: true });
                              }}
                            >
                              Áp dụng gợi ý
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateFlagMutation.mutate({ flagId: flag.id, resolved: !flag.resolved });
                            }}
                          >
                            {flag.resolved ? 'Mở lại' : 'Đã xử lý'}
                          </button>
                        </div>
                      </div>
                      {flag.suggestedFix && (
                        <div className="font-editorial italic text-[var(--text-primary)]">
                          Gợi ý: {flag.suggestedFix}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              );
            })
          )}
        </div>

        {drawerOpen && (
          <aside className="border-l border-[var(--border)] bg-[var(--bg-surface)] flex flex-col xl:sticky xl:top-[54px] xl:h-[calc(100vh-54px)]">
            <div className="flex border-b border-[var(--border)] bg-[var(--bg-subtle)]">
              <button
                type="button"
                className={`flex-1 py-2.5 text-xs font-semibold cursor-pointer ${
                  drawerTab === 'bible'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] border-b-2 border-[var(--accent)]'
                    : 'text-[var(--text-secondary)]'
                }`}
                onClick={() => setDrawerTab('bible')}
              >
                Sổ tay truyện
              </button>
              <button
                type="button"
                className={`flex-1 py-2.5 text-xs font-semibold cursor-pointer ${
                  drawerTab === 'history'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] border-b-2 border-[var(--accent)]'
                    : 'text-[var(--text-secondary)]'
                }`}
                onClick={() => setDrawerTab('history')}
              >
                Lịch sử sửa
              </button>
            </div>

            <div className="p-3 overflow-y-auto flex flex-col gap-2.5 text-xs">
              {drawerTab === 'bible' ? (
                <>
                  {(bibleQuery.data?.entries ?? []).slice(0, 50).map((e) => (
                    <div key={e.id} className="p-2.5 rounded-md border border-[var(--border)] bg-[var(--bg-canvas)] flex flex-col gap-1.5">
                      {editingEntryId === e.id ? (
                        <div className="flex flex-col gap-1.5">
                          <input
                            className="input text-xs py-1"
                            placeholder="Từ gốc"
                            value={entryDraft.sourceTerm}
                            onChange={(ev) => setEntryDraft((d) => ({ ...d, sourceTerm: ev.target.value }))}
                          />
                          <input
                            className="input text-xs py-1"
                            placeholder="Bản dịch chuẩn"
                            value={entryDraft.targetTerm}
                            onChange={(ev) => setEntryDraft((d) => ({ ...d, targetTerm: ev.target.value }))}
                          />
                          <div className="grid grid-cols-2 gap-1.5">
                            <select
                              className="select text-xs py-1"
                              value={entryDraft.category}
                              onChange={(ev) => setEntryDraft((d) => ({ ...d, category: ev.target.value as BibleCategory }))}
                            >
                              {BIBLE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                            <select
                              className="select text-xs py-1"
                              value={entryDraft.status}
                              onChange={(ev) => setEntryDraft((d) => ({ ...d, status: ev.target.value as BibleStatus }))}
                            >
                              <option value="pending">pending</option>
                              <option value="approved">approved</option>
                              <option value="locked">locked</option>
                            </select>
                          </div>
                          <input
                            className="input text-xs py-1"
                            placeholder="Bí danh (phân cách dấu phẩy)"
                            value={entryDraft.aliases}
                            onChange={(ev) => setEntryDraft((d) => ({ ...d, aliases: ev.target.value }))}
                          />
                          <input
                            className="input text-xs py-1"
                            placeholder="Ghi chú"
                            value={entryDraft.notes}
                            onChange={(ev) => setEntryDraft((d) => ({ ...d, notes: ev.target.value }))}
                          />
                          <div className="flex justify-end gap-1.5 pt-1">
                            <button type="button" className="btn btn-sm" onClick={() => setEditingEntryId(null)}>Hủy</button>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={!entryDraft.sourceTerm.trim() || !entryDraft.targetTerm.trim()}
                              onClick={() =>
                                updateBibleEntryMutation.mutate({
                                  entryId: e.id,
                                  patch: {
                                    sourceTerm: entryDraft.sourceTerm.trim(),
                                    targetTerm: entryDraft.targetTerm.trim(),
                                    category: entryDraft.category,
                                    aliases: entryDraft.aliases.split(',').map((a) => a.trim()).filter(Boolean),
                                    notes: entryDraft.notes,
                                    status: entryDraft.status,
                                  },
                                })
                              }
                            >
                              Lưu
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <strong className="font-editorial leading-snug break-words">{e.sourceTerm} → {e.targetTerm}</strong>
                            <span className={`badge shrink-0 ${e.status === 'locked' ? 'badge-locked' : e.status === 'approved' ? 'badge-approved' : 'badge-pending'}`}>
                              {e.status}
                            </span>
                          </div>
                          <div className="text-[var(--text-secondary)]">{e.category}</div>
                          {e.aliases.length > 0 && (
                            <div className="text-[var(--text-secondary)]">Bí danh: {e.aliases.join(', ')}</div>
                          )}
                          <div className="flex flex-wrap gap-1 pt-1">
                            <button
                              type="button"
                              className="btn btn-sm py-0.5 px-1.5 text-[11px]"
                              onClick={() => {
                                setEditingEntryId(e.id);
                                setEntryDraft({
                                  sourceTerm: e.sourceTerm,
                                  targetTerm: e.targetTerm,
                                  category: e.category,
                                  aliases: e.aliases.join(', '),
                                  notes: e.notes,
                                  status: e.status,
                                });
                              }}
                            >
                              <Pencil className="w-3 h-3" /> Sửa
                            </button>
                            {e.status === 'pending' && (
                              <button
                                type="button"
                                className="btn btn-sm py-0.5 px-1.5 text-[11px]"
                                onClick={() => updateBibleEntryMutation.mutate({ entryId: e.id, patch: { status: 'approved' } })}
                              >
                                <Check className="w-3 h-3" /> Duyệt
                              </button>
                            )}
                            {e.status !== 'locked' && (
                              <button
                                type="button"
                                className="btn btn-sm py-0.5 px-1.5 text-[11px]"
                                onClick={() => updateBibleEntryMutation.mutate({ entryId: e.id, patch: { status: 'locked' } })}
                              >
                                <Lock className="w-3 h-3" /> Khóa
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm btn-danger py-0.5 px-1.5 text-[11px] ml-auto"
                              title="Xóa thuật ngữ"
                              onClick={() => {
                                void (async () => {
                                  const ok = await confirmAction({
                                    title: 'Xóa thuật ngữ',
                                    message: `Xóa thuật ngữ "${e.sourceTerm}"?`,
                                    confirmLabel: 'Xóa',
                                    danger: true,
                                  });
                                  if (ok) deleteBibleEntryMutation.mutate(e.id);
                                })();
                              }}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                  {(pronounQuery.data?.rules ?? []).slice(0, 30).map((r) => (
                    <div key={r.id} className="p-2.5 rounded-md border border-[var(--border)] bg-[var(--bg-canvas)] flex flex-col gap-1.5">
                      {editingPronounId === r.id ? (
                        <div className="flex flex-col gap-1.5">
                          <strong className="text-[11px]">{r.speaker} → {r.listener}</strong>
                          <input
                            className="input text-xs py-1"
                            placeholder="Tự xưng"
                            value={pronounDraft.speakerSelf}
                            onChange={(ev) => setPronounDraft((d) => ({ ...d, speakerSelf: ev.target.value }))}
                          />
                          <input
                            className="input text-xs py-1"
                            placeholder="Gọi đối phương"
                            value={pronounDraft.listenerAddress}
                            onChange={(ev) => setPronounDraft((d) => ({ ...d, listenerAddress: ev.target.value }))}
                          />
                          <input
                            className="input text-xs py-1"
                            placeholder="Ghi chú ngữ cảnh"
                            value={pronounDraft.contextNote}
                            onChange={(ev) => setPronounDraft((d) => ({ ...d, contextNote: ev.target.value }))}
                          />
                          <select
                            className="select text-xs py-1"
                            value={pronounDraft.status}
                            onChange={(ev) => setPronounDraft((d) => ({ ...d, status: ev.target.value as BibleStatus }))}
                          >
                            <option value="pending">pending</option>
                            <option value="approved">approved</option>
                            <option value="locked">locked</option>
                          </select>
                          <div className="flex justify-end gap-1.5 pt-1">
                            <button type="button" className="btn btn-sm" onClick={() => setEditingPronounId(null)}>Hủy</button>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={!pronounDraft.speakerSelf.trim() || !pronounDraft.listenerAddress.trim()}
                              onClick={() =>
                                updatePronounMutation.mutate({
                                  ruleId: r.id,
                                  patch: {
                                    speakerSelf: pronounDraft.speakerSelf.trim(),
                                    listenerAddress: pronounDraft.listenerAddress.trim(),
                                    contextNote: pronounDraft.contextNote,
                                    status: pronounDraft.status,
                                  },
                                })
                              }
                            >
                              Lưu
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <strong>{r.speaker} → {r.listener}</strong>
                            <span className={`badge shrink-0 ${r.status === 'locked' ? 'badge-locked' : r.status === 'approved' ? 'badge-approved' : 'badge-pending'}`}>
                              {r.status}
                            </span>
                          </div>
                          <div className="text-[var(--text-secondary)]">
                            Tự xưng: "{r.speakerSelf}" · Gọi: "{r.listenerAddress}"
                          </div>
                          <div className="flex gap-1 pt-1">
                            <button
                              type="button"
                              className="btn btn-sm py-0.5 px-1.5 text-[11px]"
                              onClick={() => {
                                setEditingPronounId(r.id);
                                setPronounDraft({
                                  speakerSelf: r.speakerSelf,
                                  listenerAddress: r.listenerAddress,
                                  contextNote: r.contextNote,
                                  status: r.status,
                                });
                              }}
                            >
                              <Pencil className="w-3 h-3" /> Sửa
                            </button>
                            {r.status !== 'locked' && (
                              <button
                                type="button"
                                className="btn btn-sm py-0.5 px-1.5 text-[11px]"
                                onClick={() => updatePronounMutation.mutate({ ruleId: r.id, patch: { status: 'locked' } })}
                              >
                                <Lock className="w-3 h-3" /> Khóa
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </>
              ) : (
                (historyQuery.data?.history ?? []).length === 0 ? (
                  <p className="text-[var(--text-secondary)] p-2">Chưa có lịch sử sửa cho đoạn đang chọn.</p>
                ) : (
                  (historyQuery.data?.history ?? []).map((h) => (
                    <div key={h.id} className="p-2.5 rounded-md border border-[var(--border)] bg-[var(--bg-canvas)] flex flex-col gap-1">
                      <div className="flex justify-between items-center">
                        <span className="font-mono-code text-[10px] text-[var(--text-secondary)]">
                          {new Date(h.editedAt).toLocaleString('vi-VN')}
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm py-0.5 px-1.5"
                          onClick={() =>
                            activeParagraph &&
                            restoreHistoryMutation.mutate({ paragraphId: activeParagraph.id, historyId: h.id })
                          }
                        >
                          Khôi phục
                        </button>
                      </div>
                      <div className="text-[var(--text-secondary)]">Trước: {h.previousText}</div>
                      <div>Sau: {h.newText}</div>
                    </div>
                  ))
                )
              )}
            </div>
          </aside>
        )}
      </div>

      {syncOpen && (
        <div className="fixed inset-0 bg-black/45 z-50 flex items-center justify-center p-4">
          <div className="card w-full max-w-md p-5 flex flex-col gap-3">
            <h3 className="text-base font-semibold">Đồng bộ về Book Bible (Khóa cứng)</h3>
            <select className="select" value={syncKind} onChange={(e) => setSyncKind(e.target.value as 'entry' | 'pronoun')}>
              <option value="entry">Thuật ngữ (BibleEntry)</option>
              <option value="pronoun">Quy tắc xưng hô có hướng (A → B)</option>
            </select>
            {syncKind === 'entry' ? (
              <>
                <select className="select" value={syncCategory} onChange={(e) => setSyncCategory(e.target.value as BibleCategory)}>
                  {BIBLE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input className="input" placeholder="Từ gốc" value={syncSource} onChange={(e) => setSyncSource(e.target.value)} />
                <input className="input" placeholder="Bản dịch chuẩn" value={syncTarget} onChange={(e) => setSyncTarget(e.target.value)} />
              </>
            ) : (
              <>
                <input className="input" placeholder="Người nói (A)" value={proSpeaker} onChange={(e) => setProSpeaker(e.target.value)} />
                <input className="input" placeholder="Người nghe (B)" value={proListener} onChange={(e) => setProListener(e.target.value)} />
                <input className="input" placeholder="Tự xưng" value={proSelf} onChange={(e) => setProSelf(e.target.value)} />
                <input className="input" placeholder="Gọi đối phương" value={proAddr} onChange={(e) => setProAddr(e.target.value)} />
              </>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn" onClick={() => setSyncOpen(false)}>Hủy</button>
              <button type="button" className="btn btn-primary" onClick={() => syncBibleMutation.mutate()}>
                Lưu & Khóa
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded-md bg-[var(--text-primary)] text-[var(--bg-surface)] text-sm">
          {toast}
        </div>
      )}
    </div>
  );
}
