import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import {
  PIPELINE_STEPS,
  PROVIDER_KINDS,
  type PipelineStep,
  type ProviderConfigPublic,
  type ProviderKind,
  type StepRoutingMap,
} from '@novel-studio/shared';
import { apiFetch } from '../lib/api';
import { confirmAction } from '../store/confirmStore';

interface BackupInfo {
  fileName: string;
  sizeBytes: number;
  createdAt: string;
}

interface DiagnosticsResponse {
  runtime: { node: string; platform: string; uptimeSec: number };
  database: { driver: string; wal: boolean; fts5: boolean; schemaVersion: number; sizeBytes: number };
  agyCli: { detected: boolean; path: string | null };
  secretStore: { backend: string; masterKeyReady: boolean; needsReentryCount: number };
  storage: { backupsCount: number; exportsCount: number; tmpOrphanFiles: number };
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'providers' | 'backups' | 'diagnostics'>('providers');

  const [kind, setKind] = useState<ProviderKind>('agy_cli');
  const [label, setLabel] = useState('Antigravity CLI');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [defaultModel, setDefaultModel] = useState('gemini-4-neon-low');
  const [concurrencyLimit, setConcurrencyLimit] = useState(2);
  const [healthMsg, setHealthMsg] = useState<Record<string, string>>({});
  const [modelsByProvider, setModelsByProvider] = useState<Record<string, Array<{ id: string; displayName: string }>>>({});
  const [notice, setNotice] = useState('');

  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: () => apiFetch<{ providers: ProviderConfigPublic[] }>('/api/providers'),
  });

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<{ settings: { global_step_routing?: StepRoutingMap } }>('/api/settings'),
  });

  const backupsQuery = useQuery({
    queryKey: ['backups'],
    queryFn: () => apiFetch<{ backups: BackupInfo[] }>('/api/backups'),
    enabled: tab === 'backups',
  });

  const diagnosticsQuery = useQuery({
    queryKey: ['diagnostics'],
    queryFn: () => apiFetch<DiagnosticsResponse>('/api/diagnostics'),
    enabled: tab === 'diagnostics',
  });

  const addProviderMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/providers', {
        method: 'POST',
        body: JSON.stringify({
          kind,
          label,
          baseUrl,
          apiKey: apiKey || undefined,
          defaultModel,
          concurrencyLimit,
        }),
      }),
    onSuccess: () => {
      setApiKey('');
      setNotice('Đã thêm cấu hình AI.');
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const deleteProviderMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/providers/${id}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['providers'] }),
  });

  const saveRoutingMutation = useMutation({
    mutationFn: (routing: StepRoutingMap) =>
      apiFetch('/api/settings/global_step_routing', {
        method: 'PUT',
        body: JSON.stringify(routing),
      }),
    onSuccess: () => {
      setNotice('Đã lưu phân công provider theo từng bước.');
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
    },
  });

  const createBackupMutation = useMutation({
    mutationFn: () => apiFetch('/api/backups', { method: 'POST' }),
    onSuccess: () => {
      setNotice('Đã tạo bản sao lưu SQLite an toàn.');
      void queryClient.invalidateQueries({ queryKey: ['backups'] });
    },
  });

  const restoreBackupMutation = useMutation({
    mutationFn: (fileName: string) => apiFetch(`/api/backups/${encodeURIComponent(fileName)}/restore`, { method: 'POST' }),
    onSuccess: () => {
      setNotice('Đã khôi phục database (đã tạo pre-restore backup).');
      void queryClient.invalidateQueries();
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const checkHealth = async (id: string) => {
    try {
      const res = await apiFetch<{ health: { status: string; message: string; latencyMs: number } }>(
        `/api/providers/${id}/health`,
        { method: 'POST' },
      );
      setHealthMsg((prev) => ({
        ...prev,
        [id]: `${res.health.status.toUpperCase()} (${res.health.latencyMs}ms): ${res.health.message}`,
      }));
    } catch (err) {
      setHealthMsg((prev) => ({ ...prev, [id]: (err as Error).message }));
    }
  };

  const fetchModels = async (id: string) => {
    try {
      const res = await apiFetch<{ models: Array<{ id: string; displayName: string }> }>(
        `/api/providers/${id}/models?refresh=1`,
      );
      setModelsByProvider((prev) => ({ ...prev, [id]: res.models }));
      setNotice(`Đã tải ${res.models.length} models.`);
    } catch (err) {
      setNotice((err as Error).message);
    }
  };

  const providers = providersQuery.data?.providers ?? [];
  const globalRouting = settingsQuery.data?.settings.global_step_routing ?? {};

  const updateStepRoute = (step: PipelineStep, providerConfigId: string, model: string) => {
    const next: StepRoutingMap = { ...globalRouting };
    if (!providerConfigId) {
      delete next[step];
    } else {
      next[step] = { providerConfigId, model: model || 'gemini-4-neon-low' };
    }
    saveRoutingMutation.mutate(next);
  };

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <h1 className="text-2xl font-bold tracking-tight mb-4">Cài đặt hệ thống & Nguồn AI</h1>

      <div className="flex gap-2 mb-6">
        <button type="button" className={`btn ${tab === 'providers' ? 'btn-primary' : ''}`} onClick={() => setTab('providers')}>
          AI Providers & Routing
        </button>
        <button type="button" className={`btn ${tab === 'backups' ? 'btn-primary' : ''}`} onClick={() => setTab('backups')}>
          Sao lưu & Khôi phục
        </button>
        <button type="button" className={`btn ${tab === 'diagnostics' ? 'btn-primary' : ''}`} onClick={() => setTab('diagnostics')}>
          Chẩn đoán
        </button>
      </div>

      {notice && <div className="card p-3 mb-4 text-sm bg-[var(--bg-subtle)]">{notice}</div>}

      {tab === 'providers' && (
        <div className="flex flex-col gap-6">
          <div className="card p-5 flex flex-col gap-3">
            <h2 className="text-base font-semibold">Thêm cấu hình AI</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                className="select"
                value={kind}
                onChange={(e) => {
                  const next = e.target.value as ProviderKind;
                  setKind(next);
                  setConcurrencyLimit(next === 'agy_cli' ? 2 : 5);
                }}
              >
                {PROVIDER_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
              <input className="input" placeholder="Tên gợi nhớ" value={label} onChange={(e) => setLabel(e.target.value)} />
              <input className="input" placeholder="Model mặc định" value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)} />
              {kind !== 'agy_cli' && (
                <>
                  <input className="input" placeholder="Base URL (tùy chọn cho Ollama/OpenRouter)" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
                  <input className="input" type="password" placeholder="API Key (được mã hóa tách khỏi .db)" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
                </>
              )}
              <input
                className="input"
                type="number"
                min={1}
                max={10}
                value={concurrencyLimit}
                onChange={(e) => setConcurrencyLimit(Number(e.target.value))}
                title="Giới hạn luồng song song"
              />
            </div>
            <div className="flex justify-end">
              <button type="button" className="btn btn-primary" disabled={!label.trim()} onClick={() => addProviderMutation.mutate()}>
                <Plus className="w-4 h-4" /> Thêm Provider
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {providers.map((p) => (
              <div key={p.id} className="card p-4 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <strong>{p.label}</strong>
                    <span className="badge font-mono-code">{p.kind}</span>
                    <span className={`badge ${p.secretStatus === 'needs_reentry' ? 'badge-pending' : p.secretStatus === 'configured' || p.secretStatus === 'not_required' ? 'badge-approved' : 'badge-error'}`}>
                      {p.secretStatus}
                    </span>
                    {p.apiKeyMasked && <span className="font-mono-code text-xs text-[var(--text-secondary)]">{p.apiKeyMasked}</span>}
                  </div>
                  <div className="flex gap-1.5">
                    <button type="button" className="btn btn-sm" onClick={() => void checkHealth(p.id)}>
                      Kiểm tra
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => void fetchModels(p.id)}>
                      <RefreshCw className="w-3 h-3" /> Models
                    </button>
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => deleteProviderMutation.mutate(p.id)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {p.secretStatus === 'needs_reentry' && (
                  <div className="text-xs text-[var(--pending-fg)] flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Không giải mã được key cũ trên máy này. Vui lòng nhập lại API key.
                  </div>
                )}
                {healthMsg[p.id] && <div className="text-xs font-mono-code text-[var(--text-secondary)]">{healthMsg[p.id]}</div>}
                {modelsByProvider[p.id] && (
                  <div className="text-xs text-[var(--text-secondary)]">
                    Models: {modelsByProvider[p.id].slice(0, 8).map((m) => m.id).join(', ')}
                    {modelsByProvider[p.id].length > 8 ? ` ... (+${modelsByProvider[p.id].length - 8})` : ''}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="card p-5 flex flex-col gap-3">
            <h2 className="text-base font-semibold">Phân công Provider mặc định theo bước (Per-Step Routing)</h2>
            {PIPELINE_STEPS.map((step) => {
              const current = globalRouting[step];
              return (
                <div key={step} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
                  <span className="font-mono-code text-sm font-medium">{step}</span>
                  <select
                    className="select"
                    value={current?.providerConfigId ?? ''}
                    onChange={(e) => {
                      const target = providers.find((x) => x.id === e.target.value);
                      updateStepRoute(step, e.target.value, target?.defaultModel ?? 'gemini-4-neon-low');
                    }}
                  >
                    <option value="">Tự chọn provider đầu tiên</option>
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>{p.label} ({p.kind})</option>
                    ))}
                  </select>
                  <input
                    className="input font-mono-code text-xs"
                    placeholder="model id"
                    value={current?.model ?? ''}
                    onChange={(e) => current?.providerConfigId && updateStepRoute(step, current.providerConfigId, e.target.value)}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'backups' && (
        <div className="card p-5 flex flex-col gap-4">
          <div className="flex justify-between items-center">
            <p className="text-sm text-[var(--text-secondary)]">
              Backup nóng bằng <code>VACUUM INTO</code> (không chứa BYOK API keys), xoay vòng tối đa 10 bản.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => createBackupMutation.mutate()}>
              Sao lưu ngay
            </button>
          </div>
          <div className="flex flex-col gap-2">
            {(backupsQuery.data?.backups ?? []).map((b) => (
              <div key={b.fileName} className="flex items-center justify-between p-3 rounded-md border border-[var(--border)] text-sm">
                <div>
                  <div className="font-mono-code text-xs">{b.fileName}</div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    {(b.sizeBytes / 1024).toFixed(1)} KB · {new Date(b.createdAt).toLocaleString('vi-VN')}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    void (async () => {
                      const ok = await confirmAction({
                        title: 'Khôi phục cơ sở dữ liệu',
                        message: `Khôi phục từ "${b.fileName}"? Hệ thống sẽ tự tạo pre-restore backup trước khi ghi đè.`,
                        confirmLabel: 'Khôi phục',
                        danger: true,
                      });
                      if (ok) restoreBackupMutation.mutate(b.fileName);
                    })();
                  }}
                >
                  Khôi phục
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'diagnostics' && diagnosticsQuery.data && (
        <div className="card p-5 font-mono-code text-xs whitespace-pre-wrap leading-relaxed">
          {JSON.stringify(diagnosticsQuery.data, null, 2)}
        </div>
      )}
    </div>
  );
}
