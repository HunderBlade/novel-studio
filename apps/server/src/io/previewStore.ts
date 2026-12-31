import fs from 'node:fs';
import path from 'node:path';
import { ulid } from 'ulid';
import type { SegmentationMode } from '@novel-studio/shared';
import { AppError } from '../utils/errors.js';
import { atomicWriteFileSync, ensureDir, safeUnlinkSync, sweepOldFiles } from '../utils/fsAtomic.js';
import type { SplitChapter } from './chapterSplitter.js';

export interface ImportPreviewRecord {
  id: string;
  projectId: string;
  fileName: string;
  kind: 'paste' | 'txt' | 'epub' | 'docx' | 'pdf';
  detectedEncoding: string;
  candidates: string[];
  segmentationMode: SegmentationMode;
  rawText: string;
  chapters: SplitChapter[];
  createdAt: number;
}

const PREVIEW_TTL_MS = 30 * 60 * 1000;

export class ImportPreviewStore {
  private readonly dir: string;

  constructor(tmpDir: string) {
    this.dir = path.join(tmpDir, 'imports');
    ensureDir(this.dir);
  }

  save(data: Omit<ImportPreviewRecord, 'id' | 'createdAt'>): ImportPreviewRecord {
    sweepOldFiles(this.dir, PREVIEW_TTL_MS);
    const id = ulid();
    const record: ImportPreviewRecord = {
      ...data,
      id,
      createdAt: Date.now(),
    };
    atomicWriteFileSync(path.join(this.dir, `${id}.json`), JSON.stringify(record));
    return record;
  }

  saveRawBuffer(id: string, buffer: Buffer): void {
    ensureDir(this.dir);
    atomicWriteFileSync(path.join(this.dir, `${id}.bin`), buffer);
  }

  getRawBuffer(id: string): Buffer | null {
    const file = path.join(this.dir, `${id}.bin`);
    if (!fs.existsSync(file)) return null;
    return fs.readFileSync(file);
  }

  get(id: string): ImportPreviewRecord {
    const safeId = path.basename(id);
    const file = path.join(this.dir, `${safeId}.json`);
    if (!fs.existsSync(file)) {
      throw new AppError('IMPORT_PREVIEW_EXPIRED');
    }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as ImportPreviewRecord;
    if (Date.now() - parsed.createdAt > PREVIEW_TTL_MS) {
      this.remove(safeId);
      throw new AppError('IMPORT_PREVIEW_EXPIRED');
    }
    return parsed;
  }

  update(record: ImportPreviewRecord): void {
    atomicWriteFileSync(path.join(this.dir, `${path.basename(record.id)}.json`), JSON.stringify(record));
  }

  remove(id: string): void {
    const safeId = path.basename(id);
    safeUnlinkSync(path.join(this.dir, `${safeId}.json`));
    safeUnlinkSync(path.join(this.dir, `${safeId}.bin`));
  }
}
