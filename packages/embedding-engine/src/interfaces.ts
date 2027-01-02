export const EMBEDDING_DIMENSIONS = 384;
export const PINNED_EMBEDDING_MODEL_ID = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
export const PINNED_EMBEDDING_MODEL_REVISION = '2c4055b12046f11709e9df2c122e59ffbdc2f900';
export const PINNED_EMBEDDING_MODEL_VERSION = 'paraphrase-multilingual-MiniLM-L12-v2@2c4055b1-q8';

export class EmbeddingUnavailableError extends Error {
  readonly code = 'EMBEDDING_MODEL_UNAVAILABLE';
  constructor(message: string) {
    super(message);
    this.name = 'EmbeddingUnavailableError';
  }
}

export interface EmbeddingModelStatus {
  available: boolean;
  initialized: boolean;
  modelId: string;
  revision: string;
  version: string;
  dimensions: number;
  coldStartMs: number | null;
  queueDepth: number;
  lastError: string | null;
}

export interface EmbeddingProvider {
  generateEmbedding(text: string): Promise<number[]>;
  getVersion(): string;
  getStatus?(): EmbeddingModelStatus;
}

/**
 * Deterministic multilingual text preprocessing.
 * Preserves Unicode letters (English, Hindi/Devanagari, etc.), numbers, and basic punctuation,
 * collapses whitespace, and bounds input length.
 */
export function preprocessEmbeddingText(text: string, maxChars = 512): string {
  const withoutControls = Array.from(text.normalize('NFC'))
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 32 || code === 127 ? ' ' : ch;
    })
    .join('');
  return withoutControls.replace(/\s+/g, ' ').trim().slice(0, maxChars);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Vectors must have identical dimensions: ${a.length} vs ${b.length}`);
  }
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}
