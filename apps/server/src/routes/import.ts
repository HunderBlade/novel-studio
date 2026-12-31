import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { importCommitSchema, type SegmentationMode } from '@novel-studio/shared';
import type { ChapterRepo } from '../db/repositories/chapterRepo.js';
import type { ProjectRepo } from '../db/repositories/projectRepo.js';
import { splitIntoChapters } from '../io/chapterSplitter.js';
import { importDocxBuffer } from '../io/importers/docx.js';
import { importEpubBuffer } from '../io/importers/epub.js';
import { importPdfBuffer } from '../io/importers/pdf.js';
import { decodeTxtBuffer } from '../io/importers/txt.js';
import type { ImportPreviewStore } from '../io/previewStore.js';
import { AppError } from '../utils/errors.js';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export function registerImportRoutes(
  app: FastifyInstance,
  deps: {
    projectRepo: ProjectRepo;
    chapterRepo: ChapterRepo;
    previewStore: ImportPreviewStore;
  },
): void {
  app.post<{ Params: { projectId: string } }>(
    '/api/projects/:projectId/import/preview',
    async (req) => {
      const project = deps.projectRepo.getById(req.params.projectId);
      if (!project) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy bộ truyện.' });

      if (req.isMultipart()) {
        const part = await req.file({ limits: { fileSize: MAX_UPLOAD_BYTES } });
        if (!part) throw new AppError('VALIDATION_ERROR', { message: 'Chưa chọn tệp để nhập.' });

        const buffer = await part.toBuffer();
        if (buffer.length > MAX_UPLOAD_BYTES) {
          throw new AppError('IMPORT_FILE_TOO_LARGE');
        }
        const ext = path.extname(part.filename).toLowerCase();
        const segMode = 'auto' as SegmentationMode;

        if (ext === '.txt' || ext === '.md') {
          const decoded = decodeTxtBuffer(buffer);
          const chapters = splitIntoChapters(decoded.text, { segmentationMode: segMode });
          const record = deps.previewStore.save({
            projectId: project.id,
            fileName: part.filename,
            kind: 'txt',
            detectedEncoding: decoded.detectedEncoding,
            candidates: decoded.candidates,
            segmentationMode: segMode,
            rawText: decoded.text,
            chapters,
          });
          deps.previewStore.saveRawBuffer(record.id, buffer);
          return {
            previewId: record.id,
            fileName: record.fileName,
            kind: record.kind,
            detectedEncoding: record.detectedEncoding,
            candidates: record.candidates,
            segmentationMode: record.segmentationMode,
            chapters: record.chapters,
            startIndex: deps.chapterRepo.getNextChapterIndex(project.id),
          };
        }

        if (ext === '.epub') {
          const imported = await importEpubBuffer(buffer);
          const record = deps.previewStore.save({
            projectId: project.id,
            fileName: part.filename,
            kind: 'epub',
            detectedEncoding: 'utf-8',
            candidates: ['utf-8'],
            segmentationMode: segMode,
            rawText: imported.rawText,
            chapters: imported.chapters,
          });
          return {
            previewId: record.id,
            fileName: record.fileName,
            kind: record.kind,
            detectedEncoding: record.detectedEncoding,
            candidates: record.candidates,
            segmentationMode: record.segmentationMode,
            chapters: record.chapters,
            startIndex: deps.chapterRepo.getNextChapterIndex(project.id),
          };
        }

        if (ext === '.docx') {
          const rawText = await importDocxBuffer(buffer);
          const chapters = splitIntoChapters(rawText, { segmentationMode: segMode });
          const record = deps.previewStore.save({
            projectId: project.id,
            fileName: part.filename,
            kind: 'docx',
            detectedEncoding: 'utf-8',
            candidates: ['utf-8'],
            segmentationMode: segMode,
            rawText,
            chapters,
          });
          return {
            previewId: record.id,
            fileName: record.fileName,
            kind: record.kind,
            detectedEncoding: record.detectedEncoding,
            candidates: record.candidates,
            segmentationMode: record.segmentationMode,
            chapters: record.chapters,
            startIndex: deps.chapterRepo.getNextChapterIndex(project.id),
          };
        }

        if (ext === '.pdf') {
          const imported = await importPdfBuffer(buffer);
          const chapters = splitIntoChapters(imported.text, { segmentationMode: segMode });
          const record = deps.previewStore.save({
            projectId: project.id,
            fileName: part.filename,
            kind: 'pdf',
            detectedEncoding: 'utf-8',
            candidates: ['utf-8'],
            segmentationMode: segMode,
            rawText: imported.text,
            chapters,
          });
          return {
            previewId: record.id,
            fileName: record.fileName,
            kind: record.kind,
            detectedEncoding: record.detectedEncoding,
            candidates: record.candidates,
            segmentationMode: record.segmentationMode,
            chapters: record.chapters,
            totalPages: imported.totalPages,
            startIndex: deps.chapterRepo.getNextChapterIndex(project.id),
          };
        }

        throw new AppError('IMPORT_UNSUPPORTED_FORMAT', {
          message: `Không hỗ trợ định dạng "${ext}". Chọn TXT, EPUB, DOCX hoặc PDF.`,
        });
      }

      const body = req.body as { text?: string; segmentationMode?: SegmentationMode; fallbackTitle?: string };
      if (!body?.text?.trim()) {
        throw new AppError('VALIDATION_ERROR', { message: 'Văn bản nhập không được để trống.' });
      }
      const mode = body.segmentationMode ?? 'auto';
      const chapters = splitIntoChapters(body.text, {
        segmentationMode: mode,
        fallbackTitle: body.fallbackTitle,
      });
      const record = deps.previewStore.save({
        projectId: project.id,
        fileName: 'paste.txt',
        kind: 'paste',
        detectedEncoding: 'utf-8',
        candidates: ['utf-8'],
        segmentationMode: mode,
        rawText: body.text,
        chapters,
      });
      return {
        previewId: record.id,
        fileName: record.fileName,
        kind: record.kind,
        detectedEncoding: record.detectedEncoding,
        candidates: record.candidates,
        segmentationMode: record.segmentationMode,
        chapters: record.chapters,
        startIndex: deps.chapterRepo.getNextChapterIndex(project.id),
      };
    },
  );

  app.post<{ Params: { previewId: string } }>(
    '/api/import/previews/:previewId/reparse',
    async (req) => {
      const body = req.body as { encoding?: string; segmentationMode?: SegmentationMode };
      const record = deps.previewStore.get(req.params.previewId);
      const nextMode = body?.segmentationMode ?? record.segmentationMode;
      let nextText = record.rawText;
      let nextEncoding = record.detectedEncoding;

      if (record.kind === 'txt' && body?.encoding && body.encoding !== record.detectedEncoding) {
        const rawBuf = deps.previewStore.getRawBuffer(record.id);
        if (rawBuf) {
          const decoded = decodeTxtBuffer(rawBuf, body.encoding);
          nextText = decoded.text;
          nextEncoding = decoded.detectedEncoding;
        }
      }

      const chapters = splitIntoChapters(nextText, { segmentationMode: nextMode });
      const updated = {
        ...record,
        rawText: nextText,
        detectedEncoding: nextEncoding,
        segmentationMode: nextMode,
        chapters,
      };
      deps.previewStore.update(updated);
      return {
        previewId: updated.id,
        detectedEncoding: updated.detectedEncoding,
        segmentationMode: updated.segmentationMode,
        chapters: updated.chapters,
      };
    },
  );

  app.post<{ Params: { previewId: string } }>(
    '/api/import/previews/:previewId/commit',
    async (req) => {
      const record = deps.previewStore.get(req.params.previewId);
      const project = deps.projectRepo.getById(record.projectId);
      if (!project) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy bộ truyện.' });

      const parsed = importCommitSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
      }
      const included = parsed.data.chapters.filter((c) => c.included && c.paragraphs.length > 0);
      if (included.length === 0) {
        throw new AppError('VALIDATION_ERROR', { message: 'Cần chọn ít nhất 1 chương để nhập.' });
      }

      const created = deps.chapterRepo.createBatch(
        project.id,
        project.sourceLang,
        parsed.data.startIndex,
        included.map((c) => ({ titleSource: c.titleSource, paragraphs: c.paragraphs })),
      );
      deps.previewStore.remove(record.id);
      return { importedCount: created.length, chapters: created };
    },
  );
}
