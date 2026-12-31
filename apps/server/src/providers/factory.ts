import type { SecretStore } from '../security/secretStore.js';
import type { ProviderInternalRecord } from '../db/repositories/providerRepo.js';
import { AntigravityCliProvider } from './antigravityCli.js';
import { AnthropicProvider } from './anthropic.js';
import { GeminiProvider } from './gemini.js';
import { OpenAICompatibleProvider } from './openaiCompat.js';
import type { AIProvider } from './types.js';

export class ProviderFactory {
  private readonly cache = new Map<string, { updatedAt: string; provider: AIProvider }>();

  constructor(
    private readonly secretStore: SecretStore,
    private readonly tmpDir: string,
  ) {}

  create(record: ProviderInternalRecord): AIProvider {
    const cached = this.cache.get(record.id);
    if (cached && cached.updatedAt === record.updatedAt) {
      return cached.provider;
    }

    const getApiKey = () =>
      record.secretRef ? this.secretStore.getSecret(record.secretRef) : null;

    let provider: AIProvider;
    switch (record.kind) {
      case 'agy_cli':
        provider = new AntigravityCliProvider({
          configId: record.id,
          binaryPath: record.binaryPath,
          tmpDir: this.tmpDir,
        });
        break;
      case 'gemini':
        provider = new GeminiProvider({
          configId: record.id,
          baseUrl: record.baseUrl,
          getApiKey,
        });
        break;
      case 'openai_compat':
        provider = new OpenAICompatibleProvider({
          configId: record.id,
          baseUrl: record.baseUrl,
          getApiKey,
        });
        break;
      case 'anthropic':
        provider = new AnthropicProvider({
          configId: record.id,
          baseUrl: record.baseUrl,
          getApiKey,
        });
        break;
    }

    this.cache.set(record.id, { updatedAt: record.updatedAt, provider });
    return provider;
  }

  invalidate(id: string): void {
    this.cache.delete(id);
  }
}
