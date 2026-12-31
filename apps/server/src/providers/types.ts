import type { ZodType, ZodTypeDef } from 'zod';
import type { EffortLevel, ProviderKind, SecretStatus, TokenUsage } from '@novel-studio/shared';

export interface GenerateRequest {
  systemPrompt: string;
  userPrompt: string;
  model: string;
  effort?: EffortLevel;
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
    schema: ZodType<T, ZodTypeDef, unknown>,
    signal?: AbortSignal,
  ): Promise<StructuredResult<T>>;
  streamText(
    req: GenerateRequest,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal,
  ): Promise<GenerateResult>;
  healthCheck(): Promise<HealthStatus>;
  listModels(options?: { refresh?: boolean }): Promise<ModelInfo[]>;
}
