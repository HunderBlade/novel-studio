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

interface OpenAIChatResponse {
  choices?: Array<{
    message?: { content?: string };
    delta?: { content?: string };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

const DEFAULT_OPENAI_BASE = 'https://api.openai.com/v1';

function toUsage(usage?: OpenAIChatResponse['usage']): TokenUsage {
  const inputTokens = usage?.prompt_tokens ?? 0;
  const outputTokens = usage?.completion_tokens ?? 0;
  return {
    inputTokens,
    outputTokens,
    totalTokens: usage?.total_tokens ?? inputTokens + outputTokens,
  };
}

function isLocalEndpoint(baseUrl: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(baseUrl);
}

export class OpenAICompatibleProvider implements AIProvider {
  readonly kind = 'openai_compat' as const;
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
    this.baseUrl = (options.baseUrl?.trim() || DEFAULT_OPENAI_BASE).replace(/\/+$/, '');
    this.getApiKey = options.getApiKey;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private buildHeaders(): Record<string, string> {
    const key = this.getApiKey();
    if (!key && !isLocalEndpoint(this.baseUrl)) {
      throw new ProviderError('PROVIDER_AUTH_FAILED');
    }
    return {
      'content-type': 'application/json',
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    };
  }

  private buildMessages(req: GenerateRequest) {
    const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
    if (req.systemPrompt) messages.push({ role: 'system', content: req.systemPrompt });
    messages.push({ role: 'user', content: req.userPrompt });
    return messages;
  }

  private async callChat(
    req: GenerateRequest,
    responseFormat?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<GenerateResult> {
    const headers = this.buildHeaders();
    const start = Date.now();
    const timeout = createTimeoutSignal(req.timeoutMs ?? 120000, signal);
    try {
      const res = await this.fetchFn(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: req.model,
          messages: this.buildMessages(req),
          ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
          ...(req.maxOutputTokens !== undefined ? { max_tokens: req.maxOutputTokens } : {}),
          ...(responseFormat ? { response_format: responseFormat } : {}),
        }),
        signal: timeout.signal,
      });
      if (!res.ok) {
        throw mapHttpStatusToProviderError(res.status, await res.text(), res.headers.get('retry-after'));
      }
      const data = (await res.json()) as OpenAIChatResponse;
      const choice = data.choices?.[0];
      return {
        text: choice?.message?.content ?? '',
        usage: toUsage(data.usage),
        durationMs: Date.now() - start,
        model: req.model,
        rawFinishReason: choice?.finish_reason ?? undefined,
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
    return withProviderRetry(() => this.callChat(req, undefined, signal), { signal });
  }

  async streamText(
    req: GenerateRequest,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal,
  ): Promise<GenerateResult> {
    return withProviderRetry(
      async () => {
        const headers = this.buildHeaders();
        const start = Date.now();
        const timeout = createTimeoutSignal(req.timeoutMs ?? 180000, signal);
        try {
          const res = await this.fetchFn(`${this.baseUrl}/chat/completions`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model: req.model,
              messages: this.buildMessages(req),
              stream: true,
              ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
              ...(req.maxOutputTokens !== undefined ? { max_tokens: req.maxOutputTokens } : {}),
            }),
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
              const chunk = JSON.parse(msg.data) as OpenAIChatResponse;
              const choice = chunk.choices?.[0];
              const delta = choice?.delta?.content;
              if (delta) {
                fullText += delta;
                onDelta(delta);
              }
              if (choice?.finish_reason) finishReason = choice.finish_reason;
              if (chunk.usage) usage = toUsage(chunk.usage);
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
        const format = {
          type: 'json_schema',
          json_schema: {
            name: attemptReq.schemaName,
            schema: attemptReq.jsonSchema,
            strict: false,
          },
        };
        let res: GenerateResult;
        try {
          res = await withProviderRetry(() => this.callChat(attemptReq, format, signal), { signal });
        } catch (err) {
          if (err instanceof ProviderError && err.code === 'PROVIDER_NETWORK_ERROR') {
            const fallbackReq = {
              ...attemptReq,
              userPrompt: `${attemptReq.userPrompt}\n\nChỉ trả về JSON hợp lệ theo schema:\n${JSON.stringify(attemptReq.jsonSchema)}`,
            };
            res = await withProviderRetry(
              () => this.callChat(fallbackReq, { type: 'json_object' }, signal),
              { signal },
            );
          } else {
            throw err;
          }
        }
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
    const local = isLocalEndpoint(this.baseUrl);
    if (!this.getApiKey() && !local) {
      return {
        status: 'error',
        latencyMs: 0,
        message: 'Chưa cấu hình API key.',
        secretStatus: 'missing',
      };
    }
    try {
      const models = await this.listModels();
      return {
        status: 'ok',
        latencyMs: Date.now() - start,
        message: `Kết nối OK (${models.length} model).`,
        secretStatus: this.getApiKey() ? 'configured' : 'not_required',
      };
    } catch (err) {
      return {
        status: 'error',
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'Lỗi kết nối endpoint.',
        secretStatus: this.getApiKey() ? 'configured' : 'not_required',
      };
    }
  }

  async listModels(): Promise<ModelInfo[]> {
    const headers = this.buildHeaders();
    const res = await this.fetchFn(`${this.baseUrl}/models`, { headers });
    if (!res.ok) {
      if (res.status === 404 || res.status === 405) return [];
      throw mapHttpStatusToProviderError(res.status, await res.text(), res.headers.get('retry-after'));
    }
    const data = (await res.json()) as { data?: Array<{ id: string }> };
    return (data.data ?? []).map((m) => ({ id: m.id, displayName: m.id }));
  }
}
