import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { extractText } from 'unpdf';
import { splitIntoChapters } from '../io/chapterSplitter.js';
import { segmentParagraphs } from '../io/segmentation.js';
import { exportBibleJson, exportEntriesCsv, exportPronounsCsv, parseBibleImport } from '../io/bibleIo.js';
import { buildDocxExport } from '../io/exporters/docxExporter.js';
import { buildEpubExport } from '../io/exporters/epubExporter.js';
import { writePdfExportToFile } from '../io/exporters/pdfExporter.js';
import { buildTxtExport } from '../io/exporters/txtExporter.js';
import { DbClient } from '../db/client.js';
import { runMigrations } from '../db/migrator.js';
import { BibleRepo } from '../db/repositories/bibleRepo.js';
import { ChapterRepo } from '../db/repositories/chapterRepo.js';
import { PipelineRepo } from '../db/repositories/pipelineRepo.js';
import { ProjectRepo } from '../db/repositories/projectRepo.js';
import { PronounRepo } from '../db/repositories/pronounRepo.js';
import { ProviderRepo } from '../db/repositories/providerRepo.js';
import { SettingsRepo } from '../db/repositories/settingsRepo.js';
import { BatchEngine } from '../pipeline/batchEngine.js';
import { parseAndValidateAlignment } from '../pipeline/alignmentValidator.js';
import { SseHub } from '../pipeline/sseHub.js';
import { ProviderFactory } from '../providers/factory.js';
import type { AIProvider } from '../providers/types.js';
import { createServer } from '../app.js';
import { SecretStore } from '../security/secretStore.js';

function createTempDb() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-studio-int-'));
  const db = new DbClient(path.join(tmpDir, 'db.sqlite'));
  runMigrations(db);
  return { tmpDir, db };
}

describe('Phase 2–4 & 6 integration tests', () => {
  it('splits chapters across 6 languages and ignores dialogue false positives', () => {
    const sample = [
      '第1章 陨落的天才',
      '“Chương 1 của kế hoạch bắt đầu rồi!”',
      '萧炎看着测试魔石碑。',
      '第2話 出発',
      '物語が始まる。',
      '제3화 시작',
      '이야기가 시작된다.',
      'Chapter 4 Arrival',
      'He entered the hall.',
      'Chương 5 Khởi đầu',
      'Đường Lâm bước vào rừng.',
      'Kapitel 6 Morgen',
      'Der Tag begann.',
    ].join('\n');

    const chapters = splitIntoChapters(sample);
    expect(chapters.map((c) => c.titleSource)).toEqual([
      '第1章 陨落的天才',
      '第2話 出発',
      '제3화 시작',
      'Chapter 4 Arrival',
      'Chương 5 Khởi đầu',
      'Kapitel 6 Morgen',
    ]);
    expect(chapters[0].paragraphs[0]).toContain('Chương 1 của kế hoạch');
    expect(segmentParagraphs('A\n\nB\n\nC', 'auto')).toEqual(['A', 'B', 'C']);
  });

  it('enforces Book Bible locked immutability, Vietnamese FTS5 folding, and JSON/CSV BOM round-trip', () => {
    const { tmpDir, db } = createTempDb();
    try {
      const projectRepo = new ProjectRepo(db);
      const bibleRepo = new BibleRepo(db);
      const pronounRepo = new PronounRepo(db);
      const project = projectRepo.create({ title: 'Test', sourceLang: 'zh', genrePreset: 'tien_hiep' });

      bibleRepo.create(project.id, {
        category: 'character',
        sourceTerm: '药老',
        targetTerm: 'Dược Lão',
        aliases: ['Dược Trần'],
        notes: 'Sư phụ của Tiêu Viêm',
        status: 'locked',
      });
      bibleRepo.create(project.id, {
        category: 'location',
        sourceTerm: 'Đường Lâm',
        targetTerm: 'Đường Lâm',
        aliases: [],
        notes: 'Ngôi làng cổ',
        status: 'approved',
      });

      const searchHits = bibleRepo.list(project.id, { query: 'duong lam' });
      expect(searchHits.length).toBe(1);
      expect(searchHits[0].sourceTerm).toBe('Đường Lâm');

      const aiRes = bibleRepo.upsertFromAiExtract(project.id, 1, [
        { category: 'character', sourceTerm: '药老', suggestedTargetTerm: 'Lão Dược SAI', aliases: ['X'], notes: 'bad' },
        { category: 'skill', sourceTerm: '焚决', suggestedTargetTerm: 'Phần Quyết', aliases: [], notes: '' },
      ]);
      expect(aiRes.skippedLocked).toBe(1);
      expect(aiRes.added).toBe(1);
      expect(bibleRepo.getBySourceTerm(project.id, '药老')?.targetTerm).toBe('Dược Lão');

      const entries = bibleRepo.list(project.id);
      pronounRepo.create(project.id, {
        speaker: 'Dược Lão',
        listener: 'Tiêu Viêm',
        speakerSelf: 'lão phu',
        listenerAddress: 'ngươi',
        status: 'locked',
      });
      const pronouns = pronounRepo.list(project.id);

      const jsonStr = exportBibleJson('Test', entries, pronouns);
      const parsedJson = parseBibleImport('json', jsonStr);
      expect(parsedJson.entries.length).toBe(3);

      const entriesCsv = exportEntriesCsv(entries);
      expect(entriesCsv.startsWith('\uFEFF')).toBe(true);
      expect(parseBibleImport('entries_csv', entriesCsv).entries.length).toBe(3);

      const pronounsCsv = exportPronounsCsv(pronouns);
      expect(pronounsCsv.startsWith('\uFEFF')).toBe(true);
      expect(parseBibleImport('pronouns_csv', pronounsCsv).pronouns.length).toBe(1);

      const impRes = bibleRepo.applyImport(
        project.id,
        [{ category: 'character', sourceTerm: '药老', targetTerm: 'GHI ĐÈ SAI', aliases: [], notes: '', status: 'approved' }],
        'overwrite_unlocked',
      );
      expect(impRes.skipped).toBe(1);
      expect(bibleRepo.getBySourceTerm(project.id, '药老')?.targetTerm).toBe('Dược Lão');

      db.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('runs Pipeline with alignment partial retry, user-edit protection, error isolation, and crash recovery', async () => {
    const { tmpDir, db } = createTempDb();
    try {
      const projectRepo = new ProjectRepo(db);
      const chapterRepo = new ChapterRepo(db);
      const bibleRepo = new BibleRepo(db);
      const pronounRepo = new PronounRepo(db);
      const pipelineRepo = new PipelineRepo(db);
      const settingsRepo = new SettingsRepo(db);
      const secretStore = new SecretStore(
        path.join(tmpDir, 's.json'),
        path.join(tmpDir, 'm.key'),
        { backend: 'test-memory', protect: (b) => b, unprotect: (b) => b },
      );
      const providerRepo = new ProviderRepo(db, secretStore);
      const providerFactory = new ProviderFactory(secretStore, tmpDir);
      const sseHub = new SseHub();

      const project = projectRepo.create({ title: 'Truyện test', sourceLang: 'zh' });
      const [ch1, ch2] = chapterRepo.createBatch(project.id, 'zh', 1, [
        { titleSource: 'Chương 1', paragraphs: ['第一段', '第二段'] },
        { titleSource: 'Chương 2 lỗi', paragraphs: ['FAIL_ME'] },
      ]);

      const p1 = chapterRepo.getParagraphs(ch1.id)[0];
      chapterRepo.updateParagraphTranslationByUser(p1.id, 'Bản sửa tay');

      const mockProvider: AIProvider = {
        kind: 'gemini',
        configId: 'mock',
        async generateText(req) {
          return {
            text: req.userPrompt.includes('P002') ? '[P002] Đoạn hai đã bù' : '[P001] ok',
            usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
            durationMs: 1,
            model: 'm',
          };
        },
        async streamText(req) {
          if (req.userPrompt.includes('FAIL_ME')) {
            throw new Error('simulated failure');
          }
          return {
            text: '[P001] AI muốn ghi đè\n\n<<SUMMARY>>\nTóm tắt chương 1.\n<</SUMMARY>>',
            usage: { inputTokens: 2, outputTokens: 2, totalTokens: 4 },
            durationMs: 1,
            model: 'm',
          };
        },
        async generateStructured(req, schema) {
          if (req.schemaName === 'extract_bible') {
            return {
              data: schema.parse({
                bibleEntries: [{ category: 'character', sourceTerm: '萧炎', suggestedTargetTerm: 'Tiêu Viêm', aliases: [], notes: '' }],
                pronounRules: [],
              }),
              rawText: '{}',
              usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
              durationMs: 1,
              model: 'm',
            };
          }
          return {
            data: schema.parse({
              flags: [{ marker: 'P002', flagType: 'awkward_style', severity: 'info', message: 'Thử nghiệm', suggestedFix: '' }],
            }),
            rawText: '{}',
            usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
            durationMs: 1,
            model: 'm',
          };
        },
        async healthCheck() {
          return { status: 'ok', latencyMs: 1, message: 'ok' };
        },
        async listModels() {
          return [];
        },
      };

      const engine = new BatchEngine({
        projectRepo,
        chapterRepo,
        bibleRepo,
        pronounRepo,
        providerRepo,
        pipelineRepo,
        settingsRepo,
        providerFactory,
        sseHub,
        customProviderResolver: () => ({
          provider: mockProvider,
          route: { providerConfigId: 'mock', model: 'm' },
          concurrencyLimit: 2,
        }),
      });

      const created = engine.startRun(
        project.id,
        'parallel',
        { runExtract: true, runQa: true, concurrency: 2, overwriteUserEdits: false },
        [ch1.id, ch2.id],
      );

      for (let i = 0; i < 60; i++) {
        const snap = pipelineRepo.getRunWithJobs(created.run.id);
        if (snap && snap.run.status !== 'queued' && snap.run.status !== 'running') break;
        await new Promise((r) => setTimeout(r, 25));
      }

      const finalSnap = pipelineRepo.getRunWithJobs(created.run.id);
      expect(finalSnap?.run.status).toBe('partial_failed');
      expect(finalSnap?.run.completedChapters).toBe(1);
      expect(finalSnap?.run.failedChapters).toBe(1);

      const ch1Detail = chapterRepo.getDetail(ch1.id);
      expect(ch1Detail?.chapter.status).toBe('review');
      expect(ch1Detail?.chapter.summary).toBe('Tóm tắt chương 1.');
      expect(ch1Detail?.paragraphs[0].translatedText).toBe('Bản sửa tay');
      expect(ch1Detail?.paragraphs[1].translatedText).toBe('Đoạn hai đã bù');
      expect(ch1Detail?.qaFlags.length).toBe(1);

      const stuck = pipelineRepo.createRun(
        project.id,
        'sequential',
        { runExtract: false, runQa: false, concurrency: 1, overwriteUserEdits: false },
        [ch2.id],
      );
      pipelineRepo.updateRunStatus(stuck.run.id, 'running');
      const rec = pipelineRepo.recoverInterruptedRuns();
      expect(rec.recoveredRuns).toBeGreaterThanOrEqual(1);
      expect(pipelineRepo.getRunWithJobs(stuck.run.id)?.run.status).toBe('partial_failed');

      const align = parseAndValidateAlignment('[P001] a\n\n<<SUMMARY>>S<</SUMMARY>>', ch1Detail!.paragraphs);
      expect(align.missingMarkers).toEqual(['P002']);
      expect(align.summary).toBe('S');

      sseHub.closeAll();
      db.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exports valid TXT, EPUB 3, DOCX, and Vietnamese Unicode PDF', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-studio-exp-'));
    try {
      const book = {
        title: 'Đấu Phá Thương Khung',
        author: 'Thiên Tàm Thổ Đậu',
        titleMode: 'translated_only' as const,
        includeToc: true,
        rawStrategy: 'skip_raw' as const,
        chapters: [
          {
            chapterIndex: 1,
            titleSource: '第1章',
            titleTranslated: 'Chương 1: Khởi đầu đường tu luyện',
            status: 'approved',
            paragraphs: [
              { sourceText: '测试', translatedText: 'Đường Lâm tiếng Việt có đầy đủ dấu: ă â đ ê ô ơ ư, ắ ệ ộ ử ỡ.' },
            ],
          },
        ],
      };

      const txt = buildTxtExport(book).toString('utf8');
      expect(txt).toContain('Đường Lâm tiếng Việt');

      const epubBuf = await buildEpubExport(book);
      const epubZip = await JSZip.loadAsync(epubBuf);
      expect(await epubZip.file('mimetype')?.async('string')).toBe('application/epub+zip');
      const opf = await epubZip.file('OEBPS/content.opf')?.async('string');
      expect(opf).toContain('<dc:language>vi</dc:language>');
      expect(epubZip.file('OEBPS/nav.xhtml')).toBeTruthy();
      expect(epubZip.file('OEBPS/toc.ncx')).toBeTruthy();

      const docxBuf = await buildDocxExport(book);
      const docxZip = await JSZip.loadAsync(docxBuf);
      expect(docxZip.file('word/document.xml')).toBeTruthy();

      const pdfPath = path.join(tmpDir, 'out.pdf');
      await writePdfExportToFile(book, pdfPath);
      const pdfBuf = fs.readFileSync(pdfPath);
      expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      const extracted = await extractText(new Uint8Array(pdfBuf), { mergePages: true });
      const pdfText = Array.isArray(extracted.text) ? extracted.text.join(' ') : String(extracted.text);
      expect(pdfText).toContain('Đường');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('serves health, diagnostics, and accepts empty JSON body on POST /api/backups', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-studio-srv-'));
    const ctx = await createServer({
      dataDir: tmpDir,
      masterKeyPath: path.join(tmpDir, 'master.key'),
      secretProtector: { backend: 'test-memory', protect: (b) => b, unprotect: (b) => b },
    });
    try {
      const health = await ctx.app.inject({ method: 'GET', url: '/api/health' });
      expect(health.statusCode).toBe(200);
      expect(health.json()).toMatchObject({ status: 'ok', db: 'ok' });

      const diag = await ctx.app.inject({ method: 'GET', url: '/api/diagnostics' });
      expect(diag.statusCode).toBe(200);
      expect(diag.json().database.wal).toBe(true);
      expect(diag.json().database.fts5).toBe(true);

      const backup = await ctx.app.inject({
        method: 'POST',
        url: '/api/backups',
        headers: { 'content-type': 'application/json' },
        payload: '',
      });
      expect(backup.statusCode).toBe(200);
      const body = backup.json() as { backup: { fileName: string; sizeBytes: number } };
      expect(body.backup.sizeBytes).toBeGreaterThan(0);
      expect(fs.existsSync(path.join(tmpDir, 'backups', body.backup.fileName))).toBe(true);

      const proj = ctx.projectRepo.create({ title: 'Resume test', sourceLang: 'zh' });
      const [ch] = ctx.chapterRepo.createBatch(proj.id, 'zh', 1, [
        { titleSource: 'Chương 1', paragraphs: ['Hello'] },
      ]);
      const summary = ctx.projectRepo.listSummaries().find((p) => p.id === proj.id);
      expect(summary?.lastActiveChapterId).toBe(ch.id);
      expect(summary?.lastActiveChapterIndex).toBe(1);

      const statusRes = await ctx.app.inject({ method: 'GET', url: '/api/system/status' });
      expect(statusRes.statusCode).toBe(200);
      expect(statusRes.json()).toEqual({ hasActiveRuns: false });

      expect(() => ctx.db.checkpoint('TRUNCATE')).not.toThrow();

      const webSrcDir = path.resolve(process.cwd(), '../web/src');
      const scanFiles = (dir: string): string[] =>
        fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) return scanFiles(full);
          return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
        });
      const offenders = scanFiles(webSrcDir).filter((file) =>
        /window\.(confirm|alert|prompt)\s*\(/.test(fs.readFileSync(file, 'utf8')),
      );
      expect(offenders).toEqual([]);
    } finally {
      await ctx.app.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
