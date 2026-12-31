# 03 — AI Provider Layer, Per-Step Routing, Error Taxonomy & Bảo mật BYOK

> **Trạng thái:** Đã triển khai & kiểm chứng.  
> **Liên quan:** [01-architecture.md](./01-architecture.md), [02-data-model.md](./02-data-model.md), [ADR-0002](../adr/0002-byok-secrets-aes-gcm-dpapi.md), [Research 01](../research/01-agy-cli-protocol-windows.md), [Research 02](../research/02-sqlite-and-io-libraries-windows.md).

---

## 1. Unified `AIProvider` Interface (`apps/server/src/providers/types.ts`)

```ts
export type ProviderKind = 'agy_cli' | 'gemini' | 'openai_compat' | 'anthropic';
export type SecretStatus = 'configured' | 'missing' | 'needs_reentry' | 'not_required';

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens?: number;
  cacheReadTokens?: number;
  totalTokens: number;
}

export interface GenerateRequest {
  systemPrompt: string;
  userPrompt: string;
  model: string;
  effort?: 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface StructuredRequest extends GenerateRequest {
  schemaName: string;
  jsonSchema: Record<string, unknown>;
}

export interface GenerateResult {
  text: string;
  usage: TokenUsage;
  durationMs: number;
  model: string;
  rawFinishReason?: string;
}

export interface StructuredResult<T> {
  data: T;
  rawText: string;
  usage: TokenUsage;
  durationMs: number;
  model: string;
}

export interface HealthStatus {
  status: 'ok' | 'degraded' | 'error';
  latencyMs: number;
  message: string;
  secretStatus?: SecretStatus;
  version?: string;
}

export interface ModelInfo {
  id: string;
  displayName: string;
  contextWindow?: number;
}

export interface AIProvider {
  readonly kind: ProviderKind;
  readonly configId: string;
  generateText(req: GenerateRequest, signal?: AbortSignal): Promise<GenerateResult>;
  generateStructured<T>(
    req: StructuredRequest,
    schema: ZodType<T>,
    signal?: AbortSignal
  ): Promise<StructuredResult<T>>;
  streamText(
    req: GenerateRequest,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal
  ): Promise<GenerateResult>;
  healthCheck(): Promise<HealthStatus>;
  listModels(options?: { refresh?: boolean }): Promise<ModelInfo[]>;
}
```

---

## 2. Chi tiết 4 Adapters

Tất cả 3 HTTP adapters dùng **Node.js built-in `fetch`** cùng **1 bộ SSE line parser dùng chung** (`providers/sseParser.ts`), không cài 3 SDK bên thứ ba (`@google/genai`, `openai`, `@anthropic-ai/sdk`).

### 2.1. `AntigravityCliProvider` (`agy_cli`)

Theo kết quả kiểm chứng thực tế trên `agy.exe 1.6.4` tại [Research 01](../research/01-agy-cli-protocol-windows.md):

- **Đính chính quan trọng:** **Bỏ hẳn `-p`** khi gửi prompt qua `stdin` (`-p` / `--print` là string flag, không phải boolean; đặt `-p` trước cờ khác gây `EXIT=2`).
- **Binary auto-detect:** Tìm `agy` / `agy.exe` trong `PATH` (hoặc dùng `provider_configs.binary_path` nếu người dùng cấu hình tay).
- **Lệnh `spawn` chuẩn (không `shell: true`):**
  ```ts
  const args = [
    '--output-format', 'stream-json',
    '--disable-slash-commands',
    ...(req.model ? ['--model', req.model] : []),
    ...(req.effort ? ['--effort', req.effort] : []),
    ...(timeoutSec ? ['--print-timeout', `${timeoutSec}s`] : []),
    ...(schemaFilePath ? ['--json-schema', schemaFilePath] : []),
  ];
  const child = spawn(binaryPath, args, {
    cwd: agySandboxDir, // data/tmp/agy-sandbox/ (thư mục rỗng cô lập)
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdin.end(combinedPrompt, 'utf8'); // Node.js không chèn UTF-8 BOM
  ```
- **Gói prompt:** Vì `agy.exe` không có cờ `--system-prompt`, kết hợp rõ ràng `<system_instructions>...</system_instructions>\n\n<user_input>...</user_input>` rồi ghi vào `stdin`.
- **Stream decoding:** Dùng `StringDecoder('utf8')` cho cả `stdout` và `stderr` (tránh cắt vỡ ký tự đa byte tiếng Việt/CJK). Buffer NDJSON theo dòng `\n`, parse từng event:
  - `init`: ghi nhận `conversation_id`, `json_schema`.
  - `step_update`: đẩy `text_delta` qua `onDelta` (lưu ý `state === "DONE"` ở `agent_response` vẫn có thể mang `text_delta`).
  - `result`: kiểm tra `status === "SUCCESS"`, trích `response`, `structured_output`, `usage`.
- **Hai luồng lỗi:** Kiểm tra cả NDJSON `event === "result"` với `status === "ERROR"` lẫn trường hợp `stdout` rỗng chỉ có `stderr` (`EXIT=2` flag error, `EXIT=1` schema error).
- **Abort / Timeout:** Gọi `spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true })` (bỏ qua lỗi nếu PID đã thoát). Chỉ xóa file `--json-schema` tạm trong `data/tmp/` ở khối `finally` **sau khi** sự kiện `close` của tiến trình đã bắn.
- **`healthCheck()`:** Kiểm tra file binary tồn tại + chạy `agy.exe --version` (~300ms, 0 token).
- **`listModels()`:** Chạy `agy.exe models`, bỏ dòng đầu `Fetching available models...`, tách mỗi dòng theo `\t` (`id\tdisplayName`), cache RAM 10 phút (có nút Refresh).

### 2.2. `GeminiProvider` (`gemini`)

- Endpoint mặc định: `https://generativelanguage.googleapis.com/v1beta`.
- Xác thực qua header **`x-goog-api-key`** (tuyệt đối không gắn API key vào URL query string `?key=...` để tránh rò rỉ trong log URL).
- Endpoints:
  - `generateText`: `POST /models/{model}:generateContent`
  - `streamText`: `POST /models/{model}:streamGenerateContent?alt=sse` (shared SSE parser)
  - `generateStructured`: đặt `generationConfig.responseMimeType = 'application/json'` và `generationConfig.responseJsonSchema`.
  - `listModels`: `GET /models` (lọc các model hỗ trợ `generateContent`).

### 2.3. `OpenAICompatibleProvider` (`openai_compat`)

- Hỗ trợ OpenAI, OpenRouter, DeepSeek, Groq, Ollama, LM Studio qua `provider_configs.base_url`.
- Xác thực qua header `Authorization: Bearer <key>` (nếu là local server Ollama/LM Studio và `secret_ref` rỗng thì bỏ qua header).
- Endpoints:
  - `generateText` / `streamText`: `POST ${baseUrl}/chat/completions` (shared SSE parser, kết thúc ở `data: [DONE]`).
  - `generateStructured`: ưu tiên `response_format: { type: 'json_schema', json_schema: ... }`; với endpoint local không hỗ trợ `json_schema`, fallback `response_format: { type: 'json_object' }` kèm chỉ dẫn schema trong prompt và hàm strip markdown code fence ```` ```json ... ``` ````.
  - `listModels`: `GET ${baseUrl}/models`; nếu endpoint không hỗ trợ trả danh sách rỗng + thông báo cho phép nhập model ID tay.

### 2.4. `AnthropicProvider` (`anthropic`)

- Endpoint mặc định: `https://api.anthropic.com/v1`.
- Headers: `x-api-key`, `anthropic-version: 2023-06-01`, `content-type: application/json`.
- Endpoints:
  - `generateText` / `streamText`: `POST /messages` (shared SSE parser đọc `content_block_delta`).
  - `generateStructured`: dùng Tool Use (`tools: [{ name, input_schema }]` + `tool_choice: { type: 'tool', name }`) để ép cấu trúc JSON sạch.
  - `listModels`: `GET /models` (fallback sang danh sách chuẩn nếu endpoint bị giới hạn quyền).

---

## 3. `generateStructured<T>` & Repair Retry

1. Gọi adapter với schema JSON tương ứng (`extract` / `qa`).
2. Trích payload thô (`result.structured_output` ở `agy_cli`, parsed JSON ở các HTTP adapters; strip code fence nếu cần).
3. Validate bằng `schema.safeParse(raw)`.
4. Nếu parse JSON hoặc Zod fail: **retry nội bộ tối đa 1 lần**, nối thêm tóm tắt ngắn các lỗi Zod (`path` + `message`) vào `userPrompt` (giữ nguyên `AbortSignal`).
5. Nếu vẫn fail ở lần 2 → ném `ProviderError` với mã `PROVIDER_SCHEMA_INVALID`.

---

## 4. Error Taxonomy chuẩn (AX / UX) & Chính sách Retry

| Mã lỗi (`error_code`) | Nguồn ánh xạ | `retryable` | Backoff Policy | Mẫu thông báo tiếng Việt (UX) |
|---|---|---:|---|---|
| `PROVIDER_RATE_LIMITED` | HTTP `429`, CLI quota/rate-limit | Có | Tối đa 2 lần; ưu tiên `Retry-After`, fallback `2s -> 6s` (+jitter) | "Nguồn AI đang giới hạn tần suất. Vui lòng chờ giây lát hoặc giảm số luồng." |
| `PROVIDER_TIMEOUT` | `AbortSignal` timeout, CLI `--print-timeout` | Có | Tối đa 2 lần; `1s -> 3s` (+jitter) | "Yêu cầu tới nguồn AI quá thời gian chờ." |
| `PROVIDER_NETWORK_ERROR` | `ECONNRESET`, `ENOTFOUND`, fetch socket fail | Có | Tối đa 2 lần; `1s -> 3s` (+jitter) | "Không kết nối được tới máy chủ AI. Kiểm tra mạng hoặc Base URL." |
| `PROVIDER_SERVER_ERROR` | HTTP `5xx` (500/502/503/504) | Có | Tối đa 2 lần; `2s -> 6s` (+jitter) | "Máy chủ AI đang gặp sự cố tạm thời." |
| `PROVIDER_AUTH_FAILED` | HTTP `401`/`403`, key `needs_reentry`/thiếu | Không | — | "Xác thực thất bại. Kiểm tra lại API key trong Cài đặt AI." |
| `PROVIDER_MODEL_NOT_FOUND` | HTTP `404` model, CLI `is not recognized` | Không | — | "Model không tồn tại hoặc không được hỗ trợ bởi nguồn AI này." |
| `PROVIDER_CONTEXT_TOO_LONG` | HTTP `400` token/context limit | Không | — | "Nội dung vượt giới hạn context của model. Thử rút gọn Book Bible hoặc chia đoạn." |
| `PROVIDER_SCHEMA_INVALID` | JSON hỏng / Zod fail sau 1 repair retry | Không | — | "AI trả dữ liệu không đúng cấu trúc yêu cầu sau khi thử lại." |
| `PROVIDER_CLI_NOT_FOUND` | `ENOENT` khi spawn `agy.exe` | Không | — | "Không tìm thấy `agy.exe`. Kiểm tra đường dẫn trong Cài đặt AI." |
| `PROVIDER_ABORTED` | User cancel `PipelineRun` / `ChapterJob` | Không | — | "Tác vụ đã được hủy theo yêu cầu." |

**Nguyên tắc cứng — Không Silent Cross-Provider Fallback:**  
Khi provider của một bước lỗi (ví dụ `agy_cli` hết quota), hệ thống **tuyệt đối không** tự động chuyển sang Gemini/OpenAI/Anthropic khác (tránh tự ý đốt tiền BYOK hoặc đổi văn phong giữa chừng). Chương lỗi được đánh dấu `failed` để người dùng chủ động chạy lại hoặc đổi cấu hình bước.

---

## 5. Per-Step Routing & Semaphore theo `ProviderConfig`

- **Thứ tự ưu tiên routing cho từng bước (`extract`, `translate`, `qa`):**
  ```text
  PipelineRun.options.stepOverrides[step]
    > Project.step_routing_override_json[step]
      > app_settings['global_step_routing'][step]
  ```
- Mỗi bước cấu hình độc lập: `{ providerConfigId, model, effort?, temperature?, maxOutputTokens?, timeoutMs? }`.
- **`ProviderConcurrencyManager`:**
  - Duy trì 1 semaphore độc lập cho mỗi `providerConfigId`, giới hạn bằng `provider_configs.concurrency_limit`.
  - Hoạt động đồng thời với `pipeline_runs.concurrency`: ví dụ `PipelineRun` chạy `6` luồng song song khi `extract`/`qa` dùng Gemini API (`limit = 6`) còn `translate` dùng `agy_cli` (`limit = 2`) — tại một thời điểm tối đa chỉ có `2` tiến trình `agy.exe` chạy song song.
  - Khuyến nghị mặc định: `agy_cli` → `1–3`, BYOK API → `5–10`.

---

## 6. Secret Store & Bảo mật BYOK trên Windows

Chi tiết quyết định kiến trúc xem [ADR-0002](../adr/0002-byok-secrets-aes-gcm-dpapi.md).

### 6.1. Hai lớp tách rời khỏi SQLite

| Thành phần | Vị trí lưu | Nội dung |
|---|---|---|
| Master Key (32 bytes) | `%LOCALAPPDATA%\novel-studio\master.key` | Được bọc bằng Windows DPAPI (`CurrentUser` scope + optional entropy). Giải mã **1 lần** khi server khởi động và giữ trong RAM (không bao giờ ghi log). |
| Encrypted Secrets | `data/secrets.enc.json` | Map `secret_ref -> { v: 1, alg: 'aes-256-gcm', iv, tag, ciphertext }` (IV 12-byte ngẫu nhiên mỗi lần ghi; ghi atomic `.tmp` → flush → close → rename). |
| Metadata hiển thị | SQLite `provider_configs` | Chỉ lưu `secret_ref` (ULID) và `api_key_masked` (ví dụ `sk-...a1b2`). **Không** lưu raw key hay ciphertext trong `.db`. |

- **Triển khai DPAPI:** Ưu tiên `@primno/dpapi@2.0.1` (in-process N-API, nhanh). Nếu native addon lỗi load trên môi trường đích, tự fallback sang helper PowerShell `ProtectedData::Protect/Unprotect` truyền dữ liệu qua `stdin` (tuyệt đối không truyền secret qua `argv`).
- **Tạo backup `.db`:** Người dùng copy/chia sẻ `data/novel-studio.db` hoặc các bản trong `data/backups/` hoàn toàn không chứa API key.

### 6.2. Masking, Update & Graceful Degradation

- **API trả về UI:** Chỉ trả `api_key_masked` (hàm `maskApiKey(raw)` ở `@novel-studio/shared`) và `secret_status`:
  - `configured`: có secret và giải mã được bình thường.
  - `missing`: provider cần key nhưng chưa nhập.
  - `needs_reentry`: có `secret_ref` nhưng không giải mã được `master.key` hoặc `secrets.enc.json` (ví dụ copy sang máy khác / cài lại Windows) — **server không crash**, UI hiện banner yêu cầu nhập lại key.
  - `not_required`: `agy_cli` hoặc `openai_compat` local (Ollama/LM Studio) không đặt key.
- **Quy tắc `PUT /api/providers/:id`:** Nếu `apiKey` gửi lên là `undefined`, chuỗi rỗng `""`, hoặc trùng khớp `api_key_masked` hiện tại → **giữ nguyên** secret cũ (tránh ghi đè mất key khi người dùng chỉ đổi `default_model`). Hỗ trợ cờ tường minh `clearApiKey: true` nếu muốn xóa key.

### 6.3. Chính sách Log & SSE Redaction

- Cấu hình Fastify Pino `redact` cho các path: `*.apiKey`, `*.api_key`, `*.secret`, `req.headers.authorization`, `req.headers['x-api-key']`, `req.headers['x-goog-api-key']`.
- Wrapper `ProviderError` chỉ giữ `error_code`, HTTP status và message đã sanitize (không bao giờ đính kèm headers, request body chứa prompt hoặc raw key).
- SSE stream tuyệt đối không mang thông tin xác thực hay cấu hình secret.
