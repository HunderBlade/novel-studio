import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { BackupService } from './backup/backupService.js';
import { DbClient } from './db/client.js';
import { getCurrentSchemaVersion, runMigrations } from './db/migrator.js';
import { BibleRepo } from './db/repositories/bibleRepo.js';
import { ChapterRepo } from './db/repositories/chapterRepo.js';
import { PipelineRepo } from './db/repositories/pipelineRepo.js';
import { ProjectRepo } from './db/repositories/projectRepo.js';
import { PronounRepo } from './db/repositories/pronounRepo.js';
import { ProviderRepo } from './db/repositories/providerRepo.js';
import { SettingsRepo } from './db/repositories/settingsRepo.js';
import { ImportPreviewStore } from './io/previewStore.js';
import { createAppLogger } from './logger.js';
import { BatchEngine } from './pipeline/batchEngine.js';
import { SseHub } from './pipeline/sseHub.js';
import { detectAgyBinary } from './providers/antigravityCli.js';
import { ProviderFactory } from './providers/factory.js';
import { registerBibleRoutes } from './routes/bible.js';
import { registerExportRoutes } from './routes/export.js';
import { registerImportRoutes } from './routes/import.js';
import { registerPipelineRoutes } from './routes/pipeline.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerProviderRoutes } from './routes/providers.js';
import { SecretStore, type SecretProtector } from './security/secretStore.js';
import { AppError } from './utils/errors.js';
import { ensureDir, sweepOldFiles } from './utils/fsAtomic.js';

export interface CreateServerOptions {
  dataDir: string;
  masterKeyPath?: string;
  staticDistDir?: string;
  enableFileLogs?: boolean;
  allowRemoteShutdown?: boolean;
  secretProtector?: SecretProtector;
}

export interface ServerContext {
  app: FastifyInstance;
  db: DbClient;
  sseHub: SseHub;
  backupService: BackupService;
  batchEngine: BatchEngine;
  projectRepo: ProjectRepo;
  chapterRepo: ChapterRepo;
  bibleRepo: BibleRepo;
  pronounRepo: PronounRepo;
  providerRepo: ProviderRepo;
  pipelineRepo: PipelineRepo;
  settingsRepo: SettingsRepo;
  secretStore: SecretStore;
}

export async function createServer(options: CreateServerOptions): Promise<ServerContext> {
  const startMs = Date.now();
  const dataDir = path.resolve(options.dataDir);
  const dbPath = path.join(dataDir, 'novel-studio.db');
  const backupsDir = path.join(dataDir, 'backups');
  const exportsDir = path.join(dataDir, 'exports');
  const tmpDir = path.join(dataDir, 'tmp');
  const logsDir = path.join(dataDir, 'logs');
  const secretsFilePath = path.join(dataDir, 'secrets.enc.json');
  const masterKeyPath =
    options.masterKeyPath ??
    path.join(process.env.LOCALAPPDATA ?? dataDir, 'novel-studio', 'master.key');

  ensureDir(dataDir);
  ensureDir(backupsDir);
  ensureDir(exportsDir);
  ensureDir(tmpDir);
  sweepOldFiles(tmpDir, 60 * 60 * 1000);

  const db = new DbClient(dbPath);
  const backupService = new BackupService(db, backupsDir, 10);
  runMigrations(db, {
    beforeMigrateBackup: () => {
      backupService.createBackup('pre-migrate');
    },
  });

  const settingsRepo = new SettingsRepo(db);
  const projectRepo = new ProjectRepo(db);
  const chapterRepo = new ChapterRepo(db);
  const bibleRepo = new BibleRepo(db);
  const pronounRepo = new PronounRepo(db);
  const secretStore = new SecretStore(secretsFilePath, masterKeyPath, options.secretProtector);
  const providerRepo = new ProviderRepo(db, secretStore);
  const pipelineRepo = new PipelineRepo(db);
  const providerFactory = new ProviderFactory(secretStore, tmpDir);
  const previewStore = new ImportPreviewStore(tmpDir);
  const sseHub = new SseHub();

  pipelineRepo.recoverInterruptedRuns();

  const batchEngine = new BatchEngine({
    projectRepo,
    chapterRepo,
    bibleRepo,
    pronounRepo,
    providerRepo,
    pipelineRepo,
    settingsRepo,
    providerFactory,
    sseHub,
    onChapterPersisted: () => {
      try {
        db.checkpoint('PASSIVE');
      } catch {
      }
    },
  });

  const logger = createAppLogger(options.enableFileLogs ? logsDir : undefined);
  const app = Fastify({ loggerInstance: logger as FastifyBaseLogger });

  await app.register(cors, {
    origin: [/^http:\/\/127\.0\.0\.1(:\d+)?$/, /^http:\/\/localhost(:\d+)?$/],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await app.register(multipart, {
    limits: { fileSize: 50 * 1024 * 1024 },
  });

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const raw = typeof body === 'string' ? body.trim() : body.toString('utf8').trim();
    if (!raw) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw) as unknown);
    } catch (err) {
      done(new AppError('VALIDATION_ERROR', { message: 'JSON body không hợp lệ.', cause: err }));
    }
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send(err.toEnvelope());
    }
    const fastifyErr = err as { statusCode?: number; message?: string };
    if (
      typeof fastifyErr.statusCode === 'number' &&
      fastifyErr.statusCode >= 400 &&
      fastifyErr.statusCode < 500
    ) {
      return reply.code(fastifyErr.statusCode).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: fastifyErr.message ?? 'Yêu cầu không hợp lệ.',
          retryable: false,
        },
      });
    }
    app.log.error({ err }, 'Unhandled server error');
    return reply.code(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi hệ thống nội bộ.',
        retryable: false,
      },
    });
  });

  app.get('/api/health', async () => {
    const journal = db.pragma<Array<{ journal_mode: string }>>('journal_mode');
    return {
      status: 'ok',
      db: journal[0]?.journal_mode === 'wal' ? 'ok' : 'degraded',
      schemaVersion: getCurrentSchemaVersion(db),
      uptimeMs: Date.now() - startMs,
    };
  });

  app.get('/api/diagnostics', async () => {
    const dbSize = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
    const journal = db.pragma<Array<{ journal_mode: string }>>('journal_mode');
    const agyPath = detectAgyBinary(null);
    const providers = providerRepo.listPublic();
    const needsReentryCount = providers.filter((p) => p.secretStatus === 'needs_reentry').length;

    return {
      runtime: {
        node: process.version,
        platform: process.platform,
        uptimeSec: Math.floor((Date.now() - startMs) / 1000),
      },
      database: {
        driver: 'better-sqlite3',
        wal: journal[0]?.journal_mode === 'wal',
        fts5: db.checkFts5(),
        schemaVersion: getCurrentSchemaVersion(db),
        sizeBytes: dbSize,
      },
      agyCli: {
        detected: Boolean(agyPath),
        path: agyPath,
      },
      secretStore: {
        backend: secretStore.backend,
        masterKeyReady: secretStore.isMasterKeyReady,
        needsReentryCount,
      },
      storage: {
        backupsCount: backupService.listBackups().length,
        exportsCount: fs.existsSync(exportsDir) ? fs.readdirSync(exportsDir).length : 0,
        tmpOrphanFiles: fs.existsSync(tmpDir)
          ? fs.readdirSync(tmpDir).filter((f) => fs.statSync(path.join(tmpDir, f)).isFile()).length
          : 0,
      },
    };
  });

  app.get('/api/settings', async () => {
    return { settings: settingsRepo.getAll() };
  });

  app.put<{ Params: { key: string } }>('/api/settings/:key', async (req) => {
    const allowedKeys = new Set([
      'global_step_routing',
      'ui_preferences',
      'backup_policy',
      'default_concurrency',
    ]);
    if (!allowedKeys.has(req.params.key)) {
      throw new AppError('VALIDATION_ERROR', { message: 'Khóa cài đặt không hợp lệ.' });
    }
    settingsRepo.set(req.params.key, req.body ?? {});
    return { key: req.params.key, value: req.body ?? {} };
  });

  app.get('/api/backups', async () => {
    return { backups: backupService.listBackups() };
  });

  app.post('/api/backups', async () => {
    const backup = backupService.createBackup();
    return { backup };
  });

  app.post<{ Params: { fileName: string } }>('/api/backups/:fileName/restore', async (req) => {
    const result = backupService.restoreBackup(req.params.fileName, {
      isBusy: () => batchEngine.hasActiveRuns(),
    });
    return { ok: true, ...result };
  });

  if (options.allowRemoteShutdown) {
    app.post('/api/system/shutdown', async () => {
      setTimeout(() => {
        void app.close().then(() => process.exit(0));
      }, 80);
      return { ok: true };
    });
  }

  app.get('/api/system/status', async () => {
    return { hasActiveRuns: batchEngine.hasActiveRuns() };
  });

  registerProjectRoutes(app, { projectRepo, chapterRepo });
  registerImportRoutes(app, { projectRepo, chapterRepo, previewStore });
  registerBibleRoutes(app, { projectRepo, bibleRepo, pronounRepo });
  registerProviderRoutes(app, { providerRepo, providerFactory });
  registerPipelineRoutes(app, { pipelineRepo, batchEngine, sseHub });
  registerExportRoutes(app, { projectRepo, chapterRepo, exportsDir });

  if (options.staticDistDir && fs.existsSync(options.staticDistDir)) {
    await app.register(fastifyStatic, {
      root: options.staticDistDir,
      prefix: '/',
      wildcard: false,
    });
    app.setNotFoundHandler(async (req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.code(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Không tìm thấy API endpoint.',
            retryable: false,
          },
        });
      }
      return reply.sendFile('index.html');
    });
  }

  app.addHook('onClose', async () => {
    sseHub.closeAll();
    try {
      db.checkpoint('TRUNCATE');
    } catch {
    }
    db.close();
  });

  return {
    app,
    db,
    sseHub,
    backupService,
    batchEngine,
    projectRepo,
    chapterRepo,
    bibleRepo,
    pronounRepo,
    providerRepo,
    pipelineRepo,
    settingsRepo,
    secretStore,
  };
}
