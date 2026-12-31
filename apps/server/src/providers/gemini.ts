import type { ZodType, ZodTypeDef } from 'zod';
import type { TokenUsage } from '@novel-studio/shared';
import {
  createTimeoutSignal,
  mapHttpStatusToProviderError,
  ProviderError,
  withProviderRetry,
} from './errors.js';
import { consumeSseStream } from './sseParser.js';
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

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    cachedContentTokenCount?: number;
    totalTokenCount?: number;
  };
}

const DEFAULT_GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

function toUsage(meta?: GeminiResponse['usageMetadata']): TokenUsage {
  const inputTokens = meta?.promptTokenCount ?? 0;
  const outputTokens = meta?.candidatesTokenCount ?? 0;
  return {
    inputTokens,
    outputTokens,
    thinkingTokens: meta?.thoughtsTokenCount,
    cacheReadTokens: meta?.cachedContentTokenCount,
    totalTokens: meta?.totalTokenCount ?? inputTokens + outputTokens,
  };
}

export class GeminiProvider implements AIProvider {
  readonly kind = 'gemini' as const;
  readonly configId: string;
  private readonly baseUrl: string;
  private readonly getApiKey: () => string | null;
  private readonly fetchFn: typeof fetch;

  constructor(options: {
    configId: string;
    baseUrl?: string;
    getApiKey: () => string | null;
    fetchFn?: typeof fetch;
  }) {
    this.configId = options.configId;
    this.baseUrl = (options.baseUrl?.trim() || DEFAULT_GEMINI_BASE).replace(/\/+$/, '');
    this.getApiKey = options.getApiKey;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private requireKey(): string {
    const key = this.getApiKey();
    if (!key) throw new ProviderError('PROVIDER_AUTH_FAILED');
    return key;
  }

  private buildBody(req: GenerateRequest, jsonSchema?: Record<string, unknown>) {
    return {
      ...(req.systemPrompt
        ? { systemInstruction: { parts: [{ text: req.systemPrompt }] } }
        : {}),
      contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
      generationConfig: {
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        ...(req.maxOutputTokens !== undefined ? { maxOutputTokens: req.maxOutputTokens } : {}),
        ...(jsonSchema
          ? {
              responseMimeType: 'application/json',
              responseJsonSchema: jsonSchema,
            }
          : {}),
      },
    };
  }

  private async callGenerate(
    req: GenerateRequest,
    jsonSchema?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<GenerateResult> {
    const key = this.requireKey();
    const start = Date.now();
    const timeout = createTimeoutSignal(req.timeoutMs ?? 120000, signal);
    try {
      const url = `${this.baseUrl}/models/${encodeURIComponent(req.model)}:generateContent`;
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify(this.buildBody(req, jsonSchema)),
        signal: timeout.signal,
      });
      if (!res.ok) {
        throw mapHttpStatusToProviderError(res.status, await res.text(), res.headers.get('retry-after'));
      }
      const data = (await res.json()) as GeminiResponse;
      const candidate = data.candidates?.[0];
      const text = (candidate?.content?.parts ?? []).map((p) => p.text ?? '').join('');
      return {
        text,
        usage: toUsage(data.usageMetadata),
        durationMs: Date.now() - start,
        model: req.model,
        rawFinishReason: candidate?.finishReason,
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (signal?.aborted) throw new ProviderError('PROVIDER_ABORTED', { cause: err });
      if (timeout.didTimeout()) throw new ProviderError('PROVIDER_TIMEOUT', { cause: err });
      throw new ProviderError('PROVIDER_NETWORK_ERROR', { cause: err });
    } finally {
      timeout.cleanup();
    }
  }

  generateText(req: GenerateRequest, signal?: AbortSignal): Promise<GenerateResult> {
    return withProviderRetry(() => this.callGenerate(req, undefined, signal), { signal });
  }

  async streamText(
    req: GenerateRequest,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal,
  ): Promise<GenerateResult> {
    return withProviderRetry(
      async () => {
        const key = this.requireKey();
        const start = Date.now();
        const timeout = createTimeoutSignal(req.timeoutMs ?? 180000, signal);
        try {
          const url = `${this.baseUrl}/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse`;
          const res = await this.fetchFn(url, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-goog-api-key': key,
            },
            body: JSON.stringify(this.buildBody(req)),
            signal: timeout.signal,
          });
          if (!res.ok) {
            throw mapHttpStatusToProviderError(res.status, await res.text(), res.headers.get('retry-after'));
          }
          if (!res.body) throw new ProviderError('PROVIDER_SERVER_ERROR');

          let fullText = '';
          let usage: TokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
          let finishReason: string | undefined;

          await consumeSseStream(res.body, (msg) => {
            if (!msg.data || msg.data === '[DONE]') return;
            try {
              const chunk = JSON.parse(msg.data) as GeminiResponse;
              const cand = chunk.candidates?.[0];
              const delta = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('');
              if (delta) {
                fullText += delta;
                onDelta(delta);
              }
              if (cand?.finishReason) finishReason = cand.finishReason;
              if (chunk.usageMetadata) usage = toUsage(chunk.usageMetadata);
            } catch {
            }
          });

          return {
            text: fullText,
            usage,
            durationMs: Date.now() - start,
            model: req.model,
            rawFinishReason: finishReason,
          };
        } catch (err) {
          if (err instanceof ProviderError) throw err;
          if (signal?.aborted) throw new ProviderError('PROVIDER_ABORTED', { cause: err });
          if (timeout.didTimeout()) throw new ProviderError('PROVIDER_TIMEOUT', { cause: err });
          throw new ProviderError('PROVIDER_NETWORK_ERROR', { cause: err });
        } finally {
          timeout.cleanup();
        }
      },
      { signal },
    );
  }

  generateStructured<T>(
    req: StructuredRequest,
    schema: ZodType<T, ZodTypeDef, unknown>,
    signal?: AbortSignal,
  ): Promise<StructuredResult<T>> {
    return runStructuredWithRepair(
      req,
      schema,
      async (attemptReq) => {
        const res = await withProviderRetry(
          () => this.callGenerate(attemptReq, attemptReq.jsonSchema, signal),
          { signal },
        );
        return {
          rawText: res.text,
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
    if (!this.getApiKey()) {
      return {
        status: 'error',
        latencyMs: 0,
        message: 'Chưa cấu hình Gemini API key.',
        secretStatus: 'missing',
      };
    }
    try {
      const models = await this.listModels();
      return {
        status: 'ok',
        latencyMs: Date.now() - start,
        message: `Kết nối Gemini OK (${models.length} model khả dụng).`,
        secretStatus: 'configured',
      };
    } catch (err) {
      return {
        status: 'error',
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'Lỗi kết nối Gemini.',
        secretStatus: 'configured',
      };
    }
  }

  async listModels(): Promise<ModelInfo[]> {
    const key = this.requireKey();
    const res = await this.fetchFn(`${this.baseUrl}/models`, {
      headers: { 'x-goog-api-key': key },
    });
    if (!res.ok) {
      throw mapHttpStatusToProviderError(res.status, await res.text(), res.headers.get('retry-after'));
    }
    const data = (await res.json()) as {
      models?: Array<{
        name: string;
        displayName?: string;
        supportedGenerationMethods?: string[];
        inputTokenLimit?: number;
      }>;
    };
    return (data.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => {
        const id = m.name.replace(/^models\//, '');
        return {
          id,
          displayName: m.displayName ?? id,
          contextWindow: m.inputTokenLimit,
        };
      });
  }
}
