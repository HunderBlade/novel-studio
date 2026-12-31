import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DbClient } from './client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

export interface MigrationResult {
  applied: string[];
  currentVersion: number;
}

export function getMigrationFiles(): Array<{ version: number; name: string; fullPath: string }> {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+_.+\.sql$/.test(f))
    .map((f) => {
      const match = f.match(/^(\d+)_(.+)\.sql$/);
      if (!match) throw new Error(`Invalid migration filename: ${f}`);
      return {
        version: Number(match[1]),
        name: f,
        fullPath: path.join(MIGRATIONS_DIR, f),
      };
    })
    .sort((a, b) => a.version - b.version);
}

export function hasSchemaMigrationsTable(db: DbClient): boolean {
  const row = db.get<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'`,
  );
  return Boolean(row);
}

export function getCurrentSchemaVersion(db: DbClient): number {
  if (!hasSchemaMigrationsTable(db)) return 0;
  const row = db.get<{ maxVersion: number | null }>(
    `SELECT MAX(version) AS maxVersion FROM schema_migrations`,
  );
  return row?.maxVersion ?? 0;
}

export function runMigrations(
  db: DbClient,
  options?: { beforeMigrateBackup?: () => void },
): MigrationResult {
  const files = getMigrationFiles();
  const hasHistory = hasSchemaMigrationsTable(db);
  const currentVersion = hasHistory ? getCurrentSchemaVersion(db) : 0;
  const pending = files.filter((f) => f.version > currentVersion);

  if (pending.length === 0) {
    return { applied: [], currentVersion };
  }

  if (hasHistory && currentVersion > 0 && options?.beforeMigrateBackup) {
    options.beforeMigrateBackup();
  }

  const applied: string[] = [];
  for (const migration of pending) {
    const sql = fs.readFileSync(migration.fullPath, 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.run(
        `INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`,
        [migration.version, migration.name, new Date().toISOString()],
      );
    });
    applied.push(migration.name);
  }

  return {
    applied,
    currentVersion: pending[pending.length - 1].version,
  };
}
