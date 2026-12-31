import { spawn, type ChildProcessByStdio } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import type { ZodType, ZodTypeDef } from 'zod';
import { ulid } from 'ulid';
import type { TokenUsage } from '@novel-studio/shared';
import { ensureDir, safeUnlinkSync } from '../utils/fsAtomic.js';
import { ProviderError, withProviderRetry } from './errors.js';
import { runStructuredWithRepair } from './structured.js';
import type {
  AIProvider,
  GenerateRequest,
  GenerateResult,
  HealthStatus,
  ModelInfo,
  StructuredRequest,
  StructuredResult,
} from './types.js';

interface AgyUsage {
  input_tokens?: number;
  output_tokens?: number;
  thinking_tokens?: number;
  cache_read_tokens?: number;
  total_tokens?: number;
}

interface AgyNdjsonEvent {
  event?: string;
  step_update?: {
    state?: string;
    step_type?: string;
    text_delta?: string;
    usage?: AgyUsage;
  };
  result?: {
    status?: string;
    response?: string;
    error?: string;
    structured_output?: unknown;
    usage?: AgyUsage;
    finished_reason?: string;
  };
}

export type SpawnFn = (
  command: string,
  args: string[],
  options: {
    cwd: string;
    stdio: ['pipe', 'pipe', 'pipe'];
    windowsHide: boolean;
  },
) => ChildProcessByStdio<Writable, Readable, Readable>;

const MODELS_CACHE_TTL_MS = 10 * 60 * 1000;

function toTokenUsage(raw?: AgyUsage): TokenUsage {
  const inputTokens = raw?.input_tokens ?? 0;
  const outputTokens = raw?.output_tokens ?? 0;
  const totalTokens = raw?.total_tokens ?? inputTokens + outputTokens;
  return {
    inputTokens,
    outputTokens,
    thinkingTokens: raw?.thinking_tokens,
    cacheReadTokens: raw?.cache_read_tokens,
    totalTokens,
  };
}

export function detectAgyBinary(customPath?: string | null): string | null {
  if (customPath && customPath.trim()) {
    return fs.existsSync(customPath.trim()) ? customPath.trim() : null;
  }
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const candidate = path.join(localAppData, 'agy', 'bin', 'agy.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  const pathEnv = process.env.PATH ?? '';
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const exe = path.join(dir, 'agy.exe');
    if (fs.existsSync(exe)) return exe;
    const bare = path.join(dir, 'agy');
    if (fs.existsSync(bare)) return bare;
  }
  return null;
}

export function killProcessTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      killer.on('error', () => {});
    } catch {
    }
  } else {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
    }
  }
}

export class AntigravityCliProvider implements AIProvider {
  readonly kind = 'agy_cli' as const;
  readonly configId: string;
  private readonly binaryPath: string | null;
  private readonly tmpDir: string;
  private readonly sandboxDir: string;
  private readonly spawnFn: SpawnFn;
  private modelsCache: { fetchedAt: number; models: ModelInfo[] } | null = null;

  constructor(options: {
    configId: string;
    binaryPath?: string | null;
    tmpDir: string;
    spawnFn?: SpawnFn;
  }) {
    this.configId = options.configId;
    this.binaryPath = options.binaryPath ?? detectAgyBinary(null);
    this.tmpDir = options.tmpDir;
    this.sandboxDir = path.join(options.tmpDir, 'agy-sandbox');
    this.spawnFn = options.spawnFn ?? (spawn as unknown as SpawnFn);
    ensureDir(this.tmpDir);
    ensureDir(this.sandboxDir);
  }

  private requireBinary(): string {
    const resolved = this.binaryPath ?? detectAgyBinary(null);
    if (!resolved) {
      throw new ProviderError('PROVIDER_CLI_NOT_FOUND');
    }
    return resolved;
  }

  private async runCli(
    req: GenerateRequest,
    options?: {
      schema?: Record<string, unknown>;
      onDelta?: (chunk: string) => void;
      signal?: AbortSignal;
    },
  ): Promise<{
    text: string;
    structuredOutput?: unknown;
    usage: TokenUsage;
    durationMs: number;
    finishReason?: string;
  }> {
    const binary = this.requireBinary();
    const start = Date.now();
    let schemaFilePath: string | undefined;

    if (options?.schema) {
      ensureDir(this.tmpDir);
      schemaFilePath = path.join(this.tmpDir, `agy-schema-${ulid()}.json`);
      fs.writeFileSync(schemaFilePath, JSON.stringify(options.schema), 'utf8');
    }

    const timeoutSec = req.timeoutMs ? Math.max(5, Math.ceil(req.timeoutMs / 1000)) : 180;
    const args = [
      '--output-format',
      'stream-json',
      '--disable-slash-commands',
      ...(req.model ? ['--model', req.model] : []),
      ...(req.effort ? ['--effort', req.effort] : []),
      '--print-timeout',
      `${timeoutSec}s`,
      ...(schemaFilePath ? ['--json-schema', schemaFilePath] : []),
    ];

    const combinedPrompt = req.systemPrompt.trim()
      ? `<system_instructions>\n${req.systemPrompt.trim()}\n</system_instructions>\n\n<user_input>\n${req.userPrompt}\n</user_input>`
      : req.userPrompt;

    let aborted = false;
    let timedOut = false;

    try {
      return await new Promise((resolve, reject) => {
        const child = this.spawnFn(binary, args, {
          cwd: this.sandboxDir,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        });

        const stdoutDecoder = new StringDecoder('utf8');
        const stderrDecoder = new StringDecoder('utf8');
        let lineBuffer = '';
        let stderrBuffer = '';
        let streamedText = '';
        let resultEvent: AgyNdjsonEvent['result'] | undefined;
        let settled = false;

        const timer = setTimeout(() => {
          timedOut = true;
          killProcessTree(child.pid);
        }, (timeoutSec + 10) * 1000);

        const onAbort = () => {
          aborted = true;
          killProcessTree(child.pid);
        };
        if (options?.signal) {
          if (options.signal.aborted) {
            aborted = true;
            killProcessTree(child.pid);
          } else {
            options.signal.addEventListener('abort', onAbort, { once: true });
          }
        }

        const cleanupListeners = () => {
          clearTimeout(timer);
          options?.signal?.removeEventListener('abort', onAbort);
        };

        const processLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line) return;
          let parsed: AgyNdjsonEvent;
          try {
            parsed = JSON.parse(line) as AgyNdjsonEvent;
          } catch {
            return;
          }
          if (parsed.event === 'step_update' && parsed.step_update?.step_type === 'agent_response') {
            const delta = parsed.step_update.text_delta;
            if (delta) {
              streamedText += delta;
              options?.onDelta?.(delta);
            }
          } else if (parsed.event === 'result' && parsed.result) {
            resultEvent = parsed.result;
          }
        };

        child.stdout.on('data', (chunk: Buffer) => {
          lineBuffer += stdoutDecoder.write(chunk);
          let nlIdx = lineBuffer.indexOf('\n');
          while (nlIdx !== -1) {
            processLine(lineBuffer.slice(0, nlIdx));
            lineBuffer = lineBuffer.slice(nlIdx + 1);
            nlIdx = lineBuffer.indexOf('\n');
          }
        });

        child.stderr.on('data', (chunk: Buffer) => {
          if (stderrBuffer.length < 4096) {
            stderrBuffer += stderrDecoder.write(chunk);
          }
        });

        child.on('error', (err: NodeJS.ErrnoException) => {
          if (settled) return;
          settled = true;
          cleanupListeners();
          if (err.code === 'ENOENT') {
            reject(new ProviderError('PROVIDER_CLI_NOT_FOUND', { cause: err }));
          } else {
            reject(new ProviderError('PROVIDER_NETWORK_ERROR', { message: err.message, cause: err }));
          }
        });

        child.on('close', (code) => {
          if (settled) return;
          settled = true;
          cleanupListeners();

          lineBuffer += stdoutDecoder.end();
          stderrBuffer += stderrDecoder.end();
          if (lineBuffer.trim()) processLine(lineBuffer);

          const durationMs = Date.now() - start;

          if (aborted) {
            reject(new ProviderError('PROVIDER_ABORTED'));
            return;
          }
          if (timedOut) {
            reject(new ProviderError('PROVIDER_TIMEOUT'));
            return;
          }

          if (resultEvent?.status === 'ERROR' || code !== 0) {
            const errText = `${resultEvent?.error ?? ''} ${stderrBuffer}`.trim();
            if (/not recognized|invalid model/i.test(errText)) {
              reject(new ProviderError('PROVIDER_MODEL_NOT_FOUND', { details: { code, errText: errText.slice(0, 300) } }));
            } else if (/quota|rate.?limit|429/i.test(errText)) {
              reject(new ProviderError('PROVIDER_RATE_LIMITED', { details: { code } }));
            } else if (/timeout/i.test(errText)) {
              reject(new ProviderError('PROVIDER_TIMEOUT', { details: { code } }));
            } else if (/invalid --json-schema/i.test(errText)) {
              reject(new ProviderError('PROVIDER_SCHEMA_INVALID', { details: { code, errText: errText.slice(0, 300) } }));
            } else if (/context|too long/i.test(errText)) {
              reject(new ProviderError('PROVIDER_CONTEXT_TOO_LONG', { details: { code } }));
            } else {
              reject(
                new ProviderError('PROVIDER_SERVER_ERROR', {
                  message: errText ? `agy.exe lỗi (${code}): ${errText.slice(0, 200)}` : `agy.exe thoát với mã ${code}.`,
                  details: { code },
                }),
              );
            }
            return;
          }

          resolve({
            text: resultEvent?.response ?? streamedText,
            structuredOutput: resultEvent?.structured_output,
            usage: toTokenUsage(resultEvent?.usage),
            durationMs,
            finishReason: resultEvent?.finished_reason,
          });
        });

        try {
          child.stdin.end(combinedPrompt, 'utf8');
        } catch {
        }
      });
    } finally {
      if (schemaFilePath) {
        safeUnlinkSync(schemaFilePath);
      }
    }
  }

  async generateText(req: GenerateRequest, signal?: AbortSignal): Promise<GenerateResult> {
    return withProviderRetry(
      async () => {
        const res = await this.runCli(req, { signal });
        return {
          text: res.text,
          usage: res.usage,
          durationMs: res.durationMs,
          model: req.model,
          rawFinishReason: res.finishReason,
        };
      },
      { signal },
    );
  }

  async streamText(
    req: GenerateRequest,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal,
  ): Promise<GenerateResult> {
    return withProviderRetry(
      async () => {
        const res = await this.runCli(req, { onDelta, signal });
        return {
          text: res.text,
          usage: res.usage,
          durationMs: res.durationMs,
          model: req.model,
          rawFinishReason: res.finishReason,
        };
      },
      { signal },
    );
  }

  async generateStructured<T>(
    req: StructuredRequest,
    schema: ZodType<T, ZodTypeDef, unknown>,
    signal?: AbortSignal,
  ): Promise<StructuredResult<T>> {
    return runStructuredWithRepair(
      req,
      schema,
      async (attemptReq) => {
        const res = await withProviderRetry(
          () => this.runCli(attemptReq, { schema: attemptReq.jsonSchema, signal }),
          { signal },
        );
        return {
          rawText: res.text,
          parsedCandidate: res.structuredOutput,
          usage: res.usage,
          durationMs: res.durationMs,
          model: attemptReq.model,
        };
      },
      signal,
    );
  }

  async healthCheck(): Promise<HealthStatus> {
    const start = Date.now();
    const binary = this.binaryPath ?? detectAgyBinary(null);
    if (!binary) {
      return {
        status: 'error',
        latencyMs: Date.now() - start,
        message: 'Không tìm thấy agy.exe trên máy.',
        secretStatus: 'not_required',
      };
    }

    return new Promise((resolve) => {
      let stdout = '';
      const child = this.spawnFn(binary, ['--version'], {
        cwd: this.sandboxDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      const timer = setTimeout(() => killProcessTree(child.pid), 5000);
      child.stdout.on('data', (c: Buffer) => {
        stdout += c.toString('utf8');
      });
      child.on('error', () => {
        clearTimeout(timer);
        resolve({
          status: 'error',
          latencyMs: Date.now() - start,
          message: 'Không thể khởi chạy agy.exe.',
          secretStatus: 'not_required',
        });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) {
          resolve({
            status: 'ok',
            latencyMs: Date.now() - start,
            message: `agy.exe sẵn sàng (${stdout.trim() || 'ok'}).`,
            version: stdout.trim(),
            secretStatus: 'not_required',
          });
        } else {
          resolve({
            status: 'error',
            latencyMs: Date.now() - start,
            message: `agy.exe --version trả mã lỗi ${code}.`,
            secretStatus: 'not_required',
          });
        }
      });
    });
  }

  async listModels(options?: { refresh?: boolean }): Promise<ModelInfo[]> {
    if (
      !options?.refresh &&
      this.modelsCache &&
      Date.now() - this.modelsCache.fetchedAt < MODELS_CACHE_TTL_MS
    ) {
      return this.modelsCache.models;
    }

    const binary = this.requireBinary();
    const models = await new Promise<ModelInfo[]>((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      const child = this.spawnFn(binary, ['models'], {
        cwd: this.sandboxDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      const timer = setTimeout(() => killProcessTree(child.pid), 20000);
      child.stdout.on('data', (c: Buffer) => {
        stdout += c.toString('utf8');
      });
      child.stderr.on('data', (c: Buffer) => {
        stderr += c.toString('utf8');
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(new ProviderError('PROVIDER_CLI_NOT_FOUND', { cause: err }));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0) {
          reject(
            new ProviderError('PROVIDER_SERVER_ERROR', {
              message: `Không lấy được danh sách model từ agy.exe: ${stderr.trim().slice(0, 200)}`,
            }),
          );
          return;
        }
        const parsed: ModelInfo[] = [];
        for (const rawLine of stdout.split(/\r?\n/)) {
          const line = rawLine.trim();
          const tabIdx = line.indexOf('\t');
          if (tabIdx <= 0) continue;
          const id = line.slice(0, tabIdx).trim();
          const displayName = line.slice(tabIdx + 1).trim();
          if (id) parsed.push({ id, displayName: displayName || id });
        }
        resolve(parsed);
      });
    });

    this.modelsCache = { fetchedAt: Date.now(), models };
    return models;
  }
}
