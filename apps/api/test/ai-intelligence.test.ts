import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { evaluateShadowPolicy, InterruptionRecord, UserSettings } from '@interrupt-iq/shared';

describe('Phase 8: Real ONNX AI, Multilingual Classification, Clustering & Privacy', () => {
  let app: FastifyInstance;
  let userAId: string;
  let userACookie: string;
  let userBCookie: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'AI User A',
        email: `ai-a-${Date.now()}@example.com`,
        password: 'StrongPassword!123',
      },
    });
    expect(regA.statusCode).toBe(201);
    userAId = regA.json().user.id;
    userACookie = regA.headers['set-cookie'] as string;

    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'AI User B',
        email: `ai-b-${Date.now()}@example.com`,
        password: 'StrongPassword!123',
      },
    });
    expect(regB.statusCode).toBe(201);
    userBCookie = regB.headers['set-cookie'] as string;
  });

  afterAll(async () => {
    await app.prisma.user.deleteMany({ where: { email: { startsWith: 'ai-' } } }).catch(() => {});
    await app.close();
  });

  it('persists real 384-dim embeddings, multilingual classification, and semantic clusters per user', async () => {
    const evt1 = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: {
        source: 'GitHub',
        sender: 'acme/core-api',
        title: 'Production deployment blocker on PR #42',
        body: 'Aaj deploy karna hai, please review PR #42 ASAP before 5 PM',
        category: 'development',
        priority: 'high',
        metadata: { github: { repositoryFullName: 'acme/core-api' } },
      },
    });
    expect(evt1.statusCode).toBe(201);
    const created1 = evt1.json().event;
    expect(created1.aiClassification.source).toBe('onnx_multilingual_prototype');
    expect(created1.clusterId).toBeTruthy();

    // Related update on the same repo/topic should cluster together while preserving both events
    const evt2 = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: {
        source: 'GitHub',
        sender: 'acme/core-api',
        title: 'Follow-up on PR #42 deployment review',
        body: 'Please review updated changes for PR #42 deploy today',
        category: 'development',
        priority: 'high',
        metadata: { github: { repositoryFullName: 'acme/core-api' } },
      },
    });
    expect(evt2.statusCode).toBe(201);
    const created2 = evt2.json().event;
    expect(created2.clusterId).toBe(created1.clusterId);

    // Verify both original events are preserved in DB with 384-dim embeddings
    const dbEvents = await app.prisma.event.findMany({
      where: { userId: userAId },
      orderBy: { createdAt: 'asc' },
    });
    expect(dbEvents.length).toBeGreaterThanOrEqual(2);
    expect(dbEvents[0].embedding.length).toBe(384);
    expect(dbEvents[1].embedding.length).toBe(384);

    // User A sees cluster with memberCount = 2; User B sees 0 clusters (strict isolation)
    const clustersA = await app.inject({
      method: 'GET',
      url: '/api/v1/events/clusters',
      headers: { cookie: userACookie },
    });
    expect(clustersA.statusCode).toBe(200);
    expect(clustersA.json().clusters[0].memberCount).toBe(2);
    expect(clustersA.json().clusters[0].events).toHaveLength(2);

    const clustersB = await app.inject({
      method: 'GET',
      url: '/api/v1/events/clusters',
      headers: { cookie: userBCookie },
    });
    expect(clustersB.statusCode).toBe(200);
    expect(clustersB.json().clusters).toHaveLength(0);

    // Export includes notificationClusters
    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/v1/users/me/export',
      headers: { cookie: userACookie },
    });
    expect(exportRes.statusCode).toBe(200);
    expect(exportRes.json().export.notificationClusters.length).toBeGreaterThanOrEqual(1);

    // Concurrent ingestion of two related events must serialize cleanly with exact memberCount
    const [conc1, conc2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/events',
        headers: { cookie: userACookie, origin: 'http://localhost:5173' },
        payload: {
          source: 'GitHub',
          sender: 'acme/core-api',
          title: 'PR #42 CI check update',
          body: 'Please review PR #42 deploy checks',
          category: 'development',
          metadata: { github: { repositoryFullName: 'acme/core-api' } },
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/events',
        headers: { cookie: userACookie, origin: 'http://localhost:5173' },
        payload: {
          source: 'GitHub',
          sender: 'acme/core-api',
          title: 'PR #42 deploy review ping',
          body: 'Please review PR #42 deploy readiness',
          category: 'development',
          metadata: { github: { repositoryFullName: 'acme/core-api' } },
        },
      }),
    ]);
    expect(conc1.statusCode).toBe(201);
    expect(conc2.statusCode).toBe(201);

    const clustersAfterConc = await app.inject({
      method: 'GET',
      url: '/api/v1/events/clusters',
      headers: { cookie: userACookie },
    });
    const totalMembers = clustersAfterConc
      .json()
      .clusters.reduce((sum: number, c: any) => sum + c.memberCount, 0);
    const totalEvents = await app.prisma.event.count({ where: { userId: userAId } });
    expect(totalMembers).toBe(totalEvents);

    // Deleting an event must decrement cluster memberCount and remove empty clusters
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/events/${conc2.json().event.id}`,
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
    expect(delRes.statusCode).toBe(200);

    const clustersAfterDel = await app.inject({
      method: 'GET',
      url: '/api/v1/events/clusters',
      headers: { cookie: userACookie },
    });
    const totalMembersAfterDel = clustersAfterDel
      .json()
      .clusters.reduce((sum: number, c: any) => sum + c.memberCount, 0);
    const totalEventsAfterDel = await app.prisma.event.count({ where: { userId: userAId } });
    expect(totalMembersAfterDel).toBe(totalEventsAfterDel);
  }, 60_000);

  it('respects analysisPaused privacy preference and handles model unavailable gracefully', async () => {
    const pauseRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/privacy/preferences',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { analysisPaused: true },
    });
    expect(pauseRes.statusCode).toBe(200);

    const pausedEvt = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: {
        source: 'Slack',
        sender: 'alice',
        title: 'Paused event test',
        body: 'Should not run AI model when analysisPaused is true',
        category: 'social',
      },
    });
    expect(pausedEvt.statusCode).toBe(201);
    expect(pausedEvt.json().event.aiClassification.source).toBe('model_unavailable');
    expect(pausedEvt.json().event.clusterId).toBeNull();

    // Restore analysisPaused = false
    await app.inject({
      method: 'PATCH',
      url: '/api/v1/privacy/preferences',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { analysisPaused: false },
    });
  });

  it('enforces policy safety boundaries so AI advisory signals never override VIP/security rules', () => {
    const settings: UserSettings = {
      userId: 'u1',
      workingHours: { start: '09:00', end: '18:00', tz: 'UTC' },
      recoveryMinutesAssumption: 10,
      quietWindowThresholdMinutes: 45,
      urgencyKeywords: [],
      vipUserIds: ['vip-user'],
      vipSenders: ['vip-user'],
      incidentChannelKeywords: [],
      batchWindows: [],
      maximumDelayMinutes: 60,
    };

    // VIP rule always wins even if AI says low urgency
    const vipRecord: InterruptionRecord = {
      id: 'int-vip',
      userId: 'u1',
      receivedAt: '2026-12-01T12:00:00Z',
      source: 'slack',
      channelType: 'public',
      mentionType: 'none',
      senderId: 'vip-user',
      senderTier: 'vip',
      hasUrgencySignal: false,
      slackPermalink: 'https://slack.com/archives/C1/p1',
      derivedSignals: {
        urgency: { name: 'onnx', value: 'low', confidence: 0.4, provenance: 'ml_model' },
      },
    };
    expect(evaluateShadowPolicy(vipRecord, 'focus_block', settings).reasonCode).toBe(
      'NEVER_SUPPRESS_VIP'
    );

    // Non-VIP high ML urgency advisory delivers during focus_block
    const mlUrgentRecord: InterruptionRecord = {
      ...vipRecord,
      id: 'int-ml',
      senderId: 'regular-user',
      senderTier: 'other',
      derivedSignals: {
        urgency: { name: 'onnx', value: 'high', confidence: 0.65, provenance: 'ml_model' },
      },
    };
    expect(evaluateShadowPolicy(mlUrgentRecord, 'focus_block', settings).reasonCode).toBe(
      'AI_URGENCY_ADVISORY_DELIVER'
    );
  });
});
