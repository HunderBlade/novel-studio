import { ulid } from 'ulid';
import {
  maskApiKey,
  type ProviderConfigPublic,
  type ProviderKind,
} from '@novel-studio/shared';
import type { DbClient } from '../client.js';
import type { SecretStore } from '../../security/secretStore.js';
import { AppError } from '../../utils/errors.js';

interface ProviderRow {
  id: string;
  kind: ProviderKind;
  label: string;
  base_url: string;
  secret_ref: string | null;
  api_key_masked: string | null;
  binary_path: string | null;
  default_model: string;
  concurrency_limit: number;
  is_enabled: number;
  updated_at: string;
}

export interface ProviderInternalRecord {
  id: string;
  kind: ProviderKind;
  label: string;
  baseUrl: string;
  secretRef: string | null;
  apiKeyMasked: string | null;
  binaryPath: string | null;
  defaultModel: string;
  concurrencyLimit: number;
  isEnabled: boolean;
  updatedAt: string;
}

function isLocalUrl(baseUrl: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(baseUrl);
}

function isKeyRequired(kind: ProviderKind, baseUrl: string): boolean {
  if (kind === 'agy_cli') return false;
  if (kind === 'openai_compat' && isLocalUrl(baseUrl)) return false;
  return true;
}

export class ProviderRepo {
  constructor(
    private readonly db: DbClient,
    private readonly secretStore: SecretStore,
  ) {}

  private toPublic(row: ProviderRow): ProviderConfigPublic {
    const required = isKeyRequired(row.kind, row.base_url);
    return {
      id: row.id,
      kind: row.kind,
      label: row.label,
      baseUrl: row.base_url,
      apiKeyMasked: row.api_key_masked,
      secretStatus: this.secretStore.getStatus(row.secret_ref, required),
      binaryPath: row.binary_path,
      defaultModel: row.default_model,
      concurrencyLimit: row.concurrency_limit,
      isEnabled: row.is_enabled === 1,
      updatedAt: row.updated_at,
    };
  }

  private toInternal(row: ProviderRow): ProviderInternalRecord {
    return {
      id: row.id,
      kind: row.kind,
      label: row.label,
      baseUrl: row.base_url,
      secretRef: row.secret_ref,
      apiKeyMasked: row.api_key_masked,
      binaryPath: row.binary_path,
      defaultModel: row.default_model,
      concurrencyLimit: row.concurrency_limit,
      isEnabled: row.is_enabled === 1,
      updatedAt: row.updated_at,
    };
  }

  listPublic(): ProviderConfigPublic[] {
    const rows = this.db.all<ProviderRow>(
      `SELECT * FROM provider_configs ORDER BY updated_at ASC`,
    );
    return rows.map((r) => this.toPublic(r));
  }

  getInternal(id: string): ProviderInternalRecord | null {
    const row = this.db.get<ProviderRow>(`SELECT * FROM provider_configs WHERE id = ?`, [id]);
    return row ? this.toInternal(row) : null;
  }

  getPublic(id: string): ProviderConfigPublic | null {
    const row = this.db.get<ProviderRow>(`SELECT * FROM provider_configs WHERE id = ?`, [id]);
    return row ? this.toPublic(row) : null;
  }

  create(input: {
    kind: ProviderKind;
    label: string;
    baseUrl?: string;
    apiKey?: string;
    binaryPath?: string | null;
    defaultModel?: string;
    concurrencyLimit?: number;
    isEnabled?: boolean;
  }): ProviderConfigPublic {
    const id = ulid();
    const now = new Date().toISOString();
    let secretRef: string | null = null;
    let apiKeyMasked: string | null = null;
    const rawKey = input.apiKey?.trim();
    if (rawKey) {
      secretRef = ulid();
      this.secretStore.setSecret(secretRef, rawKey);
      apiKeyMasked = maskApiKey(rawKey);
    }

    const defaultConcurrency =
      input.concurrencyLimit ?? (input.kind === 'agy_cli' ? 2 : 5);

    this.db.run(
      `INSERT INTO provider_configs
       (id, kind, label, base_url, secret_ref, api_key_masked, binary_path, default_model, concurrency_limit, is_enabled, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.kind,
        input.label,
        input.baseUrl ?? '',
        secretRef,
        apiKeyMasked,
        input.binaryPath ?? null,
        input.defaultModel ?? '',
        defaultConcurrency,
        input.isEnabled === false ? 0 : 1,
        now,
      ],
    );

    const created = this.getPublic(id);
    if (!created) throw new AppError('INTERNAL_ERROR');
    return created;
  }

  update(
    id: string,
    input: {
      label?: string;
      baseUrl?: string;
      apiKey?: string;
      clearApiKey?: boolean;
      binaryPath?: string | null;
      defaultModel?: string;
      concurrencyLimit?: number;
      isEnabled?: boolean;
    },
  ): ProviderConfigPublic {
    const existing = this.getInternal(id);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy cấu hình AI.' });

    let secretRef = existing.secretRef;
    let apiKeyMasked = existing.apiKeyMasked;

    if (input.clearApiKey) {
      if (secretRef) this.secretStore.deleteSecret(secretRef);
      secretRef = null;
      apiKeyMasked = null;
    } else if (
      input.apiKey !== undefined &&
      input.apiKey.trim() !== '' &&
      input.apiKey.trim() !== existing.apiKeyMasked
    ) {
      const ref = secretRef ?? ulid();
      this.secretStore.setSecret(ref, input.apiKey.trim());
      secretRef = ref;
      apiKeyMasked = maskApiKey(input.apiKey.trim());
    }

    const now = new Date().toISOString();
    this.db.run(
      `UPDATE provider_configs
       SET label = ?, base_url = ?, secret_ref = ?, api_key_masked = ?,
           binary_path = ?, default_model = ?, concurrency_limit = ?, is_enabled = ?, updated_at = ?
       WHERE id = ?`,
      [
        input.label ?? existing.label,
        input.baseUrl ?? existing.baseUrl,
        secretRef,
        apiKeyMasked,
        input.binaryPath !== undefined ? input.binaryPath : existing.binaryPath,
        input.defaultModel ?? existing.defaultModel,
        input.concurrencyLimit ?? existing.concurrencyLimit,
        input.isEnabled !== undefined ? (input.isEnabled ? 1 : 0) : existing.isEnabled ? 1 : 0,
        now,
        id,
      ],
    );

    const updated = this.getPublic(id);
    if (!updated) throw new AppError('INTERNAL_ERROR');
    return updated;
  }

  delete(id: string): void {
    const existing = this.getInternal(id);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy cấu hình AI.' });
    if (existing.secretRef) {
      this.secretStore.deleteSecret(existing.secretRef);
    }
    this.db.run(`DELETE FROM provider_configs WHERE id = ?`, [id]);
  }
}
