import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Lock, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import {
  BIBLE_CATEGORIES,
  CONFLICT_MODES,
  type BibleCategory,
  type BibleEntry,
  type BibleStatus,
  type ConflictMode,
  type PronounRule,
} from '@novel-studio/shared';
import { apiFetch } from '../lib/api';

export function BiblePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'entries' | 'pronouns'>('entries');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [newCategory, setNewCategory] = useState<BibleCategory>('character');
  const [newSource, setNewSource] = useState('');
  const [newTarget, setNewTarget] = useState('');
  const [newAliases, setNewAliases] = useState('');
  const [newNotes, setNewNotes] = useState('');

  const [speaker, setSpeaker] = useState('');
  const [listener, setListener] = useState('');
  const [speakerSelf, setSpeakerSelf] = useState('');
  const [listenerAddress, setListenerAddress] = useState('');
  const [createReverse, setCreateReverse] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importFormat, setImportFormat] = useState<'json' | 'entries_csv' | 'pronouns_csv'>('json');
  const [importContent, setImportContent] = useState('');
  const [conflictMode, setConflictMode] = useState<ConflictMode>('overwrite_unlocked');
  const [importPreview, setImportPreview] = useState<{
    previewId: string;
    newCount: number;
    conflictUnlockedCount: number;
    conflictLockedCount: number;
    invalidRows: string[];
  } | null>(null);
  const [editingEntry, setEditingEntry] = useState<BibleEntry | null>(null);
  const [editEntryDraft, setEditEntryDraft] = useState<{
    sourceTerm: string;
    targetTerm: string;
    category: BibleCategory;
    aliases: string;
    notes: string;
    status: BibleStatus;
  }>({ sourceTerm: '', targetTerm: '', category: 'term', aliases: '', notes: '', status: 'pending' });
  const [editingPronoun, setEditingPronoun] = useState<PronounRule | null>(null);
  const [editPronounDraft, setEditPronounDraft] = useState<{
    speaker: string;
    listener: string;
    speakerSelf: string;
    listenerAddress: string;
    contextKey: string;
    contextNote: string;
    status: BibleStatus;
  }>({ speaker: '', listener: '', speakerSelf: '', listenerAddress: '', contextKey: 'default', contextNote: '', status: 'pending' });
  const [msg, setMsg] = useState('');

  const entriesQuery = useQuery({
    queryKey: ['bible', projectId, statusFilter, search],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set('status', statusFilter);
      if (search.trim()) qs.set('q', search.trim());
      return apiFetch<{ entries: BibleEntry[] }>(`/api/projects/${projectId}/bible?${qs.toString()}`);
    },
    enabled: Boolean(projectId),
  });

  const pronounsQuery = useQuery({
    queryKey: ['pronouns', projectId, statusFilter],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set('status', statusFilter);
      return apiFetch<{ rules: PronounRule[] }>(`/api/projects/${projectId}/pronouns?${qs.toString()}`);
    },
    enabled: Boolean(projectId),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['bible', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['pronouns', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
  };

  const addEntryMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/projects/${projectId}/bible`, {
        method: 'POST',
        body: JSON.stringify({
          category: newCategory,
          sourceTerm: newSource,
          targetTerm: newTarget,
          aliases: newAliases.split(',').map((a) => a.trim()).filter(Boolean),
          notes: newNotes,
          status: 'locked',
        }),
      }),
    onSuccess: () => {
      setNewSource('');
      setNewTarget('');
      setNewAliases('');
      setNewNotes('');
      invalidateAll();
    },
    onError: (e: Error) => setMsg(e.message),
  });

  const updateEntryMutation = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: {
        sourceTerm?: string;
        targetTerm?: string;
        category?: BibleCategory;
        aliases?: string[];
        notes?: string;
        status?: BibleStatus;
      };
    }) => apiFetch(`/api/bible/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    onSuccess: () => {
      setEditingEntry(null);
      setMsg('Đã cập nhật thuật ngữ.');
      invalidateAll();
    },
    onError: (e: Error) => setMsg(e.message),
  });

  const updatePronounMutation = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: {
        speaker?: string;
        listener?: string;
        speakerSelf?: string;
        listenerAddress?: string;
        contextKey?: string;
        contextNote?: string;
        status?: BibleStatus;
      };
    }) => apiFetch(`/api/pronouns/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    onSuccess: () => {
      setEditingPronoun(null);
      setMsg('Đã cập nhật quy tắc xưng hô.');
      invalidateAll();
    },
    onError: (e: Error) => setMsg(e.message),
  });

  const updateEntryStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: BibleStatus }) =>
      apiFetch(`/api/bible/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: invalidateAll,
  });

  const bulkStatusMutation = useMutation({
    mutationFn: (status: BibleStatus) =>
      apiFetch(`/api/projects/${projectId}/bible/bulk-status`, {
        method: 'POST',
        body: JSON.stringify({ entryIds: selectedIds, status }),
      }),
    onSuccess: () => {
      setSelectedIds([]);
      invalidateAll();
    },
  });

  const deleteEntryMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/bible/${id}`, { method: 'DELETE' }),
    onSuccess: invalidateAll,
  });

  const addPronounMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/projects/${projectId}/pronouns`, {
        method: 'POST',
        body: JSON.stringify({
          speaker,
          listener,
          speakerSelf,
          listenerAddress,
          status: 'locked',
          createReverse,
        }),
      }),
    onSuccess: () => {
      setSpeaker('');
      setListener('');
      setSpeakerSelf('');
      setListenerAddress('');
      invalidateAll();
    },
    onError: (e: Error) => setMsg(e.message),
  });

  const updatePronounStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: BibleStatus }) =>
      apiFetch(`/api/pronouns/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: invalidateAll,
  });

  const deletePronounMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/pronouns/${id}`, { method: 'DELETE' }),
    onSuccess: invalidateAll,
  });

  const previewImportMutation = useMutation({
    mutationFn: () =>
      apiFetch<NonNullable<typeof importPreview>>(`/api/projects/${projectId}/bible/import/preview`, {
        method: 'POST',
        body: JSON.stringify({ format: importFormat, content: importContent }),
      }),
    onSuccess: (res) => setImportPreview(res),
    onError: (e: Error) => setMsg(e.message),
  });

  const commitImportMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ added: number; updated: number; skipped: number }>(
        `/api/projects/${projectId}/bible/import/commit`,
        {
          method: 'POST',
          body: JSON.stringify({ previewId: importPreview!.previewId, conflictMode }),
        },
      ),
    onSuccess: (res) => {
      setImportOpen(false);
      setImportPreview(null);
      setImportContent('');
      setMsg(`Đã nhập: +${res.added} mới, ${res.updated} cập nhật, ${res.skipped} bỏ qua.`);
      invalidateAll();
    },
    onError: (e: Error) => setMsg(e.message),
  });

  const entries = entriesQuery.data?.entries ?? [];
  const rules = pronounsQuery.data?.rules ?? [];

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Sổ tay truyện (Book Bible)</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Mục <strong>locked</strong> AI tuyệt đối không ghi đè; mục <strong>pending</strong> không chặn batch.
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <a className="btn btn-sm" href={`/api/projects/${projectId}/bible/export?format=json`}>
            <Download className="w-3.5 h-3.5" /> JSON
          </a>
          <a className="btn btn-sm" href={`/api/projects/${projectId}/bible/export?format=entries_csv`}>
            <Download className="w-3.5 h-3.5" /> CSV Thuật ngữ
          </a>
          <a className="btn btn-sm" href={`/api/projects/${projectId}/bible/export?format=pronouns_csv`}>
            <Download className="w-3.5 h-3.5" /> CSV Xưng hô
          </a>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => { setImportPreview(null); setImportOpen(true); }}>
            <Upload className="w-3.5 h-3.5" /> Import
          </button>
        </div>
      </div>

      {msg && <div className="card p-3 mb-4 text-sm bg-[var(--bg-subtle)]">{msg}</div>}

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex gap-2">
          <button type="button" className={`btn ${tab === 'entries' ? 'btn-primary' : ''}`} onClick={() => setTab('entries')}>
            Thuật ngữ ({entries.length})
          </button>
          <button type="button" className={`btn ${tab === 'pronouns' ? 'btn-primary' : ''}`} onClick={() => setTab('pronouns')}>
            Xưng hô có hướng ({rules.length})
          </button>
        </div>

        <div className="flex gap-2">
          {tab === 'entries' && (
            <input
              className="input w-56"
              placeholder="Tìm không dấu (FTS5)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
          <select className="select w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Mọi trạng thái</option>
            <option value="pending">Chờ duyệt</option>
            <option value="approved">Đã duyệt</option>
            <option value="locked">Đã khóa</option>
          </select>
        </div>
      </div>

      {tab === 'entries' ? (
        <>
          <div className="card p-4 mb-4 grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
            <label className="md:col-span-2 text-xs">
              <span className="text-[var(--text-secondary)]">Nhóm</span>
              <select className="select mt-1" value={newCategory} onChange={(e) => setNewCategory(e.target.value as BibleCategory)}>
                {BIBLE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="md:col-span-3 text-xs">
              <span className="text-[var(--text-secondary)]">Từ gốc</span>
              <input className="input mt-1" value={newSource} onChange={(e) => setNewSource(e.target.value)} />
            </label>
            <label className="md:col-span-3 text-xs">
              <span className="text-[var(--text-secondary)]">Bản dịch chuẩn</span>
              <input className="input mt-1" value={newTarget} onChange={(e) => setNewTarget(e.target.value)} />
            </label>
            <label className="md:col-span-2 text-xs">
              <span className="text-[var(--text-secondary)]">Bí danh (,)</span>
              <input className="input mt-1" value={newAliases} onChange={(e) => setNewAliases(e.target.value)} />
            </label>
            <button
              type="button"
              className="btn btn-primary md:col-span-2"
              disabled={!newSource.trim() || !newTarget.trim()}
              onClick={() => addEntryMutation.mutate()}
            >
              <Plus className="w-4 h-4" /> Thêm & Khóa
            </button>
          </div>

          {selectedIds.length > 0 && (
            <div className="card p-3 mb-3 flex items-center gap-2 bg-[var(--accent-soft)]">
              <span className="text-sm font-medium">Đã chọn {selectedIds.length} mục:</span>
              <button type="button" className="btn btn-sm" onClick={() => bulkStatusMutation.mutate('approved')}>
                Duyệt tất cả
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => bulkStatusMutation.mutate('locked')}>
                <Lock className="w-3 h-3" /> Khóa tất cả
              </button>
            </div>
          )}

          <div className="card overflow-hidden">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border)] text-xs uppercase text-[var(--text-secondary)]">
                  <th className="p-3 w-10" />
                  <th className="p-3">Từ gốc</th>
                  <th className="p-3">Bản dịch</th>
                  <th className="p-3">Nhóm</th>
                  <th className="p-3">Trạng thái</th>
                  <th className="p-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className="border-b border-[var(--border)]">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(e.id)}
                        onChange={() =>
                          setSelectedIds((prev) =>
                            prev.includes(e.id) ? prev.filter((x) => x !== e.id) : [...prev, e.id],
                          )
                        }
                      />
                    </td>
                    <td className="p-3 font-editorial">{e.sourceTerm}</td>
                    <td className="p-3 font-editorial font-medium">
                      {e.targetTerm}
                      {e.aliases.length > 0 && (
                        <div className="text-xs text-[var(--text-secondary)]">Bí danh: {e.aliases.join(', ')}</div>
                      )}
                    </td>
                    <td className="p-3"><span className="badge">{e.category}</span></td>
                    <td className="p-3">
                      <select
                        className="select w-32 text-xs py-1"
                        value={e.status}
                        onChange={(ev) => updateEntryStatus.mutate({ id: e.id, status: ev.target.value as BibleStatus })}
                      >
                        <option value="pending">pending</option>
                        <option value="approved">approved</option>
                        <option value="locked">locked</option>
                      </select>
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setEditingEntry(e);
                            setEditEntryDraft({
                              sourceTerm: e.sourceTerm,
                              targetTerm: e.targetTerm,
                              category: e.category,
                              aliases: e.aliases.join(', '),
                              notes: e.notes,
                              status: e.status,
                            });
                          }}
                        >
                          <Pencil className="w-3.5 h-3.5" /> Sửa
                        </button>
                        <button type="button" className="btn btn-sm btn-danger" onClick={() => deleteEntryMutation.mutate(e.id)}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <div className="card p-4 mb-4 grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
            <label className="md:col-span-2 text-xs">
              <span className="text-[var(--text-secondary)]">Người nói (A)</span>
              <input className="input mt-1" value={speaker} onChange={(e) => setSpeaker(e.target.value)} />
            </label>
            <label className="md:col-span-2 text-xs">
              <span className="text-[var(--text-secondary)]">Người nghe (B)</span>
              <input className="input mt-1" value={listener} onChange={(e) => setListener(e.target.value)} />
            </label>
            <label className="md:col-span-2 text-xs">
              <span className="text-[var(--text-secondary)]">Tự xưng</span>
              <input className="input mt-1" value={speakerSelf} onChange={(e) => setSpeakerSelf(e.target.value)} />
            </label>
            <label className="md:col-span-2 text-xs">
              <span className="text-[var(--text-secondary)]">Gọi đối phương</span>
              <input className="input mt-1" value={listenerAddress} onChange={(e) => setListenerAddress(e.target.value)} />
            </label>
            <label className="md:col-span-2 flex items-center gap-1.5 text-xs pb-2">
              <input type="checkbox" checked={createReverse} onChange={(e) => setCreateReverse(e.target.checked)} />
              Tạo cả B → A
            </label>
            <button
              type="button"
              className="btn btn-primary md:col-span-2"
              disabled={!speaker.trim() || !listener.trim() || !speakerSelf.trim() || !listenerAddress.trim()}
              onClick={() => addPronounMutation.mutate()}
            >
              <Plus className="w-4 h-4" /> Thêm quy tắc
            </button>
          </div>

          <div className="card overflow-hidden">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border)] text-xs uppercase text-[var(--text-secondary)]">
                  <th className="p-3">Cặp có hướng (A → B)</th>
                  <th className="p-3">Tự xưng</th>
                  <th className="p-3">Gọi đối phương</th>
                  <th className="p-3">Ngữ cảnh</th>
                  <th className="p-3">Trạng thái</th>
                  <th className="p-3 text-right">Xóa</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id} className="border-b border-[var(--border)]">
                    <td className="p-3 font-medium">{r.speaker} → {r.listener}</td>
                    <td className="p-3">{r.speakerSelf}</td>
                    <td className="p-3">{r.listenerAddress}</td>
                    <td className="p-3 font-mono-code text-xs text-[var(--text-secondary)]">{r.contextKey}</td>
                    <td className="p-3">
                      <select
                        className="select w-32 text-xs py-1"
                        value={r.status}
                        onChange={(ev) => updatePronounStatus.mutate({ id: r.id, status: ev.target.value as BibleStatus })}
                      >
                        <option value="pending">pending</option>
                        <option value="approved">approved</option>
                        <option value="locked">locked</option>
                      </select>
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setEditingPronoun(r);
                            setEditPronounDraft({
                              speaker: r.speaker,
                              listener: r.listener,
                              speakerSelf: r.speakerSelf,
                              listenerAddress: r.listenerAddress,
                              contextKey: r.contextKey,
                              contextNote: r.contextNote,
                              status: r.status,
                            });
                          }}
                        >
                          <Pencil className="w-3.5 h-3.5" /> Sửa
                        </button>
                        <button type="button" className="btn btn-sm btn-danger" onClick={() => deletePronounMutation.mutate(r.id)}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editingEntry && (
        <div className="fixed inset-0 bg-black/45 z-50 flex items-center justify-center p-4">
          <div className="card w-full max-w-md p-6 flex flex-col gap-3">
            <h3 className="text-lg font-semibold">Sửa thuật ngữ</h3>
            <label className="text-xs flex flex-col gap-1">
              <span className="text-[var(--text-secondary)]">Từ gốc</span>
              <input
                className="input"
                value={editEntryDraft.sourceTerm}
                onChange={(ev) => setEditEntryDraft((d) => ({ ...d, sourceTerm: ev.target.value }))}
              />
            </label>
            <label className="text-xs flex flex-col gap-1">
              <span className="text-[var(--text-secondary)]">Bản dịch chuẩn</span>
              <input
                className="input"
                value={editEntryDraft.targetTerm}
                onChange={(ev) => setEditEntryDraft((d) => ({ ...d, targetTerm: ev.target.value }))}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs flex flex-col gap-1">
                <span className="text-[var(--text-secondary)]">Nhóm</span>
                <select
                  className="select"
                  value={editEntryDraft.category}
                  onChange={(ev) => setEditEntryDraft((d) => ({ ...d, category: ev.target.value as BibleCategory }))}
                >
                  {BIBLE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="text-xs flex flex-col gap-1">
                <span className="text-[var(--text-secondary)]">Trạng thái</span>
                <select
                  className="select"
                  value={editEntryDraft.status}
                  onChange={(ev) => setEditEntryDraft((d) => ({ ...d, status: ev.target.value as BibleStatus }))}
                >
                  <option value="pending">pending</option>
                  <option value="approved">approved</option>
                  <option value="locked">locked</option>
                </select>
              </label>
            </div>
            <label className="text-xs flex flex-col gap-1">
              <span className="text-[var(--text-secondary)]">Bí danh (phân cách dấu phẩy)</span>
              <input
                className="input"
                value={editEntryDraft.aliases}
                onChange={(ev) => setEditEntryDraft((d) => ({ ...d, aliases: ev.target.value }))}
              />
            </label>
            <label className="text-xs flex flex-col gap-1">
              <span className="text-[var(--text-secondary)]">Ghi chú</span>
              <textarea
                className="textarea min-h-[72px]"
                value={editEntryDraft.notes}
                onChange={(ev) => setEditEntryDraft((d) => ({ ...d, notes: ev.target.value }))}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn" onClick={() => setEditingEntry(null)}>Hủy</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!editEntryDraft.sourceTerm.trim() || !editEntryDraft.targetTerm.trim() || updateEntryMutation.isPending}
                onClick={() =>
                  updateEntryMutation.mutate({
                    id: editingEntry.id,
                    patch: {
                      sourceTerm: editEntryDraft.sourceTerm.trim(),
                      targetTerm: editEntryDraft.targetTerm.trim(),
                      category: editEntryDraft.category,
                      aliases: editEntryDraft.aliases.split(',').map((a) => a.trim()).filter(Boolean),
                      notes: editEntryDraft.notes,
                      status: editEntryDraft.status,
                    },
                  })
                }
              >
                {updateEntryMutation.isPending ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {editingPronoun && (
        <div className="fixed inset-0 bg-black/45 z-50 flex items-center justify-center p-4">
          <div className="card w-full max-w-md p-6 flex flex-col gap-3">
            <h3 className="text-lg font-semibold">Sửa quy tắc xưng hô</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs flex flex-col gap-1">
                <span className="text-[var(--text-secondary)]">Người nói (A)</span>
                <input
                  className="input"
                  value={editPronounDraft.speaker}
                  onChange={(ev) => setEditPronounDraft((d) => ({ ...d, speaker: ev.target.value }))}
                />
              </label>
              <label className="text-xs flex flex-col gap-1">
                <span className="text-[var(--text-secondary)]">Người nghe (B)</span>
                <input
                  className="input"
                  value={editPronounDraft.listener}
                  onChange={(ev) => setEditPronounDraft((d) => ({ ...d, listener: ev.target.value }))}
                />
              </label>
              <label className="text-xs flex flex-col gap-1">
                <span className="text-[var(--text-secondary)]">Tự xưng</span>
                <input
                  className="input"
                  value={editPronounDraft.speakerSelf}
                  onChange={(ev) => setEditPronounDraft((d) => ({ ...d, speakerSelf: ev.target.value }))}
                />
              </label>
              <label className="text-xs flex flex-col gap-1">
                <span className="text-[var(--text-secondary)]">Gọi đối phương</span>
                <input
                  className="input"
                  value={editPronounDraft.listenerAddress}
                  onChange={(ev) => setEditPronounDraft((d) => ({ ...d, listenerAddress: ev.target.value }))}
                />
              </label>
              <label className="text-xs flex flex-col gap-1">
                <span className="text-[var(--text-secondary)]">Ngữ cảnh</span>
                <input
                  className="input"
                  value={editPronounDraft.contextKey}
                  onChange={(ev) => setEditPronounDraft((d) => ({ ...d, contextKey: ev.target.value }))}
                />
              </label>
              <label className="text-xs flex flex-col gap-1">
                <span className="text-[var(--text-secondary)]">Trạng thái</span>
                <select
                  className="select"
                  value={editPronounDraft.status}
                  onChange={(ev) => setEditPronounDraft((d) => ({ ...d, status: ev.target.value as BibleStatus }))}
                >
                  <option value="pending">pending</option>
                  <option value="approved">approved</option>
                  <option value="locked">locked</option>
                </select>
              </label>
            </div>
            <label className="text-xs flex flex-col gap-1">
              <span className="text-[var(--text-secondary)]">Ghi chú</span>
              <textarea
                className="textarea min-h-[72px]"
                value={editPronounDraft.contextNote}
                onChange={(ev) => setEditPronounDraft((d) => ({ ...d, contextNote: ev.target.value }))}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn" onClick={() => setEditingPronoun(null)}>Hủy</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={
                  !editPronounDraft.speaker.trim() ||
                  !editPronounDraft.listener.trim() ||
                  !editPronounDraft.speakerSelf.trim() ||
                  !editPronounDraft.listenerAddress.trim() ||
                  updatePronounMutation.isPending
                }
                onClick={() =>
                  updatePronounMutation.mutate({
                    id: editingPronoun.id,
                    patch: {
                      speaker: editPronounDraft.speaker.trim(),
                      listener: editPronounDraft.listener.trim(),
                      speakerSelf: editPronounDraft.speakerSelf.trim(),
                      listenerAddress: editPronounDraft.listenerAddress.trim(),
                      contextKey: editPronounDraft.contextKey.trim() || 'default',
                      contextNote: editPronounDraft.contextNote,
                      status: editPronounDraft.status,
                    },
                  })
                }
              >
                {updatePronounMutation.isPending ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {importOpen && (
        <div className="fixed inset-0 bg-black/45 z-50 flex items-center justify-center p-4">
          <div className="card w-full max-w-lg p-6 flex flex-col gap-3">
            <h3 className="text-lg font-semibold">Import Book Bible</h3>
            <select
              className="select"
              value={importFormat}
              onChange={(e) => {
                setImportFormat(e.target.value as 'json' | 'entries_csv' | 'pronouns_csv');
                setImportPreview(null);
              }}
            >
              <option value="json">JSON (đầy đủ thuật ngữ + xưng hô)</option>
              <option value="entries_csv">CSV Thuật ngữ</option>
              <option value="pronouns_csv">CSV Xưng hô</option>
            </select>
            <textarea
              className="textarea font-mono-code text-xs min-h-[160px]"
              placeholder="Dán nội dung JSON/CSV tại đây..."
              value={importContent}
              onChange={(e) => setImportContent(e.target.value)}
            />
            {!importPreview ? (
              <div className="flex justify-end gap-2">
                <button type="button" className="btn" onClick={() => setImportOpen(false)}>Hủy</button>
                <button type="button" className="btn btn-primary" onClick={() => previewImportMutation.mutate()}>
                  Xem trước xung đột
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="p-3 rounded-md bg-[var(--bg-subtle)] text-xs flex flex-col gap-1">
                  <div>Mục mới: <strong>{importPreview.newCount}</strong></div>
                  <div>Trùng (chưa khóa): <strong>{importPreview.conflictUnlockedCount}</strong></div>
                  <div>Trùng (đã khóa — sẽ bảo vệ): <strong>{importPreview.conflictLockedCount}</strong></div>
                  {importPreview.invalidRows.length > 0 && (
                    <div className="text-[var(--error-fg)]">Dòng lỗi: {importPreview.invalidRows.length}</div>
                  )}
                </div>
                <select className="select" value={conflictMode} onChange={(e) => setConflictMode(e.target.value as ConflictMode)}>
                  {CONFLICT_MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn" onClick={() => setImportOpen(false)}>Hủy</button>
                  <button type="button" className="btn btn-primary" onClick={() => commitImportMutation.mutate()}>
                    Xác nhận Import
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
