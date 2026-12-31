import type { FastifyInstance } from 'fastify';
import { ulid } from 'ulid';
import {
  bibleImportCommitSchema,
  createBibleEntrySchema,
  createPronounRuleSchema,
  updateBibleEntrySchema,
  updatePronounRuleSchema,
  type BibleCategory,
  type BibleStatus,
} from '@novel-studio/shared';
import type { BibleRepo } from '../db/repositories/bibleRepo.js';
import type { ProjectRepo } from '../db/repositories/projectRepo.js';
import type { PronounRepo } from '../db/repositories/pronounRepo.js';
import {
  exportBibleJson,
  exportEntriesCsv,
  exportPronounsCsv,
  parseBibleImport,
  type ParsedBibleImport,
} from '../io/bibleIo.js';
import { AppError } from '../utils/errors.js';

interface CachedBiblePreview {
  projectId: string;
  parsed: ParsedBibleImport;
  createdAt: number;
}

export function registerBibleRoutes(
  app: FastifyInstance,
  deps: {
    projectRepo: ProjectRepo;
    bibleRepo: BibleRepo;
    pronounRepo: PronounRepo;
  },
): void {
  const importPreviews = new Map<string, CachedBiblePreview>();

  app.get<{
    Params: { projectId: string };
    Querystring: { status?: BibleStatus; category?: BibleCategory; q?: string };
  }>('/api/projects/:projectId/bible', async (req) => {
    const entries = deps.bibleRepo.list(req.params.projectId, {
      status: req.query.status,
      category: req.query.category,
      query: req.query.q,
    });
    return { entries };
  });

  app.post<{ Params: { projectId: string } }>('/api/projects/:projectId/bible', async (req, reply) => {
    const parsed = createBibleEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
    }
    const entry = deps.bibleRepo.create(req.params.projectId, {
      ...parsed.data,
      origin: 'user',
    });
    return reply.code(201).send({ entry });
  });

  app.patch<{ Params: { entryId: string } }>('/api/bible/:entryId', async (req) => {
    const parsed = updateBibleEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
    }
    const entry = deps.bibleRepo.update(req.params.entryId, parsed.data);
    return { entry };
  });

  app.delete<{ Params: { entryId: string } }>('/api/bible/:entryId', async (req) => {
    deps.bibleRepo.delete(req.params.entryId);
    return { ok: true };
  });

  app.post<{ Params: { projectId: string } }>(
    '/api/projects/:projectId/bible/bulk-status',
    async (req) => {
      const body = req.body as { entryIds?: string[]; status?: BibleStatus };
      if (!Array.isArray(body?.entryIds) || !body?.status) {
        throw new AppError('VALIDATION_ERROR');
      }
      const updated = deps.bibleRepo.bulkUpdateStatus(req.params.projectId, body.entryIds, body.status);
      return { updated };
    },
  );

  app.get<{
    Params: { projectId: string };
    Querystring: { status?: BibleStatus };
  }>('/api/projects/:projectId/pronouns', async (req) => {
    const rules = deps.pronounRepo.list(req.params.projectId, { status: req.query.status });
    return { rules };
  });

  app.post<{ Params: { projectId: string } }>('/api/projects/:projectId/pronouns', async (req, reply) => {
    const parsed = createPronounRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
    }
    const rule = deps.pronounRepo.create(req.params.projectId, {
      speaker: parsed.data.speaker,
      listener: parsed.data.listener,
      contextKey: parsed.data.contextKey,
      speakerSelf: parsed.data.speakerSelf,
      listenerAddress: parsed.data.listenerAddress,
      contextNote: parsed.data.contextNote,
      status: parsed.data.status,
      origin: 'user',
    });

    let reverseRule = null;
    if (parsed.data.createReverse) {
      try {
        reverseRule = deps.pronounRepo.create(req.params.projectId, {
          speaker: parsed.data.listener,
          listener: parsed.data.speaker,
          contextKey: parsed.data.contextKey,
          speakerSelf: parsed.data.reverseSpeakerSelf || parsed.data.listenerAddress,
          listenerAddress: parsed.data.reverseListenerAddress || parsed.data.speakerSelf,
          contextNote: parsed.data.contextNote,
          status: parsed.data.status,
          origin: 'user',
        });
      } catch {
      }
    }

    return reply.code(201).send({ rule, reverseRule });
  });

  app.patch<{ Params: { ruleId: string } }>('/api/pronouns/:ruleId', async (req) => {
    const parsed = updatePronounRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
    }
    const rule = deps.pronounRepo.update(req.params.ruleId, parsed.data);
    return { rule };
  });

  app.delete<{ Params: { ruleId: string } }>('/api/pronouns/:ruleId', async (req) => {
    deps.pronounRepo.delete(req.params.ruleId);
    return { ok: true };
  });

  app.get<{
    Params: { projectId: string };
    Querystring: { format?: 'json' | 'entries_csv' | 'pronouns_csv' };
  }>('/api/projects/:projectId/bible/export', async (req, reply) => {
    const project = deps.projectRepo.getById(req.params.projectId);
    if (!project) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy bộ truyện.' });
    const format = req.query.format ?? 'json';
    const entries = deps.bibleRepo.list(project.id);
    const pronouns = deps.pronounRepo.list(project.id);

    if (format === 'entries_csv') {
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', 'attachment; filename="bible-entries.csv"')
        .send(exportEntriesCsv(entries));
    }
    if (format === 'pronouns_csv') {
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', 'attachment; filename="pronoun-rules.csv"')
        .send(exportPronounsCsv(pronouns));
    }
    return reply
      .header('content-type', 'application/json; charset=utf-8')
      .header('content-disposition', 'attachment; filename="book-bible.json"')
      .send(exportBibleJson(project.title, entries, pronouns));
  });

  app.post<{ Params: { projectId: string } }>(
    '/api/projects/:projectId/bible/import/preview',
    async (req) => {
      const body = req.body as {
        format?: 'json' | 'entries_csv' | 'pronouns_csv';
        content?: string;
      };
      if (!body?.format || typeof body?.content !== 'string') {
        throw new AppError('VALIDATION_ERROR', { message: 'Thiếu format hoặc content.' });
      }
      const parsed = parseBibleImport(body.format, body.content);
      let newCount = 0;
      let conflictUnlockedCount = 0;
      let conflictLockedCount = 0;

      for (const e of parsed.entries) {
        const existing = deps.bibleRepo.getBySourceTerm(req.params.projectId, e.sourceTerm);
        if (!existing) newCount++;
        else if (existing.status === 'locked') conflictLockedCount++;
        else conflictUnlockedCount++;
      }
      for (const r of parsed.pronouns) {
        const existing = deps.pronounRepo.getByKey(req.params.projectId, r.speaker, r.listener, r.contextKey);
        if (!existing) newCount++;
        else if (existing.status === 'locked') conflictLockedCount++;
        else conflictUnlockedCount++;
      }

      const previewId = ulid();
      importPreviews.set(previewId, {
        projectId: req.params.projectId,
        parsed,
        createdAt: Date.now(),
      });

      return {
        previewId,
        newCount,
        conflictUnlockedCount,
        conflictLockedCount,
        invalidRows: parsed.invalidRows,
      };
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/projects/:projectId/bible/import/commit',
    async (req) => {
      const parsed = bibleImportCommitSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
      }
      const cached = importPreviews.get(parsed.data.previewId);
      if (!cached || cached.projectId !== req.params.projectId) {
        throw new AppError('IMPORT_PREVIEW_EXPIRED');
      }
      const entryRes = deps.bibleRepo.applyImport(
        req.params.projectId,
        cached.parsed.entries,
        parsed.data.conflictMode,
      );
      const pronounRes = deps.pronounRepo.applyImport(
        req.params.projectId,
        cached.parsed.pronouns,
        parsed.data.conflictMode,
      );
      importPreviews.delete(parsed.data.previewId);
      return {
        added: entryRes.added + pronounRes.added,
        updated: entryRes.updated + pronounRes.updated,
        skipped: entryRes.skipped + pronounRes.skipped,
      };
    },
  );
}
