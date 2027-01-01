import {
  EMBEDDING_DIMENSIONS,
  EmbeddingModelStatus,
  EmbeddingProvider,
  EmbeddingUnavailableError,
  PINNED_EMBEDDING_MODEL_ID,
  PINNED_EMBEDDING_MODEL_VERSION,
  preprocessEmbeddingText,
} from './interfaces';

export interface EmbeddingGeneratorOptions {
  modelId?: string;
  version?: string;
  inferenceTimeoutMs?: number;
  maxConcurrent?: number;
  cacheDir?: string;
  localFilesOnly?: boolean;
}

export class EmbeddingGenerator implements EmbeddingProvider {
  private readonly modelId: string;
  private readonly version: string;
  private readonly inferenceTimeoutMs: number;
  private readonly maxConcurrent: number;
  private readonly cacheDir?: string;
  private readonly localFilesOnly: boolean;

  private extractorPromise: Promise<any> | null = null;
  private coldStartMs: number | null = null;
  private lastError: string | null = null;
  private activeCount = 0;
  private waitQueue: Array<() => void> = [];

  constructor(options: EmbeddingGeneratorOptions = {}) {
    this.modelId = options.modelId ?? PINNED_EMBEDDING_MODEL_ID;
    this.version = options.version ?? PINNED_EMBEDDING_MODEL_VERSION;
    this.inferenceTimeoutMs = options.inferenceTimeoutMs ?? 15_000;
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? 2);
    this.cacheDir = options.cacheDir ?? process.env.HF_HOME ?? undefined;
    this.localFilesOnly = options.localFilesOnly ?? process.env.AI_LOCAL_FILES_ONLY === 'true';
  }

  getVersion(): string {
    return this.version;
  }

  getStatus(): EmbeddingModelStatus {
    return {
      available: process.env.AI_MODEL_DISABLED !== 'true' && this.lastError === null,
      modelId: this.modelId,
      version: this.version,
      dimensions: EMBEDDING_DIMENSIONS,
      coldStartMs: this.coldStartMs,
      lastError:
        process.env.AI_MODEL_DISABLED === 'true'
          ? 'Disabled via AI_MODEL_DISABLED'
          : this.lastError,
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
          });
          this.coldStartMs = Math.round(performance.now() - start);
          this.lastError = null;
          return extractor;
        } catch (err: any) {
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
    await new Promise<void>((resolve) => {
      this.waitQueue.push(resolve);
    });
    this.activeCount += 1;
  }

  private releaseSlot(): void {
    this.activeCount = Math.max(0, this.activeCount - 1);
    const next = this.waitQueue.shift();
    if (next) next();
  }

  async generateEmbedding(text: string): Promise<number[]> {
    const cleaned = preprocessEmbeddingText(text);
    if (!cleaned) {
      throw new EmbeddingUnavailableError('Cannot generate embedding for empty text.');
    }

    await this.acquireSlot();
    try {
      const extractor = await this.getExtractor();
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => {
          reject(
            new EmbeddingUnavailableError(
              `Embedding inference timed out after ${this.inferenceTimeoutMs}ms`
            )
          );
        }, this.inferenceTimeoutMs);
      });

      const output = await Promise.race([
        extractor(cleaned, { pooling: 'mean', normalize: true }),
        timeoutPromise,
      ]);

      const vector = Array.from(output.data as Float32Array | number[]);
      if (vector.length !== EMBEDDING_DIMENSIONS) {
        throw new EmbeddingUnavailableError(
          `Unexpected embedding dimensions: expected ${EMBEDDING_DIMENSIONS}, got ${vector.length}`
        );
      }
      return vector;
    } catch (err: any) {
      if (err instanceof EmbeddingUnavailableError) {
        throw err;
      }
      this.lastError = err?.message || 'Embedding inference failed';
      throw new EmbeddingUnavailableError(this.lastError!);
    } finally {
      this.releaseSlot();
    }
  }
}
