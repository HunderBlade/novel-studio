import type { ErrorEnvelope } from '@novel-studio/shared';

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryable: boolean;

  constructor(status: number, envelope: ErrorEnvelope) {
    super(envelope.error.message);
    this.status = status;
    this.code = envelope.error.code;
    this.retryable = envelope.error.retryable;
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let envelope: ErrorEnvelope = {
      error: {
        code: 'INTERNAL_ERROR',
        message: `Yêu cầu thất bại (HTTP ${res.status}).`,
        retryable: false,
      },
    };
    try {
      const json = (await res.json()) as ErrorEnvelope;
      if (json?.error?.message) envelope = json;
    } catch {
    }
    throw new ApiError(res.status, envelope);
  }
  return (await res.json()) as T;
}
