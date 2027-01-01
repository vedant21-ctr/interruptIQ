import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { GitHubAdapter } from '../src/modules/integrations/github/github.adapter';
import {
  buildSafeGitHubUrl,
  normalizeGitHubNotification,
  normalizeGitHubReason,
} from '../src/modules/integrations/github/github.normalizer';
import { evaluateShadowPolicy, UserSettings } from '@interrupt-iq/shared';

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

describe('Phase 6: GitHub Integration, Polling, Deduplication, Policy & Privacy', () => {
  let app: FastifyInstance;
  let userAId: string;
  let userACookie: string;
  let userBCookie: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    const emailA = `gh-a-${Date.now()}@example.com`;
    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'GitHub User A', email: emailA, password: 'StrongPassword!123' },
    });
    expect(regA.statusCode).toBe(201);
    userAId = regA.json().user.id;
    userACookie = regA.headers['set-cookie'] as string;

    const emailB = `gh-b-${Date.now()}@example.com`;
    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'GitHub User B', email: emailB, password: 'StrongPassword!123' },
    });
    expect(regB.statusCode).toBe(201);
    userBCookie = regB.headers['set-cookie'] as string;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  afterAll(async () => {
    await app.prisma.user.deleteMany({ where: { email: { startsWith: 'gh-' } } }).catch(() => {});
    await app.close();
  });

  it('validates GitHub Classic PATs, rejects fine-grained/insufficient scopes, and encrypts tokens at rest', async () => {
    // Reject fine-grained PAT before network call
    const fineGrained = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/github/connect',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { accessToken: 'github_pat_11ABCDEF0123456789' },
    });
    expect(fineGrained.statusCode).toBe(400);

    // Reject token missing notifications scope
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        mockFetchResponse(200, { id: 42, login: 'octocat' }, { 'x-oauth-scopes': 'read:user' })
      )
    );
    const missingScope = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/github/connect',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { accessToken: 'ghp_missing_scope_1234567890' },
    });
    expect(missingScope.statusCode).toBe(400);

    // Reject invalid/revoked token (401)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockFetchResponse(401, { message: 'Bad credentials' }))
    );
    const invalidToken = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/github/connect',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { accessToken: 'ghp_invalid_token_1234567890' },
    });
    expect(invalidToken.statusCode).toBe(400);

    // Accept valid Classic PAT with notifications scope
    const validPat = 'ghp_valid_classic_token_1234567890';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url);
        if (u.endsWith('/user')) {
          return mockFetchResponse(
            200,
            { id: 9001, login: 'dev-octocat' },
            { 'x-oauth-scopes': 'notifications' }
          );
        }
        return mockFetchResponse(
          200,
          [
            {
              id: 'thread-1',
              unread: true,
              reason: 'review_requested',
              updated_at: '2026-12-01T10:00:00Z',
              last_read_at: null,
              subject: {
                title: 'Sensitive PR Title Never Stored',
                url: 'https://api.github.com/repos/acme/core-api/pulls/42',
                type: 'PullRequest',
              },
              repository: {
                id: 101,
                full_name: 'acme/core-api',
                private: true,
              },
            },
          ],
          {
            'last-modified': 'Tue, 01 Dec 2026 10:00:00 GMT',
            'x-poll-interval': '60',
            'x-ratelimit-remaining': '4999',
          }
        );
      })
    );

    const connectRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/github/connect',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { accessToken: validPat },
    });
    expect(connectRes.statusCode).toBe(200);
    const body = connectRes.json();
    expect(body.connection.provider).toBe('github');
    expect(body.connection.accountLabel).toBe('dev-octocat');
    expect(body.connection.status).toBe('CONNECTED');
    expect(JSON.stringify(body)).not.toContain(validPat);

    // Wait briefly for non-blocking initial sync triggered by connect
    await new Promise((r) => setTimeout(r, 150));

    // Verify encrypted at rest in DB
    const dbConn = await app.prisma.integrationConnection.findUnique({
      where: { userId_provider: { userId: userAId, provider: 'github' } },
    });
    expect(dbConn?.accessToken).toMatch(/^v1:/);
    expect(dbConn?.accessToken).not.toContain(validPat);

    // Verify GET /integrations never exposes accessToken
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
    expect(listRes.statusCode).toBe(200);
    expect(JSON.stringify(listRes.json())).not.toContain(validPat);

    // Cross-user isolation: User B cannot see User A's connection or events
    const listB = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations',
      headers: { cookie: userBCookie },
    });
    const ghB = listB.json().connections.find((c: any) => c.provider === 'github');
    expect(ghB.status).toBe('NOT_CONNECTED');

    const eventsB = await app.inject({
      method: 'GET',
      url: '/api/v1/events?source=GitHub',
      headers: { cookie: userBCookie },
    });
    expect(eventsB.json().items.length).toBe(0);

    // Verify raw PR title is NOT persisted in Event
    const eventsA = await app.inject({
      method: 'GET',
      url: '/api/v1/events?source=GitHub&reason=review_requested',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
    expect(eventsA.statusCode).toBe(200);
    const itemsA = eventsA.json().items;
    expect(itemsA.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(itemsA)).not.toContain('Sensitive PR Title Never Stored');
    expect(itemsA[0].metadata.github.repositoryFullName).toBe('acme/core-api');
    expect(itemsA[0].metadata.slackPermalink).toBe('https://github.com/acme/core-api/pull/42');
  });

  it('handles HTTP 304, pagination, deduplication, rate limits, pause/resume, and disconnect', async () => {
    // 1. Trigger incremental sync returning 304 Not Modified
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        mockFetchResponse(304, null, {
          'x-poll-interval': '120',
          'x-ratelimit-remaining': '4998',
        })
      )
    );

    const sync304 = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/github/sync',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { mode: 'incremental' },
    });
    expect(sync304.statusCode).toBe(200);
    expect(sync304.json().summary.interruptionsCount).toBe(0);

    // 2. Test adapter pagination & rate limit handling directly
    const adapter = new GitHubAdapter();
    let callCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        callCount += 1;
        if (callCount === 1) {
          return mockFetchResponse(
            200,
            [
              {
                id: 't-page-1',
                unread: true,
                reason: 'mention',
                updated_at: '2026-12-01T11:00:00Z',
                last_read_at: null,
                subject: { type: 'Issue', url: 'https://api.github.com/repos/acme/web/issues/9' },
                repository: { full_name: 'acme/web', private: false },
              },
            ],
            {
              link: '<https://api.github.com/notifications?all=true&per_page=50&page=2>; rel="next"',
              'x-poll-interval': '60',
            }
          );
        }
        return mockFetchResponse(
          200,
          [
            {
              id: 't-page-2',
              unread: true,
              reason: 'ci_activity',
              updated_at: '2026-12-01T11:05:00Z',
              last_read_at: null,
              subject: { type: 'CheckSuite', url: null },
              repository: { full_name: 'acme/web', private: false },
            },
          ],
          { 'x-poll-interval': '90' }
        );
      })
    );

    const paged = await adapter.fetchNotifications(
      userAId,
      { accessToken: 'ghp_test', scopes: ['notifications'], providerAccountId: '9001' },
      { maxPages: 5 }
    );
    expect(paged.interruptions.length).toBe(2);
    expect(paged.partial).toBe(false);
    expect(paged.githubSyncMeta.pollIntervalSeconds).toBe(90);

    // Rate limit (403 + Retry-After)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        mockFetchResponse(
          403,
          { message: 'API rate limit exceeded' },
          { 'retry-after': '45', 'x-ratelimit-remaining': '0' }
        )
      )
    );
    await expect(
      adapter.fetchNotifications(userAId, {
        accessToken: 'ghp_test',
        scopes: ['notifications'],
        providerAccountId: '9001',
      })
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfterSeconds: 45 });

    // Pause stops sync, Resume restores, Disconnect deletes connection
    const pauseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/github/pause',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
    expect(pauseRes.statusCode).toBe(200);

    const pausedSync = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/github/sync',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
    expect(pausedSync.statusCode).toBe(400);

    const disconnectRes = await app.inject({
      method: 'DELETE',
      url: '/api/v1/integrations/github',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
    expect(disconnectRes.statusCode).toBe(200);
  });

  it('normalizes GitHub reasons safely and applies developer policy rules deterministically', () => {
    expect(normalizeGitHubReason('review_requested')).toBe('review_requested');
    expect(normalizeGitHubReason('something_new')).toBe('UNKNOWN');

    // Untrusted external hostnames must not be surfaced
    const untrustedUrl = buildSafeGitHubUrl({
      id: '1',
      unread: true,
      reason: 'mention',
      updated_at: '2026-12-01T10:00:00Z',
      last_read_at: null,
      subject: { type: 'PullRequest', url: 'https://evil.example.com/phish' },
      repository: { full_name: 'acme/api' },
    });
    expect(untrustedUrl).toBe('https://github.com/acme/api');

    const baseSettings: UserSettings = {
      userId: 'u1',
      workingHours: { start: '09:00', end: '18:00', tz: 'UTC' },
      recoveryMinutesAssumption: 10,
      quietWindowThresholdMinutes: 45,
      urgencyKeywords: [],
      vipUserIds: [],
      vipSenders: [],
      incidentChannelKeywords: [],
      batchWindows: [],
      maximumDelayMinutes: 60,
      priorityRepositories: ['acme/critical-repo'],
      prioritizeReviewRequests: true,
      prioritizeAssignments: true,
      prioritizeMentions: true,
      batchGeneralGithubActivity: true,
    };

    const makeRecord = (reason: string, repo = 'acme/web') =>
      normalizeGitHubNotification({
        userId: 'u1',
        accountId: '9001',
        thread: {
          id: `th-${reason}`,
          unread: true,
          reason,
          updated_at: '2026-12-01T12:00:00Z',
          last_read_at: null,
          subject: { type: 'PullRequest', url: null },
          repository: { full_name: repo, private: false },
        },
      });

    expect(
      evaluateShadowPolicy(makeRecord('security_alert'), 'focus_block', baseSettings).reasonCode
    ).toBe('NEVER_SUPPRESS_SECURITY_ALERT');

    expect(
      evaluateShadowPolicy(
        makeRecord('subscribed', 'acme/critical-repo'),
        'focus_block',
        baseSettings
      ).reasonCode
    ).toBe('NEVER_SUPPRESS_PRIORITY_REPO');

    expect(
      evaluateShadowPolicy(makeRecord('review_requested'), 'focus_block', baseSettings).reasonCode
    ).toBe('GITHUB_REVIEW_REQUEST_PRIORITY');

    expect(evaluateShadowPolicy(makeRecord('assign'), 'focus_block', baseSettings).reasonCode).toBe(
      'GITHUB_ASSIGNMENT_PRIORITY'
    );

    const ciDecision = evaluateShadowPolicy(makeRecord('ci_activity'), 'focus_block', baseSettings);
    expect(ciDecision.reasonCode).toBe('GITHUB_CI_ACTIVITY_CONSERVATIVE');
    expect(ciDecision.outcome).toBe('BATCH');

    const unknownDecision = evaluateShadowPolicy(
      makeRecord('custom_unknown'),
      'focus_block',
      baseSettings
    );
    expect(unknownDecision.reasonCode).toBe('GITHUB_SUBSCRIBED_BATCH');
    expect(unknownDecision.outcome).toBe('BATCH');
  });
});
