import { Queue, JobsOptions } from 'bullmq';
import { InterruptionRecord, SupportedIntegrationProvider } from '@interrupt-iq/shared';
import { env } from '../../config/env';

export const INTEGRATION_QUEUE_NAME = 'interruptiq-integration-jobs';
export const WORKER_HEARTBEAT_KEY = 'interruptiq:worker:heartbeat';

export type IntegrationJobPayload =
  | {
      type: 'slack.initial_sync' | 'slack.incremental_sync';
      userId: string;
      provider: 'slack';
    }
  | {
      type: 'google.initial_sync' | 'google.incremental_sync';
      userId: string;
      provider: 'google';
    }
  | {
      type: 'github.initial_sync' | 'github.incremental_sync';
      userId: string;
      provider: 'github';
    }
  | {
      type: 'gmail.initial_sync' | 'gmail.incremental_sync';
      userId: string;
      provider: 'gmail';
    }
  | {
      type: 'linear.initial_sync' | 'linear.incremental_sync';
      userId: string;
      provider: 'linear';
    }
  | {
      type: 'slack.event_process';
      userId: string;
      provider: 'slack';
      deliveryId: string;
      // Normalized interruption only: raw Slack message text & OAuth tokens NEVER queued
      interruption: InterruptionRecord;
    }
  | {
      type: 'integration.token_refresh';
      userId: string;
      provider: SupportedIntegrationProvider;
    };

export function getBullMQConnectionOptions() {
  const url = new URL(env.REDIS_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    maxRetriesPerRequest: null,
  };
}

let sharedQueue: Queue<IntegrationJobPayload> | null = null;

export function getIntegrationQueue(): Queue<IntegrationJobPayload> {
  if (!sharedQueue) {
    sharedQueue = new Queue<IntegrationJobPayload>(INTEGRATION_QUEUE_NAME, {
      connection: getBullMQConnectionOptions(),
      defaultJobOptions: {
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: { count: 200, age: 86400 },
        removeOnFail: { count: 200, age: 7 * 86400 },
      },
    });
  }
  return sharedQueue;
}

export async function closeIntegrationQueue(): Promise<void> {
  if (sharedQueue) {
    await sharedQueue.close().catch(() => {});
    sharedQueue = null;
  }
}

export async function enqueueIntegrationJob(
  payload: IntegrationJobPayload,
  jobId: string,
  options?: JobsOptions
): Promise<string> {
  const queue = getIntegrationQueue();
  const job = await queue.add(payload.type, payload, {
    jobId,
    ...options,
  });
  return job.id || jobId;
}
