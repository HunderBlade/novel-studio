import type { FastifyInstance } from 'fastify';
import {
  createProjectSchema,
  DEFAULT_PROMPT_TEMPLATES,
  GENRE_STYLE_PRESETS,
  updateProjectSchema,
  type ChapterStatus,
} from '@novel-studio/shared';
import type { ChapterRepo } from '../db/repositories/chapterRepo.js';
import type { ProjectRepo } from '../db/repositories/projectRepo.js';
import { AppError } from '../utils/errors.js';

export function registerProjectRoutes(
  app: FastifyInstance,
  deps: { projectRepo: ProjectRepo; chapterRepo: ChapterRepo },
): void {
  app.get('/api/projects', async () => {
    return { projects: deps.projectRepo.listSummaries() };
  });

  app.post('/api/projects', async (req, reply) => {
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
    }
    const project = deps.projectRepo.create(parsed.data);
    return reply.code(201).send({ project });
  });

  app.get<{ Params: { projectId: string } }>('/api/projects/:projectId', async (req) => {
    const project = deps.projectRepo.getById(req.params.projectId);
    if (!project) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy bộ truyện.' });
    return {
      project,
      resolvedStyleProfile: {
        ...GENRE_STYLE_PRESETS[project.genrePreset],
        ...project.styleProfileOverride,
      },
      defaultTemplates: DEFAULT_PROMPT_TEMPLATES,
      genrePresets: GENRE_STYLE_PRESETS,
    };
  });

  app.patch<{ Params: { projectId: string } }>('/api/projects/:projectId', async (req) => {
    const parsed = updateProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
    }
    const project = deps.projectRepo.update(req.params.projectId, parsed.data);
    return { project };
  });

  app.delete<{ Params: { projectId: string } }>('/api/projects/:projectId', async (req) => {
    deps.projectRepo.delete(req.params.projectId);
    return { ok: true };
  });

  app.get<{
    Params: { projectId: string };
    Querystring: { status?: ChapterStatus; q?: string };
  }>('/api/projects/:projectId/chapters', async (req) => {
    const chapters = deps.chapterRepo.listByProject(req.params.projectId, {
      status: req.query.status,
      query: req.query.q,
    });
    return {
      chapters,
      nextChapterIndex: deps.chapterRepo.getNextChapterIndex(req.params.projectId),
    };
  });

  app.get<{ Params: { chapterId: string } }>('/api/chapters/:chapterId', async (req) => {
    const detail = deps.chapterRepo.getDetail(req.params.chapterId);
    if (!detail) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy chương.' });
    const allInProject = deps.chapterRepo.listByProject(detail.chapter.projectId);
    const idx = allInProject.findIndex((c) => c.id === detail.chapter.id);
    return {
      ...detail,
      prevChapterId: idx > 0 ? allInProject[idx - 1].id : null,
      nextChapterId: idx >= 0 && idx < allInProject.length - 1 ? allInProject[idx + 1].id : null,
    };
  });

  app.patch<{ Params: { chapterId: string } }>('/api/chapters/:chapterId', async (req) => {
    const body = req.body as {
      titleSource?: string;
      titleTranslated?: string;
      status?: ChapterStatus;
      summary?: string;
    };
    const chapter = deps.chapterRepo.updateChapter(req.params.chapterId, body ?? {});
    return { chapter };
  });

  app.post<{ Params: { chapterId: string } }>('/api/chapters/:chapterId/replace-source', async (req) => {
    const body = req.body as { paragraphs?: string[]; confirmResetTranslation?: boolean };
    if (!Array.isArray(body?.paragraphs) || body.paragraphs.length === 0) {
      throw new AppError('VALIDATION_ERROR', { message: 'Danh sách đoạn nguyên tác không được rỗng.' });
    }
    const existing = deps.chapterRepo.getById(req.params.chapterId);
    if (!existing) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy chương.' });
    const project = deps.projectRepo.getById(existing.projectId);
    const chapter = deps.chapterRepo.replaceSourceParagraphs(
      req.params.chapterId,
      body.paragraphs.map((p) => p.trim()).filter(Boolean),
      project?.sourceLang ?? 'zh',
      Boolean(body.confirmResetTranslation),
    );
    return { chapter };
  });

  app.delete<{ Params: { chapterId: string } }>('/api/chapters/:chapterId', async (req) => {
    deps.chapterRepo.delete(req.params.chapterId);
    return { ok: true };
  });

  app.patch<{ Params: { paragraphId: string } }>('/api/paragraphs/:paragraphId', async (req) => {
    const body = req.body as { translatedText?: string };
    if (typeof body?.translatedText !== 'string') {
      throw new AppError('VALIDATION_ERROR', { message: 'Thiếu nội dung translatedText.' });
    }
    const paragraph = deps.chapterRepo.updateParagraphTranslationByUser(
      req.params.paragraphId,
      body.translatedText,
    );
    return { paragraph };
  });

  app.get<{ Params: { paragraphId: string } }>('/api/paragraphs/:paragraphId/history', async (req) => {
    return { history: deps.chapterRepo.getEditHistory(req.params.paragraphId) };
  });

  app.post<{ Params: { paragraphId: string } }>('/api/paragraphs/:paragraphId/restore-history', async (req) => {
    const body = req.body as { historyId?: string };
    if (!body?.historyId) {
      throw new AppError('VALIDATION_ERROR', { message: 'Thiếu historyId.' });
    }
    const paragraph = deps.chapterRepo.restoreEditHistory(req.params.paragraphId, body.historyId);
    return { paragraph };
  });

  app.patch<{ Params: { flagId: string } }>('/api/qa-flags/:flagId', async (req) => {
    const body = req.body as { resolved?: boolean; applyFix?: boolean };
    const flag = deps.chapterRepo.updateFlag(req.params.flagId, body ?? {});
    return { flag };
  });
}
