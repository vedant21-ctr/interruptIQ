import { DelayedError, Job, Worker } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { env } from './config/env';
import { logger } from './config/logger';
import {
  getBullMQConnectionOptions,
  getIntegrationQueue,
  INTEGRATION_QUEUE_NAME,
  IntegrationJobPayload,
  WORKER_HEARTBEAT_KEY,
} from './modules/integrations/queue.service';
import { IntegrationsRepository } from './modules/integrations/integrations.repository';
import { IntegrationsService } from './modules/integrations/integrations.service';
import { ProviderIntegrationError } from './modules/integrations/integration.interface';

export function createIntegrationWorker(prisma: PrismaClient, concurrency = 4) {
  const repository = new IntegrationsRepository(prisma);
  const service = new IntegrationsService(repository);

  const worker = new Worker<IntegrationJobPayload>(
    INTEGRATION_QUEUE_NAME,
    async (job: Job<IntegrationJobPayload>, token?: string) => {
      const payload = job.data;

      // Re-check privacy & connection state before every job execution
      const collectionEnabled = await repository.isIntegrationCollectionEnabled(payload.userId);
      if (!collectionEnabled) {
        logger.info({ jobId: job.id, userId: payload.userId }, 'Skipping job: collection disabled');
        return { skipped: true, reason: 'collection_disabled' };
      }

      const rawStatus = await repository.findRawConnectionStatus(payload.userId, payload.provider);
      if (!rawStatus || ['PAUSED', 'DISCONNECTED'].includes(rawStatus.toUpperCase())) {
        logger.info(
          { jobId: job.id, userId: payload.userId, provider: payload.provider },
          'Skipping job: integration paused or disconnected'
        );
        return { skipped: true, reason: 'paused_or_disconnected' };
      }

      try {
        switch (payload.type) {
          case 'slack.initial_sync':
          case 'google.initial_sync':
          case 'github.initial_sync':
          case 'gmail.initial_sync':
          case 'linear.initial_sync':
            return await service.runHistoricalSync(payload.userId, payload.provider, 'historical');

          case 'slack.incremental_sync':
          case 'google.incremental_sync':
          case 'gmail.incremental_sync':
          case 'linear.incremental_sync':
            return await service.runHistoricalSync(payload.userId, payload.provider, 'incremental');

          case 'github.incremental_sync': {
            const conn = await repository.findConnection(payload.userId, 'github');
            const nextPollAt = conn?.syncState?.nextPollAt;
            if (nextPollAt && new Date(nextPollAt).getTime() > Date.now() + 2000) {
              return { skipped: true, reason: 'respecting_x_poll_interval', nextPollAt };
            }
            return await service.runHistoricalSync(payload.userId, 'github', 'incremental');
          }

          case 'slack.event_process':
            return await repository.persistNormalizedInterruptionWithDecision(
              payload.interruption,
              {
                ingestionMode: 'webhook',
                deliveryId: payload.deliveryId,
              }
            );

          case 'integration.token_refresh':
            await service.getValidTokens(payload.userId, payload.provider);
            return { refreshed: true };
        }
      } catch (err) {
        if (err instanceof ProviderIntegrationError && err.code === 'RATE_LIMITED') {
          const jitterMs = Math.floor(Math.random() * 1500);
          const delayMs = (err.retryAfterSeconds ?? 60) * 1000 + jitterMs;
          await job.moveToDelayed(Date.now() + delayMs, token);
          throw new DelayedError();
        }
        throw err;
      }
    },
    {
      connection: getBullMQConnectionOptions(),
      concurrency,
    }
  );

  worker.on('failed', (job, err) => {
    logger.error(
      { jobId: job?.id, type: job?.data?.type, err: err.message },
      'Integration worker job failed'
    );
  });

  return worker;
}

export async function schedulePeriodicSyncs(prisma: PrismaClient): Promise<number> {
  const active = await prisma.integrationConnection.findMany({
    where: {
      provider: { in: ['google', 'slack', 'github', 'gmail', 'linear'] },
      status: { in: ['CONNECTED', 'PARTIALLY_SYNCED', 'connected'] },
    },
    select: { userId: true, provider: true, syncState: true },
  });

  const queue = getIntegrationQueue();
  for (const conn of active) {
    const provider = conn.provider as 'google' | 'slack' | 'github' | 'gmail' | 'linear';
    const jobData: IntegrationJobPayload =
      provider === 'google'
        ? { type: 'google.incremental_sync', userId: conn.userId, provider: 'google' }
        : provider === 'github'
          ? { type: 'github.incremental_sync', userId: conn.userId, provider: 'github' }
          : provider === 'gmail'
            ? { type: 'gmail.incremental_sync', userId: conn.userId, provider: 'gmail' }
            : provider === 'linear'
              ? { type: 'linear.incremental_sync', userId: conn.userId, provider: 'linear' }
              : { type: 'slack.incremental_sync', userId: conn.userId, provider: 'slack' };

    const pollSec =
      provider === 'github' && typeof (conn.syncState as any)?.pollIntervalSeconds === 'number'
        ? Math.max(60, (conn.syncState as any).pollIntervalSeconds)
        : 15 * 60;
    const everyMs = provider === 'github' ? Math.max(pollSec * 1000, 60_000) : 15 * 60 * 1000;

    await queue.upsertJobScheduler(
      `periodic_${provider}_${conn.userId}`,
      { every: everyMs },
      {
        name: jobData.type,
        data: jobData,
      }
    );
  }
  return active.length;
}

async function startWorkerProcess() {
  const prisma = new PrismaClient();
  await prisma.$connect();

  const heartbeatRedis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2 });
  const worker = createIntegrationWorker(prisma, Number(process.env.WORKER_CONCURRENCY || 4));
  await schedulePeriodicSyncs(prisma).catch((err) => {
    logger.warn({ err: err?.message }, 'Failed to register periodic integration sync schedulers');
  });

  const updateHeartbeat = async () => {
    await heartbeatRedis
      .set(WORKER_HEARTBEAT_KEY, new Date().toISOString(), 'EX', 30)
      .catch(() => {});
  };
  await updateHeartbeat();
  const heartbeatInterval = setInterval(updateHeartbeat, 10_000);

  logger.info(
    { queue: INTEGRATION_QUEUE_NAME },
    'Integration background worker started and listening'
  );

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down integration worker gracefully...');
    clearInterval(heartbeatInterval);
    await heartbeatRedis.del(WORKER_HEARTBEAT_KEY).catch(() => {});
    await worker.close();
    await heartbeatRedis.quit().catch(() => {});
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

if (require.main === module) {
  startWorkerProcess().catch((err) => {
    logger.error({ err: err?.message }, 'Fatal worker startup error');
    process.exit(1);
  });
}
