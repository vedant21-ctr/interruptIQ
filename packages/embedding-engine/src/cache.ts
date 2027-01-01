import { createHash } from 'node:crypto';
import { preprocessEmbeddingText } from './interfaces';

export interface EmbeddingCacheDelegate {
  get(key: string): Promise<number[] | null> | number[] | null;
  set(key: string, val: number[]): Promise<void> | void;
}

function hashTextKey(text: string): string {
  const normalized = preprocessEmbeddingText(text);
  const digest = createHash('sha256').update(normalized).digest('hex');
  return `embedding:v2:${digest}`;
}

export class EmbeddingCache {
  private cache: Map<string, number[]>;
  private maxKeys: number;
  private delegate?: EmbeddingCacheDelegate;

  constructor(maxKeys: number = 1000, delegate?: EmbeddingCacheDelegate) {
    this.cache = new Map();
    this.maxKeys = maxKeys;
    this.delegate = delegate;
  }

  async get(text: string): Promise<number[] | undefined> {
    const key = hashTextKey(text);
    if (this.delegate) {
      const val = await this.delegate.get(key);
      return val || undefined;
    }
    if (!this.cache.has(key)) return undefined;
    const val = this.cache.get(key)!;
    this.cache.delete(key);
    this.cache.set(key, val);
    return val;
  }

  async set(text: string, embedding: number[]): Promise<void> {
    const key = hashTextKey(text);
    if (this.delegate) {
      await this.delegate.set(key, embedding);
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
    this.cache.set(key, embedding);
  }

  clear(): void {
    this.cache.clear();
  }

  size(): number {
    return this.cache.size;
  }
}
