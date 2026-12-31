import type { FastifyInstance } from 'fastify';
import { startPipelineRunSchema } from '@novel-studio/shared';
import type { PipelineRepo } from '../db/repositories/pipelineRepo.js';
import type { BatchEngine } from '../pipeline/batchEngine.js';
import type { SseHub } from '../pipeline/sseHub.js';
import { AppError } from '../utils/errors.js';

export function registerPipelineRoutes(
  app: FastifyInstance,
  deps: {
    pipelineRepo: PipelineRepo;
    batchEngine: BatchEngine;
    sseHub: SseHub;
  },
): void {
  app.get<{ Params: { projectId: string } }>('/api/projects/:projectId/runs', async (req) => {
    return { runs: deps.pipelineRepo.listRunsByProject(req.params.projectId) };
  });

  app.post<{ Params: { projectId: string } }>('/api/projects/:projectId/runs', async (req, reply) => {
    const parsed = startPipelineRunSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
    }
    const created = deps.batchEngine.startRun(
      req.params.projectId,
      parsed.data.mode,
      {
        runExtract: parsed.data.runExtract,
        runQa: parsed.data.runQa,
        concurrency: parsed.data.concurrency,
        overwriteUserEdits: parsed.data.overwriteUserEdits,
        onlyStep: parsed.data.onlyStep,
        stepOverrides: parsed.data.stepOverrides,
      },
      parsed.data.chapterIds,
    );
    return reply.code(201).send(created);
  });

  app.get<{ Params: { runId: string } }>('/api/runs/:runId', async (req) => {
    const data = deps.pipelineRepo.getRunWithJobs(req.params.runId);
    if (!data) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phiên dịch.' });
    return data;
  });

  app.post<{ Params: { runId: string } }>('/api/runs/:runId/cancel', async (req) => {
    deps.batchEngine.cancelRun(req.params.runId);
    return { ok: true };
  });

  app.post<{ Params: { runId: string; jobId: string } }>(
    '/api/runs/:runId/jobs/:jobId/cancel',
    async (req) => {
      deps.batchEngine.cancelJob(req.params.runId, req.params.jobId);
      return { ok: true };
    },
  );

  app.post<{ Params: { runId: string } }>('/api/runs/:runId/retry-failed', async (req, reply) => {
    const prev = deps.pipelineRepo.getRunWithJobs(req.params.runId);
    if (!prev) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phiên dịch.' });
    const failedIds = prev.jobs
      .filter((j) => j.status === 'failed' || j.status === 'cancelled')
      .map((j) => j.chapterId);
    if (failedIds.length === 0) {
      throw new AppError('VALIDATION_ERROR', { message: 'Không có chương lỗi nào để chạy lại.' });
    }
    const created = deps.batchEngine.startRun(
      prev.run.projectId,
      prev.run.mode,
      prev.run.options,
      failedIds,
    );
    return reply.code(201).send(created);
  });

  app.get<{ Params: { runId: string } }>('/api/runs/:runId/events', async (req, reply) => {
    const snapshot = deps.pipelineRepo.getRunWithJobs(req.params.runId);
    if (!snapshot) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phiên dịch.' });

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });

    res.write(`event: run_snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
    const unsubscribe = deps.sseHub.subscribe(req.params.runId, res);
    req.raw.on('close', () => {
      unsubscribe();
      if (!res.writableEnded) res.end();
    });
  });
}
