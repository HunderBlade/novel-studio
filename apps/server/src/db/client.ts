import Database from 'better-sqlite3';
import path from 'node:path';
import { ensureDir } from '../utils/fsAtomic.js';

export interface DbRunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

export class DbClient {
  private db: Database.Database;
  readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      ensureDir(path.dirname(dbPath));
    }
    this.db = this.openAndConfigure(dbPath);
  }

  private openAndConfigure(dbPath: string): Database.Database {
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    db.pragma('synchronous = NORMAL');
    db.pragma('temp_store = MEMORY');
    return db;
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  run(sql: string, params: unknown[] = []): DbRunResult {
    const stmt = this.db.prepare(sql);
    return stmt.run(...params);
  }

  get<T>(sql: string, params: unknown[] = []): T | undefined {
    const stmt = this.db.prepare(sql);
    return stmt.get(...params) as T | undefined;
  }

  all<T>(sql: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as T[];
  }

  pragma<T = unknown>(source: string): T {
    return this.db.pragma(source) as T;
  }

  transaction<T>(fn: () => T): T {
    const wrapped = this.db.transaction(fn);
    return wrapped();
  }

  vacuumInto(targetFile: string): void {
    const escaped = targetFile.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escaped}'`);
  }

  checkpoint(mode: 'PASSIVE' | 'TRUNCATE' = 'PASSIVE'): void {
    this.db.pragma(`wal_checkpoint(${mode})`);
  }

  reopen(): void {
    this.close();
    this.db = this.openAndConfigure(this.dbPath);
  }

  close(): void {
    if (this.db.open) {
      this.db.close();
    }
  }

  checkFts5(): boolean {
    try {
      const rows = this.pragma<Array<{ compile_options: string }>>('compile_options');
      return rows.some((r) => r.compile_options.includes('ENABLE_FTS5'));
    } catch {
      return false;
    }
  }

  integrityCheck(): boolean {
    try {
      const rows = this.pragma<Array<{ integrity_check: string }>>('integrity_check');
      return rows.length === 1 && rows[0].integrity_check === 'ok';
    } catch {
      return false;
    }
  }
}
