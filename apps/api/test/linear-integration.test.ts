import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import {
  LinearAdapter,
  LINEAR_READ_SCOPE,
} from '../src/modules/integrations/linear/linear.adapter';
import {
  buildSafeLinearUrl,
  normalizeLinearAssignedIssue,
  normalizeLinearNotification,
} from '../src/modules/integrations/linear/linear.normalizer';
import { IntegrationsRepository } from '../src/modules/integrations/integrations.repository';
import { IntegrationsService } from '../src/modules/integrations/integrations.service';
import { env } from '../src/config/env';

function mockFetchResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): Response {
  const h = new Headers({
    'content-type': 'application/json',
    ...headers,
  });
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: h,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

describe('Phase 10B: Linear Integration, GraphQL Sync, Intelligence & Privacy', () => {
  let app: FastifyInstance;
  let userAId: string;
  let userACookie: string;
  let userBCookie: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    const emailA = `linear-a-${Date.now()}@example.com`;
    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'Linear User A', email: emailA, password: 'StrongPassword!123' },
    });
    expect(regA.statusCode).toBe(201);
    userAId = regA.json().user.id;
    userACookie = regA.headers['set-cookie'] as string;

    const emailB = `linear-b-${Date.now()}@example.com`;
    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'Linear User B', email: emailB, password: 'StrongPassword!123' },
    });
    expect(regB.statusCode).toBe(201);
    userBCookie = regB.headers['set-cookie'] as string;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('normalizes Linear notifications & assigned issues, sanitizes HTML, and distinguishes urgency', () => {
    expect(buildSafeLinearUrl('https://linear.app/acme/issue/ENG-42/fix-auth')).toBe(
      'https://linear.app/acme/issue/ENG-42/fix-auth'
    );
    expect(buildSafeLinearUrl('javascript:alert(1)')).toBe('https://linear.app');

    const urgentNotif = normalizeLinearNotification(
      {
        id: 'notif-1',
        type: 'issueMention',
        createdAt: new Date().toISOString(),
        actor: { id: 'u2', name: 'Alice', email: 'alice@acme.dev' },
        issue: {
          id: 'issue-1',
          identifier: 'ENG-101',
          title: '<b>Urgent</b> production outage on checkout',
          priority: 1,
          priorityLabel: 'Urgent',
          url: 'https://linear.app/acme/issue/ENG-101',
          updatedAt: new Date().toISOString(),
          state: { name: 'In Progress', type: 'started' },
          team: { id: 't1', key: 'ENG', name: 'Engineering' },
        },
      },
      userAId,
      { viewerId: 'u1', workspaceId: 'org-1', workspaceName: 'Acme' }
    );

    expect(urgentNotif).not.toBeNull();
    expect(urgentNotif!.id).toBe('linear:org-1:notif-1');
    expect(urgentNotif!.source).toBe('linear');
    expect(urgentNotif!.hasUrgencySignal).toBe(true);
    expect(urgentNotif!.mentionType).toBe('direct');
    expect(urgentNotif!.linearMetadata?.title).not.toContain('<b>');

    // Routine medium-priority status update must NOT be marked urgent
    const routineIssue = normalizeLinearAssignedIssue(
      {
        id: 'issue-2',
        identifier: 'ENG-102',
        title: 'Refactor button spacing',
        priority: 3,
        priorityLabel: 'Medium',
        dueDate: null,
        url: 'https://linear.app/acme/issue/ENG-102',
        updatedAt: new Date().toISOString(),
        state: { name: 'Backlog', type: 'backlog' },
      },
      userAId,
      { viewerId: 'u1', workspaceId: 'org-1', workspaceName: 'Acme' }
    );
    expect(routineIssue).not.toBeNull();
    expect(routineIssue!.hasUrgencySignal).toBe(false);
  });

  it('enforces read scope during OAuth exchange, handles refresh, and handles GraphQL 429/timeouts', async () => {
    const origId = env.LINEAR_CLIENT_ID;
    const origSecret = env.LINEAR_CLIENT_SECRET;
    (env as any).LINEAR_CLIENT_ID = 'linear-client-id';
    (env as any).LINEAR_CLIENT_SECRET = 'linear-client-secret';

    try {
      const adapter = new LinearAdapter({ requestTimeoutMs: 500 });

      const authUrl = adapter.getAuthorizationUrl(userAId, 'state-1', 'challenge-1');
      expect(authUrl).toContain('https://linear.app/oauth/authorize');
      expect(authUrl).toContain('scope=read');
      expect(authUrl).toContain('code_challenge=challenge-1');

      // Valid exchange + viewer query
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          mockFetchResponse(200, {
            access_token: 'lin-tok-1',
            refresh_token: 'lin-ref-1',
            expires_in: 3600,
            scope: LINEAR_READ_SCOPE,
          })
        )
        .mockResolvedValueOnce(
          mockFetchResponse(200, {
            data: {
              viewer: {
                id: 'viewer-1',
                name: 'Dev',
                email: 'dev@acme.dev',
                organization: { id: 'org-1', name: 'Acme Corp', urlKey: 'acme' },
              },
            },
          })
        );

      const tokens = await adapter.exchangeAuthorizationCode('code-1', undefined, 'verifier-1');
      expect(tokens.accessToken).toBe('lin-tok-1');
      expect(tokens.providerAccountId).toBe('viewer-1');
      expect(tokens.workspaceExternalId).toBe('org-1');
      expect(tokens.accountLabel).toBe('dev@acme.dev (Acme Corp)');

      // 429 rate limit
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockFetchResponse(429, { errors: [{ message: 'Rate limited' }] }, { 'Retry-After': '30' })
      );
      await expect(
        adapter.fetchIncrementalData(
          userAId,
          { accessToken: 'lin-tok-1', scopes: [LINEAR_READ_SCOPE] },
          new Date(Date.now() - 3600_000).toISOString()
        )
      ).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfterSeconds: 30 });

      // Request timeout
      const timeoutErr = new Error('Timed out');
      timeoutErr.name = 'TimeoutError';
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(timeoutErr);
      await expect(
        adapter.fetchIncrementalData(
          userAId,
          { accessToken: 'lin-tok-1', scopes: [LINEAR_READ_SCOPE] },
          new Date(Date.now() - 3600_000).toISOString()
        )
      ).rejects.toMatchObject({ code: 'PROVIDER_ERROR' });
    } finally {
      (env as any).LINEAR_CLIENT_ID = origId;
      (env as any).LINEAR_CLIENT_SECRET = origSecret;
    }
  });

  it('persists Linear events with deduplication, cursor advancement, pause/disconnect, and user isolation', async () => {
    const repo = new IntegrationsRepository(app.prisma);
    const mockLinear = new LinearAdapter();
    const service = new IntegrationsService(repo, { linear: mockLinear });

    await repo.upsertConnection({
      userId: userAId,
      provider: 'linear',
      providerAccountId: 'viewer-a',
      workspaceExternalId: 'org-a',
      accountLabel: 'alice@acme.dev (Acme)',
      accessToken: 'lin-access',
      refreshToken: 'lin-refresh',
      scopes: [LINEAR_READ_SCOPE],
      status: 'CONNECTED',
    });

    const nowIso = new Date().toISOString();
    vi.spyOn(mockLinear, 'fetchHistoricalData').mockResolvedValue({
      provider: 'linear',
      interruptions: [
        normalizeLinearNotification(
          {
            id: 'n-dedup-1',
            type: 'issueAssignedToYou',
            createdAt: nowIso,
            actor: { id: 'u2', email: 'pm@acme.dev' },
            issue: {
              id: 'iss-1',
              identifier: 'ENG-201',
              title: 'Fix payment webhook retries',
              priority: 1,
              priorityLabel: 'Urgent',
              url: 'https://linear.app/acme/issue/ENG-201',
              updatedAt: nowIso,
              state: { name: 'Todo', type: 'unstarted' },
            },
          },
          userAId,
          { viewerId: 'viewer-a', workspaceId: 'org-a', workspaceName: 'Acme' }
        )!,
      ],
      calendarBlocks: [],
      nextSyncToken: nowIso,
    });

    const first = await service.runHistoricalSync(userAId, 'linear', 'historical');
    expect(first.interruptionsCount).toBe(1);

    // Repeat sync deduplicates
    await service.runHistoricalSync(userAId, 'linear', 'historical');
    const saved = await app.prisma.event.findMany({
      where: { userId: userAId, source: 'Linear' },
    });
    expect(saved).toHaveLength(1);
    expect(saved[0].providerEventId).toBe('linear:org-a:n-dedup-1');

    // User B cannot access User A's Linear events
    const userBEvents = await app.inject({
      method: 'GET',
      url: '/api/v1/events?source=Linear',
      headers: { cookie: userBCookie },
    });
    expect(userBEvents.statusCode).toBe(200);
    expect(userBEvents.json().items).toHaveLength(0);

    // Pause and disconnect
    const pauseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/linear/pause',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
    expect(pauseRes.statusCode).toBe(200);

    const disconnectRes = await app.inject({
      method: 'DELETE',
      url: '/api/v1/integrations/linear',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
    expect(disconnectRes.statusCode).toBe(200);
    expect(await repo.findConnection(userAId, 'linear')).toBeNull();
  });

  it('Phase 10B.1: handles independent collection completion, MAX_PAGES/MAX_ITEMS resumption, same-timestamp overlap, and partial persistence failures', async () => {
    const adapter = new LinearAdapter();
    const baseMs = Date.now() - 60_000;
    const t0 = new Date(baseMs).toISOString();
    const tSame = new Date(baseMs + 5_000).toISOString();

    // 1. Notifications finishes on page 1 while assignedIssues spans 2 pages — notifications must NOT restart
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}'));
      const query = String(body.query || '');
      const vars = body.variables || {};
      if (query.includes('InterruptIqLinearNotifications')) {
        calls.push(`notif:${vars.after ?? 'null'}`);
        return mockFetchResponse(200, {
          data: {
            viewer: { id: 'v1', organization: { id: 'org1', name: 'Acme' } },
            notifications: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                {
                  id: 'n1',
                  type: 'issueMention',
                  createdAt: tSame,
                  issue: {
                    id: 'iss-n1',
                    identifier: 'ENG-1',
                    title: 'Notif 1',
                    priority: 2,
                    priorityLabel: 'High',
                    url: 'https://linear.app/acme/issue/ENG-1',
                    updatedAt: tSame,
                  },
                },
              ],
            },
          },
        });
      }
      calls.push(`issues:${vars.after ?? 'null'}`);
      if (!vars.after) {
        return mockFetchResponse(200, {
          data: {
            viewer: {
              id: 'v1',
              organization: { id: 'org1', name: 'Acme' },
              assignedIssues: {
                pageInfo: { hasNextPage: true, endCursor: 'iss-p2' },
                nodes: [
                  {
                    id: 'iss-a1',
                    identifier: 'ENG-2',
                    title: 'Issue A1',
                    priority: 3,
                    priorityLabel: 'Medium',
                    url: 'https://linear.app/acme/issue/ENG-2',
                    updatedAt: tSame,
                  },
                ],
              },
            },
          },
        });
      }
      return mockFetchResponse(200, {
        data: {
          viewer: {
            id: 'v1',
            organization: { id: 'org1', name: 'Acme' },
            assignedIssues: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                {
                  id: 'iss-a2',
                  identifier: 'ENG-3',
                  title: 'Issue A2 same timestamp',
                  priority: 3,
                  priorityLabel: 'Medium',
                  url: 'https://linear.app/acme/issue/ENG-3',
                  updatedAt: tSame,
                },
              ],
            },
          },
        },
      });
    });

    const res1 = await adapter.fetchHistoricalData(
      userAId,
      { accessToken: 'tok', scopes: [LINEAR_READ_SCOPE] },
      { start: t0, end: new Date().toISOString() }
    );
    expect(calls).toEqual(['notif:null', 'issues:null', 'issues:iss-p2']);
    expect(res1.partial).toBe(false);
    expect(res1.interruptions).toHaveLength(3);
    // Overlap window must be <= tSame so same-timestamp records are never skipped
    const nextState = JSON.parse(res1.nextSyncToken!);
    expect(Date.parse(nextState.since)).toBeLessThanOrEqual(Date.parse(tSame));

    // 2. > MAX_PAGES (5): resumes truncated sync cleanly from persisted continuation cursor
    let pageCounter = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}'));
      const query = String(body.query || '');
      const vars = body.variables || {};
      if (query.includes('InterruptIqLinearNotifications')) {
        pageCounter += 1;
        const hasMore = pageCounter < 7;
        return mockFetchResponse(200, {
          data: {
            viewer: { id: 'v1', organization: { id: 'org1', name: 'Acme' } },
            notifications: {
              pageInfo: { hasNextPage: hasMore, endCursor: hasMore ? `np-${pageCounter}` : null },
              nodes: [
                {
                  id: `n-pg-${pageCounter}`,
                  type: 'issueMention',
                  createdAt: new Date(baseMs + pageCounter * 1000).toISOString(),
                  issue: {
                    id: `iss-pg-${pageCounter}`,
                    identifier: `ENG-${pageCounter}`,
                    title: `Page ${pageCounter}`,
                    priority: 3,
                    priorityLabel: 'Medium',
                    url: `https://linear.app/acme/issue/ENG-${pageCounter}`,
                    updatedAt: new Date(baseMs + pageCounter * 1000).toISOString(),
                  },
                },
              ],
            },
          },
        });
      }
      return mockFetchResponse(200, {
        data: {
          viewer: {
            id: 'v1',
            organization: { id: 'org1', name: 'Acme' },
            assignedIssues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
          },
        },
      });
    });

    const truncRun = await adapter.fetchIncrementalData(
      userAId,
      { accessToken: 'tok', scopes: [LINEAR_READ_SCOPE] },
      t0
    );
    expect(truncRun.partial).toBe(true);
    expect(truncRun.interruptions).toHaveLength(5);
    const cont = JSON.parse(truncRun.nextSyncToken!);
    expect(cont.notificationsDone).toBe(false);
    expect(cont.notificationsCursor).toBe('np-5');

    const resumeRun = await adapter.fetchIncrementalData(
      userAId,
      { accessToken: 'tok', scopes: [LINEAR_READ_SCOPE] },
      truncRun.nextSyncToken!
    );
    expect(resumeRun.partial).toBe(false);
    expect(resumeRun.interruptions).toHaveLength(2);

    // 3. > MAX_ITEMS (150) within a single page triggers truncation and marks partial
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockFetchResponse(200, {
        data: {
          viewer: { id: 'v1', organization: { id: 'org1', name: 'Acme' } },
          notifications: {
            pageInfo: { hasNextPage: true, endCursor: 'after-150' },
            nodes: Array.from({ length: 160 }, (_, idx) => ({
              id: `bulk-${idx}`,
              type: 'issueMention',
              createdAt: tSame,
              issue: {
                id: `iss-bulk-${idx}`,
                identifier: `ENG-B${idx}`,
                title: `Bulk ${idx}`,
                priority: 3,
                priorityLabel: 'Medium',
                url: `https://linear.app/acme/issue/ENG-B${idx}`,
                updatedAt: tSame,
              },
            })),
          },
        },
      })
    );
    const maxItemsRun = await adapter.fetchIncrementalData(
      userAId,
      { accessToken: 'tok', scopes: [LINEAR_READ_SCOPE] },
      t0
    );
    expect(maxItemsRun.partial).toBe(true);
    expect(maxItemsRun.interruptions).toHaveLength(150);

    // 4. Partial persistence failure does NOT advance syncCursor
    const repo = new IntegrationsRepository(app.prisma);
    const mockLinear = new LinearAdapter();
    const service = new IntegrationsService(repo, { linear: mockLinear });
    await repo.upsertConnection({
      userId: userAId,
      provider: 'linear',
      providerAccountId: 'v1',
      workspaceExternalId: 'org1',
      accessToken: 'tok',
      scopes: [LINEAR_READ_SCOPE],
      status: 'CONNECTED',
      syncCursor: 'initial-cursor-untouched',
    });

    vi.spyOn(mockLinear, 'fetchIncrementalData').mockResolvedValueOnce({
      provider: 'linear',
      interruptions: [
        normalizeLinearNotification(
          {
            id: 'fail-persist-1',
            type: 'issueMention',
            createdAt: tSame,
            issue: {
              id: 'iss-fp',
              identifier: 'ENG-FP',
              title: 'Will fail persist',
              priority: 2,
              priorityLabel: 'High',
              url: 'https://linear.app/acme/issue/ENG-FP',
              updatedAt: tSame,
            },
          },
          userAId,
          { workspaceId: 'org1' }
        )!,
      ],
      calendarBlocks: [],
      nextSyncToken: 'should-not-persist',
      partial: false,
    });
    vi.spyOn(repo, 'persistNormalizedInterruptionWithDecision').mockRejectedValueOnce(
      new Error('Simulated DB write failure')
    );

    await expect(service.runHistoricalSync(userAId, 'linear', 'incremental')).rejects.toThrow(
      'Simulated DB write failure'
    );
    const afterFailConn = await repo.findConnection(userAId, 'linear');
    expect(afterFailConn?.syncCursor).toBe('initial-cursor-untouched');

    await app.inject({
      method: 'DELETE',
      url: '/api/v1/integrations/linear',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
  });
});
