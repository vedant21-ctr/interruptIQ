import {
  EmbeddingModelStatus,
  EmbeddingProvider,
  EmbeddingUnavailableError,
  preprocessEmbeddingText,
} from './interfaces';
import { EmbeddingCache } from './cache';

export class EmbeddingService {
  private provider: EmbeddingProvider;
  private cache: EmbeddingCache;

  constructor(provider: EmbeddingProvider, cache: EmbeddingCache) {
    this.provider = provider;
    this.cache = cache;
  }

  async getEmbedding(text: string): Promise<number[]> {
    const cleaned = preprocessEmbeddingText(text);
    if (!cleaned) {
      throw new EmbeddingUnavailableError('Cannot generate embedding for empty text.');
    }

    const cached = await this.cache.get(cleaned);
    if (cached) {
      return cached;
    }

    const generated = await this.provider.generateEmbedding(cleaned);
    await this.cache.set(cleaned, generated);
    return generated;
  }

  getVersion(): string {
    return this.provider.getVersion();
  }

  getStatus(): EmbeddingModelStatus | null {
    return this.provider.getStatus ? this.provider.getStatus() : null;
  }
}
