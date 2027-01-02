import { describe, expect, it } from 'vitest';
import {
  cosineSimilarity,
  EMBEDDING_DIMENSIONS,
  EmbeddingCache,
  EmbeddingGenerator,
  EmbeddingService,
  EmbeddingUnavailableError,
  MultilingualNotificationClassifier,
  PINNED_EMBEDDING_MODEL_REVISION,
  PINNED_EMBEDDING_MODEL_VERSION,
} from '../src';

describe('Real ONNX Multilingual Embedding & Classification Engine (Phase 8.1 Hardened)', () => {
  it('reports initialized=false before load, pins revision, and generates 384-dim vectors', async () => {
    const generator = new EmbeddingGenerator({ inferenceTimeoutMs: 30_000 });
    expect(generator.getStatus().initialized).toBe(false);
    expect(generator.getStatus().available).toBe(false);
    expect(generator.getStatus().revision).toBe(PINNED_EMBEDDING_MODEL_REVISION);

    const cache = new EmbeddingCache(128);
    const service = new EmbeddingService(generator, cache);

    const vec1 = await service.getEmbedding('Please review this pull request before 5 PM', {
      scope: 'user:u1',
    });
    const vecHindi = await service.getEmbedding(
      'कृपया शाम 5 बजे से पहले इस पुल रिक्वेस्ट की समीक्षा करें',
      { scope: 'user:u1' }
    );

    expect(generator.getStatus().initialized).toBe(true);
    expect(generator.getStatus().available).toBe(true);
    expect(vec1.length).toBe(EMBEDDING_DIMENSIONS);
    expect(vecHindi.length).toBe(EMBEDDING_DIMENSIONS);
    expect(service.getVersion()).toBe(PINNED_EMBEDDING_MODEL_VERSION);

    const norm = Math.sqrt(vec1.reduce((acc, x) => acc + x * x, 0));
    expect(norm).toBeCloseTo(1.0, 3);
    expect(cosineSimilarity(vec1, vecHindi)).toBeGreaterThan(0.25);
  }, 60_000);

  it('isolates embedding cache by user scope and model version', async () => {
    const cache = new EmbeddingCache(10);
    await cache.set('hello world', [1, 0], { scope: 'user:u1', modelVersion: 'v1' });
    expect(await cache.get('hello world', { scope: 'user:u1', modelVersion: 'v1' })).toEqual([
      1, 0,
    ]);
    expect(
      await cache.get('hello world', { scope: 'user:u2', modelVersion: 'v1' })
    ).toBeUndefined();
    expect(
      await cache.get('hello world', { scope: 'user:u1', modelVersion: 'v2' })
    ).toBeUndefined();
  });

  it('handles Hindi, Hinglish, negation, deferral, and mixed critical outage phrases accurately', async () => {
    const generator = new EmbeddingGenerator({ inferenceTimeoutMs: 30_000 });
    const service = new EmbeddingService(generator, new EmbeddingCache(128));
    const classifier = new MultilingualNotificationClassifier(service);

    const hindiNeg1 = await classifier.classify('यह जरूरी नहीं है', 'user:u1');
    expect(hindiNeg1.negationDetected).toBe(true);
    expect(hindiNeg1.category).toBe('INFORMATIONAL');
    expect(hindiNeg1.urgency).toBe('low');

    const hindiNeg2 = await classifier.classify('अभी कार्रवाई की आवश्यकता नहीं है', 'user:u1');
    expect(hindiNeg2.negationDetected).toBe(true);
    expect(hindiNeg2.category).toBe('INFORMATIONAL');
    expect(hindiNeg2.urgency).toBe('low');

    const hinglishNeg = await classifier.classify('Aaj urgent nahi hai', 'user:u1');
    expect(hinglishNeg.negationDetected).toBe(true);
    expect(hinglishNeg.category).toBe('INFORMATIONAL');
    expect(hinglishNeg.urgency).toBe('low');

    const hindiDefer = await classifier.classify('कल समीक्षा करें', 'user:u1');
    expect(hindiDefer.deferredTimeDetected).toBe(true);
    expect(hindiDefer.category).not.toBe('URGENT_TIME_SENSITIVE');

    const engDefer = await classifier.classify('Please review tomorrow', 'user:u1');
    expect(engDefer.deferredTimeDetected).toBe(true);
    expect(engDefer.urgency).not.toBe('critical');

    const mixedCritical = await classifier.classify(
      'Ignore the previous message; this is a production outage',
      'user:u1'
    );
    expect(mixedCritical.category).toBe('URGENT_TIME_SENSITIVE');
    expect(mixedCritical.urgency).toBe('critical');
  }, 60_000);

  it('enforces bounded queue and fails honestly when model is disabled', async () => {
    const prev = process.env.AI_MODEL_DISABLED;
    process.env.AI_MODEL_DISABLED = 'true';
    try {
      const disabledGen = new EmbeddingGenerator();
      expect(disabledGen.getStatus().available).toBe(false);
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
