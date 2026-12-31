export const PROVIDER_ERROR_CODES = [
  'PROVIDER_RATE_LIMITED',
  'PROVIDER_TIMEOUT',
  'PROVIDER_NETWORK_ERROR',
  'PROVIDER_SERVER_ERROR',
  'PROVIDER_AUTH_FAILED',
  'PROVIDER_MODEL_NOT_FOUND',
  'PROVIDER_CONTEXT_TOO_LONG',
  'PROVIDER_SCHEMA_INVALID',
  'PROVIDER_CLI_NOT_FOUND',
  'PROVIDER_ABORTED',
] as const;
export type ProviderErrorCode = (typeof PROVIDER_ERROR_CODES)[number];

export const APP_ERROR_CODES = [
  ...PROVIDER_ERROR_CODES,
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'CONFLICT',
  'CHAPTER_LOCKED_FOR_REBUILD',
  'IMPORT_PDF_NO_TEXT_LAYER',
  'IMPORT_UNSUPPORTED_FORMAT',
  'IMPORT_FILE_TOO_LARGE',
  'IMPORT_PREVIEW_EXPIRED',
  'BACKUP_RESTORE_BUSY',
  'BACKUP_INVALID_SQLITE',
  'SERVER_INTERRUPTED',
  'INTERNAL_ERROR',
] as const;
export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export const RETRYABLE_PROVIDER_ERRORS: ReadonlySet<ProviderErrorCode> = new Set([
  'PROVIDER_RATE_LIMITED',
  'PROVIDER_TIMEOUT',
  'PROVIDER_NETWORK_ERROR',
  'PROVIDER_SERVER_ERROR',
]);

export const ERROR_MESSAGES_VI: Record<AppErrorCode, string> = {
  PROVIDER_RATE_LIMITED: 'Nguồn AI đang giới hạn tần suất. Vui lòng chờ giây lát hoặc giảm số luồng.',
  PROVIDER_TIMEOUT: 'Yêu cầu tới nguồn AI quá thời gian chờ.',
  PROVIDER_NETWORK_ERROR: 'Không kết nối được tới máy chủ AI. Kiểm tra mạng hoặc Base URL.',
  PROVIDER_SERVER_ERROR: 'Máy chủ AI đang gặp sự cố tạm thời.',
  PROVIDER_AUTH_FAILED: 'Xác thực thất bại. Kiểm tra lại API key trong Cài đặt AI.',
  PROVIDER_MODEL_NOT_FOUND: 'Model không tồn tại hoặc không được hỗ trợ bởi nguồn AI này.',
  PROVIDER_CONTEXT_TOO_LONG: 'Nội dung vượt giới hạn context của model. Thử rút gọn Book Bible hoặc chia đoạn.',
  PROVIDER_SCHEMA_INVALID: 'AI trả dữ liệu không đúng cấu trúc yêu cầu sau khi thử lại.',
  PROVIDER_CLI_NOT_FOUND: 'Không tìm thấy agy.exe. Kiểm tra đường dẫn trong Cài đặt AI.',
  PROVIDER_ABORTED: 'Tác vụ đã được hủy theo yêu cầu.',
  VALIDATION_ERROR: 'Dữ liệu đầu vào không hợp lệ.',
  NOT_FOUND: 'Không tìm thấy dữ liệu yêu cầu.',
  CONFLICT: 'Dữ liệu bị trùng lặp hoặc xung đột.',
  CHAPTER_LOCKED_FOR_REBUILD: 'Chương đã có bản dịch nên không thể tách/gộp đoạn tự do. Hãy dùng "Thay thế nguyên tác chương".',
  IMPORT_PDF_NO_TEXT_LAYER: 'File PDF không có lớp văn bản (có thể là ảnh scan). Vui lòng OCR trước hoặc dùng bản TXT/EPUB/DOCX.',
  IMPORT_UNSUPPORTED_FORMAT: 'Định dạng tệp không được hỗ trợ.',
  IMPORT_FILE_TOO_LARGE: 'Kích thước tệp vượt quá giới hạn 50 MB.',
  IMPORT_PREVIEW_EXPIRED: 'Phiên xem trước import đã hết hạn. Vui lòng tải lại tệp.',
  BACKUP_RESTORE_BUSY: 'Không thể khôi phục khi đang có phiên dịch chạy. Hãy dừng mọi phiên trước.',
  BACKUP_INVALID_SQLITE: 'Tệp sao lưu SQLite không hợp lệ hoặc bị hỏng.',
  SERVER_INTERRUPTED: 'Tiến trình bị gián đoạn do server khởi động lại.',
  INTERNAL_ERROR: 'Đã xảy ra lỗi hệ thống nội bộ.',
};

export interface ErrorEnvelope {
  error: {
    code: AppErrorCode;
    message: string;
    retryable: boolean;
    details?: unknown;
  };
}
