import type { FastifyInstance } from 'fastify';
import {
  createProviderConfigSchema,
  updateProviderConfigSchema,
} from '@novel-studio/shared';
import type { ProviderRepo } from '../db/repositories/providerRepo.js';
import type { ProviderFactory } from '../providers/factory.js';
import { AppError } from '../utils/errors.js';

export function registerProviderRoutes(
  app: FastifyInstance,
  deps: { providerRepo: ProviderRepo; providerFactory: ProviderFactory },
): void {
  app.get('/api/providers', async () => {
    return { providers: deps.providerRepo.listPublic() };
  });

  app.post('/api/providers', async (req, reply) => {
    const parsed = createProviderConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
    }
    const provider = deps.providerRepo.create(parsed.data);
    return reply.code(201).send({ provider });
  });

  app.patch<{ Params: { id: string } }>('/api/providers/:id', async (req) => {
    const parsed = updateProviderConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', { details: parsed.error.flatten() });
    }
    const provider = deps.providerRepo.update(req.params.id, parsed.data);
    deps.providerFactory.invalidate(req.params.id);
    return { provider };
  });

  app.delete<{ Params: { id: string } }>('/api/providers/:id', async (req) => {
    deps.providerRepo.delete(req.params.id);
    deps.providerFactory.invalidate(req.params.id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/providers/:id/health', async (req) => {
    const record = deps.providerRepo.getInternal(req.params.id);
    if (!record) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy cấu hình AI.' });
    const adapter = deps.providerFactory.create(record);
    const health = await adapter.healthCheck();
    return { health };
  });

  app.get<{
    Params: { id: string };
    Querystring: { refresh?: string };
  }>('/api/providers/:id/models', async (req) => {
    const record = deps.providerRepo.getInternal(req.params.id);
    if (!record) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy cấu hình AI.' });
    const adapter = deps.providerFactory.create(record);
    const models = await adapter.listModels({ refresh: req.query.refresh === '1' });
    return { models };
  });
}
