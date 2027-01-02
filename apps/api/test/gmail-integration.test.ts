import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import {
  GmailAdapter,
  GMAIL_METADATA_SCOPE,
} from '../src/modules/integrations/gmail/gmail.adapter';
import { normalizeGmailMessage } from '../src/modules/integrations/gmail/gmail.normalizer';
import { IntegrationsRepository } from '../src/modules/integrations/integrations.repository';
import { IntegrationsService } from '../src/modules/integrations/integrations.service';
import { ProviderIntegrationError } from '../src/modules/integrations/integration.interface';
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

describe('Phase 10A: Gmail Integration, Metadata Sync, History Recovery & Privacy', () => {
  let app: FastifyInstance;
  let userAId: string;
  let userACookie: string;
  let userBCookie: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    const emailA = `gmail-a-${Date.now()}@example.com`;
    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'Gmail User A', email: emailA, password: 'StrongPassword!123' },
    });
    expect(regA.statusCode).toBe(201);
    userAId = regA.json().user.id;
    userACookie = regA.headers['set-cookie'] as string;

    const emailB = `gmail-b-${Date.now()}@example.com`;
    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'Gmail User B', email: emailB, password: 'StrongPassword!123' },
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

  it('normalizes Gmail metadata safely, skips SPAM/TRASH/SENT-only, and sanitizes HTML', () => {
    const spam = normalizeGmailMessage(
      {
        id: 'm-spam',
        labelIds: ['SPAM', 'UNREAD'],
        payload: { headers: [{ name: 'From', value: 'spam@bad.example' }] },
      },
      userAId,
      'alice@example.com'
    );
    expect(spam).toBeNull();

    const sentOnly = normalizeGmailMessage(
      {
        id: 'm-sent',
        labelIds: ['SENT'],
        payload: { headers: [{ name: 'From', value: 'alice@example.com' }] },
      },
      userAId,
      'alice@example.com'
    );
    expect(sentOnly).toBeNull();

    const valid = normalizeGmailMessage(
      {
        id: 'm-101',
        threadId: 'thread-99',
        labelIds: ['INBOX', 'UNREAD', 'IMPORTANT', 'CATEGORY_PERSONAL'],
        internalDate: String(Date.now()),
        payload: {
          headers: [
            { name: 'From', value: 'Security Team <sec@company.com>' },
            {
              name: 'Subject',
              value: '<script>alert(1)</script> Urgent security alert: rotate key',
            },
          ],
        },
      },
      userAId,
      'alice@example.com'
    );

    expect(valid).not.toBeNull();
    expect(valid!.id).toBe('gmail:alice@example.com:m-101');
    expect(valid!.source).toBe('email');
    expect(valid!.senderId).toBe('sec@company.com');
    expect(valid!.hasUrgencySignal).toBe(true);
    expect(valid!.isIncidentChannel).toBe(true);
    expect(valid!.gmailMetadata?.subject).not.toContain('<script>');
    expect(valid!.gmailMetadata?.threadId).toBe('thread-99');
  });

  it('enforces gmail.metadata scope during OAuth code exchange and supports token refresh', async () => {
    const origId = env.GOOGLE_CLIENT_ID;
    const origSecret = env.GOOGLE_CLIENT_SECRET;
    (env as any).GOOGLE_CLIENT_ID = 'test-google-client-id';
    (env as any).GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

    try {
      const adapter = new GmailAdapter();

      // Missing gmail.metadata scope must be rejected
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockFetchResponse(200, {
          access_token: 'tok-no-gmail',
          scope: 'https://www.googleapis.com/auth/userinfo.email',
        })
      );
      await expect(adapter.exchangeAuthorizationCode('code-1')).rejects.toMatchObject({
        code: 'REAUTHORIZATION_REQUIRED',
      });

      // Valid exchange with gmail.metadata scope + profile lookup
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          mockFetchResponse(200, {
            access_token: 'tok-valid',
            refresh_token: 'ref-valid',
            expires_in: 3600,
            scope: `${GMAIL_METADATA_SCOPE} https://www.googleapis.com/auth/userinfo.email`,
          })
        )
        .mockResolvedValueOnce(
          mockFetchResponse(200, {
            emailAddress: 'dev@example.com',
            historyId: '5001',
          })
        );

      const tokens = await adapter.exchangeAuthorizationCode('code-2');
      expect(tokens.accessToken).toBe('tok-valid');
      expect(tokens.refreshToken).toBe('ref-valid');
      expect(tokens.providerAccountId).toBe('dev@example.com');
      expect(tokens.scopes).toContain(GMAIL_METADATA_SCOPE);

      // Token refresh invalid_grant -> REAUTHORIZATION_REQUIRED
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockFetchResponse(400, { error: 'invalid_grant', error_description: 'Token revoked' })
      );
      await expect(adapter.refreshAccessToken('ref-valid')).rejects.toMatchObject({
        code: 'REAUTHORIZATION_REQUIRED',
      });
    } finally {
      (env as any).GOOGLE_CLIENT_ID = origId;
      (env as any).GOOGLE_CLIENT_SECRET = origSecret;
    }
  });

  it('performs bounded initial sync without q parameter, incremental History sync, and handles 404/429', async () => {
    const adapter = new GmailAdapter();
    const nowMs = Date.now();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      // 1. profile
      .mockResolvedValueOnce(
        mockFetchResponse(200, { emailAddress: 'dev@example.com', historyId: '900' })
      )
      // 2. messages.list page 1
      .mockResolvedValueOnce(
        mockFetchResponse(200, {
          messages: [{ id: 'msg-1', threadId: 't-1' }],
          nextPageToken: 'page-2',
        })
      )
      // 3. messages.get msg-1
      .mockResolvedValueOnce(
        mockFetchResponse(200, {
          id: 'msg-1',
          threadId: 't-1',
          historyId: '905',
          internalDate: String(nowMs - 60_000),
          labelIds: ['INBOX', 'UNREAD', 'IMPORTANT'],
          payload: {
            headers: [
              { name: 'From', value: 'lead@example.com' },
              { name: 'Subject', value: 'Please review deployment checklist before 5 PM' },
            ],
          },
        })
      )
      // 4. messages.list page 2
      .mockResolvedValueOnce(
        mockFetchResponse(200, {
          messages: [{ id: 'msg-2', threadId: 't-1' }],
        })
      )
      // 5. messages.get msg-2
      .mockResolvedValueOnce(
        mockFetchResponse(200, {
          id: 'msg-2',
          threadId: 't-1',
          historyId: '906',
          internalDate: String(nowMs - 120_000),
          labelIds: ['INBOX', 'CATEGORY_UPDATES'],
          payload: {
            headers: [
              { name: 'From', value: 'ci@example.com' },
              { name: 'Subject', value: 'Build #442 succeeded' },
            ],
          },
        })
      );

    const hist = await adapter.fetchHistoricalData(
      userAId,
      { accessToken: 'tok', scopes: [GMAIL_METADATA_SCOPE], providerAccountId: 'dev@example.com' },
      {
        start: new Date(nowMs - 24 * 60 * 60 * 1000).toISOString(),
        end: new Date(nowMs).toISOString(),
      }
    );

    expect(hist.interruptions).toHaveLength(2);
    expect(hist.nextSyncToken).toBe('900');
    // Verify `q=` is never passed when using gmail.metadata scope
    const listUrls = fetchSpy.mock.calls
      .map((c) => String(c[0]))
      .filter((u) => u.includes('/messages?'));
    expect(listUrls.length).toBeGreaterThan(0);
    for (const u of listUrls) {
      expect(u).not.toContain('q=');
    }

    // Incremental history sync
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockFetchResponse(200, {
          historyId: '920',
          history: [
            {
              id: '910',
              messagesAdded: [{ message: { id: 'msg-3' } }, { message: { id: 'msg-3' } }],
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        mockFetchResponse(200, {
          id: 'msg-3',
          threadId: 't-3',
          internalDate: String(nowMs),
          labelIds: ['INBOX', 'UNREAD'],
          payload: {
            headers: [
              { name: 'From', value: 'ops@example.com' },
              { name: 'Subject', value: 'ASAP: Incident response needed' },
            ],
          },
        })
      );

    const inc = await adapter.fetchIncrementalData(
      userAId,
      { accessToken: 'tok', scopes: [GMAIL_METADATA_SCOPE], providerAccountId: 'dev@example.com' },
      '906'
    );
    expect(inc.interruptions).toHaveLength(1);
    expect(inc.nextSyncToken).toBe('920');

    // 404 expired historyId -> INVALID_SYNC_TOKEN
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockFetchResponse(404, { error: { message: 'Not Found' } })
    );
    await expect(
      adapter.fetchIncrementalData(
        userAId,
        { accessToken: 'tok', scopes: [GMAIL_METADATA_SCOPE] },
        '1'
      )
    ).rejects.toMatchObject({ code: 'INVALID_SYNC_TOKEN' });

    // 429 rate limit -> RATE_LIMITED with Retry-After
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockFetchResponse(429, { error: { message: 'Rate limit' } }, { 'Retry-After': '45' })
    );
    await expect(
      adapter.fetchIncrementalData(
        userAId,
        { accessToken: 'tok', scopes: [GMAIL_METADATA_SCOPE] },
        '920'
      )
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfterSeconds: 45 });
  });

  it('persists Gmail events with deduplication, invalid-cursor recovery, pause/disconnect, and user isolation', async () => {
    const repo = new IntegrationsRepository(app.prisma);
    const mockGmail = new GmailAdapter();
    const service = new IntegrationsService(repo, { gmail: mockGmail });

    // Keep Google Calendar independent
    await repo.upsertConnection({
      userId: userAId,
      provider: 'google',
      providerAccountId: 'cal@example.com',
      accountLabel: 'cal@example.com (Calendar)',
      accessToken: 'cal-access',
      refreshToken: 'cal-refresh',
      scopes: ['https://www.googleapis.com/auth/calendar.events.readonly'],
      status: 'CONNECTED',
    });

    await repo.upsertConnection({
      userId: userAId,
      provider: 'gmail',
      providerAccountId: 'mail@example.com',
      accountLabel: 'mail@example.com (Gmail)',
      accessToken: 'gmail-access',
      refreshToken: 'gmail-refresh',
      scopes: [GMAIL_METADATA_SCOPE],
      status: 'CONNECTED',
      syncCursor: 'old-expired-cursor',
    });

    const incSpy = vi
      .spyOn(mockGmail, 'fetchIncrementalData')
      .mockRejectedValueOnce(new ProviderIntegrationError('INVALID_SYNC_TOKEN', 'History expired'));
    const histSpy = vi.spyOn(mockGmail, 'fetchHistoricalData').mockResolvedValue({
      provider: 'gmail',
      interruptions: [
        normalizeGmailMessage(
          {
            id: 'persist-1',
            threadId: 'thread-shared',
            internalDate: String(Date.now()),
            labelIds: ['INBOX', 'UNREAD', 'IMPORTANT'],
            payload: {
              headers: [
                { name: 'From', value: 'cto@example.com' },
                { name: 'Subject', value: 'Urgent production review' },
              ],
            },
          },
          userAId,
          'mail@example.com'
        )!,
      ],
      calendarBlocks: [],
      nextSyncToken: 'cursor-100',
    });

    const firstSync = await service.runHistoricalSync(userAId, 'gmail', 'incremental');
    expect(incSpy).toHaveBeenCalledTimes(1);
    expect(histSpy).toHaveBeenCalledTimes(1);
    expect(firstSync.interruptionsCount).toBe(1);

    // Repeat sync with same message ID must deduplicate
    await service.runHistoricalSync(userAId, 'gmail', 'historical');

    const userAEvents = await app.prisma.event.findMany({
      where: { userId: userAId, source: 'Gmail' },
    });
    expect(userAEvents).toHaveLength(1);
    expect(userAEvents[0].providerEventId).toBe('gmail:mail@example.com:persist-1');

    // User B cannot see User A's Gmail events
    const userBEventsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/events?source=Gmail',
      headers: { cookie: userBCookie },
    });
    expect(userBEventsRes.statusCode).toBe(200);
    expect(userBEventsRes.json().items).toHaveLength(0);

    // Pause, resume, disconnect Gmail without affecting Google Calendar
    const pauseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/gmail/pause',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
    expect(pauseRes.statusCode).toBe(200);

    const calConn = await repo.findConnection(userAId, 'google');
    expect(calConn?.status).toBe('CONNECTED');

    const disconnectRes = await app.inject({
      method: 'DELETE',
      url: '/api/v1/integrations/gmail',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
    expect(disconnectRes.statusCode).toBe(200);
    expect(await repo.findConnection(userAId, 'gmail')).toBeNull();
    expect(await repo.findConnection(userAId, 'google')).not.toBeNull();
  });

  it('skips deleted messages (404), enforces request timeouts, bounds incremental pagination, and avoids revoking sibling Google Calendar', async () => {
    const adapter = new GmailAdapter({ requestTimeoutMs: 500 });
    const nowMs = Date.now();

    // 1. Deleted message (404 on messages.get) is skipped without INVALID_SYNC_TOKEN
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockFetchResponse(200, { emailAddress: 'dev@example.com', historyId: '1000' })
      )
      .mockResolvedValueOnce(
        mockFetchResponse(200, {
          messages: [{ id: 'deleted-msg' }, { id: 'kept-msg' }],
        })
      )
      .mockResolvedValueOnce(mockFetchResponse(404, { error: { message: 'Not Found' } }))
      .mockResolvedValueOnce(
        mockFetchResponse(200, {
          id: 'kept-msg',
          threadId: 't-kept',
          internalDate: String(nowMs),
          labelIds: ['INBOX'],
          payload: {
            headers: [
              { name: 'From', value: 'peer@example.com' },
              { name: 'Subject', value: 'Kept message' },
            ],
          },
        })
      );

    const hist = await adapter.fetchHistoricalData(
      userAId,
      { accessToken: 'tok', scopes: [GMAIL_METADATA_SCOPE] },
      {
        start: new Date(nowMs - 3600_000).toISOString(),
        end: new Date(nowMs).toISOString(),
      }
    );
    expect(hist.interruptions).toHaveLength(1);
    expect(hist.nextSyncToken).toBe('1000');

    // 2. HTTP request timeout surfaces as PROVIDER_ERROR
    const timeoutErr = new Error('The operation was aborted due to timeout');
    timeoutErr.name = 'TimeoutError';
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(timeoutErr);
    await expect(
      adapter.fetchIncrementalData(
        userAId,
        { accessToken: 'tok', scopes: [GMAIL_METADATA_SCOPE] },
        '1000'
      )
    ).rejects.toMatchObject({ code: 'PROVIDER_ERROR' });

    // 3. Incremental pagination caps at MAX_INCREMENTAL_PAGES (10) and marks partial without advancing cursor
    const fetchIncSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      mockFetchResponse(200, {
        historyId: '2000',
        history: [{ messagesAdded: [{ message: { id: 'dup-msg' } }] }],
        nextPageToken: 'always-more',
      })
    );
    // 10 history pages + 1 metadata fetch for 'dup-msg'
    const cappedInc = await adapter.fetchIncrementalData(
      userAId,
      { accessToken: 'tok', scopes: [GMAIL_METADATA_SCOPE] },
      '1000'
    );
    expect(cappedInc.partial).toBe(true);
    expect(cappedInc.nextSyncToken).toBeUndefined();
    expect(fetchIncSpy).toHaveBeenCalledTimes(11);

    // 4. Local disconnect of Gmail must NOT revoke Google Calendar when sibling 'google' connection is active
    const repo = new IntegrationsRepository(app.prisma);
    const mockGmail = new GmailAdapter();
    const revokeSpy = vi.spyOn(mockGmail, 'revokeConnection').mockResolvedValue(true);
    const service = new IntegrationsService(repo, { gmail: mockGmail });

    await repo.upsertConnection({
      userId: userAId,
      provider: 'google',
      providerAccountId: 'cal@example.com',
      accessToken: 'cal-tok',
      scopes: ['https://www.googleapis.com/auth/calendar.events.readonly'],
      status: 'CONNECTED',
    });
    await repo.upsertConnection({
      userId: userAId,
      provider: 'gmail',
      providerAccountId: 'mail@example.com',
      accessToken: 'mail-tok',
      scopes: [GMAIL_METADATA_SCOPE],
      status: 'CONNECTED',
    });

    await service.disconnectIntegration(userAId, 'gmail');
    expect(revokeSpy).not.toHaveBeenCalled();

    // Disconnecting the last Google-backed connection ('google') CAN revoke
    const mockGoogle = { revokeConnection: vi.fn().mockResolvedValue(true) } as any;
    const serviceWithGoogle = new IntegrationsService(repo, { google: mockGoogle });
    await serviceWithGoogle.disconnectIntegration(userAId, 'google');
    expect(mockGoogle.revokeConnection).toHaveBeenCalledWith('cal-tok');
  });

  it('skips deleted messages (404), enforces request timeouts, bounds incremental pagination, and avoids revoking sibling Google Calendar', async () => {
    const adapter = new GmailAdapter({ requestTimeoutMs: 500 });
    const nowMs = Date.now();

    // 1. Deleted message (404 on messages.get) is skipped without INVALID_SYNC_TOKEN
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockFetchResponse(200, { emailAddress: 'dev@example.com', historyId: '1000' })
      )
      .mockResolvedValueOnce(
        mockFetchResponse(200, {
          messages: [{ id: 'deleted-msg' }, { id: 'kept-msg' }],
        })
      )
      .mockResolvedValueOnce(mockFetchResponse(404, { error: { message: 'Not Found' } }))
      .mockResolvedValueOnce(
        mockFetchResponse(200, {
          id: 'kept-msg',
          threadId: 't-kept',
          internalDate: String(nowMs),
          labelIds: ['INBOX'],
          payload: {
            headers: [
              { name: 'From', value: 'peer@example.com' },
              { name: 'Subject', value: 'Kept message' },
            ],
          },
        })
      );

    const hist = await adapter.fetchHistoricalData(
      userAId,
      { accessToken: 'tok', scopes: [GMAIL_METADATA_SCOPE] },
      {
        start: new Date(nowMs - 3600_000).toISOString(),
        end: new Date(nowMs).toISOString(),
      }
    );
    expect(hist.interruptions).toHaveLength(1);
    expect(hist.nextSyncToken).toBe('1000');

    // 2. HTTP request timeout surfaces as PROVIDER_ERROR
    const timeoutErr = new Error('The operation was aborted due to timeout');
    timeoutErr.name = 'TimeoutError';
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(timeoutErr);
    await expect(
      adapter.fetchIncrementalData(
        userAId,
        { accessToken: 'tok', scopes: [GMAIL_METADATA_SCOPE] },
        '1000'
      )
    ).rejects.toMatchObject({ code: 'PROVIDER_ERROR' });

    // 3. Incremental pagination caps at MAX_INCREMENTAL_PAGES (10) and marks partial without advancing cursor
    const fetchIncSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      mockFetchResponse(200, {
        historyId: '2000',
        history: [{ messagesAdded: [{ message: { id: 'dup-msg' } }] }],
        nextPageToken: 'always-more',
      })
    );
    // 10 history pages + 1 metadata fetch for 'dup-msg'
    const cappedInc = await adapter.fetchIncrementalData(
      userAId,
      { accessToken: 'tok', scopes: [GMAIL_METADATA_SCOPE] },
      '1000'
    );
    expect(cappedInc.partial).toBe(true);
    expect(cappedInc.nextSyncToken).toBeUndefined();
    expect(fetchIncSpy).toHaveBeenCalledTimes(11);

    // 4. Local disconnect of Gmail must NOT revoke Google Calendar when sibling 'google' connection is active
    const repo = new IntegrationsRepository(app.prisma);
    const mockGmail = new GmailAdapter();
    const revokeSpy = vi.spyOn(mockGmail, 'revokeConnection').mockResolvedValue(true);
    const service = new IntegrationsService(repo, { gmail: mockGmail });

    await repo.upsertConnection({
      userId: userAId,
      provider: 'google',
      providerAccountId: 'cal@example.com',
      accessToken: 'cal-tok',
      scopes: ['https://www.googleapis.com/auth/calendar.events.readonly'],
      status: 'CONNECTED',
    });
    await repo.upsertConnection({
      userId: userAId,
      provider: 'gmail',
      providerAccountId: 'mail@example.com',
      accessToken: 'mail-tok',
      scopes: [GMAIL_METADATA_SCOPE],
      status: 'CONNECTED',
    });

    await service.disconnectIntegration(userAId, 'gmail');
    expect(revokeSpy).not.toHaveBeenCalled();

    // Disconnecting the last Google-backed connection ('google') CAN revoke
    const mockGoogle = { revokeConnection: vi.fn().mockResolvedValue(true) } as any;
    const serviceWithGoogle = new IntegrationsService(repo, { google: mockGoogle });
    await serviceWithGoogle.disconnectIntegration(userAId, 'google');
    expect(mockGoogle.revokeConnection).toHaveBeenCalledWith('cal-tok');
  });
});
