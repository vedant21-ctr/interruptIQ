import { describe, expect, it } from 'vitest';
import {
  cosineSimilarity,
  EMBEDDING_DIMENSIONS,
  EmbeddingCache,
  EmbeddingGenerator,
  EmbeddingService,
  EmbeddingUnavailableError,
  MultilingualNotificationClassifier,
  PINNED_EMBEDDING_MODEL_VERSION,
} from '../src';

describe('Real ONNX Multilingual Embedding & Classification Engine', () => {
  const generator = new EmbeddingGenerator({ inferenceTimeoutMs: 30_000 });
  const cache = new EmbeddingCache(128);
  const service = new EmbeddingService(generator, cache);
  const classifier = new MultilingualNotificationClassifier(service);

  it('generates real 384-dim unit vectors and caches by SHA-256 hash', async () => {
    const vec1 = await service.getEmbedding('Please review this pull request before 5 PM');
    const vec2 = await service.getEmbedding('Please review this pull request before 5 PM');
    const vecHindi = await service.getEmbedding(
      'कृपया शाम 5 बजे से पहले इस पुल रिक्वेस्ट की समीक्षा करें'
    );

    expect(vec1.length).toBe(EMBEDDING_DIMENSIONS);
    expect(vecHindi.length).toBe(EMBEDDING_DIMENSIONS);
    expect(vec1).toEqual(vec2);
    expect(service.getVersion()).toBe(PINNED_EMBEDDING_MODEL_VERSION);

    const norm = Math.sqrt(vec1.reduce((acc, x) => acc + x * x, 0));
    expect(norm).toBeCloseTo(1.0, 3);

    const sim = cosineSimilarity(vec1, vecHindi);
    expect(sim).toBeGreaterThan(0.25);
  }, 60_000);

  it('classifies English, Hindi, Hinglish, negation, deferral, and ambiguous inputs accurately', async () => {
    const urgentHinglish = await classifier.classify('Aaj deploy karna hai, please review ASAP');
    expect(urgentHinglish.source).toBe('onnx_multilingual_prototype');
    expect(['URGENT_TIME_SENSITIVE', 'REVIEW_REQUEST', 'DIRECT_REQUEST']).toContain(
      urgentHinglish.category
    );
    expect(['high', 'critical']).toContain(urgentHinglish.urgency);

    const negated = await classifier.classify('No urgent action is required, weekly summary FYI');
    expect(negated.negationDetected).toBe(true);
    expect(negated.category).toBe('INFORMATIONAL');
    expect(negated.urgency).toBe('low');

    const deferred = await classifier.classify('Can you check this tomorrow when free?');
    expect(deferred.deferredTimeDetected).toBe(true);
    expect(deferred.urgency).not.toBe('critical');

    const security = await classifier.classify(
      'Critical Dependabot CVE security alert detected in repository'
    );
    expect(security.category).toBe('SECURITY_ALERT');
    expect(security.urgency).toBe('critical');

    const shortAmbiguous = await classifier.classify('ok');
    expect(shortAmbiguous.category).toBe('UNKNOWN');
    expect(shortAmbiguous.urgency).toBe('unknown');
  }, 60_000);

  it('fails honestly without fabricating predictions when model is disabled', async () => {
    const prev = process.env.AI_MODEL_DISABLED;
    process.env.AI_MODEL_DISABLED = 'true';
    try {
      const disabledGen = new EmbeddingGenerator();
      await expect(disabledGen.generateEmbedding('Urgent deploy')).rejects.toBeInstanceOf(
        EmbeddingUnavailableError
      );
      const disabledClassifier = new MultilingualNotificationClassifier(
        new EmbeddingService(disabledGen, new EmbeddingCache())
      );
      const res = await disabledClassifier.classify('Please review this ASAP');
      expect(res.source).toBe('model_unavailable');
      expect(res.category).toBe('UNKNOWN');
      expect(res.urgency).toBe('unknown');
    } finally {
      if (prev === undefined) delete process.env.AI_MODEL_DISABLED;
      else process.env.AI_MODEL_DISABLED = prev;
    }
  });
});
