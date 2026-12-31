import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { exportRequestSchema } from '@novel-studio/shared';
import type { ChapterRepo } from '../db/repositories/chapterRepo.js';
import type { ProjectRepo } from '../db/repositories/projectRepo.js';
import { buildDocxExport } from '../io/exporters/docxExporter.js';
import { buildEpubExport } from '../io/exporters/epubExporter.js';
import { writePdfExportToFile } from '../io/exporters/pdfExporter.js';
import { buildTxtExport } from '../io/exporters/txtExporter.js';
import { slugifyFilename, type ExportBookData } from '../io/exporters/types.js';
import { AppError } from '../utils/errors.js';
import { atomicReplaceFileSync, atomicWriteFileSync, ensureDir, safeUnlinkSync } from '../utils/fsAtomic.js';

const MIME_MAP: Record<string, string> = {
  '.txt': 'text/plain; charset=utf-8',
  '.epub': 'application/epub+zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pdf': 'application/pdf',
};

export function registerExportRoutes(
  app: FastifyInstance,
  deps: {
    projectRepo: ProjectRepo;
    chapterRepo: ChapterRepo;
    exportsDir: string;
  },
): void {
  ensureDir(deps.exportsDir);

  app.post<{ Params: { projectId: string } }>('/api/projects/:projectId/export', async (req) => {
    const project = deps.projectRepo.getById(req.params.projectId);
    if (!project) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy bộ truyện.' });

    const parsed = exportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
    }

    const allChapters = deps.chapterRepo.listByProject(project.id);
    const idFilter = parsed.data.chapterIds ? new Set(parsed.data.chapterIds) : null;
    const selected = idFilter ? allChapters.filter((c) => idFilter.has(c.id)) : allChapters;
    if (selected.length === 0) {
      throw new AppError('VALIDATION_ERROR', { message: 'Không có chương nào được chọn để xuất.' });
    }

    const book: ExportBookData = {
      title: project.title,
      author: project.author,
      titleMode: parsed.data.titleMode,
      includeToc: parsed.data.includeToc,
      rawStrategy: parsed.data.rawStrategy,
      includeBom: parsed.data.includeBom,
      chapters: selected.map((c) => ({
        chapterIndex: c.chapterIndex,
        titleSource: c.titleSource,
        titleTranslated: c.titleTranslated,
        status: c.status,
        paragraphs: deps.chapterRepo.getParagraphs(c.id).map((p) => ({
          sourceText: p.sourceText,
          translatedText: p.translatedText,
        })),
      })),
    };

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = `${slugifyFilename(project.title)}-${stamp}.${parsed.data.format}`;
    const targetPath = path.join(deps.exportsDir, fileName);

    if (parsed.data.format === 'pdf') {
      const tmpPath = `${targetPath}.${process.pid}.tmp`;
      safeUnlinkSync(tmpPath);
      try {
        await writePdfExportToFile(book, tmpPath);
        atomicReplaceFileSync(tmpPath, targetPath);
      } catch (err) {
        safeUnlinkSync(tmpPath);
        throw err;
      }
    } else if (parsed.data.format === 'txt') {
      atomicWriteFileSync(targetPath, buildTxtExport(book));
    } else if (parsed.data.format === 'epub') {
      atomicWriteFileSync(targetPath, await buildEpubExport(book));
    } else {
      atomicWriteFileSync(targetPath, await buildDocxExport(book));
    }

    const stat = fs.statSync(targetPath);
    return {
      fileName,
      sizeBytes: stat.size,
      downloadUrl: `/api/exports/${encodeURIComponent(fileName)}`,
    };
  });

  app.get<{ Params: { fileName: string } }>('/api/exports/:fileName', async (req, reply) => {
    const safeName = path.basename(req.params.fileName);
    if (safeName !== req.params.fileName) {
      throw new AppError('VALIDATION_ERROR', { message: 'Tên tệp không hợp lệ.' });
    }
    const resolvedExports = path.resolve(deps.exportsDir);
    const fullPath = path.resolve(deps.exportsDir, safeName);
    if (!fullPath.startsWith(resolvedExports + path.sep) || !fs.existsSync(fullPath)) {
      throw new AppError('NOT_FOUND', { message: 'Không tìm thấy tệp xuất.' });
    }
    const ext = path.extname(safeName).toLowerCase();
    const mime = MIME_MAP[ext] ?? 'application/octet-stream';
    const stream = fs.createReadStream(fullPath);
    return reply
      .header('content-type', mime)
      .header('content-disposition', `attachment; filename="${safeName}"`)
      .send(stream);
  });
}
