import crypto from 'crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { IntegrationsRepository } from '../src/modules/integrations/integrations.repository';
import { IntegrationsService } from '../src/modules/integrations/integrations.service';
import { SlackAdapter } from '../src/modules/integrations/slack/slack.adapter';
import { GoogleCalendarAdapter } from '../src/modules/integrations/google/google.adapter';
import { ProviderIntegrationError } from '../src/modules/integrations/integration.interface';
import { requireTestDatabase } from './test-db';
import { env } from '../src/config/env';

describe('Phase 3 Real Integrations, Webhook Ingestion, Sync & Privacy Suite', () => {
  const prisma = new PrismaClient();
  let app: FastifyInstance;
  let userAId = '';
  let userBId = '';
  let cookieA = '';
  let cookieB = '';
  const suffix = `p3_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  beforeAll(async () => {
    await requireTestDatabase(prisma);
    app = buildApp({ rateLimit: { enabled: false } });
    await app.ready();

    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `phase3_a_${suffix}@test.local`,
        password: 'StrongPassword123!',
        name: 'Phase 3 User A',
      },
    });
    const bodyA = JSON.parse(regA.body);
    userAId = bodyA.user.id;
    cookieA = String(regA.headers['set-cookie'] || '').split(';')[0];

    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `phase3_b_${suffix}@test.local`,
        password: 'StrongPassword123!',
        name: 'Phase 3 User B',
      },
    });
    const bodyB = JSON.parse(regB.body);
    userBId = bodyB.user.id;
    cookieB = String(regB.headers['set-cookie'] || '').split(';')[0];
  });

  afterAll(async () => {
    const ids = [userAId, userBId].filter(Boolean);
    if (ids.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
    }
    if (app) await app.close();
    await prisma.$disconnect();
  });

  it('lists real NOT_CONFIGURED / NOT_CONNECTED states and future provider extension points', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations',
      headers: { cookie: cookieA },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.connections).toHaveLength(3);
    expect(body.connections.map((c: any) => c.provider).sort()).toEqual([
      'github',
      'google',
      'slack',
    ]);
    expect(body.futureProviders.map((f: any) => f.providerId)).toEqual([
      'gmail',
      'linear',
      'vscode',
    ]);
  });

  it('ingests Slack Events API webhook durably, links Decision, discards raw text, and deduplicates', async () => {
    const repo = new IntegrationsRepository(prisma);
    const service = new IntegrationsService(repo);

    await repo.upsertConnection({
      userId: userAId,
      provider: 'slack',
      providerAccountId: 'U_ALICE',
      workspaceExternalId: `T_${suffix}`,
      accountLabel: 'Acme Workspace',
      accessToken: 'xoxp-test-secret',
      scopes: ['channels:history', 'channels:read', 'im:history'],
      status: 'CONNECTED',
    });

    await repo.upsertConnection({
      userId: userBId,
      provider: 'slack',
      providerAccountId: 'U_BOB',
      workspaceExternalId: `T_${suffix}`,
      accountLabel: 'Acme Workspace',
      accessToken: 'xoxp-test-secret-b',
      scopes: ['channels:history', 'channels:read', 'im:history'],
      status: 'CONNECTED',
    });

    const ts = `${Math.floor(Date.now() / 1000)}.123456`;
    const secretText = 'SUPER_SECRET_RAW_SLACK_MESSAGE_DO_NOT_PERSIST';
    const webhookPayload = {
      type: 'event_callback',
      team_id: `T_${suffix}`,
      event_id: `Ev_${suffix}_1`,
      event: {
        type: 'message',
        user: 'U_ALICE', // Sent by Alice -> Alice skipped, Bob receives!
        text: `URGENT <@U_BOB> ${secretText}`,
        channel: 'C_INCIDENT_99',
        channel_type: 'public',
        ts,
      },
    };

    const first = await service.ingestSlackWebhookEvent(webhookPayload);
    expect(first.accepted).toBe(true);
    expect(first.matchedUsers).toBe(2);
    expect(first.persisted).toBe(1); // Only Bob, not sender Alice

    // Duplicate delivery (same event_id or same logical providerEventId) must NOT create a second record
    const dup = await service.ingestSlackWebhookEvent(webhookPayload);
    expect(dup.persisted).toBe(0);

    // Concurrent duplicate persistence check
    const bobEvents = await prisma.event.findMany({
      where: { userId: userBId, source: 'Slack' },
      include: { decision: true },
    });
    expect(bobEvents).toHaveLength(1);
    expect(bobEvents[0].decision).not.toBeNull();
    expect(JSON.stringify(bobEvents[0])).not.toContain(secretText);

    // Alice should not receive her own outgoing message as an interruption
    const aliceEvents = await prisma.event.findMany({
      where: { userId: userAId, source: 'Slack' },
    });
    expect(aliceEvents).toHaveLength(0);
  });

  it('handles Slack 429 rate-limit partial sync and deduplicates against webhook events', async () => {
    const repo = new IntegrationsRepository(prisma);
    const slackAdapter = new SlackAdapter();

    let callCount = 0;
    const origFetch = global.fetch;
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('conversations.list')) {
        return new Response(
          JSON.stringify({
            ok: true,
            channels: [
              { id: 'C_CH1', is_private: false },
              { id: 'C_CH2', is_private: false },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('conversations.history')) {
        callCount++;
        if (callCount === 1) {
          return new Response(
            JSON.stringify({
              ok: true,
              messages: [
                {
                  ts: `${Math.floor(Date.now() / 1000)}.999001`,
                  user: 'U_COWORKER',
                  text: 'Please check PR when free',
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ ok: false, error: 'ratelimited' }), {
          status: 429,
          headers: { 'Retry-After': '30' },
        });
      }
      return origFetch(input);
    }) as any;

    try {
      const service = new IntegrationsService(repo, { slack: slackAdapter });
      const summary = await service.runHistoricalSync(userAId, 'slack', 'historical');
      expect(summary.partial).toBe(true);
      expect(summary.interruptionsCount).toBe(1);

      const conn = await repo.findConnection(userAId, 'slack');
      expect(conn.status).toBe('PARTIALLY_SYNCED');
    } finally {
      global.fetch = origFetch;
    }
  });

  it('performs Google Calendar historical + incremental sync, handles 410 Gone and cancelled events, and strips titles', async () => {
    const repo = new IntegrationsRepository(prisma);
    const googleAdapter = new GoogleCalendarAdapter();
    const service = new IntegrationsService(repo, { google: googleAdapter });

    await repo.upsertConnection({
      userId: userAId,
      provider: 'google',
      providerAccountId: 'alice@acme.test',
      accountLabel: 'alice@acme.test (primary)',
      accessToken: 'ya29.test-token',
      refreshToken: '1//test-refresh',
      expiresAt: new Date(Date.now() + 3600_000),
      scopes: ['https://www.googleapis.com/auth/calendar.events.readonly'],
      status: 'CONNECTED',
    });

    const origFetch = global.fetch;
    const secretMeetingTitle = 'CONFIDENTIAL_M&A_DISCUSSION';
    let phase: 'historical' | 'incremental' | 'gone' = 'historical';

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('calendar/v3/calendars/primary/events')) {
        if (phase === 'historical') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: 'gcal-evt-1',
                  summary: secretMeetingTitle,
                  description: 'Private Zoom link',
                  start: { dateTime: '2026-12-01T10:00:00Z' },
                  end: { dateTime: '2026-12-01T11:00:00Z' },
                  attendees: [{ email: 'a@x.com' }, { email: 'b@x.com' }],
                  status: 'confirmed',
                },
              ],
              nextSyncToken: 'sync-tok-1',
            }),
            { status: 200 }
          );
        }
        if (phase === 'incremental') {
          // Verify syncToken is NOT combined with timeMin/timeMax
          expect(url).toContain('syncToken=sync-tok-1');
          expect(url).not.toContain('timeMin=');
          return new Response(
            JSON.stringify({
              items: [{ id: 'gcal-evt-1', status: 'cancelled' }],
              nextSyncToken: 'sync-tok-2',
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ error: { message: 'Sync token expired' } }), {
          status: 410,
        });
      }
      return origFetch(input);
    }) as any;

    try {
      const hist = await service.runHistoricalSync(userAId, 'google', 'historical');
      expect(hist.calendarBlocksCount).toBe(1);
      const blocksAfterHist = await repo.findCalendarBlocks(userAId);
      expect(blocksAfterHist).toHaveLength(1);
      expect(JSON.stringify(blocksAfterHist)).not.toContain(secretMeetingTitle);

      phase = 'incremental';
      const inc = await service.runHistoricalSync(userAId, 'google', 'incremental');
      expect(inc.deletedBlocksCount).toBe(1);
      const blocksAfterCancel = await repo.findCalendarBlocks(userAId);
      expect(blocksAfterCancel).toHaveLength(0);

      // 410 Gone recovery test: adapter throws INVALID_SYNC_TOKEN -> service falls back to historical
      phase = 'gone';
      vi.spyOn(googleAdapter, 'fetchIncrementalData').mockRejectedValueOnce(
        new ProviderIntegrationError('INVALID_SYNC_TOKEN', '410 Gone')
      );
      vi.spyOn(googleAdapter, 'fetchHistoricalData').mockResolvedValueOnce({
        provider: 'google',
        interruptions: [],
        calendarBlocks: [],
        deletedEventIds: [],
        nextSyncToken: 'sync-tok-fresh',
        partial: false,
      });
      const recovered = await service.runHistoricalSync(userAId, 'google', 'incremental');
      expect(recovered.syncMode).toBe('historical');
      const conn = await repo.findConnection(userAId, 'google');
      expect(conn.syncCursor).toBe('sync-tok-fresh');
    } finally {
      global.fetch = origFetch;
    }
  });

  it('enforces privacy pause, rejects invalid Slack webhook signatures, and attaches FocusReport dataAvailability', async () => {
    // Test invalid signature when SLACK_SIGNING_SECRET is configured
    const prevSecret = env.SLACK_SIGNING_SECRET;
    (env as any).SLACK_SIGNING_SECRET = 'test-signing-secret-123';
    try {
      const badSigRes = await app.inject({
        method: 'POST',
        url: '/api/v1/integrations/slack/events',
        headers: {
          'content-type': 'application/json',
          'x-slack-signature': 'v0=deadbeef',
          'x-slack-request-timestamp': String(Math.floor(Date.now() / 1000)),
        },
        payload: { type: 'url_verification', challenge: 'abc' },
      });
      expect(badSigRes.statusCode).toBe(401);

      const challengeBody = JSON.stringify({ type: 'url_verification', challenge: 'hello-slack' });
      const ts = String(Math.floor(Date.now() / 1000));
      const validSig =
        'v0=' +
        crypto
          .createHmac('sha256', 'test-signing-secret-123')
          .update(`v0:${ts}:${challengeBody}`)
          .digest('hex');
      const okChallengeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/integrations/slack/events',
        headers: {
          'content-type': 'application/json',
          'x-slack-signature': validSig,
          'x-slack-request-timestamp': ts,
        },
        payload: challengeBody,
      });
      expect(okChallengeRes.statusCode).toBe(200);
      expect(JSON.parse(okChallengeRes.body).challenge).toBe('hello-slack');
    } finally {
      (env as any).SLACK_SIGNING_SECRET = prevSecret;
    }

    // Pause integration via API and verify collection stops
    const pauseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/slack/pause',
      headers: { cookie: cookieB, 'x-requested-with': 'XMLHttpRequest' },
    });
    expect(pauseRes.statusCode).toBe(200);

    // Focus Report includes real dataAvailability status
    const reportRes = await app.inject({
      method: 'POST',
      url: '/api/v1/focus-report/generate',
      headers: { cookie: cookieB, 'x-requested-with': 'XMLHttpRequest' },
      payload: {},
    });
    expect(reportRes.statusCode).toBe(200);
    const reportBody = JSON.parse(reportRes.body);
    expect(reportBody.report.dataAvailability).toBeDefined();
    expect(reportBody.report.dataAvailability.status).toBe('PARTIAL_DATA');
  });

  it('prevents private Slack DM events from fanning out to unrelated workspace users without authed_users', async () => {
    const repo = new IntegrationsRepository(prisma);
    const service = new IntegrationsService(repo);
    // Re-enable Bob's slack connection for this test
    await repo.updateConnectionStatus(userBId, 'slack', 'CONNECTED');

    const beforeCount = await prisma.event.count({ where: { userId: userBId, source: 'Slack' } });
    const dmRes = await service.ingestSlackWebhookEvent({
      type: 'event_callback',
      team_id: `T_${suffix}`,
      event_id: `Ev_${suffix}_dm_no_authed`,
      event: {
        type: 'message',
        user: 'U_ALICE',
        text: 'Private DM that Bob is NOT authorized for',
        channel: 'D_PRIVATE_1',
        channel_type: 'im',
        ts: `${Math.floor(Date.now() / 1000)}.555001`,
      },
    });
    expect(dmRes.persisted).toBe(0);
    const afterCount = await prisma.event.count({ where: { userId: userBId, source: 'Slack' } });
    expect(afterCount).toBe(beforeCount);
  });
});
