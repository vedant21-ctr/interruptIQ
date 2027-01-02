import {
  EMBEDDING_DIMENSIONS,
  EmbeddingModelStatus,
  EmbeddingProvider,
  EmbeddingUnavailableError,
  PINNED_EMBEDDING_MODEL_ID,
  PINNED_EMBEDDING_MODEL_REVISION,
  PINNED_EMBEDDING_MODEL_VERSION,
  preprocessEmbeddingText,
} from './interfaces';

export interface EmbeddingGeneratorOptions {
  modelId?: string;
  revision?: string;
  version?: string;
  inferenceTimeoutMs?: number;
  maxConcurrent?: number;
  maxQueueSize?: number;
  cacheDir?: string;
  localFilesOnly?: boolean;
}

export class EmbeddingGenerator implements EmbeddingProvider {
  private readonly modelId: string;
  private readonly revision: string;
  private readonly version: string;
  private readonly inferenceTimeoutMs: number;
  private readonly maxConcurrent: number;
  private readonly maxQueueSize: number;
  private readonly cacheDir?: string;
  private readonly localFilesOnly: boolean;

  private extractorPromise: Promise<any> | null = null;
  private initialized = false;
  private coldStartMs: number | null = null;
  private lastError: string | null = null;
  private activeCount = 0;
  private waitQueue: Array<() => void> = [];

  constructor(options: EmbeddingGeneratorOptions = {}) {
    this.modelId = options.modelId ?? PINNED_EMBEDDING_MODEL_ID;
    this.revision = options.revision ?? PINNED_EMBEDDING_MODEL_REVISION;
    this.version = options.version ?? PINNED_EMBEDDING_MODEL_VERSION;
    this.inferenceTimeoutMs = options.inferenceTimeoutMs ?? 15_000;
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? 2);
    this.maxQueueSize = Math.max(1, options.maxQueueSize ?? 32);
    this.cacheDir = options.cacheDir ?? process.env.HF_HOME ?? undefined;
    this.localFilesOnly = options.localFilesOnly ?? process.env.AI_LOCAL_FILES_ONLY === 'true';
  }

  getVersion(): string {
    return this.version;
  }

  getStatus(): EmbeddingModelStatus {
    const disabled = process.env.AI_MODEL_DISABLED === 'true';
    return {
      available: !disabled && this.initialized && this.lastError === null,
      initialized: this.initialized,
      modelId: this.modelId,
      revision: this.revision,
      version: this.version,
      dimensions: EMBEDDING_DIMENSIONS,
      coldStartMs: this.coldStartMs,
      queueDepth: this.waitQueue.length,
      lastError: disabled ? 'Disabled via AI_MODEL_DISABLED' : this.lastError,
    };
  }

  private async getExtractor(): Promise<any> {
    if (process.env.AI_MODEL_DISABLED === 'true') {
      throw new EmbeddingUnavailableError('AI embedding model is disabled via AI_MODEL_DISABLED.');
    }

    if (!this.extractorPromise) {
      this.extractorPromise = (async () => {
        const start = performance.now();
        try {
          const transformers = await import('@huggingface/transformers');
          if (this.cacheDir) {
            transformers.env.cacheDir = this.cacheDir;
          }
          if (this.localFilesOnly) {
            transformers.env.allowRemoteModels = false;
          }
          const extractor = await transformers.pipeline('feature-extraction', this.modelId, {
            dtype: 'q8',
            revision: this.revision,
          });
          this.coldStartMs = Math.round(performance.now() - start);
          this.initialized = true;
          this.lastError = null;
          return extractor;
        } catch (err: any) {
          this.initialized = false;
          this.lastError = err?.message || 'Failed to load ONNX embedding model';
          this.extractorPromise = null;
          throw new EmbeddingUnavailableError(this.lastError!);
        }
      })();
    }

    return this.extractorPromise;
  }

  private async acquireSlot(): Promise<void> {
    if (this.activeCount < this.maxConcurrent) {
      this.activeCount += 1;
      return;
    }
    if (this.waitQueue.length >= this.maxQueueSize) {
      throw new EmbeddingUnavailableError(
        `Embedding inference queue full (${this.maxQueueSize} waiting).`
      );
    }
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const waiter = () => {
        if (settled) return;
        settled = true;
        clearTimeout(waitTimer);
        resolve();
      };
      const waitTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        const idx = this.waitQueue.indexOf(waiter);
        if (idx >= 0) this.waitQueue.splice(idx, 1);
        reject(
          new EmbeddingUnavailableError(
            `Embedding queue wait timed out after ${this.inferenceTimeoutMs}ms`
          )
        );
      }, this.inferenceTimeoutMs);
      this.waitQueue.push(waiter);
    });
  }

  private releaseSlot(): void {
    const next = this.waitQueue.shift();
    if (next) {
      // Hand the active slot directly to the next waiter without a microtask gap
      next();
      return;
    }
    this.activeCount = Math.max(0, this.activeCount - 1);
  }

  async generateEmbedding(text: string): Promise<number[]> {
    const cleaned = preprocessEmbeddingText(text);
    if (!cleaned) {
      throw new EmbeddingUnavailableError('Cannot generate embedding for empty text.');
    }

    await this.acquireSlot();
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Track actual inference completion so the concurrency slot is only freed after work finishes
    const workPromise = (async () => {
      const extractor = await this.getExtractor();
      const output = await extractor(cleaned, { pooling: 'mean', normalize: true });
      const vector = Array.from(output.data as Float32Array | number[]);
      if (vector.length !== EMBEDDING_DIMENSIONS) {
        throw new EmbeddingUnavailableError(
          `Unexpected embedding dimensions: expected ${EMBEDDING_DIMENSIONS}, got ${vector.length}`
        );
      }
      return vector;
    })();

    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          new EmbeddingUnavailableError(
            `Embedding inference timed out after ${this.inferenceTimeoutMs}ms`
          )
        );
      }, this.inferenceTimeoutMs);
    });

    try {
      return await Promise.race([workPromise, timeoutPromise]);
    } catch (err: any) {
      if (err instanceof EmbeddingUnavailableError) {
        throw err;
      }
      this.lastError = err?.message || 'Embedding inference failed';
      throw new EmbeddingUnavailableError(this.lastError!);
    } finally {
      if (timer) clearTimeout(timer);
      workPromise.finally(() => this.releaseSlot()).catch(() => {});
    }
  }
}
