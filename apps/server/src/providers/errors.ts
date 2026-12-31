import { RETRYABLE_PROVIDER_ERRORS, type ProviderErrorCode } from '@novel-studio/shared';
import { AppError } from '../utils/errors.js';

export class ProviderError extends AppError {
  readonly retryAfterMs?: number;

  constructor(
    code: ProviderErrorCode,
    options?: {
      message?: string;
      retryAfterMs?: number;
      details?: unknown;
      cause?: unknown;
    },
  ) {
    super(code, {
      message: options?.message,
      retryable: RETRYABLE_PROVIDER_ERRORS.has(code),
      details: options?.details,
      cause: options?.cause,
    });
    this.name = 'ProviderError';
    this.retryAfterMs = options?.retryAfterMs;
  }
}

export function mapHttpStatusToProviderError(
  status: number,
  bodyText: string,
  retryAfterHeader?: string | null,
): ProviderError {
  const safeDetail = bodyText.slice(0, 300);
  if (status === 401 || status === 403) {
    return new ProviderError('PROVIDER_AUTH_FAILED', { details: { status } });
  }
  if (status === 404) {
    return new ProviderError('PROVIDER_MODEL_NOT_FOUND', { details: { status, safeDetail } });
  }
  if (status === 429) {
    const parsedSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    const retryAfterMs = Number.isFinite(parsedSec) && parsedSec > 0 ? parsedSec * 1000 : undefined;
    return new ProviderError('PROVIDER_RATE_LIMITED', { retryAfterMs, details: { status } });
  }
  if (status === 400 && /context|token|too long|maximum/i.test(safeDetail)) {
    return new ProviderError('PROVIDER_CONTEXT_TOO_LONG', { details: { status } });
  }
  if (status >= 500) {
    return new ProviderError('PROVIDER_SERVER_ERROR', { details: { status } });
  }
  return new ProviderError('PROVIDER_NETWORK_ERROR', {
    message: `Lỗi từ máy chủ AI (HTTP ${status}).`,
    details: { status },
  });
}

export async function withProviderRetry<T>(
  fn: () => Promise<T>,
  options?: { maxRetries?: number; signal?: AbortSignal },
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 2;
  let attempt = 0;

  while (true) {
    if (options?.signal?.aborted) {
      throw new ProviderError('PROVIDER_ABORTED');
    }
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof ProviderError) || !err.retryable || attempt >= maxRetries) {
        throw err;
      }
      const baseDelay =
        err.code === 'PROVIDER_RATE_LIMITED' || err.code === 'PROVIDER_SERVER_ERROR'
          ? attempt === 0
            ? 2000
            : 6000
          : attempt === 0
            ? 1000
            : 3000;
      const jitter = Math.floor(Math.random() * 400);
      const waitMs = Math.min(err.retryAfterMs ?? baseDelay + jitter, 30000);
      attempt++;
      await sleepAbortable(waitMs, options?.signal);
    }
  }
}

export function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ProviderError('PROVIDER_ABORTED'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ProviderError('PROVIDER_ABORTED'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createTimeoutSignal(
  timeoutMs: number | undefined,
  outerSignal?: AbortSignal,
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onOuterAbort = () => controller.abort();
  if (outerSignal) {
    if (outerSignal.aborted) {
      controller.abort();
    } else {
      outerSignal.addEventListener('abort', onOuterAbort, { once: true });
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  if (timeoutMs && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer) clearTimeout(timer);
      outerSignal?.removeEventListener('abort', onOuterAbort);
    },
  };
}
