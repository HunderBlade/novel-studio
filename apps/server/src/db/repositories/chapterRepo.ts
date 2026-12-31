import { ulid } from 'ulid';
import {
  countWords,
  foldVietnameseText,
  formatMarker,
  type Chapter,
  type ChapterStatus,
  type EditHistory,
  type Paragraph,
  type QAFlag,
} from '@novel-studio/shared';
import type { DbClient } from '../client.js';
import { AppError } from '../../utils/errors.js';

interface ChapterRow {
  id: string;
  project_id: string;
  chapter_index: number;
  title_source: string;
  title_translated: string;
  status: ChapterStatus;
  summary: string;
  word_count_source: number;
  word_count_translated: number;
  created_at: string;
  updated_at: string;
}

interface ParagraphRow {
  id: string;
  chapter_id: string;
  seq: number;
  marker: string;
  source_text: string;
  translated_text: string;
  is_edited_by_user: number;
  updated_at: string;
}

interface QAFlagRow {
  id: string;
  chapter_id: string;
  paragraph_id: string;
  flag_type: QAFlag['flagType'];
  severity: QAFlag['severity'];
  message: string;
  suggested_fix: string;
  resolved: number;
  created_at: string;
}

interface EditHistoryRow {
  id: string;
  paragraph_id: string;
  previous_text: string;
  new_text: string;
  edited_at: string;
}

export interface ChapterListItem extends Chapter {
  qaFlagCount: number;
  editedCount: number;
}

export class ChapterRepo {
  constructor(private readonly db: DbClient) {}

  private toChapter(row: ChapterRow): Chapter {
    return {
      id: row.id,
      projectId: row.project_id,
      chapterIndex: row.chapter_index,
      titleSource: row.title_source,
      titleTranslated: row.title_translated,
      status: row.status,
      summary: row.summary,
      wordCountSource: row.word_count_source,
      wordCountTranslated: row.word_count_translated,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private toParagraph(row: ParagraphRow): Paragraph {
    return {
      id: row.id,
      chapterId: row.chapter_id,
      seq: row.seq,
      marker: row.marker,
      sourceText: row.source_text,
      translatedText: row.translated_text,
      isEditedByUser: row.is_edited_by_user === 1,
      updatedAt: row.updated_at,
    };
  }

  private toFlag(row: QAFlagRow): QAFlag {
    return {
      id: row.id,
      chapterId: row.chapter_id,
      paragraphId: row.paragraph_id,
      flagType: row.flag_type,
      severity: row.severity,
      message: row.message,
      suggestedFix: row.suggested_fix,
      resolved: row.resolved === 1,
      createdAt: row.created_at,
    };
  }

  getNextChapterIndex(projectId: string): number {
    const row = this.db.get<{ maxIdx: number | null }>(
      `SELECT MAX(chapter_index) AS maxIdx FROM chapters WHERE project_id = ?`,
      [projectId],
    );
    return (row?.maxIdx ?? 0) + 1;
  }

  listByProject(
    projectId: string,
    filter?: { status?: ChapterStatus; query?: string },
  ): ChapterListItem[] {
    const conditions: string[] = ['c.project_id = ?'];
    const params: unknown[] = [projectId];

    if (filter?.status) {
      conditions.push('c.status = ?');
      params.push(filter.status);
    }

    if (filter?.query?.trim()) {
      const folded = foldVietnameseText(filter.query);
      const matchIds = this.db.all<{ chapter_id: string }>(
        `SELECT DISTINCT chapter_id FROM paragraphs_fts WHERE project_id = ? AND paragraphs_fts MATCH ?`,
        [projectId, folded.split(/\s+/).filter(Boolean).map((t) => `"${t.replace(/"/g, '')}"*`).join(' ')],
      );
      const chapterIds = matchIds.map((m) => m.chapter_id);
      if (chapterIds.length > 0) {
        conditions.push(
          `(c.id IN (${chapterIds.map(() => '?').join(',')}) OR LOWER(c.title_source) LIKE ? OR LOWER(c.title_translated) LIKE ?)`,
        );
        params.push(...chapterIds, `%${filter.query.trim().toLowerCase()}%`, `%${filter.query.trim().toLowerCase()}%`);
      } else {
        conditions.push(`(LOWER(c.title_source) LIKE ? OR LOWER(c.title_translated) LIKE ?)`);
        params.push(`%${filter.query.trim().toLowerCase()}%`, `%${filter.query.trim().toLowerCase()}%`);
      }
    }

    const rows = this.db.all<
      ChapterRow & { qa_flag_count: number; edited_count: number }
    >(
      `SELECT c.*,
        (SELECT COUNT(*) FROM qa_flags q WHERE q.chapter_id = c.id AND q.resolved = 0) AS qa_flag_count,
        (SELECT COUNT(*) FROM paragraphs p WHERE p.chapter_id = c.id AND p.is_edited_by_user = 1) AS edited_count
       FROM chapters c
       WHERE ${conditions.join(' AND ')}
       ORDER BY c.chapter_index ASC`,
      params,
    );

    return rows.map((r) => ({
      ...this.toChapter(r),
      qaFlagCount: r.qa_flag_count,
      editedCount: r.edited_count,
    }));
  }

  getById(id: string): Chapter | null {
    const row = this.db.get<ChapterRow>(`SELECT * FROM chapters WHERE id = ?`, [id]);
    return row ? this.toChapter(row) : null;
  }

  getDetail(id: string): { chapter: Chapter; paragraphs: Paragraph[]; qaFlags: QAFlag[] } | null {
    const chapter = this.getById(id);
    if (!chapter) return null;
    return {
      chapter,
      paragraphs: this.getParagraphs(id),
      qaFlags: this.getFlags(id),
    };
  }

  getParagraphs(chapterId: string): Paragraph[] {
    const rows = this.db.all<ParagraphRow>(
      `SELECT * FROM paragraphs WHERE chapter_id = ? ORDER BY seq ASC`,
      [chapterId],
    );
    return rows.map((r) => this.toParagraph(r));
  }

  getParagraphById(paragraphId: string): Paragraph | null {
    const row = this.db.get<ParagraphRow>(`SELECT * FROM paragraphs WHERE id = ?`, [paragraphId]);
    return row ? this.toParagraph(row) : null;
  }

  getFlags(chapterId: string): QAFlag[] {
    const rows = this.db.all<QAFlagRow>(
      `SELECT * FROM qa_flags WHERE chapter_id = ? ORDER BY created_at ASC`,
      [chapterId],
    );
    return rows.map((r) => this.toFlag(r));
  }

  getPreviousChapter(projectId: string, chapterIndex: number): Chapter | null {
    const row = this.db.get<ChapterRow>(
      `SELECT * FROM chapters WHERE project_id = ? AND chapter_index < ? ORDER BY chapter_index DESC LIMIT 1`,
      [projectId, chapterIndex],
    );
    return row ? this.toChapter(row) : null;
  }

  createBatch(
    projectId: string,
    sourceLang: string,
    startIndex: number,
    items: Array<{ titleSource: string; paragraphs: string[] }>,
  ): Chapter[] {
    const now = new Date().toISOString();
    const created: Chapter[] = [];

    this.db.transaction(() => {
      items.forEach((item, offset) => {
        const chapterId = ulid();
        const chapterIndex = startIndex + offset;
        const wordCountSource = item.paragraphs.reduce(
          (acc, p) => acc + countWords(p, sourceLang),
          0,
        );

        this.db.run(
          `INSERT INTO chapters
           (id, project_id, chapter_index, title_source, title_translated, status, summary, word_count_source, word_count_translated, created_at, updated_at)
           VALUES (?, ?, ?, ?, '', 'raw', '', ?, 0, ?, ?)`,
          [chapterId, projectId, chapterIndex, item.titleSource, wordCountSource, now, now],
        );

        const total = item.paragraphs.length;
        item.paragraphs.forEach((text, idx) => {
          const pid = ulid();
          const seq = idx + 1;
          const marker = formatMarker(seq, total);
          const folded = foldVietnameseText(text);
          this.db.run(
            `INSERT INTO paragraphs
             (id, chapter_id, seq, marker, source_text, translated_text, source_folded, translated_folded, is_edited_by_user, updated_at)
             VALUES (?, ?, ?, ?, ?, '', ?, '', 0, ?)`,
            [pid, chapterId, seq, marker, text, folded, now],
          );
          this.db.run(
            `INSERT INTO paragraphs_fts (paragraph_id, project_id, chapter_id, source_folded, translated_folded)
             VALUES (?, ?, ?, ?, '')`,
            [pid, projectId, chapterId, folded],
          );
        });

        const ch = this.getById(chapterId);
        if (ch) created.push(ch);
      });
    });

    return created;
  }

  updateChapter(
    id: string,
    input: {
      titleSource?: string;
      titleTranslated?: string;
      status?: ChapterStatus;
      summary?: string;
    },
  ): Chapter {
    const existing = this.getById(id);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy chương.' });
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE chapters
       SET title_source = ?, title_translated = ?, status = ?, summary = ?, updated_at = ?
       WHERE id = ?`,
      [
        input.titleSource ?? existing.titleSource,
        input.titleTranslated ?? existing.titleTranslated,
        input.status ?? existing.status,
        input.summary ?? existing.summary,
        now,
        id,
      ],
    );
    const updated = this.getById(id);
    if (!updated) throw new AppError('INTERNAL_ERROR');
    return updated;
  }

  replaceSourceParagraphs(
    chapterId: string,
    paragraphs: string[],
    sourceLang: string,
    confirmResetTranslation: boolean,
  ): Chapter {
    const chapter = this.getById(chapterId);
    if (!chapter) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy chương.' });
    const hasTranslation = this.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM paragraphs WHERE chapter_id = ? AND translated_text != ''`,
      [chapterId],
    );
    if ((hasTranslation?.cnt ?? 0) > 0 && !confirmResetTranslation) {
      throw new AppError('CHAPTER_LOCKED_FOR_REBUILD');
    }

    const now = new Date().toISOString();
    const wordCountSource = paragraphs.reduce((acc, p) => acc + countWords(p, sourceLang), 0);

    this.db.transaction(() => {
      this.db.run(`DELETE FROM paragraphs_fts WHERE chapter_id = ?`, [chapterId]);
      this.db.run(`DELETE FROM qa_flags WHERE chapter_id = ?`, [chapterId]);
      this.db.run(`DELETE FROM paragraphs WHERE chapter_id = ?`, [chapterId]);

      const total = paragraphs.length;
      paragraphs.forEach((text, idx) => {
        const pid = ulid();
        const seq = idx + 1;
        const marker = formatMarker(seq, total);
        const folded = foldVietnameseText(text);
        this.db.run(
          `INSERT INTO paragraphs
           (id, chapter_id, seq, marker, source_text, translated_text, source_folded, translated_folded, is_edited_by_user, updated_at)
           VALUES (?, ?, ?, ?, ?, '', ?, '', 0, ?)`,
          [pid, chapterId, seq, marker, text, folded, now],
        );
        this.db.run(
          `INSERT INTO paragraphs_fts (paragraph_id, project_id, chapter_id, source_folded, translated_folded)
           VALUES (?, ?, ?, ?, '')`,
          [pid, chapter.projectId, chapterId, folded],
        );
      });

      this.db.run(
        `UPDATE chapters SET status = 'raw', summary = '', word_count_source = ?, word_count_translated = 0, updated_at = ? WHERE id = ?`,
        [wordCountSource, now, chapterId],
      );
    });

    const updated = this.getById(chapterId);
    if (!updated) throw new AppError('INTERNAL_ERROR');
    return updated;
  }

  updateParagraphTranslationByUser(paragraphId: string, newText: string): Paragraph {
    const existing = this.getParagraphById(paragraphId);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy đoạn văn.' });
    const chapter = this.getById(existing.chapterId);
    if (!chapter) throw new AppError('NOT_FOUND');

    const now = new Date().toISOString();
    const trimmed = newText.normalize('NFC');
    const folded = foldVietnameseText(trimmed);

    this.db.transaction(() => {
      if (trimmed !== existing.translatedText) {
        this.db.run(
          `INSERT INTO edit_history (id, paragraph_id, previous_text, new_text, edited_at)
           VALUES (?, ?, ?, ?, ?)`,
          [ulid(), paragraphId, existing.translatedText, trimmed, now],
        );
      }
      this.db.run(
        `UPDATE paragraphs SET translated_text = ?, translated_folded = ?, is_edited_by_user = 1, updated_at = ? WHERE id = ?`,
        [trimmed, folded, now, paragraphId],
      );
      this.db.run(
        `UPDATE paragraphs_fts SET translated_folded = ? WHERE paragraph_id = ?`,
        [folded, paragraphId],
      );
      const totalWords = this.db.all<{ translated_text: string }>(
        `SELECT translated_text FROM paragraphs WHERE chapter_id = ?`,
        [chapter.id],
      ).reduce((acc, r) => acc + countWords(r.translated_text, 'vi'), 0);

      const nextStatus: ChapterStatus =
        chapter.status === 'approved' ? 'review' : chapter.status;
      this.db.run(
        `UPDATE chapters SET word_count_translated = ?, status = ?, updated_at = ? WHERE id = ?`,
        [totalWords, nextStatus, now, chapter.id],
      );
    });

    const updated = this.getParagraphById(paragraphId);
    if (!updated) throw new AppError('INTERNAL_ERROR');
    return updated;
  }

  applyAiTranslations(
    chapterId: string,
    translationsByMarker: Map<string, string>,
    options: { overwriteUserEdits: boolean },
  ): void {
    const chapter = this.getById(chapterId);
    if (!chapter) throw new AppError('NOT_FOUND');
    const paragraphs = this.getParagraphs(chapterId);
    const now = new Date().toISOString();

    this.db.transaction(() => {
      for (const p of paragraphs) {
        const nextText = translationsByMarker.get(p.marker);
        if (nextText === undefined) continue;
        if (p.isEditedByUser && !options.overwriteUserEdits) continue;

        const normalized = nextText.normalize('NFC');
        if (p.isEditedByUser && options.overwriteUserEdits && normalized !== p.translatedText) {
          this.db.run(
            `INSERT INTO edit_history (id, paragraph_id, previous_text, new_text, edited_at)
             VALUES (?, ?, ?, ?, ?)`,
            [ulid(), p.id, p.translatedText, normalized, now],
          );
        }

        const folded = foldVietnameseText(normalized);
        this.db.run(
          `UPDATE paragraphs SET translated_text = ?, translated_folded = ?, is_edited_by_user = 0, updated_at = ? WHERE id = ?`,
          [normalized, folded, now, p.id],
        );
        this.db.run(
          `UPDATE paragraphs_fts SET translated_folded = ? WHERE paragraph_id = ?`,
          [folded, p.id],
        );
      }

      const totalWords = this.db.all<{ translated_text: string }>(
        `SELECT translated_text FROM paragraphs WHERE chapter_id = ?`,
        [chapterId],
      ).reduce((acc, r) => acc + countWords(r.translated_text, 'vi'), 0);

      this.db.run(
        `UPDATE chapters SET word_count_translated = ?, updated_at = ? WHERE id = ?`,
        [totalWords, now, chapterId],
      );
    });
  }

  getEditHistory(paragraphId: string): EditHistory[] {
    const rows = this.db.all<EditHistoryRow>(
      `SELECT * FROM edit_history WHERE paragraph_id = ? ORDER BY edited_at DESC`,
      [paragraphId],
    );
    return rows.map((r) => ({
      id: r.id,
      paragraphId: r.paragraph_id,
      previousText: r.previous_text,
      newText: r.new_text,
      editedAt: r.edited_at,
    }));
  }

  restoreEditHistory(paragraphId: string, historyId: string): Paragraph {
    const row = this.db.get<EditHistoryRow>(
      `SELECT * FROM edit_history WHERE id = ? AND paragraph_id = ?`,
      [historyId, paragraphId],
    );
    if (!row) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy bản lịch sử.' });
    return this.updateParagraphTranslationByUser(paragraphId, row.previous_text);
  }

  replaceUnresolvedFlags(
    chapterId: string,
    flags: Array<{
      paragraphId: string;
      flagType: QAFlag['flagType'];
      severity: QAFlag['severity'];
      message: string;
      suggestedFix: string;
    }>,
  ): void {
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.run(`DELETE FROM qa_flags WHERE chapter_id = ? AND resolved = 0`, [chapterId]);
      for (const flag of flags) {
        this.db.run(
          `INSERT INTO qa_flags (id, chapter_id, paragraph_id, flag_type, severity, message, suggested_fix, resolved, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
          [ulid(), chapterId, flag.paragraphId, flag.flagType, flag.severity, flag.message, flag.suggestedFix, now],
        );
      }
    });
  }

  updateFlag(flagId: string, input: { resolved?: boolean; applyFix?: boolean }): QAFlag {
    const row = this.db.get<QAFlagRow>(`SELECT * FROM qa_flags WHERE id = ?`, [flagId]);
    if (!row) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy cảnh báo QA.' });
    if (input.applyFix && row.suggested_fix) {
      this.updateParagraphTranslationByUser(row.paragraph_id, row.suggested_fix);
    }
    const nextResolved = input.applyFix ? 1 : input.resolved ? 1 : 0;
    this.db.run(`UPDATE qa_flags SET resolved = ? WHERE id = ?`, [nextResolved, flagId]);
    const updated = this.db.get<QAFlagRow>(`SELECT * FROM qa_flags WHERE id = ?`, [flagId]);
    if (!updated) throw new AppError('INTERNAL_ERROR');
    return this.toFlag(updated);
  }

  delete(id: string): void {
    const existing = this.getById(id);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy chương.' });
    this.db.transaction(() => {
      this.db.run(`DELETE FROM paragraphs_fts WHERE chapter_id = ?`, [id]);
      this.db.run(`DELETE FROM chapters WHERE id = ?`, [id]);
    });
  }
}
