import {
  FocusReportDataAvailability,
  IntegrationSyncState,
  ReportDataSourceCoverage,
  SupportedIntegrationProvider,
} from '@interrupt-iq/shared';
import { BadRequestError, NotFoundError } from '../../errors/app-error';
import {
  ConnectionStatusDto,
  NormalizedSyncResult,
  OAuthTokens,
  ProviderIntegrationError,
} from './integration.interface';
import { IntegrationsRepository } from './integrations.repository';
import { GoogleCalendarAdapter } from './google/google.adapter';
import { GmailAdapter } from './gmail/gmail.adapter';
import { LinearAdapter } from './linear/linear.adapter';
import { SlackAdapter } from './slack/slack.adapter';
import { GitHubAdapter, GitHubNormalizedSyncResult } from './github/github.adapter';
import { normalizeSlackMessage } from './slack/slack.normalizer';
import { cacheService } from '../../services/cache.service';
import { lockService } from '../../services/lock.service';
import { enqueueIntegrationJob, getIntegrationQueue, WORKER_HEARTBEAT_KEY } from './queue.service';
import { logger } from '../../config/logger';

export interface NormalizedSyncResultSummary {
  provider: SupportedIntegrationProvider;
  interruptionsCount: number;
  calendarBlocksCount: number;
  deletedBlocksCount?: number;
  partial?: boolean;
  syncMode?: 'historical' | 'incremental';
}

export class IntegrationsService {
  private repository: IntegrationsRepository;
  private slackAdapter: SlackAdapter;
  private googleAdapter: GoogleCalendarAdapter;
  private githubAdapter: GitHubAdapter;
  private gmailAdapter: GmailAdapter;
  private linearAdapter: LinearAdapter;

  constructor(
    repository: IntegrationsRepository,
    adapters?: {
      slack?: SlackAdapter;
      google?: GoogleCalendarAdapter;
      github?: GitHubAdapter;
      gmail?: GmailAdapter;
      linear?: LinearAdapter;
    }
  ) {
    this.repository = repository;
    this.slackAdapter = adapters?.slack ?? new SlackAdapter();
    this.googleAdapter = adapters?.google ?? new GoogleCalendarAdapter();
    this.githubAdapter = adapters?.github ?? new GitHubAdapter();
    this.gmailAdapter = adapters?.gmail ?? new GmailAdapter();
    this.linearAdapter = adapters?.linear ?? new LinearAdapter();
  }

  private getConfigMap(): Record<
    SupportedIntegrationProvider,
    { configured: boolean; setupInstructions: string }
  > {
    return {
      slack: {
        configured: this.slackAdapter.isConfigured(),
        setupInstructions: this.slackAdapter.getSetupInstructions(),
      },
      google: {
        configured: this.googleAdapter.isConfigured(),
        setupInstructions: this.googleAdapter.getSetupInstructions(),
      },
      github: {
        configured: this.githubAdapter.isConfigured(),
        setupInstructions: this.githubAdapter.getSetupInstructions(),
      },
      gmail: {
        configured: this.gmailAdapter.isConfigured(),
        setupInstructions: this.gmailAdapter.getSetupInstructions(),
      },
      linear: {
        configured: this.linearAdapter.isConfigured(),
        setupInstructions: this.linearAdapter.getSetupInstructions(),
      },
    };
  }

  async connectGitHubWithToken(userId: string, accessToken: string): Promise<ConnectionStatusDto> {
    let validated;
    try {
      validated = await this.githubAdapter.validatePersonalAccessToken(accessToken);
    } catch (err: any) {
      if (err instanceof ProviderIntegrationError) {
        throw new BadRequestError(err.message);
      }
      throw err;
    }

    const connection = await this.repository.upsertConnection({
      userId,
      provider: 'github',
      providerAccountId: validated.providerAccountId,
      accountLabel: validated.accountLabel,
      accessToken: accessToken.trim(),
      scopes: validated.scopes,
      status: 'CONNECTED',
      syncCursor: null,
      syncState: { phase: 'idle', partial: false, pollIntervalSeconds: 60 },
    });

    this.triggerSync(userId, 'github', 'historical').catch((err) => {
      logger.warn({ err: err?.message, provider: 'github', userId }, 'Initial GitHub sync failed');
    });

    const cfg = this.getConfigMap().github;
    return {
      provider: 'github',
      configured: cfg.configured,
      status: 'CONNECTED',
      providerAccountId: connection.providerAccountId,
      workspaceExternalId: connection.workspaceExternalId,
      enterpriseId: connection.enterpriseId,
      accountLabel: connection.accountLabel,
      scopes: connection.scopes,
      lastSyncedAt: connection.lastSyncedAt?.toISOString() || null,
      pausedAt: null,
      errorMessage: null,
      lastErrorCode: null,
      syncState: (connection.syncState as IntegrationSyncState) ?? null,
      createdAt: connection.createdAt.toISOString(),
    };
  }

  async getAuthorizationUrl(
    userId: string,
    provider: SupportedIntegrationProvider,
    state: string,
    codeChallenge?: string
  ): Promise<string> {
    if (provider === 'slack') {
      return this.slackAdapter.getAuthorizationUrl(userId, state, codeChallenge);
    }
    if (provider === 'google') {
      return this.googleAdapter.getAuthorizationUrl(userId, state, codeChallenge);
    }
    if (provider === 'gmail') {
      return this.gmailAdapter.getAuthorizationUrl(userId, state, codeChallenge);
    }
    if (provider === 'linear') {
      return this.linearAdapter.getAuthorizationUrl(userId, state, codeChallenge);
    }
    throw new BadRequestError(`Unsupported integration provider: ${provider}`);
  }

  async handleOAuthCallback(
    userId: string,
    provider: SupportedIntegrationProvider,
    code: string,
    redirectUri?: string,
    codeVerifier?: string
  ): Promise<ConnectionStatusDto> {
    let tokens: OAuthTokens;
    if (provider === 'slack') {
      tokens = await this.slackAdapter.exchangeAuthorizationCode(code, redirectUri, codeVerifier);
    } else if (provider === 'google') {
      tokens = await this.googleAdapter.exchangeAuthorizationCode(code, redirectUri, codeVerifier);
    } else if (provider === 'gmail') {
      tokens = await this.gmailAdapter.exchangeAuthorizationCode(code, redirectUri, codeVerifier);
    } else if (provider === 'linear') {
      tokens = await this.linearAdapter.exchangeAuthorizationCode(code, redirectUri, codeVerifier);
    } else {
      throw new BadRequestError(`Unsupported integration provider: ${provider}`);
    }

    const connection = await this.repository.upsertConnection({
      userId,
      provider,
      providerAccountId: tokens.providerAccountId,
      workspaceExternalId: tokens.workspaceExternalId,
      enterpriseId: tokens.enterpriseId,
      accountLabel: tokens.accountLabel,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
      scopes: tokens.scopes,
      status: 'CONNECTED',
      syncState: { phase: 'idle', partial: false },
    });

    // Queue or trigger initial sync without blocking the OAuth redirect response
    this.triggerSync(userId, provider, 'historical').catch((err) => {
      logger.warn({ err: err?.message, provider, userId }, 'Initial sync failed after OAuth');
    });

    const cfg = this.getConfigMap()[provider];
    return {
      provider,
      configured: cfg.configured,
      status: 'CONNECTED',
      providerAccountId: connection.providerAccountId,
      workspaceExternalId: connection.workspaceExternalId,
      enterpriseId: connection.enterpriseId,
      accountLabel: connection.accountLabel,
      scopes: connection.scopes,
      lastSyncedAt: connection.lastSyncedAt?.toISOString() || null,
      pausedAt: null,
      errorMessage: null,
      lastErrorCode: null,
      syncState: (connection.syncState as IntegrationSyncState) ?? null,
      createdAt: connection.createdAt.toISOString(),
    };
  }

  async getUserConnections(userId: string): Promise<ConnectionStatusDto[]> {
    return this.repository.findAllConnections(userId, this.getConfigMap());
  }

  async pauseIntegration(userId: string, provider: SupportedIntegrationProvider): Promise<void> {
    const existing = await this.repository.findConnection(userId, provider);
    if (!existing) {
      throw new NotFoundError(`No connection found for provider ${provider}`);
    }
    await this.repository.updateConnectionStatus(userId, provider, 'PAUSED', {
      syncState: { ...(existing.syncState || {}), phase: 'idle' },
    });
  }

  async resumeIntegration(userId: string, provider: SupportedIntegrationProvider): Promise<void> {
    const existing = await this.repository.findConnection(userId, provider);
    if (!existing) {
      throw new NotFoundError(`No connection found for provider ${provider}`);
    }
    await this.repository.updateConnectionStatus(userId, provider, 'CONNECTED');
    await this.triggerSync(userId, provider, existing.syncCursor ? 'incremental' : 'historical');
  }

  async disconnectIntegration(
    userId: string,
    provider: SupportedIntegrationProvider
  ): Promise<void> {
    const existing = await this.repository.findConnection(userId, provider);
    if (existing) {
      if (provider === 'slack' && existing.accessToken) {
        await this.slackAdapter.revokeConnection(existing.accessToken);
      } else if ((provider === 'google' || provider === 'gmail') && existing.accessToken) {
        // Google's /revoke endpoint revokes the entire OAuth grant across all scopes for this client_id.
        // Only revoke provider-wide if no sibling Google integration remains connected for this user.
        const siblingProvider = provider === 'gmail' ? 'google' : 'gmail';
        const sibling = await this.repository.findConnection(userId, siblingProvider);
        if (!sibling || String(sibling.status).toUpperCase() === 'DISCONNECTED') {
          if (provider === 'google') {
            await this.googleAdapter.revokeConnection(existing.accessToken);
          } else {
            await this.gmailAdapter.revokeConnection(existing.accessToken);
          }
        }
      } else if (provider === 'linear' && existing.accessToken) {
        await this.linearAdapter.revokeConnection(existing.accessToken);
      } else if (provider === 'github' && existing.accessToken) {
        await this.githubAdapter.revokeConnection();
      }
      await this.repository.deleteConnection(userId, provider);
    }
    if (cacheService.getRedisClient()) {
      await getIntegrationQueue()
        .removeJobScheduler(`periodic_${provider}_${userId}`)
        .catch(() => {});
    }
  }

  async getValidTokens(
    userId: string,
    provider: SupportedIntegrationProvider
  ): Promise<OAuthTokens> {
    const connection = await this.repository.findConnection(userId, provider);
    if (!connection) {
      throw new NotFoundError(`No connection found for provider ${provider}`);
    }

    let accessToken = connection.accessToken;
    let refreshToken = connection.refreshToken;
    let expiresAt = connection.expiresAt;
    let scopes = connection.scopes;

    const isExpired = expiresAt && new Date(expiresAt).getTime() - Date.now() < 5 * 60 * 1000;

    if (isExpired && refreshToken) {
      try {
        const refreshed =
          provider === 'slack'
            ? await this.slackAdapter.refreshAccessToken(refreshToken)
            : provider === 'gmail'
              ? await this.gmailAdapter.refreshAccessToken(refreshToken)
              : provider === 'linear'
                ? await this.linearAdapter.refreshAccessToken(refreshToken)
                : await this.googleAdapter.refreshAccessToken(refreshToken);

        const newExpiresAt = refreshed.expiresIn
          ? new Date(Date.now() + refreshed.expiresIn * 1000)
          : refreshed.expiresAt || new Date(Date.now() + 3600 * 1000);

        accessToken = refreshed.accessToken;
        refreshToken = refreshed.refreshToken || refreshToken;
        expiresAt = newExpiresAt;
        scopes = refreshed.scopes && refreshed.scopes.length > 0 ? refreshed.scopes : scopes;

        await this.repository.upsertConnection({
          userId,
          provider,
          providerAccountId: connection.providerAccountId || undefined,
          workspaceExternalId: connection.workspaceExternalId || undefined,
          enterpriseId: connection.enterpriseId || undefined,
          accountLabel: connection.accountLabel || undefined,
          accessToken,
          refreshToken,
          expiresAt: newExpiresAt,
          scopes,
          status: 'CONNECTED',
        });
      } catch (err: any) {
        const isReauth =
          err instanceof ProviderIntegrationError && err.code === 'REAUTHORIZATION_REQUIRED';
        await this.repository.updateConnectionStatus(
          userId,
          provider,
          isReauth ? 'REAUTHORIZATION_REQUIRED' : 'ERROR',
          {
            errorMessage: `Token refresh failed: ${err.message}`,
            lastErrorCode: isReauth ? 'REAUTHORIZATION_REQUIRED' : 'PROVIDER_ERROR',
          }
        );
        throw new ProviderIntegrationError(
          isReauth ? 'REAUTHORIZATION_REQUIRED' : 'PROVIDER_ERROR',
          `Integration token refresh failed for ${provider}: ${err.message}`
        );
      }
    }

    if (!accessToken) {
      await this.repository.updateConnectionStatus(userId, provider, 'REAUTHORIZATION_REQUIRED', {
        errorMessage: `No access token available for ${provider}`,
        lastErrorCode: 'REAUTHORIZATION_REQUIRED',
      });
      throw new ProviderIntegrationError(
        'REAUTHORIZATION_REQUIRED',
        `No access token available for ${provider}`
      );
    }

    return {
      accessToken,
      refreshToken: refreshToken || undefined,
      expiresAt: expiresAt || undefined,
      scopes,
      providerAccountId: connection.providerAccountId || undefined,
      workspaceExternalId: connection.workspaceExternalId || undefined,
      enterpriseId: connection.enterpriseId || undefined,
      accountLabel: connection.accountLabel || undefined,
    };
  }

  /**
   * Triggers a sync: enqueues to BullMQ when a live worker heartbeat exists,
   * otherwise runs synchronously so API callers without a separate worker still succeed.
   */
  async triggerSync(
    userId: string,
    provider: SupportedIntegrationProvider,
    mode: 'historical' | 'incremental' = 'incremental'
  ): Promise<{ queued: boolean; jobId?: string; summary?: NormalizedSyncResultSummary }> {
    const conn = await this.repository.findConnection(userId, provider);
    if (!conn) {
      throw new NotFoundError(`No connection found for provider ${provider}`);
    }
    if (String(conn.status).toUpperCase() === 'PAUSED') {
      throw new BadRequestError(`Cannot sync ${provider} while integration is paused.`);
    }

    const redis = cacheService.getRedisClient();
    const workerAlive = redis ? await redis.get(WORKER_HEARTBEAT_KEY).catch(() => null) : null;

    if (workerAlive) {
      const jobType =
        provider === 'slack'
          ? mode === 'historical'
            ? 'slack.initial_sync'
            : 'slack.incremental_sync'
          : provider === 'github'
            ? mode === 'historical'
              ? 'github.initial_sync'
              : 'github.incremental_sync'
            : provider === 'gmail'
              ? mode === 'historical'
                ? 'gmail.initial_sync'
                : 'gmail.incremental_sync'
              : provider === 'linear'
                ? mode === 'historical'
                  ? 'linear.initial_sync'
                  : 'linear.incremental_sync'
                : mode === 'historical'
                  ? 'google.initial_sync'
                  : 'google.incremental_sync';
      const bucket = Math.floor(Date.now() / 5000);
      const jobId = `sync_${provider}_${userId}_${mode}_${bucket}`;
      await enqueueIntegrationJob({ type: jobType, userId, provider } as any, jobId);
      await this.repository.updateConnectionStatus(userId, provider, 'SYNCING', {
        syncState: {
          ...(conn.syncState || {}),
          phase: mode === 'historical' ? 'syncing_history' : 'syncing_incremental',
          lastJobId: jobId,
        },
      });
      return { queued: true, jobId };
    }

    const summary = await this.runHistoricalSync(userId, provider, mode);
    return { queued: false, summary };
  }

  async runHistoricalSync(
    userId: string,
    provider: SupportedIntegrationProvider,
    requestedMode: 'historical' | 'incremental' = 'historical'
  ): Promise<NormalizedSyncResultSummary> {
    const collectionEnabled =
      (await this.repository.isIntegrationCollectionEnabled?.(userId)) ?? true;
    if (!collectionEnabled) {
      return { provider, interruptionsCount: 0, calendarBlocksCount: 0 };
    }

    const connection = await this.repository.findConnection(userId, provider);
    if (!connection) {
      return { provider, interruptionsCount: 0, calendarBlocksCount: 0 };
    }
    const upperStatus = String(connection.status).toUpperCase();
    if (upperStatus === 'PAUSED' || upperStatus === 'DISCONNECTED') {
      return { provider, interruptionsCount: 0, calendarBlocksCount: 0 };
    }

    // Acquire per-connection lock if Redis is healthy
    const lockKey = `sync:lock:${userId}:${provider}`;
    let lock: Awaited<ReturnType<typeof lockService.acquire>> = null;
    if (cacheService.getRedisClient()) {
      lock = await lockService.acquire(lockKey, 120_000).catch(() => null);
      if (!lock) {
        return { provider, interruptionsCount: 0, calendarBlocksCount: 0 };
      }
    }

    const startedAt = Date.now();
    try {
      const tokens = await this.getValidTokens(userId, provider);
      await this.repository.updateConnectionStatus(userId, provider, 'SYNCING', {
        syncState: {
          ...(connection.syncState || {}),
          phase: requestedMode === 'incremental' ? 'syncing_incremental' : 'syncing_history',
        },
      });

      const end = new Date().toISOString();
      const start = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();

      let syncResult: NormalizedSyncResult;
      let actualMode: 'historical' | 'incremental' = requestedMode;

      if (provider === 'slack') {
        syncResult = await this.slackAdapter.fetchHistoricalData(userId, tokens, { start, end });
      } else if (provider === 'github') {
        if (requestedMode === 'incremental' && connection.syncCursor) {
          syncResult = await this.githubAdapter.fetchIncrementalData(
            userId,
            tokens,
            connection.syncCursor
          );
        } else {
          actualMode = 'historical';
          syncResult = await this.githubAdapter.fetchHistoricalData(userId, tokens, { start, end });
        }
      } else if (provider === 'gmail') {
        if (requestedMode === 'incremental' && connection.syncCursor) {
          try {
            syncResult = await this.gmailAdapter.fetchIncrementalData(
              userId,
              tokens,
              connection.syncCursor
            );
          } catch (err) {
            if (err instanceof ProviderIntegrationError && err.code === 'INVALID_SYNC_TOKEN') {
              actualMode = 'historical';
              syncResult = await this.gmailAdapter.fetchHistoricalData(userId, tokens, {
                start,
                end,
              });
            } else {
              throw err;
            }
          }
        } else {
          actualMode = 'historical';
          syncResult = await this.gmailAdapter.fetchHistoricalData(userId, tokens, { start, end });
        }
      } else if (provider === 'linear') {
        if (requestedMode === 'incremental' && connection.syncCursor) {
          syncResult = await this.linearAdapter.fetchIncrementalData(
            userId,
            tokens,
            connection.syncCursor
          );
        } else {
          actualMode = 'historical';
          syncResult = await this.linearAdapter.fetchHistoricalData(userId, tokens, {
            start,
            end,
          });
        }
      } else if (requestedMode === 'incremental' && connection.syncCursor) {
        try {
          syncResult = await this.googleAdapter.fetchIncrementalData(
            userId,
            tokens,
            connection.syncCursor
          );
        } catch (err) {
          if (err instanceof ProviderIntegrationError && err.code === 'INVALID_SYNC_TOKEN') {
            // 410 Gone: clear stale syncCursor and fall back cleanly to full historical sync
            actualMode = 'historical';
            syncResult = await this.googleAdapter.fetchHistoricalData(userId, tokens, {
              start,
              end,
            });
          } else {
            throw err;
          }
        }
      } else {
        actualMode = 'historical';
        syncResult = await this.googleAdapter.fetchHistoricalData(userId, tokens, { start, end });
      }

      // Re-check pause/disconnect/privacy before persisting synced records
      const stillEnabled = (await this.repository.isIntegrationCollectionEnabled?.(userId)) ?? true;
      const latestStatus = this.repository.findRawConnectionStatus
        ? await this.repository.findRawConnectionStatus(userId, provider)
        : connection.status;
      if (
        !stillEnabled ||
        !latestStatus ||
        ['PAUSED', 'DISCONNECTED'].includes(latestStatus.toUpperCase())
      ) {
        return { provider, interruptionsCount: 0, calendarBlocksCount: 0 };
      }

      // Persist calendar blocks FIRST so Slack interruption evaluation sees updated calendar context
      for (const block of syncResult.calendarBlocks) {
        await this.repository.upsertCalendarBlock({
          userId,
          provider: 'google',
          providerEventId: block.id,
          startAt: new Date(block.start),
          endAt: new Date(block.end),
          kind: block.kind,
          isBusy: block.isBusy,
          attendeeCount: block.attendeeCount,
        });
      }

      const deletedCount = syncResult.deletedEventIds?.length
        ? await this.repository.deleteCalendarBlocks(userId, syncResult.deletedEventIds)
        : 0;

      // Persist normalized interruptions + read-only Attention Engine v0.2 Decisions
      for (const item of syncResult.interruptions) {
        await this.repository.persistNormalizedInterruptionWithDecision(item, {
          ingestionMode: actualMode === 'incremental' ? 'incremental_sync' : 'historical_sync',
        });
      }

      const finalStatus = syncResult.partial ? 'PARTIALLY_SYNCED' : 'CONNECTED';
      const githubMeta = (syncResult as GitHubNormalizedSyncResult).githubSyncMeta;
      const pollIntervalSeconds = githubMeta?.pollIntervalSeconds ?? undefined;
      const nextPollAt = pollIntervalSeconds
        ? new Date(Date.now() + pollIntervalSeconds * 1000).toISOString()
        : undefined;

      await this.repository.updateConnectionStatus(userId, provider, finalStatus, {
        lastSyncedAt: new Date(),
        syncCursor: syncResult.nextSyncToken ?? connection.syncCursor ?? null,
        syncState: {
          phase: 'completed',
          processedItems: syncResult.interruptions.length + syncResult.calendarBlocks.length,
          coveredChannels: syncResult.coveredChannels,
          totalChannels: syncResult.totalChannels,
          partial: Boolean(syncResult.partial),
          rateLimitResetAt: syncResult.rateLimitResetAt ?? null,
          rateLimitRemaining: githubMeta?.rateLimitRemaining ?? null,
          pollIntervalSeconds: pollIntervalSeconds ?? null,
          nextPollAt: nextPollAt ?? null,
          lastModified: githubMeta?.lastModified ?? null,
          lastSyncDurationMs: Date.now() - startedAt,
          coverageNotes: syncResult.coverageNotes,
        },
      });

      return {
        provider,
        interruptionsCount: syncResult.interruptions.length,
        calendarBlocksCount: syncResult.calendarBlocks.length,
        deletedBlocksCount: deletedCount,
        partial: Boolean(syncResult.partial),
        syncMode: actualMode,
      };
    } catch (err: any) {
      const code = err instanceof ProviderIntegrationError ? err.code : ('PROVIDER_ERROR' as const);
      const nextStatus =
        code === 'REAUTHORIZATION_REQUIRED'
          ? 'REAUTHORIZATION_REQUIRED'
          : code === 'RATE_LIMITED'
            ? 'PARTIALLY_SYNCED'
            : 'ERROR';
      await this.repository
        .updateConnectionStatus(userId, provider, nextStatus, {
          errorMessage: err.message,
          lastErrorCode: code,
          syncState: {
            phase: 'failed',
            rateLimitResetAt:
              err instanceof ProviderIntegrationError && err.retryAfterSeconds
                ? new Date(Date.now() + err.retryAfterSeconds * 1000).toISOString()
                : null,
          },
        })
        .catch(() => {});
      throw err;
    } finally {
      if (lock) {
        await lockService.release(lock).catch(() => {});
      }
    }
  }

  /**
   * Durable Slack Events API webhook ingestion.
   * Resolves authorized workspace connections, checks privacy/pause preferences,
   * normalizes transiently (discarding raw message text), and persists/evaluates atomically.
   */
  async ingestSlackWebhookEvent(
    payload: any,
    options?: { enqueueToWorker?: boolean }
  ): Promise<{ accepted: boolean; matchedUsers: number; persisted: number; duplicate: boolean }> {
    const teamId: string | undefined = payload?.team_id || payload?.event?.team;
    const enterpriseId: string | undefined = payload?.enterprise_id;
    const deliveryId: string = String(payload?.event_id || payload?.event?.client_msg_id || '');
    const msg = payload?.event;

    if (!teamId || !msg || !msg.ts || !msg.user) {
      throw new BadRequestError(
        'Malformed Slack event payload: missing team_id, event.ts, or event.user'
      );
    }

    // Delivery-level deduplication in Redis when available
    const dedupKey = deliveryId ? `slack:delivery:${teamId}:${deliveryId}` : null;
    if (dedupKey) {
      const redis = cacheService.getRedisClient();
      if (redis) {
        const setRes = await redis.set(dedupKey, '1', 'EX', 86400, 'NX').catch(() => 'OK');
        if (setRes !== 'OK') {
          return { accepted: true, matchedUsers: 0, persisted: 0, duplicate: true };
        }
      }
    }

    const connections = await this.repository.findActiveSlackConnectionsByTeam(
      teamId,
      enterpriseId
    );
    if (connections.length === 0) {
      return { accepted: true, matchedUsers: 0, persisted: 0, duplicate: false };
    }

    // Filter out system subtypes that are not user interruptions
    if (
      msg.subtype === 'channel_join' ||
      msg.subtype === 'channel_leave' ||
      msg.subtype === 'bot_message'
    ) {
      return { accepted: true, matchedUsers: connections.length, persisted: 0, duplicate: false };
    }

    // Support modern Slack Events API `authorizations` array as well as legacy `authed_users`
    const modernAuthUsers: string[] = Array.isArray(payload.authorizations)
      ? payload.authorizations
          .filter((a: any) => !a?.team_id || a.team_id === teamId)
          .map((a: any) => a?.user_id)
          .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
      : [];
    const legacyAuthUsers: string[] = Array.isArray(payload.authed_users)
      ? payload.authed_users
      : [];
    const authedUsers: string[] = modernAuthUsers.length > 0 ? modernAuthUsers : legacyAuthUsers;
    const isPrivateOrDm =
      ['im', 'mpim', 'private'].includes(msg.channel_type) ||
      /^[DG]/.test(String(msg.channel || ''));
    let persisted = 0;

    try {
      for (const conn of connections) {
        // Never map the author's own sent message as an incoming interruption to themselves
        if (conn.providerAccountId && msg.user === conn.providerAccountId) {
          continue;
        }

        // Private/DM channels MUST NEVER fan out to unrelated workspace users without explicit authed_users visibility
        if (isPrivateOrDm) {
          if (
            authedUsers.length === 0 ||
            !conn.providerAccountId ||
            !authedUsers.includes(conn.providerAccountId)
          ) {
            continue;
          }
        } else if (
          authedUsers.length > 0 &&
          conn.providerAccountId &&
          !authedUsers.includes(conn.providerAccountId)
        ) {
          continue;
        }

        const collectionEnabled = await this.repository.isIntegrationCollectionEnabled(conn.userId);
        if (!collectionEnabled) {
          continue;
        }

        // Ephemeral normalization: raw message body is discarded immediately here
        const normalized = normalizeSlackMessage(
          {
            ts: msg.ts,
            user: msg.user,
            text: msg.text,
            channel: msg.channel,
            channel_type: msg.channel_type,
            thread_ts: msg.thread_ts,
            team: teamId,
          },
          conn.userId,
          conn.providerAccountId || undefined
        );

        if (options?.enqueueToWorker) {
          const redis = cacheService.getRedisClient();
          const workerAlive = redis
            ? await redis.get(WORKER_HEARTBEAT_KEY).catch(() => null)
            : null;
          if (workerAlive) {
            await enqueueIntegrationJob(
              {
                type: 'slack.event_process',
                userId: conn.userId,
                provider: 'slack',
                deliveryId: deliveryId || normalized.id,
                interruption: normalized,
              },
              `slack_evt_${conn.userId}_${normalized.id}`
            );
            persisted++;
            continue;
          }
        }

        const result = await this.repository.persistNormalizedInterruptionWithDecision(normalized, {
          ingestionMode: 'webhook',
          deliveryId: deliveryId || undefined,
        });
        if (result.created) {
          persisted++;
        }
      }
    } catch (err) {
      // Release Redis delivery deduplication key so Slack/BullMQ retry can recover partial fan-out failures
      if (dedupKey) {
        await cacheService
          .getRedisClient()
          ?.del(dedupKey)
          .catch(() => {});
      }
      throw err;
    }

    return {
      accepted: true,
      matchedUsers: connections.length,
      persisted,
      duplicate: false,
    };
  }

  async getDataAvailability(
    userId: string,
    totalObservedEvents: number
  ): Promise<FocusReportDataAvailability> {
    const connections = await this.getUserConnections(userId);
    const connected = connections.filter(
      (c) => c.status !== 'NOT_CONFIGURED' && c.status !== 'NOT_CONNECTED'
    );

    const sources: ReportDataSourceCoverage[] = connections.map((c) => ({
      provider: c.provider,
      status: c.status,
      lastSyncedAt: c.lastSyncedAt ?? null,
      coverageNotes:
        c.syncState?.coverageNotes ||
        (c.status === 'NOT_CONFIGURED'
          ? 'Provider OAuth credentials are not configured on this server.'
          : c.status === 'NOT_CONNECTED'
            ? 'Provider not connected.'
            : c.status === 'PAUSED'
              ? 'Synchronization paused by user.'
              : c.status === 'REAUTHORIZATION_REQUIRED'
                ? 'Authorization expired or revoked; reconnect required.'
                : `Status: ${c.status}`),
    }));

    const limitations: string[] = [
      'Attention Engine evaluates normalized message/calendar metadata only; native client notification delivery state is not directly observable.',
    ];

    if (connected.length === 0) {
      limitations.push(
        'No external integrations are currently connected. Observed events reflect manual/API ingestions only.'
      );
      return {
        status: 'NO_INTEGRATIONS',
        isCompleteCoverage: false,
        sources,
        limitations,
      };
    }

    const hasSyncingOrNeverSynced = connected.some(
      (c) => c.status === 'SYNCING' || (!c.lastSyncedAt && c.status === 'CONNECTED')
    );
    if (hasSyncingOrNeverSynced) {
      limitations.push(
        'One or more connected integrations have not finished initial synchronization.'
      );
      return {
        status: 'SYNC_PENDING',
        isCompleteCoverage: false,
        sources,
        limitations,
      };
    }

    const hasPartialOrDegraded = connected.some((c) =>
      ['PARTIALLY_SYNCED', 'ERROR', 'REAUTHORIZATION_REQUIRED', 'PAUSED'].includes(c.status)
    );
    if (hasPartialOrDegraded) {
      limitations.push(
        'Provider coverage is partial (paused, rate-limited, or reauthorization required).'
      );
      return {
        status: 'PARTIAL_DATA',
        isCompleteCoverage: false,
        sources,
        limitations,
      };
    }

    const staleThresholdMs = 24 * 60 * 60 * 1000;
    const hasStale = connected.some(
      (c) => c.lastSyncedAt && Date.now() - new Date(c.lastSyncedAt).getTime() > staleThresholdMs
    );
    if (hasStale) {
      limitations.push('Last successful synchronization was more than 24 hours ago.');
      return {
        status: 'STALE_SYNC',
        isCompleteCoverage: false,
        sources,
        limitations,
      };
    }

    if (totalObservedEvents === 0) {
      return {
        status: 'ZERO_EVENTS_COMPLETED',
        isCompleteCoverage: true,
        sources,
        limitations,
      };
    }

    return {
      status: 'FULLY_SYNCHRONIZED',
      isCompleteCoverage: true,
      sources,
      limitations,
    };
  }
}
