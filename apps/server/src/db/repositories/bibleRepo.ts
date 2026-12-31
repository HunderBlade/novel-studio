import { ulid } from 'ulid';
import {
  foldVietnameseText,
  type BibleCategory,
  type BibleEntry,
  type BibleOrigin,
  type BibleStatus,
  type ConflictMode,
} from '@novel-studio/shared';
import type { DbClient } from '../client.js';
import { AppError } from '../../utils/errors.js';

interface BibleEntryRow {
  id: string;
  project_id: string;
  category: BibleCategory;
  source_term: string;
  source_term_folded: string;
  target_term: string;
  target_term_folded: string;
  aliases_json: string;
  notes: string;
  status: BibleStatus;
  origin: BibleOrigin;
  first_chapter_index: number | null;
  updated_at: string;
}

export class BibleRepo {
  constructor(private readonly db: DbClient) {}

  private toDomain(row: BibleEntryRow): BibleEntry {
    let aliases: string[] = [];
    try {
      aliases = JSON.parse(row.aliases_json) as string[];
    } catch {
    }
    return {
      id: row.id,
      projectId: row.project_id,
      category: row.category,
      sourceTerm: row.source_term,
      targetTerm: row.target_term,
      aliases,
      notes: row.notes,
      status: row.status,
      origin: row.origin,
      firstChapterIndex: row.first_chapter_index,
      updatedAt: row.updated_at,
    };
  }

  private syncFts(row: {
    id: string;
    projectId: string;
    sourceFolded: string;
    targetFolded: string;
    aliases: string[];
    notes: string;
  }): void {
    this.db.run(`DELETE FROM bible_entries_fts WHERE entry_id = ?`, [row.id]);
    this.db.run(
      `INSERT INTO bible_entries_fts (entry_id, project_id, source_term_folded, target_term_folded, aliases_folded, notes_folded)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.projectId,
        row.sourceFolded,
        row.targetFolded,
        foldVietnameseText(row.aliases.join(' ')),
        foldVietnameseText(row.notes),
      ],
    );
  }

  list(
    projectId: string,
    filter?: { status?: BibleStatus; category?: BibleCategory; query?: string },
  ): BibleEntry[] {
    const conditions = ['project_id = ?'];
    const params: unknown[] = [projectId];

    if (filter?.status) {
      conditions.push('status = ?');
      params.push(filter.status);
    }
    if (filter?.category) {
      conditions.push('category = ?');
      params.push(filter.category);
    }
    if (filter?.query?.trim()) {
      const folded = foldVietnameseText(filter.query);
      const ftsQuery = folded
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => `"${t.replace(/"/g, '')}"*`)
        .join(' ');
      if (ftsQuery) {
        const matches = this.db.all<{ entry_id: string }>(
          `SELECT entry_id FROM bible_entries_fts WHERE project_id = ? AND bible_entries_fts MATCH ?`,
          [projectId, ftsQuery],
        );
        if (matches.length === 0) return [];
        const ids = matches.map((m) => m.entry_id);
        conditions.push(`id IN (${ids.map(() => '?').join(',')})`);
        params.push(...ids);
      }
    }

    const rows = this.db.all<BibleEntryRow>(
      `SELECT * FROM bible_entries WHERE ${conditions.join(' AND ')} ORDER BY CASE status WHEN 'locked' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, updated_at DESC`,
      params,
    );
    return rows.map((r) => this.toDomain(r));
  }

  getById(id: string): BibleEntry | null {
    const row = this.db.get<BibleEntryRow>(`SELECT * FROM bible_entries WHERE id = ?`, [id]);
    return row ? this.toDomain(row) : null;
  }

  getBySourceTerm(projectId: string, sourceTerm: string): BibleEntry | null {
    const folded = foldVietnameseText(sourceTerm);
    const row = this.db.get<BibleEntryRow>(
      `SELECT * FROM bible_entries WHERE project_id = ? AND source_term_folded = ?`,
      [projectId, folded],
    );
    return row ? this.toDomain(row) : null;
  }

  create(
    projectId: string,
    input: {
      category: BibleCategory;
      sourceTerm: string;
      targetTerm: string;
      aliases?: string[];
      notes?: string;
      status?: BibleStatus;
      origin?: BibleOrigin;
      firstChapterIndex?: number | null;
    },
  ): BibleEntry {
    const sourceFolded = foldVietnameseText(input.sourceTerm);
    const existing = this.db.get<BibleEntryRow>(
      `SELECT * FROM bible_entries WHERE project_id = ? AND source_term_folded = ?`,
      [projectId, sourceFolded],
    );
    if (existing) {
      throw new AppError('CONFLICT', {
        message: `Thuật ngữ "${input.sourceTerm}" đã tồn tại trong Sổ tay truyện.`,
      });
    }

    const id = ulid();
    const now = new Date().toISOString();
    const aliases = Array.from(new Set((input.aliases ?? []).map((a) => a.trim()).filter(Boolean)));
    const targetFolded = foldVietnameseText(input.targetTerm);
    const notes = input.notes ?? '';

    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO bible_entries
         (id, project_id, category, source_term, source_term_folded, target_term, target_term_folded, aliases_json, notes, status, origin, first_chapter_index, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          projectId,
          input.category,
          input.sourceTerm.trim(),
          sourceFolded,
          input.targetTerm.trim(),
          targetFolded,
          JSON.stringify(aliases),
          notes,
          input.status ?? 'locked',
          input.origin ?? 'user',
          input.firstChapterIndex ?? null,
          now,
        ],
      );
      this.syncFts({ id, projectId, sourceFolded, targetFolded, aliases, notes });
    });

    const created = this.getById(id);
    if (!created) throw new AppError('INTERNAL_ERROR');
    return created;
  }

  update(
    id: string,
    input: {
      category?: BibleCategory;
      sourceTerm?: string;
      targetTerm?: string;
      aliases?: string[];
      notes?: string;
      status?: BibleStatus;
    },
  ): BibleEntry {
    const existing = this.db.get<BibleEntryRow>(`SELECT * FROM bible_entries WHERE id = ?`, [id]);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy mục thuật ngữ.' });

    const sourceTerm = input.sourceTerm?.trim() ?? existing.source_term;
    const sourceFolded = foldVietnameseText(sourceTerm);
    const targetTerm = input.targetTerm?.trim() ?? existing.target_term;
    const targetFolded = foldVietnameseText(targetTerm);
    const aliases =
      input.aliases !== undefined
        ? Array.from(new Set(input.aliases.map((a) => a.trim()).filter(Boolean)))
        : (JSON.parse(existing.aliases_json) as string[]);
    const notes = input.notes ?? existing.notes;
    const now = new Date().toISOString();

    this.db.transaction(() => {
      this.db.run(
        `UPDATE bible_entries
         SET category = ?, source_term = ?, source_term_folded = ?, target_term = ?, target_term_folded = ?,
             aliases_json = ?, notes = ?, status = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.category ?? existing.category,
          sourceTerm,
          sourceFolded,
          targetTerm,
          targetFolded,
          JSON.stringify(aliases),
          notes,
          input.status ?? existing.status,
          now,
          id,
        ],
      );
      this.syncFts({
        id,
        projectId: existing.project_id,
        sourceFolded,
        targetFolded,
        aliases,
        notes,
      });
    });

    const updated = this.getById(id);
    if (!updated) throw new AppError('INTERNAL_ERROR');
    return updated;
  }

  delete(id: string): void {
    const existing = this.db.get<BibleEntryRow>(`SELECT * FROM bible_entries WHERE id = ?`, [id]);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy mục thuật ngữ.' });
    this.db.transaction(() => {
      this.db.run(`DELETE FROM bible_entries_fts WHERE entry_id = ?`, [id]);
      this.db.run(`DELETE FROM bible_entries WHERE id = ?`, [id]);
    });
  }

  bulkUpdateStatus(projectId: string, entryIds: string[], status: BibleStatus): number {
    if (entryIds.length === 0) return 0;
    const now = new Date().toISOString();
    const res = this.db.run(
      `UPDATE bible_entries SET status = ?, updated_at = ? WHERE project_id = ? AND id IN (${entryIds.map(() => '?').join(',')})`,
      [status, now, projectId, ...entryIds],
    );
    return res.changes;
  }

  upsertFromAiExtract(
    projectId: string,
    chapterIndex: number,
    entries: Array<{
      category: BibleCategory;
      sourceTerm: string;
      suggestedTargetTerm: string;
      aliases: string[];
      notes: string;
    }>,
  ): { added: number; enriched: number; skippedLocked: number } {
    let added = 0;
    let enriched = 0;
    let skippedLocked = 0;

    this.db.transaction(() => {
      for (const entry of entries) {
        const sourceFolded = foldVietnameseText(entry.sourceTerm);
        if (!sourceFolded) continue;
        const existing = this.db.get<BibleEntryRow>(
          `SELECT * FROM bible_entries WHERE project_id = ? AND source_term_folded = ?`,
          [projectId, sourceFolded],
        );

        if (!existing) {
          this.create(projectId, {
            category: entry.category,
            sourceTerm: entry.sourceTerm,
            targetTerm: entry.suggestedTargetTerm,
            aliases: entry.aliases,
            notes: entry.notes,
            status: 'pending',
            origin: 'ai',
            firstChapterIndex: chapterIndex,
          });
          added++;
          continue;
        }

        if (existing.status === 'locked') {
          skippedLocked++;
          continue;
        }

        if (existing.status === 'approved' || existing.status === 'pending') {
          const oldAliases = JSON.parse(existing.aliases_json) as string[];
          const mergedAliases = Array.from(new Set([...oldAliases, ...entry.aliases.map((a) => a.trim()).filter(Boolean)]));
          const mergedNotes =
            !existing.notes && entry.notes
              ? entry.notes
              : entry.notes && !existing.notes.includes(entry.notes)
                ? `${existing.notes}\n${entry.notes}`.trim()
                : existing.notes;
          if (mergedAliases.length !== oldAliases.length || mergedNotes !== existing.notes) {
            this.update(existing.id, { aliases: mergedAliases, notes: mergedNotes });
            enriched++;
          }
        }
      }
    });

    return { added, enriched, skippedLocked };
  }

  applyImport(
    projectId: string,
    entries: Array<{
      category: BibleCategory;
      sourceTerm: string;
      targetTerm: string;
      aliases: string[];
      notes: string;
      status: BibleStatus;
    }>,
    mode: ConflictMode,
  ): { added: number; updated: number; skipped: number } {
    let added = 0;
    let updated = 0;
    let skipped = 0;

    this.db.transaction(() => {
      for (const entry of entries) {
        const existing = this.getBySourceTerm(projectId, entry.sourceTerm);
        if (!existing) {
          this.create(projectId, { ...entry, origin: 'import' });
          added++;
          continue;
        }
        if (existing.status === 'locked' || mode === 'skip') {
          skipped++;
          continue;
        }
        const nextStatus =
          mode === 'keep_locked' && existing.status === 'approved' && entry.status === 'pending'
            ? 'approved'
            : entry.status;
        this.update(existing.id, {
          category: entry.category,
          targetTerm: entry.targetTerm,
          aliases: entry.aliases,
          notes: entry.notes,
          status: nextStatus,
        });
        updated++;
      }
    });

    return { added, updated, skipped };
  }
}
