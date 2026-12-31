import type { ZodType, ZodTypeDef } from 'zod';
import { stripCodeFence, type TokenUsage } from '@novel-studio/shared';
import { ProviderError } from './errors.js';
import type { StructuredRequest, StructuredResult } from './types.js';

export interface RawStructuredAttempt {
  rawText: string;
  parsedCandidate?: unknown;
  usage: TokenUsage;
  durationMs: number;
  model: string;
}

function mergeUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    thinkingTokens: (a.thinkingTokens ?? 0) + (b.thinkingTokens ?? 0),
    cacheReadTokens: (a.cacheReadTokens ?? 0) + (b.cacheReadTokens ?? 0),
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

export async function runStructuredWithRepair<T>(
  req: StructuredRequest,
  schema: ZodType<T, ZodTypeDef, unknown>,
  executeAttempt: (attemptReq: StructuredRequest) => Promise<RawStructuredAttempt>,
  signal?: AbortSignal,
): Promise<StructuredResult<T>> {
  let totalUsage: TokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  let totalDuration = 0;
  let lastErrorSummary = '';

  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) throw new ProviderError('PROVIDER_ABORTED');
    const attemptReq: StructuredRequest =
      attempt === 0
        ? req
        : {
            ...req,
            userPrompt: `${req.userPrompt}\n\n[LƯU Ý SỬA LỖI SCHEMA]: Kết quả trước không hợp lệ (${lastErrorSummary}). Hãy trả về JSON thuần đúng schema yêu cầu.`,
          };

    const res = await executeAttempt(attemptReq);
    totalUsage = mergeUsage(totalUsage, res.usage);
    totalDuration += res.durationMs;

    let candidate: unknown = res.parsedCandidate;
    if (candidate === undefined) {
      const cleaned = stripCodeFence(res.rawText);
      try {
        candidate = JSON.parse(cleaned) as unknown;
      } catch (err) {
        lastErrorSummary = `JSON parse error: ${(err as Error).message}`;
        continue;
      }
    }

    const parsed = schema.safeParse(candidate);
    if (parsed.success) {
      return {
        data: parsed.data,
        rawText: res.rawText,
        usage: totalUsage,
        durationMs: totalDuration,
        model: res.model,
      };
    }

    lastErrorSummary = parsed.error.issues
      .slice(0, 5)
      .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
      .join('; ');
  }

  throw new ProviderError('PROVIDER_SCHEMA_INVALID', {
    details: { reason: lastErrorSummary },
  });
}
