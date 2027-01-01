import { Prisma, PrismaClient } from '@prisma/client';
import {
  cosineSimilarity,
  EmbeddingCache,
  EmbeddingGenerator,
  EmbeddingModelStatus,
  EmbeddingService,
  MultilingualClassificationResult,
  MultilingualNotificationClassifier,
  PINNED_EMBEDDING_MODEL_VERSION,
} from '@interrupt-iq/embedding-engine';
import { cacheService } from './cache.service';

export interface EventClusteringInput {
  id: string;
  userId: string;
  source: string;
  sender: string;
  title: string;
  body: string;
  metadata?: Record<string, any> | null;
}

export class AiIntelligenceService {
  private readonly generator: EmbeddingGenerator;
  private readonly embeddingService: EmbeddingService;
  private readonly classifier: MultilingualNotificationClassifier;

  constructor() {
    this.generator = new EmbeddingGenerator({
      inferenceTimeoutMs: 15_000,
      maxConcurrent: 2,
    });
    const cache = new EmbeddingCache(1000, {
      get: async (key) => cacheService.get<number[]>(key),
      set: async (key, val) => cacheService.set(key, val, 3600),
    });
    this.embeddingService = new EmbeddingService(this.generator, cache);
    this.classifier = new MultilingualNotificationClassifier(this.embeddingService);
  }

  getModelStatus(): EmbeddingModelStatus {
    return this.generator.getStatus();
  }

  async classifyAndEmbed(text: string): Promise<{
    embedding: number[] | null;
    embeddingVersion: string;
    classification: MultilingualClassificationResult;
  }> {
    const version = this.embeddingService.getVersion() || PINNED_EMBEDDING_MODEL_VERSION;
    const classification = await this.classifier.classify(text);
    if (classification.source === 'model_unavailable') {
      return {
        embedding: null,
        embeddingVersion: version,
        classification,
      };
    }

    try {
      const embedding = await this.embeddingService.getEmbedding(text);
      return { embedding, embeddingVersion: version, classification };
    } catch {
      return { embedding: null, embeddingVersion: version, classification };
    }
  }

  private deriveProviderGroupKey(event: EventClusteringInput): string | null {
    const meta = event.metadata || {};
    if (meta.github?.repositoryFullName) {
      return `github:${meta.github.repositoryFullName}`;
    }
    if (meta.channelId) {
      return `${event.source.toLowerCase()}:${meta.channelId}`;
    }
    if (event.sender) {
      return `${event.source.toLowerCase()}:${event.sender}`;
    }
    return null;
  }

  /**
   * Generates real embeddings & multilingual classification, then clusters
   * semantically related notifications strictly within the owning user's data.
   * Preserves all original Event rows and never deletes or suppresses events.
   */
  async enrichAndClusterEvent(
    prisma: PrismaClient,
    event: EventClusteringInput
  ): Promise<{
    clusterId: string | null;
    classification: MultilingualClassificationResult;
  }> {
    const user = await prisma.user.findUnique({
      where: { id: event.userId },
      select: { privacyPreferences: true, deletedAt: true },
    });

    if (!user || user.deletedAt) {
      return {
        clusterId: null,
        classification: {
          category: 'UNKNOWN',
          urgency: 'unknown',
          intent: 'unknown',
          source: 'model_unavailable',
          modelVersion: this.embeddingService.getVersion(),
          similarityScore: null,
          negationDetected: false,
          deferredTimeDetected: false,
          explanation: 'Account deleted or unavailable.',
        },
      };
    }

    const prefs = (user.privacyPreferences as Record<string, unknown> | null) || {};
    if (prefs.analysisPaused === true) {
      return {
        clusterId: null,
        classification: {
          category: 'UNKNOWN',
          urgency: 'unknown',
          intent: 'unknown',
          source: 'model_unavailable',
          modelVersion: this.embeddingService.getVersion(),
          similarityScore: null,
          negationDetected: false,
          deferredTimeDetected: false,
          explanation: 'AI analysis paused by user privacy preferences.',
        },
      };
    }

    const text = `${event.title}. ${event.body}`.trim();
    const { embedding, embeddingVersion, classification } = await this.classifyAndEmbed(text);

    let clusterId: string | null = null;
    if (embedding && embedding.length > 0) {
      const providerGroupKey = this.deriveProviderGroupKey(event);
      const recentClusters = await prisma.notificationCluster.findMany({
        where: { userId: event.userId },
        orderBy: { updatedAt: 'desc' },
        take: 40,
      });

      let bestCluster: (typeof recentClusters)[number] | null = null;
      let bestScore = -1;

      for (const c of recentClusters) {
        if (!Array.isArray(c.centroid) || c.centroid.length !== embedding.length) continue;
        const sim = cosineSimilarity(embedding, c.centroid);
        const sameGroup = Boolean(providerGroupKey && c.providerGroupKey === providerGroupKey);
        const threshold = sameGroup ? 0.62 : 0.78;
        if (sim >= threshold && sim > bestScore) {
          bestScore = sim;
          bestCluster = c;
        }
      }

      if (bestCluster) {
        const nextCount = bestCluster.memberCount + 1;
        const updatedCentroid = bestCluster.centroid.map(
          (val, idx) => (val * bestCluster!.memberCount + embedding[idx]) / nextCount
        );
        const norm = Math.sqrt(updatedCentroid.reduce((acc, v) => acc + v * v, 0)) || 1;
        const normalizedCentroid = updatedCentroid.map((v) => v / norm);

        await prisma.notificationCluster.update({
          where: { id: bestCluster.id },
          data: {
            centroid: normalizedCentroid,
            memberCount: nextCount,
            updatedAt: new Date(),
          },
        });
        clusterId = bestCluster.id;
      } else {
        const createdCluster = await prisma.notificationCluster.create({
          data: {
            userId: event.userId,
            title: event.title.slice(0, 140),
            category: classification.category,
            source: event.source,
            providerGroupKey,
            centroid: embedding,
            modelVersion: embeddingVersion,
            memberCount: 1,
          },
        });
        clusterId = createdCluster.id;
      }
    }

    await prisma.event.updateMany({
      where: { id: event.id, userId: event.userId },
      data: {
        ...(embedding ? { embedding } : {}),
        embeddingVersion,
        aiClassification: classification as unknown as Prisma.InputJsonValue,
        ...(clusterId ? { clusterId } : {}),
      },
    });

    return { clusterId, classification };
  }

  async getUserClusters(prisma: PrismaClient, userId: string, limit = 20) {
    return prisma.notificationCluster.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: limit,
      include: {
        events: {
          where: { userId },
          orderBy: { timestamp: 'desc' },
          take: 10,
          select: {
            id: true,
            title: true,
            body: true,
            source: true,
            sender: true,
            timestamp: true,
            aiClassification: true,
            decision: {
              select: {
                id: true,
                decision: true,
                reason: true,
              },
            },
          },
        },
      },
    });
  }
}

export const aiIntelligenceService = new AiIntelligenceService();
