import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DbClient } from './client.js';
import { runMigrations } from './migrator.js';
import { BackupService } from '../backup/backupService.js';

describe('DbClient, migrations & BackupService', () => {
  it('applies migrations, enables WAL & FTS5, and creates rotated VACUUM INTO backups', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-studio-db-'));
    try {
      const dbPath = path.join(tmpDir, 'test.db');
      const backupsDir = path.join(tmpDir, 'backups');
      const db = new DbClient(dbPath);
      const journal = db.pragma<Array<{ journal_mode: string }>>('journal_mode');
      expect(journal[0].journal_mode).toBe('wal');
      expect(db.checkFts5()).toBe(true);

      const res1 = runMigrations(db);
      expect(res1.applied).toEqual(['0001_init.sql', '0002_fts.sql']);
      expect(res1.currentVersion).toBe(2);

      const res2 = runMigrations(db);
      expect(res2.applied).toEqual([]);

      const backupService = new BackupService(db, backupsDir, 2);
      const b1 = backupService.createBackup('snap');
      const b2 = backupService.createBackup('snap');
      const b3 = backupService.createBackup('snap');
      expect(fs.existsSync(path.join(backupsDir, b3.fileName))).toBe(true);
      expect(backupService.listBackups().length).toBe(2);
      expect(b1.sizeBytes).toBeGreaterThan(0);
      expect(b2.sizeBytes).toBeGreaterThan(0);

      expect(db.integrityCheck()).toBe(true);
      db.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
