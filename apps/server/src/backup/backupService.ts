import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { DbClient } from '../db/client.js';
import { runMigrations } from '../db/migrator.js';
import { AppError } from '../utils/errors.js';
import { ensureDir, safeUnlinkSync } from '../utils/fsAtomic.js';

export interface BackupInfo {
  fileName: string;
  sizeBytes: number;
  createdAt: string;
}

function formatBackupTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

export class BackupService {
  constructor(
    private readonly db: DbClient,
    private readonly backupsDir: string,
    private readonly maxBackups = 10,
  ) {
    ensureDir(backupsDir);
  }

  listBackups(): BackupInfo[] {
    ensureDir(this.backupsDir);
    return fs
      .readdirSync(this.backupsDir)
      .filter((f) => f.endsWith('.db') && !f.endsWith('.tmp'))
      .map((fileName) => {
        const stat = fs.statSync(path.join(this.backupsDir, fileName));
        return {
          fileName,
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.fileName.localeCompare(a.fileName));
  }

  createBackup(prefix = 'novel-studio'): BackupInfo {
    ensureDir(this.backupsDir);
    const baseName = `${prefix}-${formatBackupTimestamp(new Date())}.db`;
    let targetName = baseName;
    let counter = 1;
    while (fs.existsSync(path.join(this.backupsDir, targetName))) {
      targetName = baseName.replace(/\.db$/, `-${counter}.db`);
      counter++;
    }
    const targetPath = path.join(this.backupsDir, targetName);
    const tmpPath = `${targetPath}.tmp`;

    safeUnlinkSync(tmpPath);
    try {
      this.db.vacuumInto(tmpPath);
      fs.renameSync(tmpPath, targetPath);
    } catch (err) {
      safeUnlinkSync(tmpPath);
      throw err;
    }

    this.rotate();
    const stat = fs.statSync(targetPath);
    return {
      fileName: targetName,
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
    };
  }

  restoreBackup(fileName: string, options?: { isBusy?: () => boolean }): { preRestoreBackup: BackupInfo } {
    if (options?.isBusy?.()) {
      throw new AppError('BACKUP_RESTORE_BUSY');
    }
    const safeName = path.basename(fileName);
    if (safeName !== fileName || !safeName.endsWith('.db')) {
      throw new AppError('VALIDATION_ERROR', { message: 'Tên file backup không hợp lệ.' });
    }
    const sourcePath = path.join(this.backupsDir, safeName);
    if (!fs.existsSync(sourcePath)) {
      throw new AppError('NOT_FOUND', { message: 'Không tìm thấy bản sao lưu.' });
    }

    let checkDb: Database.Database | undefined;
    try {
      checkDb = new Database(sourcePath, { readonly: true });
      const rows = checkDb.pragma('integrity_check') as Array<{ integrity_check: string }>;
      if (!(rows.length === 1 && rows[0].integrity_check === 'ok')) {
        throw new AppError('BACKUP_INVALID_SQLITE');
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('BACKUP_INVALID_SQLITE', { cause: err });
    } finally {
      checkDb?.close();
    }

    const preRestoreBackup = this.createBackup('pre-restore');
    const dbPath = this.db.dbPath;
    if (dbPath === ':memory:') {
      throw new AppError('VALIDATION_ERROR', { message: 'Không thể restore trên in-memory database.' });
    }

    this.db.close();
    try {
      safeUnlinkSync(`${dbPath}-wal`);
      safeUnlinkSync(`${dbPath}-shm`);
      const tmpRestore = `${dbPath}.restore.tmp`;
      fs.copyFileSync(sourcePath, tmpRestore);
      fs.renameSync(tmpRestore, dbPath);
    } finally {
      this.db.reopen();
      runMigrations(this.db);
    }

    return { preRestoreBackup };
  }

  private rotate(): void {
    const items = this.listBackups();
    if (items.length <= this.maxBackups) return;
    for (const old of items.slice(this.maxBackups)) {
      safeUnlinkSync(path.join(this.backupsDir, old.fileName));
    }
  }
}
