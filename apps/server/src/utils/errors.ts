import { ERROR_MESSAGES_VI, RETRYABLE_PROVIDER_ERRORS, type AppErrorCode, type ErrorEnvelope, type ProviderErrorCode } from '@novel-studio/shared';

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly statusCode: number;
  readonly retryable: boolean;
  readonly details?: unknown;

  constructor(
    code: AppErrorCode,
    options?: {
      message?: string;
      statusCode?: number;
      retryable?: boolean;
      details?: unknown;
      cause?: unknown;
    },
  ) {
    super(options?.message ?? ERROR_MESSAGES_VI[code], { cause: options?.cause });
    this.name = 'AppError';
    this.code = code;
    this.retryable =
      options?.retryable ?? RETRYABLE_PROVIDER_ERRORS.has(code as ProviderErrorCode);
    this.statusCode = options?.statusCode ?? defaultStatusForCode(code);
    this.details = options?.details;
  }

  toEnvelope(): ErrorEnvelope {
    return {
      error: {
        code: this.code,
        message: this.message,
        retryable: this.retryable,
        ...(this.details !== undefined ? { details: this.details } : {}),
      },
    };
  }
}

function defaultStatusForCode(code: AppErrorCode): number {
  switch (code) {
    case 'VALIDATION_ERROR':
      return 400;
    case 'NOT_FOUND':
      return 404;
    case 'CONFLICT':
    case 'CHAPTER_LOCKED_FOR_REBUILD':
    case 'BACKUP_RESTORE_BUSY':
      return 409;
    case 'IMPORT_PDF_NO_TEXT_LAYER':
    case 'IMPORT_UNSUPPORTED_FORMAT':
    case 'IMPORT_PREVIEW_EXPIRED':
    case 'BACKUP_INVALID_SQLITE':
      return 422;
    case 'IMPORT_FILE_TOO_LARGE':
      return 413;
    case 'PROVIDER_RATE_LIMITED':
      return 429;
    case 'PROVIDER_AUTH_FAILED':
      return 401;
    default:
      return 500;
  }
}
