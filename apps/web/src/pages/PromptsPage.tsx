import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  GENRE_PRESET_LABELS,
  GENRE_PRESETS,
  PROMPT_PLACEHOLDERS,
  type GenrePreset,
  type PipelineStep,
  type Project,
  type StyleProfile,
} from '@novel-studio/shared';
import { apiFetch } from '../lib/api';

interface ProjectDetailResponse {
  project: Project;
  resolvedStyleProfile: StyleProfile;
  defaultTemplates: Record<PipelineStep, string>;
}

export function PromptsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const queryClient = useQueryClient();

  const [step, setStep] = useState<PipelineStep>('translate');
  const [genrePreset, setGenrePreset] = useState<GenrePreset>('tien_hiep');
  const [styleNotes, setStyleNotes] = useState('');
  const [dialogueStyle, setDialogueStyle] = useState('');
  const [promptDrafts, setPromptDrafts] = useState<Partial<Record<PipelineStep, string>>>({});
  const [savedMsg, setSavedMsg] = useState('');

  const { data } = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => apiFetch<ProjectDetailResponse>(`/api/projects/${projectId}`),
    enabled: Boolean(projectId),
  });

  useEffect(() => {
    if (!data) return;
    setGenrePreset(data.project.genrePreset);
    setStyleNotes(data.resolvedStyleProfile.customNotes);
    setDialogueStyle(data.resolvedStyleProfile.dialogueStyle);
    setPromptDrafts(data.project.promptOverrides);
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/projects/${projectId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          genrePreset,
          styleProfileOverride: {
            customNotes: styleNotes,
            dialogueStyle,
          },
          promptOverrides: promptDrafts,
        }),
      }),
    onSuccess: () => {
      setSavedMsg('Đã lưu cấu hình văn phong & prompt.');
      void queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      setTimeout(() => setSavedMsg(''), 2500);
    },
  });

  const activeTemplate = promptDrafts[step] ?? data?.defaultTemplates[step] ?? '';
  const isOverridden = Boolean(promptDrafts[step]?.trim());

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Hồ sơ văn phong & Prompt Editor</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Cơ chế sparse override 4 tầng: Run Override &gt; Project Override &gt; Genre Preset &gt; System Default.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => saveMutation.mutate()}>
          {saveMutation.isPending ? 'Đang lưu...' : 'Lưu thay đổi'}
        </button>
      </div>

      {savedMsg && <div className="card p-3 mb-4 text-sm bg-[var(--approved-bg)] text-[var(--approved-fg)]">{savedMsg}</div>}

      <div className="card p-5 mb-6 flex flex-col gap-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-[var(--text-secondary)] font-medium">Preset thể loại</span>
            <select className="select" value={genrePreset} onChange={(e) => setGenrePreset(e.target.value as GenrePreset)}>
              {GENRE_PRESETS.map((g) => (
                <option key={g} value={g}>{GENRE_PRESET_LABELS[g]}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-[var(--text-secondary)] font-medium">Ghi chú xưng hô & thoại</span>
            <input className="input" value={dialogueStyle} onChange={(e) => setDialogueStyle(e.target.value)} />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-[var(--text-secondary)] font-medium">Ghi chú văn phong riêng</span>
          <textarea className="textarea min-h-[72px]" value={styleNotes} onChange={(e) => setStyleNotes(e.target.value)} />
        </label>
      </div>

      <div className="card p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            {(['extract', 'translate', 'qa'] as const).map((s) => (
              <button key={s} type="button" className={`btn btn-sm ${step === s ? 'btn-primary' : ''}`} onClick={() => setStep(s)}>
                {s}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className={`badge ${isOverridden ? 'badge-locked' : ''}`}>
              {isOverridden ? 'Đã ghi đè cho truyện' : 'Mặc định hệ thống'}
            </span>
            {isOverridden && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  setPromptDrafts((prev) => {
                    const next = { ...prev };
                    delete next[step];
                    return next;
                  })
                }
              >
                Khôi phục mặc định
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PROMPT_PLACEHOLDERS.map((ph) => (
            <button
              key={ph}
              type="button"
              className="badge font-mono-code cursor-pointer hover:border-[var(--accent)]"
              onClick={() =>
                setPromptDrafts((prev) => ({
                  ...prev,
                  [step]: `${prev[step] ?? data?.defaultTemplates[step] ?? ''}\n${ph}`,
                }))
              }
            >
              {ph}
            </button>
          ))}
        </div>

        <textarea
          className="textarea font-mono-code text-xs min-h-[340px] leading-relaxed"
          value={activeTemplate}
          onChange={(e) => setPromptDrafts((prev) => ({ ...prev, [step]: e.target.value }))}
        />
      </div>
    </div>
  );
}
