import { Prisma, PrismaClient } from '@prisma/client';
import {
  evaluateShadowPolicy,
  inferFocusStateWithReason,
  IntegrationConnectionStatus,
  IntegrationSyncState,
  InterruptionRecord,
  SupportedIntegrationProvider,
  UserSettings,
} from '@interrupt-iq/shared';
import { ConnectionStatusDto } from './integration.interface';
import { decryptToken, encryptToken } from '../../services/crypto.service';
import { aiIntelligenceService } from '../../services/ai-intelligence.service';

export class IntegrationsRepository {
  private prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async upsertConnection(data: {
    userId: string;
    provider: SupportedIntegrationProvider;
    providerAccountId?: string;
    workspaceExternalId?: string;
    enterpriseId?: string;
    accountLabel?: string;
    accessToken: string;
    refreshToken?: string;
    expiresAt?: Date;
    scopes: string[];
    status?: IntegrationConnectionStatus;
    syncCursor?: string | null;
    syncState?: IntegrationSyncState | null;
  }): Promise<any> {
    const encryptedAccess = encryptToken(data.accessToken);
    const encryptedRefresh = data.refreshToken ? encryptToken(data.refreshToken) : undefined;

    return this.prisma.integrationConnection.upsert({
      where: {
        userId_provider: {
          userId: data.userId,
          provider: data.provider,
        },
      },
      create: {
        userId: data.userId,
        provider: data.provider,
        providerAccountId: data.providerAccountId || null,
        workspaceExternalId: data.workspaceExternalId || null,
        enterpriseId: data.enterpriseId || null,
        accountLabel: data.accountLabel || null,
        accessToken: encryptedAccess,
        refreshToken: encryptedRefresh || null,
        expiresAt: data.expiresAt || null,
        scopes: data.scopes,
        status: data.status || 'CONNECTED',
        syncCursor: data.syncCursor ?? null,
        syncState: (data.syncState as Prisma.InputJsonValue) ?? Prisma.JsonNull,
        lastSyncedAt: new Date(),
      },
      update: {
        providerAccountId: data.providerAccountId || undefined,
        workspaceExternalId: data.workspaceExternalId || undefined,
        enterpriseId: data.enterpriseId || undefined,
        accountLabel: data.accountLabel || undefined,
        accessToken: encryptedAccess,
        refreshToken: encryptedRefresh,
        expiresAt: data.expiresAt || undefined,
        scopes: data.scopes,
        status: data.status || 'CONNECTED',
        ...(data.syncCursor !== undefined ? { syncCursor: data.syncCursor } : {}),
        ...(data.syncState !== undefined
          ? { syncState: (data.syncState as Prisma.InputJsonValue) ?? Prisma.JsonNull }
          : {}),
        errorMessage: null,
        lastErrorCode: null,
      },
    });
  }

  async findConnection(userId: string, provider: SupportedIntegrationProvider): Promise<any> {
    const conn = await this.prisma.integrationConnection.findUnique({
      where: {
        userId_provider: {
          userId,
          provider,
        },
      },
    });
    if (!conn) return null;

    return {
      ...conn,
      accessToken: conn.accessToken ? decryptToken(conn.accessToken) : null,
      refreshToken: conn.refreshToken ? decryptToken(conn.refreshToken) : null,
    };
  }

  async findRawConnectionStatus(
    userId: string,
    provider: SupportedIntegrationProvider
  ): Promise<string | null> {
    const conn = await this.prisma.integrationConnection.findUnique({
      where: { userId_provider: { userId, provider } },
      select: { status: true },
    });
    return conn?.status ?? null;
  }

  async findActiveSlackConnectionsByTeam(
    workspaceExternalId: string,
    enterpriseId?: string
  ): Promise<
    Array<{
      userId: string;
      providerAccountId: string | null;
      workspaceExternalId: string | null;
      status: string;
      scopes: string[];
    }>
  > {
    return this.prisma.integrationConnection.findMany({
      where: {
        provider: 'slack',
        status: { in: ['CONNECTED', 'connected', 'SYNCING', 'syncing', 'PARTIALLY_SYNCED'] },
        OR: [{ workspaceExternalId }, ...(enterpriseId ? [{ enterpriseId }] : [])],
      },
      select: {
        userId: true,
        providerAccountId: true,
        workspaceExternalId: true,
        status: true,
        scopes: true,
      },
    });
  }

  async findAllConnections(
    userId: string,
    configMap: Record<
      SupportedIntegrationProvider,
      { configured: boolean; setupInstructions: string }
    >
  ): Promise<ConnectionStatusDto[]> {
    const connections = await this.prisma.integrationConnection.findMany({
      where: { userId },
    });
    const byProvider = new Map(connections.map((c) => [c.provider, c]));

    const providers: SupportedIntegrationProvider[] = [
      'slack',
      'google',
      'github',
      'gmail',
      'linear',
    ];
    return providers.map((provider) => {
      const cfg = configMap[provider];
      const c = byProvider.get(provider);

      if (!c) {
        return {
          provider,
          configured: cfg.configured,
          status: cfg.configured ? 'NOT_CONNECTED' : 'NOT_CONFIGURED',
          providerAccountId: null,
          workspaceExternalId: null,
          enterpriseId: null,
          accountLabel: null,
          scopes: [],
          lastSyncedAt: null,
          pausedAt: null,
          errorMessage: null,
          lastErrorCode: null,
          syncState: null,
          createdAt: null,
          setupInstructions: cfg.configured ? undefined : cfg.setupInstructions,
        };
      }

      const normalizedStatus = (
        c.status || 'CONNECTED'
      ).toUpperCase() as IntegrationConnectionStatus;
      return {
        provider,
        configured: cfg.configured,
        status: normalizedStatus,
        providerAccountId: c.providerAccountId,
        workspaceExternalId: c.workspaceExternalId,
        enterpriseId: c.enterpriseId,
        accountLabel: c.accountLabel,
        scopes: c.scopes,
        lastSyncedAt: c.lastSyncedAt ? c.lastSyncedAt.toISOString() : null,
        pausedAt: c.pausedAt ? c.pausedAt.toISOString() : null,
        errorMessage: c.errorMessage,
        lastErrorCode: c.lastErrorCode,
        syncState: (c.syncState as IntegrationSyncState) ?? null,
        createdAt: c.createdAt.toISOString(),
        setupInstructions: cfg.configured ? undefined : cfg.setupInstructions,
      };
    });
  }

  async updateConnectionStatus(
    userId: string,
    provider: SupportedIntegrationProvider,
    status: IntegrationConnectionStatus,
    options?: {
      errorMessage?: string | null;
      lastErrorCode?: string | null;
      syncCursor?: string | null;
      syncState?: IntegrationSyncState | null;
      lastSyncedAt?: Date;
    }
  ): Promise<any> {
    return this.prisma.integrationConnection.update({
      where: {
        userId_provider: {
          userId,
          provider,
        },
      },
      data: {
        status,
        errorMessage: options?.errorMessage ?? null,
        lastErrorCode: options?.lastErrorCode ?? null,
        pausedAt: status === 'PAUSED' ? new Date() : null,
        ...(options?.lastSyncedAt ? { lastSyncedAt: options.lastSyncedAt } : {}),
        ...(options?.syncCursor !== undefined ? { syncCursor: options.syncCursor } : {}),
        ...(options?.syncState !== undefined
          ? { syncState: (options.syncState as Prisma.InputJsonValue) ?? Prisma.JsonNull }
          : {}),
        updatedAt: new Date(),
      },
    });
  }

  async deleteConnection(userId: string, provider: SupportedIntegrationProvider): Promise<any> {
    return this.prisma.integrationConnection.deleteMany({
      where: {
        userId,
        provider,
      },
    });
  }

  async createNormalizedEvent(data: {
    userId: string;
    title: string;
    body: string;
    sender: string;
    category: string;
    source: string;
    priority: string;
    providerEventId?: string;
    deliveryId?: string;
    ingestionMode?: 'manual' | 'webhook' | 'historical_sync' | 'incremental_sync';
    payload?: any;
    metadata?: any;
    timestamp: Date;
  }): Promise<{ event: any; created: boolean }> {
    const providerEventId = data.providerEventId || data.metadata?.providerEventId || null;

    if (providerEventId) {
      const existing = await this.prisma.event.findUnique({
        where: {
          userId_providerEventId: {
            userId: data.userId,
            providerEventId,
          },
        },
      });
      if (existing) {
        return { event: existing, created: false };
      }
    }

    try {
      const created = await this.prisma.event.create({
        data: {
          userId: data.userId,
          title: data.title,
          body: data.body, // Safe normalized summary only (NO raw message text)
          sender: data.sender,
          category: data.category,
          source: data.source,
          priority: data.priority,
          status: 'processed',
          providerEventId,
          deliveryId: data.deliveryId || null,
          ingestionMode: data.ingestionMode || 'historical_sync',
          payload: data.payload || Prisma.JsonNull,
          metadata: data.metadata || Prisma.JsonNull,
          timestamp: data.timestamp,
        },
      });
      return { event: created, created: true };
    } catch (err: any) {
      // Atomic race recovery for concurrent duplicate webhook + history sync
      if (err?.code === 'P2002' && providerEventId) {
        const existing = await this.prisma.event.findUnique({
          where: {
            userId_providerEventId: {
              userId: data.userId,
              providerEventId,
            },
          },
        });
        if (existing) {
          return { event: existing, created: false };
        }
      }
      throw err;
    }
  }

  /**
   * Persists a normalized interruption AND evaluates it with Attention Engine v0.2
   * (read-only shadow policy, no live notifications emitted).
   */
  async persistNormalizedInterruptionWithDecision(
    item: InterruptionRecord,
    options: {
      ingestionMode: 'webhook' | 'historical_sync' | 'incremental_sync';
      deliveryId?: string;
    }
  ): Promise<{ eventId: string; created: boolean }> {
    const user = await this.prisma.user.findUnique({
      where: { id: item.userId },
      select: { attentionPreferences: true, deletedAt: true },
    });
    if (!user || user.deletedAt) {
      return { eventId: '', created: false };
    }
    const rawPrefs = (user.attentionPreferences as Record<string, any>) || {};

    // Respect repository include/exclude preferences for GitHub notifications
    const isGitHub = item.source === 'github' && Boolean(item.githubMetadata);
    const isGmail = item.source === 'email' && Boolean(item.gmailMetadata);
    const isLinear = item.source === 'linear' && Boolean(item.linearMetadata);
    if (isGitHub && item.githubMetadata) {
      const repo = item.githubMetadata.repositoryFullName;
      const excluded: string[] = Array.isArray(rawPrefs.excludedRepositories)
        ? rawPrefs.excludedRepositories
        : [];
      const included: string[] = Array.isArray(rawPrefs.includedRepositories)
        ? rawPrefs.includedRepositories
        : [];
      if (excluded.includes(repo) || (included.length > 0 && !included.includes(repo))) {
        return { eventId: '', created: false };
      }
    }

    const title = isGitHub
      ? `GitHub ${item.githubMetadata!.subjectType} (${item.githubMetadata!.reason})`
      : isGmail
        ? `Gmail: ${item.gmailMetadata!.subject}`
        : isLinear
          ? `Linear ${item.linearMetadata!.issueIdentifier}: ${item.linearMetadata!.title}`
          : `Slack ${item.channelType} (${item.mentionType})`;
    const body = isGitHub
      ? `Repo: ${item.githubMetadata!.repositoryFullName}, Reason: ${item.githubMetadata!.reason}`
      : isGmail
        ? `From: ${item.senderId}, Subject: ${item.gmailMetadata!.subject}, Labels: ${item.gmailMetadata!.labelIds.join(', ') || 'INBOX'}`
        : isLinear
          ? `State: ${item.linearMetadata!.stateName || 'Open'}, Priority: ${item.linearMetadata!.priorityLabel}${item.linearMetadata!.dueDate ? `, Due: ${item.linearMetadata!.dueDate}` : ''}`
          : `Mention: ${item.mentionType}, Urgency: ${item.hasUrgencySignal}`;
    const source = isGitHub ? 'GitHub' : isGmail ? 'Gmail' : isLinear ? 'Linear' : 'Slack';
    const category =
      item.hasUrgencySignal || item.isIncidentChannel
        ? 'urgent'
        : isGitHub
          ? 'development'
          : isGmail
            ? item.gmailMetadata!.isPrimary
              ? 'communication'
              : 'updates'
            : isLinear
              ? 'project'
              : 'social';
    const priority =
      item.githubMetadata?.reason === 'security_alert' ||
      item.hasUrgencySignal ||
      item.isIncidentChannel ||
      (isGmail && item.gmailMetadata!.isImportant && item.senderTier === 'vip') ||
      (isLinear && (item.linearMetadata!.priority === 1 || item.linearMetadata!.priority === 2))
        ? 'high'
        : 'medium';

    const { event, created } = await this.createNormalizedEvent({
      userId: item.userId,
      title,
      body,
      sender: item.senderId,
      category,
      source,
      priority,
      providerEventId: item.id,
      deliveryId: options.deliveryId,
      ingestionMode: options.ingestionMode,
      metadata: {
        providerEventId: item.id,
        channelType: item.channelType,
        mentionType: item.mentionType,
        slackPermalink: item.slackPermalink,
        hasUrgencySignal: item.hasUrgencySignal,
        isIncidentChannel: item.isIncidentChannel ?? false,
        senderTier: item.senderTier,
        ingestionMode: options.ingestionMode,
        ...(item.githubMetadata ? { github: item.githubMetadata } : {}),
        ...(item.gmailMetadata ? { gmail: item.gmailMetadata } : {}),
        ...(item.linearMetadata ? { linear: item.linearMetadata } : {}),
      },
      timestamp: new Date(item.receivedAt),
    });

    if (!created) {
      return { eventId: event.id, created: false };
    }

    const settings: UserSettings = {
      userId: item.userId,
      workingHours: {
        start: rawPrefs.workingHours?.start || '09:00',
        end: rawPrefs.workingHours?.end || '18:00',
        tz: rawPrefs.timezone || 'UTC',
      },
      workingDays: Array.isArray(rawPrefs.workingDays) ? rawPrefs.workingDays : [1, 2, 3, 4, 5],
      breakPeriods: Array.isArray(rawPrefs.breakPeriods) ? rawPrefs.breakPeriods : [],
      preferredFocusMinutes: rawPrefs.preferredFocusMinutes ?? 90,
      maximumDelayMinutes: rawPrefs.maximumDelayMinutes ?? 60,
      recoveryMinutesAssumption: rawPrefs.recoveryMinutesAssumption ?? 10,
      quietWindowThresholdMinutes: 45,
      urgencyKeywords: ['URGENT', 'ASAP', 'BLOCKER', 'CRITICAL'],
      vipUserIds: Array.isArray(rawPrefs.prioritySenders) ? rawPrefs.prioritySenders : [],
      vipSenders: Array.isArray(rawPrefs.prioritySenders) ? rawPrefs.prioritySenders : [],
      priorityChannels: Array.isArray(rawPrefs.priorityChannels) ? rawPrefs.priorityChannels : [],
      incidentChannelKeywords: Array.isArray(rawPrefs.incidentChannelKeywords)
        ? rawPrefs.incidentChannelKeywords
        : ['incident', 'oncall'],
      batchWindows: ['11:30', '16:30'],
      policyPreset: rawPrefs.defaultPolicyPreset || 'BALANCED',
      priorityRepositories: Array.isArray(rawPrefs.priorityRepositories)
        ? rawPrefs.priorityRepositories
        : [],
      includedRepositories: Array.isArray(rawPrefs.includedRepositories)
        ? rawPrefs.includedRepositories
        : [],
      excludedRepositories: Array.isArray(rawPrefs.excludedRepositories)
        ? rawPrefs.excludedRepositories
        : [],
      prioritizeReviewRequests: rawPrefs.prioritizeReviewRequests ?? true,
      prioritizeMentions: rawPrefs.prioritizeMentions ?? true,
      prioritizeAssignments: rawPrefs.prioritizeAssignments ?? true,
      batchGeneralGithubActivity: rawPrefs.batchGeneralGithubActivity ?? true,
    };

    const eventTs = new Date(item.receivedAt).getTime();
    const windowStart = new Date(eventTs - 12 * 3600 * 1000);
    const windowEnd = new Date(eventTs + 12 * 3600 * 1000);
    const blocks = await this.prisma.calendarBlock.findMany({
      where: {
        userId: item.userId,
        startAt: { lte: windowEnd },
        endAt: { gte: windowStart },
      },
    });

    const devices = await this.prisma.deviceConnection.findMany({
      where: { userId: item.userId, status: 'ACTIVE' },
      select: {
        id: true,
        deviceName: true,
        status: true,
        currentContext: true,
        lastHeartbeatAt: true,
      },
    });
    const { aggregateDeviceContexts } = await import('@interrupt-iq/shared');
    const devCtx = aggregateDeviceContexts(
      devices.map((d) => ({
        deviceId: d.id,
        deviceName: d.deviceName,
        status: d.status,
        contextState: d.currentContext,
        lastHeartbeatAt: d.lastHeartbeatAt,
      })),
      eventTs
    );

    const mappedBlocks = blocks.map((b) => ({
      id: b.providerEventId,
      start: b.startAt.toISOString(),
      end: b.endAt.toISOString(),
      kind: b.kind as any,
      isBusy: b.isBusy,
      attendeeCount: b.attendeeCount,
    }));

    const focusInference = inferFocusStateWithReason(
      mappedBlocks,
      null,
      item.receivedAt,
      settings,
      {
        developerContext: devCtx.isFresh ? devCtx : null,
      }
    );

    let enrichedItem = item;
    try {
      const enriched = await aiIntelligenceService.enrichAndClusterEvent(this.prisma, {
        id: event.id,
        userId: item.userId,
        source,
        sender: item.senderId,
        title,
        body,
        evidenceType: 'provider_metadata',
        metadata: (event.metadata as Record<string, any>) || null,
      });
      if (enriched.classification.source === 'onnx_multilingual_prototype') {
        enrichedItem = {
          ...item,
          derivedSignals: {
            ...(item.derivedSignals || {}),
            urgency: {
              name: 'onnx_multilingual_urgency',
              value:
                enriched.classification.urgency === 'unknown'
                  ? 'medium'
                  : enriched.classification.urgency,
              confidence: enriched.classification.similarityScore ?? 0.5,
              provenance: 'ml_model',
              modelVersion: enriched.classification.modelVersion,
            },
            intent: {
              name: 'onnx_multilingual_intent',
              value:
                enriched.classification.intent === 'unknown'
                  ? 'unknown'
                  : enriched.classification.intent,
              confidence: enriched.classification.similarityScore ?? 0.5,
              provenance: 'ml_model',
              modelVersion: enriched.classification.modelVersion,
            },
          },
        };
      }
    } catch {
      // Graceful degradation: deterministic rules still evaluate if model is unavailable
    }

    const shadowDecision = evaluateShadowPolicy(enrichedItem, focusInference.state, settings, {
      stateReason: focusInference.reason,
      developerContext: devCtx.isFresh ? devCtx : null,
    });

    const mappedDecision = shadowDecision.outcome === 'DELIVER' ? 'NOTIFY NOW' : 'DELAY';

    await this.prisma.decision.upsert({
      where: { eventId: event.id },
      create: {
        eventId: event.id,
        decision: mappedDecision,
        reason: `${shadowDecision.explanation || shadowDecision.reasonCode} (wouldDeliverAt=${shadowDecision.wouldDeliverAt})`,
        confidence: shadowDecision.outcome === 'DELIVER' ? 0.9 : 0.82,
        signalsUsed: [
          `policyVersion:${shadowDecision.policyVersion}`,
          `focusState:${focusInference.state}`,
          `outcome:${shadowDecision.outcome}`,
          shadowDecision.reasonCode,
        ],
      },
      update: {},
    });

    return { eventId: event.id, created: true };
  }

  async upsertCalendarBlock(data: {
    userId: string;
    provider: string;
    providerEventId: string;
    startAt: Date;
    endAt: Date;
    kind: string;
    isBusy: boolean;
    attendeeCount: number;
  }): Promise<any> {
    return this.prisma.calendarBlock.upsert({
      where: {
        userId_providerEventId: {
          userId: data.userId,
          providerEventId: data.providerEventId,
        },
      },
      create: {
        userId: data.userId,
        provider: data.provider,
        providerEventId: data.providerEventId,
        startAt: data.startAt,
        endAt: data.endAt,
        kind: data.kind,
        isBusy: data.isBusy,
        attendeeCount: data.attendeeCount,
      },
      update: {
        startAt: data.startAt,
        endAt: data.endAt,
        kind: data.kind,
        isBusy: data.isBusy,
        attendeeCount: data.attendeeCount,
        updatedAt: new Date(),
      },
    });
  }

  async deleteCalendarBlocks(userId: string, providerEventIds: string[]): Promise<number> {
    if (providerEventIds.length === 0) return 0;
    const res = await this.prisma.calendarBlock.deleteMany({
      where: {
        userId,
        providerEventId: { in: providerEventIds },
      },
    });
    return res.count;
  }

  async findCalendarBlocks(userId: string, timeRange?: { start: Date; end: Date }): Promise<any[]> {
    const where: any = { userId };
    if (timeRange) {
      where.startAt = { gte: timeRange.start };
      where.endAt = { lte: timeRange.end };
    }
    return this.prisma.calendarBlock.findMany({
      where,
      orderBy: { startAt: 'asc' },
    });
  }

  async isIntegrationCollectionEnabled(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { privacyPreferences: true, deletedAt: true },
    });
    if (!user || user.deletedAt) return false;
    const prefs = user.privacyPreferences as Record<string, unknown> | null | undefined;
    if (!prefs) return true;
    if (prefs.integrationCollectionEnabled === false) return false;
    if (prefs.analysisPaused === true) return false;
    return true;
  }
}
