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

interface AnthropicResponse {
  content?: Array<{ type: string; text?: string; input?: unknown }>;
  stop_reason?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

const DEFAULT_ANTHROPIC_BASE = 'https://api.anthropic.com/v1';
const FALLBACK_MODELS: ModelInfo[] = [
  { id: 'claude-sonnet-4-20250514', displayName: 'Claude Sonnet 4' },
  { id: 'claude-3-7-sonnet-20250219', displayName: 'Claude 3.7 Sonnet' },
  { id: 'claude-3-5-haiku-20241022', displayName: 'Claude 3.5 Haiku' },
];

function toUsage(usage?: AnthropicResponse['usage']): TokenUsage {
  const inputTokens = usage?.input_tokens ?? 0;
  const outputTokens = usage?.output_tokens ?? 0;
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens: usage?.cache_read_input_tokens,
    totalTokens: inputTokens + outputTokens,
  };
}

export class AnthropicProvider implements AIProvider {
  readonly kind = 'anthropic' as const;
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
    this.baseUrl = (options.baseUrl?.trim() || DEFAULT_ANTHROPIC_BASE).replace(/\/+$/, '');
    this.getApiKey = options.getApiKey;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private buildHeaders(): Record<string, string> {
    const key = this.getApiKey();
    if (!key) throw new ProviderError('PROVIDER_AUTH_FAILED');
    return {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    };
  }

  private async callMessages(
    req: GenerateRequest,
    tool?: { name: string; schema: Record<string, unknown> },
    signal?: AbortSignal,
  ): Promise<{ result: GenerateResult; toolInput?: unknown }> {
    const headers = this.buildHeaders();
    const start = Date.now();
    const timeout = createTimeoutSignal(req.timeoutMs ?? 120000, signal);
    try {
      const res = await this.fetchFn(`${this.baseUrl}/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: req.model,
          max_tokens: req.maxOutputTokens ?? 4096,
          ...(req.systemPrompt ? { system: req.systemPrompt } : {}),
          ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
          messages: [{ role: 'user', content: req.userPrompt }],
          ...(tool
            ? {
                tools: [
                  {
                    name: tool.name,
                    description: 'Trả kết quả đúng cấu trúc schema.',
                    input_schema: tool.schema,
                  },
                ],
                tool_choice: { type: 'tool', name: tool.name },
              }
            : {}),
        }),
        signal: timeout.signal,
      });
      if (!res.ok) {
        throw mapHttpStatusToProviderError(res.status, await res.text(), res.headers.get('retry-after'));
      }
      const data = (await res.json()) as AnthropicResponse;
      const blocks = data.content ?? [];
      const text = blocks
        .filter((b) => b.type === 'text')
        .map((b) => b.text ?? '')
        .join('');
      const toolBlock = blocks.find((b) => b.type === 'tool_use');
      return {
        result: {
          text,
          usage: toUsage(data.usage),
          durationMs: Date.now() - start,
          model: req.model,
          rawFinishReason: data.stop_reason,
        },
        toolInput: toolBlock?.input,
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

  async generateText(req: GenerateRequest, signal?: AbortSignal): Promise<GenerateResult> {
    const out = await withProviderRetry(() => this.callMessages(req, undefined, signal), { signal });
    return out.result;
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
          const res = await this.fetchFn(`${this.baseUrl}/messages`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model: req.model,
              max_tokens: req.maxOutputTokens ?? 4096,
              stream: true,
              ...(req.systemPrompt ? { system: req.systemPrompt } : {}),
              ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
              messages: [{ role: 'user', content: req.userPrompt }],
            }),
            signal: timeout.signal,
          });
          if (!res.ok) {
            throw mapHttpStatusToProviderError(res.status, await res.text(), res.headers.get('retry-after'));
          }
          if (!res.body) throw new ProviderError('PROVIDER_SERVER_ERROR');

          let fullText = '';
          let inputTokens = 0;
          let outputTokens = 0;
          let finishReason: string | undefined;

          await consumeSseStream(res.body, (msg) => {
            if (!msg.data) return;
            try {
              const payload = JSON.parse(msg.data) as {
                type?: string;
                delta?: { type?: string; text?: string; stop_reason?: string };
                message?: { usage?: { input_tokens?: number; output_tokens?: number } };
                usage?: { output_tokens?: number };
              };
              if (payload.type === 'message_start' && payload.message?.usage) {
                inputTokens = payload.message.usage.input_tokens ?? inputTokens;
                outputTokens = payload.message.usage.output_tokens ?? outputTokens;
              } else if (payload.type === 'content_block_delta' && payload.delta?.type === 'text_delta') {
                const delta = payload.delta.text ?? '';
                if (delta) {
                  fullText += delta;
                  onDelta(delta);
                }
              } else if (payload.type === 'message_delta') {
                if (payload.delta?.stop_reason) finishReason = payload.delta.stop_reason;
                if (payload.usage?.output_tokens !== undefined) outputTokens = payload.usage.output_tokens;
              }
            } catch {
            }
          });

          return {
            text: fullText,
            usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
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
        const out = await withProviderRetry(
          () =>
            this.callMessages(
              attemptReq,
              { name: attemptReq.schemaName, schema: attemptReq.jsonSchema },
              signal,
            ),
          { signal },
        );
        return {
          rawText: out.toolInput ? JSON.stringify(out.toolInput) : out.result.text,
          parsedCandidate: out.toolInput,
          usage: out.result.usage,
          durationMs: out.result.durationMs,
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
        message: 'Chưa cấu hình Anthropic API key.',
        secretStatus: 'missing',
      };
    }
    try {
      const models = await this.listModels();
      return {
        status: 'ok',
        latencyMs: Date.now() - start,
        message: `Kết nối Anthropic OK (${models.length} model).`,
        secretStatus: 'configured',
      };
    } catch (err) {
      return {
        status: 'error',
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'Lỗi kết nối Anthropic.',
        secretStatus: 'configured',
      };
    }
  }

  async listModels(): Promise<ModelInfo[]> {
    const headers = this.buildHeaders();
    const res = await this.fetchFn(`${this.baseUrl}/models`, { headers });
    if (!res.ok) {
      if (res.status === 404 || res.status === 403) return FALLBACK_MODELS;
      throw mapHttpStatusToProviderError(res.status, await res.text(), res.headers.get('retry-after'));
    }
    const data = (await res.json()) as { data?: Array<{ id: string; display_name?: string }> };
    const list = (data.data ?? []).map((m) => ({
      id: m.id,
      displayName: m.display_name ?? m.id,
    }));
    return list.length > 0 ? list : FALLBACK_MODELS;
  }
}
