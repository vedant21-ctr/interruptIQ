import { createHash } from 'node:crypto';
import { PINNED_EMBEDDING_MODEL_VERSION, preprocessEmbeddingText } from './interfaces';

export interface EmbeddingCacheDelegate {
  get(key: string): Promise<number[] | null> | number[] | null;
  set(key: string, val: number[], ttlSeconds?: number): Promise<void> | void;
}

export interface EmbeddingCacheKeyOptions {
  scope?: string;
  modelVersion?: string;
}

function buildScopedCacheKey(text: string, options: EmbeddingCacheKeyOptions = {}): string {
  const normalized = preprocessEmbeddingText(text);
  const digest = createHash('sha256').update(normalized).digest('hex');
  const scope = (options.scope || 'public:prototype').replace(/[^a-zA-Z0-9:_-]/g, '_');
  const modelVersion = (options.modelVersion || PINNED_EMBEDDING_MODEL_VERSION).replace(
    /[^a-zA-Z0-9._@-]/g,
    '_'
  );
  return `embedding:v3:${modelVersion}:${scope}:${digest}`;
}

export class EmbeddingCache {
  private cache: Map<string, { value: number[]; expiresAt: number }>;
  private maxKeys: number;
  private ttlMs: number;
  private delegate?: EmbeddingCacheDelegate;

  constructor(
    maxKeys: number = 1000,
    delegate?: EmbeddingCacheDelegate,
    ttlSeconds: number = 3600
  ) {
    this.cache = new Map();
    this.maxKeys = maxKeys;
    this.ttlMs = Math.max(1, ttlSeconds) * 1000;
    this.delegate = delegate;
  }

  async get(text: string, options?: EmbeddingCacheKeyOptions): Promise<number[] | undefined> {
    const key = buildScopedCacheKey(text, options);
    if (this.delegate) {
      const val = await this.delegate.get(key);
      return val || undefined;
    }
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return undefined;
    }
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.value;
  }

  async set(text: string, embedding: number[], options?: EmbeddingCacheKeyOptions): Promise<void> {
    const key = buildScopedCacheKey(text, options);
    if (this.delegate) {
      await this.delegate.set(key, embedding, Math.ceil(this.ttlMs / 1000));
      return;
    }
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxKeys) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, { value: embedding, expiresAt: Date.now() + this.ttlMs });
  }

  clear(): void {
    this.cache.clear();
  }

  size(): number {
    return this.cache.size;
  }
}
