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

export type ClassificationEvidenceType =
  'provider_metadata' | 'notification_text' | 'user_supplied';

export interface EventClusteringInput {
  id: string;
  userId: string;
  source: string;
  sender: string;
  title: string;
  body: string;
  evidenceType?: ClassificationEvidenceType;
  metadata?: Record<string, any> | null;
}

export interface StoredAiClassification extends MultilingualClassificationResult {
  evidenceType: ClassificationEvidenceType;
}

export class AiIntelligenceService {
  private readonly generator: EmbeddingGenerator;
  private readonly embeddingService: EmbeddingService;
  private readonly classifier: MultilingualNotificationClassifier;

  constructor() {
    this.generator = new EmbeddingGenerator({
      inferenceTimeoutMs: 15_000,
      maxConcurrent: 2,
      maxQueueSize: 32,
    });
    const cache = new EmbeddingCache(
      1000,
      {
        get: async (key) => cacheService.get<number[]>(key),
        set: async (key, val, ttlSeconds) => cacheService.set(key, val, ttlSeconds ?? 3600),
      },
      3600
    );
    this.embeddingService = new EmbeddingService(this.generator, cache);
    this.classifier = new MultilingualNotificationClassifier(this.embeddingService);
  }

  getModelStatus(): EmbeddingModelStatus {
    return this.generator.getStatus();
  }

  async classifyAndEmbed(
    text: string,
    userId?: string,
    evidenceType: ClassificationEvidenceType = 'user_supplied'
  ): Promise<{
    embedding: number[] | null;
    embeddingVersion: string;
    classification: StoredAiClassification;
  }> {
    const version = this.embeddingService.getVersion() || PINNED_EMBEDDING_MODEL_VERSION;
    const scope = userId ? `user:${userId}` : 'public:prototype';
    const rawClassification = await this.classifier.classify(text, scope);
    const classification: StoredAiClassification = {
      ...rawClassification,
      evidenceType,
    };

    if (classification.source === 'model_unavailable') {
      return {
        embedding: null,
        embeddingVersion: version,
        classification,
      };
    }

    try {
      const embedding = await this.embeddingService.getEmbedding(text, {
        scope,
        modelVersion: version,
      });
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
    if (meta.gmail?.threadId) {
      return `gmail:thread:${meta.gmail.threadId}`;
    }
    if (meta.linear?.issueId) {
      return `linear:issue:${meta.linear.issueId}`;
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
   * Transactionally and idempotently enriches & clusters an event strictly within the owning user's data.
   * Uses a per-user PostgreSQL advisory transaction lock to prevent concurrent centroid/memberCount races.
   */
  async enrichAndClusterEvent(
    prisma: PrismaClient,
    event: EventClusteringInput
  ): Promise<{
    clusterId: string | null;
    classification: StoredAiClassification;
  }> {
    const evidenceType: ClassificationEvidenceType = event.evidenceType || 'user_supplied';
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
          evidenceType,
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
          evidenceType,
          modelVersion: this.embeddingService.getVersion(),
          similarityScore: null,
          negationDetected: false,
          deferredTimeDetected: false,
          explanation: 'AI analysis paused by user privacy preferences.',
        },
      };
    }

    const text = `${event.title}. ${event.body}`.trim();
    const { embedding, embeddingVersion, classification } = await this.classifyAndEmbed(
      text,
      event.userId,
      evidenceType
    );

    const providerGroupKey = this.deriveProviderGroupKey(event);

    const clusterId = await prisma.$transaction(async (tx) => {
      // Serialize cluster updates per userId without blocking other users
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${event.userId}))`;

      const existingEvent = await tx.event.findFirst({
        where: { id: event.id, userId: event.userId },
        select: { id: true, clusterId: true, embeddingVersion: true },
      });
      if (!existingEvent) {
        return null;
      }

      // Idempotency guard: do not re-count an already enriched & clustered event for the same model version
      if (existingEvent.clusterId && existingEvent.embeddingVersion === embeddingVersion) {
        return existingEvent.clusterId;
      }

      // If event was previously clustered under an older model version, detach and reconcile the old cluster
      if (existingEvent.clusterId && existingEvent.embeddingVersion !== embeddingVersion) {
        const oldClusterId = existingEvent.clusterId;
        await tx.event.updateMany({
          where: { id: existingEvent.id, userId: event.userId },
          data: { clusterId: null },
        });
        const remainingOld = await tx.event.findMany({
          where: { clusterId: oldClusterId, userId: event.userId },
          select: { embedding: true },
        });
        if (remainingOld.length === 0) {
          await tx.notificationCluster.deleteMany({
            where: { id: oldClusterId, userId: event.userId },
          });
        } else {
          const validVecs = remainingOld
            .map((m) => m.embedding)
            .filter((vec) => Array.isArray(vec) && vec.length > 0);
          let centroidUpdate: { centroid?: number[] } = {};
          if (validVecs.length > 0) {
            const dims = validVecs[0].length;
            const sum = new Array<number>(dims).fill(0);
            for (const vec of validVecs) {
              if (vec.length !== dims) continue;
              for (let i = 0; i < dims; i++) sum[i] += vec[i];
            }
            const norm = Math.sqrt(sum.reduce((acc, v) => acc + v * v, 0)) || 1;
            centroidUpdate = { centroid: sum.map((v) => v / norm) };
          }
          await tx.notificationCluster.updateMany({
            where: { id: oldClusterId, userId: event.userId },
            data: { memberCount: remainingOld.length, ...centroidUpdate },
          });
        }
      }

      let resolvedClusterId: string | null = null;
      if (embedding && embedding.length > 0) {
        const recentClusters = await tx.notificationCluster.findMany({
          where: { userId: event.userId, modelVersion: embeddingVersion },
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

          await tx.notificationCluster.update({
            where: { id: bestCluster.id },
            data: {
              centroid: normalizedCentroid,
              memberCount: nextCount,
              updatedAt: new Date(),
            },
          });
          resolvedClusterId = bestCluster.id;
        } else {
          const createdCluster = await tx.notificationCluster.create({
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
          resolvedClusterId = createdCluster.id;
        }
      }

      await tx.event.updateMany({
        where: { id: event.id, userId: event.userId },
        data: {
          ...(embedding ? { embedding } : {}),
          embeddingVersion,
          aiClassification: classification as unknown as Prisma.InputJsonValue,
          ...(resolvedClusterId ? { clusterId: resolvedClusterId } : {}),
        },
      });

      return resolvedClusterId;
    });

    return { clusterId, classification };
  }

  async getUserClusters(prisma: PrismaClient, userId: string, limit = 20) {
    return prisma.notificationCluster.findMany({
      where: { userId, memberCount: { gt: 0 } },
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
