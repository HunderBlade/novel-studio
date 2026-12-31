import { ulid } from 'ulid';
import {
  GENRE_STYLE_PRESETS,
  type GenrePreset,
  type Project,
  type StepRoutingMap,
  type StyleProfile,
} from '@novel-studio/shared';
import type { DbClient } from '../client.js';
import { AppError } from '../../utils/errors.js';

interface ProjectRow {
  id: string;
  title: string;
  author: string;
  source_lang: string;
  target_lang: string;
  genre_preset: GenrePreset;
  style_profile_override_json: string;
  prompt_overrides_json: string;
  step_routing_override_json: string;
  created_at: string;
  updated_at: string;
}

export interface ProjectSummary extends Project {
  totalChapters: number;
  translatedChapters: number;
  approvedChapters: number;
  pendingBibleCount: number;
  lastActiveChapterId: string | null;
  lastActiveChapterIndex: number | null;
  lastActiveChapterTitle: string | null;
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class ProjectRepo {
  constructor(private readonly db: DbClient) {}

  private toDomain(row: ProjectRow): Project {
    return {
      id: row.id,
      title: row.title,
      author: row.author,
      sourceLang: row.source_lang,
      targetLang: row.target_lang,
      genrePreset: row.genre_preset,
      styleProfileOverride: safeParseJson<Partial<StyleProfile>>(row.style_profile_override_json, {}),
      promptOverrides: safeParseJson<{ extract?: string; translate?: string; qa?: string }>(
        row.prompt_overrides_json,
        {},
      ),
      stepRoutingOverride: safeParseJson<StepRoutingMap>(row.step_routing_override_json, {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listSummaries(): ProjectSummary[] {
    const rows = this.db.all<
      ProjectRow & {
        total_chapters: number;
        translated_chapters: number;
        approved_chapters: number;
        pending_bible_count: number;
        last_active_chapter_id: string | null;
        last_active_chapter_index: number | null;
        last_active_chapter_title: string | null;
      }
    >(
      `SELECT p.*,
        (SELECT COUNT(*) FROM chapters c WHERE c.project_id = p.id) AS total_chapters,
        (SELECT COUNT(*) FROM chapters c WHERE c.project_id = p.id AND c.status IN ('review', 'approved')) AS translated_chapters,
        (SELECT COUNT(*) FROM chapters c WHERE c.project_id = p.id AND c.status = 'approved') AS approved_chapters,
        (SELECT COUNT(*) FROM bible_entries b WHERE b.project_id = p.id AND b.status = 'pending') +
        (SELECT COUNT(*) FROM pronoun_rules r WHERE r.project_id = p.id AND r.status = 'pending') AS pending_bible_count,
        (SELECT c.id FROM chapters c WHERE c.project_id = p.id ORDER BY CASE WHEN c.status IN ('review', 'approved') THEN 0 ELSE 1 END, c.updated_at DESC, c.chapter_index ASC LIMIT 1) AS last_active_chapter_id,
        (SELECT c.chapter_index FROM chapters c WHERE c.project_id = p.id ORDER BY CASE WHEN c.status IN ('review', 'approved') THEN 0 ELSE 1 END, c.updated_at DESC, c.chapter_index ASC LIMIT 1) AS last_active_chapter_index,
        (SELECT COALESCE(NULLIF(c.title_translated, ''), c.title_source) FROM chapters c WHERE c.project_id = p.id ORDER BY CASE WHEN c.status IN ('review', 'approved') THEN 0 ELSE 1 END, c.updated_at DESC, c.chapter_index ASC LIMIT 1) AS last_active_chapter_title
       FROM projects p
       ORDER BY p.updated_at DESC`,
    );

    return rows.map((r) => ({
      ...this.toDomain(r),
      totalChapters: r.total_chapters,
      translatedChapters: r.translated_chapters,
      approvedChapters: r.approved_chapters,
      pendingBibleCount: r.pending_bible_count,
      lastActiveChapterId: r.last_active_chapter_id,
      lastActiveChapterIndex: r.last_active_chapter_index,
      lastActiveChapterTitle: r.last_active_chapter_title,
    }));
  }

  getById(id: string): Project | null {
    const row = this.db.get<ProjectRow>(`SELECT * FROM projects WHERE id = ?`, [id]);
    return row ? this.toDomain(row) : null;
  }

  getResolvedStyleProfile(project: Project): StyleProfile {
    const preset = GENRE_STYLE_PRESETS[project.genrePreset];
    return {
      ...preset,
      ...project.styleProfileOverride,
    };
  }

  create(input: {
    title: string;
    author?: string;
    sourceLang: string;
    targetLang?: string;
    genrePreset?: GenrePreset;
  }): Project {
    const id = ulid();
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO projects
       (id, title, author, source_lang, target_lang, genre_preset, style_profile_override_json, prompt_overrides_json, step_routing_override_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, '{}', '{}', '{}', ?, ?)`,
      [
        id,
        input.title,
        input.author ?? '',
        input.sourceLang,
        input.targetLang ?? 'vi',
        input.genrePreset ?? 'tien_hiep',
        now,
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
      title?: string;
      author?: string;
      sourceLang?: string;
      targetLang?: string;
      genrePreset?: GenrePreset;
      styleProfileOverride?: Partial<StyleProfile>;
      promptOverrides?: { extract?: string; translate?: string; qa?: string };
      stepRoutingOverride?: StepRoutingMap;
    },
  ): Project {
    const existing = this.getById(id);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy bộ truyện.' });
    const now = new Date().toISOString();

    this.db.run(
      `UPDATE projects
       SET title = ?, author = ?, source_lang = ?, target_lang = ?, genre_preset = ?,
           style_profile_override_json = ?, prompt_overrides_json = ?, step_routing_override_json = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        input.title ?? existing.title,
        input.author ?? existing.author,
        input.sourceLang ?? existing.sourceLang,
        input.targetLang ?? existing.targetLang,
        input.genrePreset ?? existing.genrePreset,
        JSON.stringify(input.styleProfileOverride ?? existing.styleProfileOverride),
        JSON.stringify(input.promptOverrides ?? existing.promptOverrides),
        JSON.stringify(input.stepRoutingOverride ?? existing.stepRoutingOverride),
        now,
        id,
      ],
    );

    const updated = this.getById(id);
    if (!updated) throw new AppError('INTERNAL_ERROR');
    return updated;
  }

  delete(id: string): void {
    const existing = this.getById(id);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy bộ truyện.' });
    this.db.transaction(() => {
      this.db.run(`DELETE FROM paragraphs_fts WHERE project_id = ?`, [id]);
      this.db.run(`DELETE FROM bible_entries_fts WHERE project_id = ?`, [id]);
      this.db.run(`DELETE FROM projects WHERE id = ?`, [id]);
    });
  }
}
