import type { DbClient } from '../client.js';

export type SettingKey =
  | 'global_step_routing'
  | 'ui_preferences'
  | 'backup_policy'
  | 'default_concurrency';

export const DEFAULT_SETTINGS: Record<SettingKey, Record<string, unknown>> = {
  global_step_routing: {},
  ui_preferences: {
    theme: 'light',
    editorFontSize: 17,
  },
  backup_policy: {
    maxBackups: 10,
    autoBackupBeforeMigration: true,
  },
  default_concurrency: {
    agy_cli: 2,
    gemini: 5,
    openai_compat: 5,
    anthropic: 4,
  },
};

export class SettingsRepo {
  constructor(private readonly db: DbClient) {}

  getAll(): Record<string, unknown> {
    const rows = this.db.all<Array<{ key: string; value_json: string }>[number]>(
      `SELECT key, value_json FROM app_settings`,
    );
    const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value_json) as unknown;
      } catch {
      }
    }
    return out;
  }

  get<T>(key: string, fallback: T): T {
    const row = this.db.get<{ value_json: string }>(
      `SELECT value_json FROM app_settings WHERE key = ?`,
      [key],
    );
    if (!row) return fallback;
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return fallback;
    }
  }

  set(key: string, value: unknown): void {
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), now],
    );
  }
}
