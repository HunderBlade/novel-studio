import { ulid } from 'ulid';
import {
  foldVietnameseText,
  normalizeContextKey,
  type BibleOrigin,
  type BibleStatus,
  type ConflictMode,
  type PronounRule,
} from '@novel-studio/shared';
import type { DbClient } from '../client.js';
import { AppError } from '../../utils/errors.js';

interface PronounRow {
  id: string;
  project_id: string;
  speaker: string;
  speaker_folded: string;
  listener: string;
  listener_folded: string;
  context_key: string;
  speaker_self: string;
  listener_address: string;
  context_note: string;
  status: BibleStatus;
  origin: BibleOrigin;
  updated_at: string;
}

export class PronounRepo {
  constructor(private readonly db: DbClient) {}

  private toDomain(row: PronounRow): PronounRule {
    return {
      id: row.id,
      projectId: row.project_id,
      speaker: row.speaker,
      listener: row.listener,
      contextKey: row.context_key,
      speakerSelf: row.speaker_self,
      listenerAddress: row.listener_address,
      contextNote: row.context_note,
      status: row.status,
      origin: row.origin,
      updatedAt: row.updated_at,
    };
  }

  list(projectId: string, filter?: { status?: BibleStatus }): PronounRule[] {
    const rows = filter?.status
      ? this.db.all<PronounRow>(
          `SELECT * FROM pronoun_rules WHERE project_id = ? AND status = ? ORDER BY updated_at DESC`,
          [projectId, filter.status],
        )
      : this.db.all<PronounRow>(
          `SELECT * FROM pronoun_rules WHERE project_id = ? ORDER BY CASE status WHEN 'locked' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, updated_at DESC`,
          [projectId],
        );
    return rows.map((r) => this.toDomain(r));
  }

  getById(id: string): PronounRule | null {
    const row = this.db.get<PronounRow>(`SELECT * FROM pronoun_rules WHERE id = ?`, [id]);
    return row ? this.toDomain(row) : null;
  }

  getByKey(projectId: string, speaker: string, listener: string, contextKey = 'default'): PronounRule | null {
    const row = this.db.get<PronounRow>(
      `SELECT * FROM pronoun_rules WHERE project_id = ? AND speaker_folded = ? AND listener_folded = ? AND context_key = ?`,
      [projectId, foldVietnameseText(speaker), foldVietnameseText(listener), normalizeContextKey(contextKey)],
    );
    return row ? this.toDomain(row) : null;
  }

  create(
    projectId: string,
    input: {
      speaker: string;
      listener: string;
      contextKey?: string;
      speakerSelf: string;
      listenerAddress: string;
      contextNote?: string;
      status?: BibleStatus;
      origin?: BibleOrigin;
    },
  ): PronounRule {
    const contextKey = normalizeContextKey(input.contextKey);
    const speakerFolded = foldVietnameseText(input.speaker);
    const listenerFolded = foldVietnameseText(input.listener);
    const existing = this.db.get<PronounRow>(
      `SELECT * FROM pronoun_rules WHERE project_id = ? AND speaker_folded = ? AND listener_folded = ? AND context_key = ?`,
      [projectId, speakerFolded, listenerFolded, contextKey],
    );
    if (existing) {
      throw new AppError('CONFLICT', {
        message: `Quy tắc xưng hô ${input.speaker} → ${input.listener} (${contextKey}) đã tồn tại.`,
      });
    }

    const id = ulid();
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO pronoun_rules
       (id, project_id, speaker, speaker_folded, listener, listener_folded, context_key, speaker_self, listener_address, context_note, status, origin, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        projectId,
        input.speaker.trim(),
        speakerFolded,
        input.listener.trim(),
        listenerFolded,
        contextKey,
        input.speakerSelf.trim(),
        input.listenerAddress.trim(),
        input.contextNote ?? '',
        input.status ?? 'locked',
        input.origin ?? 'user',
        now,
      ],
    );
    const created = this.getById(id);
    if (!created) throw new AppError('INTERNAL_ERROR');
    return created;
  }

  update(
    id: string,
    input: {
      speaker?: string;
      listener?: string;
      contextKey?: string;
      speakerSelf?: string;
      listenerAddress?: string;
      contextNote?: string;
      status?: BibleStatus;
    },
  ): PronounRule {
    const existing = this.db.get<PronounRow>(`SELECT * FROM pronoun_rules WHERE id = ?`, [id]);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy quy tắc xưng hô.' });
    const speaker = input.speaker?.trim() ?? existing.speaker;
    const listener = input.listener?.trim() ?? existing.listener;
    const contextKey = normalizeContextKey(input.contextKey ?? existing.context_key);
    const now = new Date().toISOString();

    this.db.run(
      `UPDATE pronoun_rules
       SET speaker = ?, speaker_folded = ?, listener = ?, listener_folded = ?, context_key = ?,
           speaker_self = ?, listener_address = ?, context_note = ?, status = ?, updated_at = ?
       WHERE id = ?`,
      [
        speaker,
        foldVietnameseText(speaker),
        listener,
        foldVietnameseText(listener),
        contextKey,
        input.speakerSelf?.trim() ?? existing.speaker_self,
        input.listenerAddress?.trim() ?? existing.listener_address,
        input.contextNote ?? existing.context_note,
        input.status ?? existing.status,
        now,
        id,
      ],
    );
    const updated = this.getById(id);
    if (!updated) throw new AppError('INTERNAL_ERROR');
    return updated;
  }

  delete(id: string): void {
    const existing = this.db.get<PronounRow>(`SELECT * FROM pronoun_rules WHERE id = ?`, [id]);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy quy tắc xưng hô.' });
    this.db.run(`DELETE FROM pronoun_rules WHERE id = ?`, [id]);
  }

  upsertFromAiExtract(
    projectId: string,
    rules: Array<{
      speaker: string;
      listener: string;
      speakerSelf: string;
      listenerAddress: string;
      contextKey: string;
      contextNote: string;
    }>,
  ): { added: number; skippedLocked: number } {
    let added = 0;
    let skippedLocked = 0;
    this.db.transaction(() => {
      for (const r of rules) {
        const existing = this.getByKey(projectId, r.speaker, r.listener, r.contextKey);
        if (!existing) {
          this.create(projectId, {
            ...r,
            status: 'pending',
            origin: 'ai',
          });
          added++;
        } else if (existing.status === 'locked') {
          skippedLocked++;
        }
      }
    });
    return { added, skippedLocked };
  }

  applyImport(
    projectId: string,
    rules: Array<{
      speaker: string;
      listener: string;
      contextKey: string;
      speakerSelf: string;
      listenerAddress: string;
      contextNote: string;
      status: BibleStatus;
    }>,
    mode: ConflictMode,
  ): { added: number; updated: number; skipped: number } {
    let added = 0;
    let updated = 0;
    let skipped = 0;
    this.db.transaction(() => {
      for (const r of rules) {
        const existing = this.getByKey(projectId, r.speaker, r.listener, r.contextKey);
        if (!existing) {
          this.create(projectId, { ...r, origin: 'import' });
          added++;
          continue;
        }
        if (existing.status === 'locked' || mode === 'skip') {
          skipped++;
          continue;
        }
        const nextStatus =
          mode === 'keep_locked' && existing.status === 'approved' && r.status === 'pending'
            ? 'approved'
            : r.status;
        this.update(existing.id, {
          speakerSelf: r.speakerSelf,
          listenerAddress: r.listenerAddress,
          contextNote: r.contextNote,
          status: nextStatus,
        });
        updated++;
      }
    });
    return { added, updated, skipped };
  }
}
