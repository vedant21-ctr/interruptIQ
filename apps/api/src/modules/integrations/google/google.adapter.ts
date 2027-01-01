import {
  IntegrationAdapter,
  NormalizedSyncResult,
  OAuthTokens,
  ProviderIntegrationError,
} from '../integration.interface';
import { normalizeGoogleCalendarEvent, RawGoogleCalendarEventPayload } from './google.normalizer';
import { env } from '../../../config/env';
import { BadRequestError } from '../../../errors/app-error';

export class GoogleCalendarAdapter implements IntegrationAdapter {
  readonly providerId = 'google' as const;

  isConfigured(): boolean {
    return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  }

  getSetupInstructions(): string {
    return 'Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Google Cloud Console with Calendar API enabled (calendar.events.readonly scope) and matching OAuth redirect URI.';
  }

  private assertOAuthConfigured(): { clientId: string; clientSecret?: string } {
    const clientId = env.GOOGLE_CLIENT_ID;
    const clientSecret = env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      if (env.NODE_ENV === 'production' || !env.ALLOW_MOCK_INTEGRATIONS) {
        throw new BadRequestError(
          'Google Calendar OAuth is not configured on this server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.'
        );
      }
      return { clientId: clientId || 'mock-google-client-id', clientSecret };
    }
    return { clientId, clientSecret };
  }

  getAuthorizationUrl(userId: string, state: string, codeChallenge?: string): string {
    const { clientId } = this.assertOAuthConfigured();
    const redirectUri = `${env.APP_BASE_URL}/api/v1/integrations/google/callback`;
    const scopes = [
      'https://www.googleapis.com/auth/calendar.events.readonly',
      'https://www.googleapis.com/auth/userinfo.email',
    ].join(' ');

    let url =
      `https://accounts.google.com/o/oauth2/v2/auth` +
      `?client_id=${encodeURIComponent(clientId)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&response_type=code` +
      `&scope=${encodeURIComponent(scopes)}` +
      `&access_type=offline` +
      `&prompt=consent` +
      `&state=${encodeURIComponent(state)}`;

    if (codeChallenge) {
      url += `&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=S256`;
    }

    return url;
  }

  async exchangeAuthorizationCode(
    code: string,
    redirectUri?: string,
    codeVerifier?: string
  ): Promise<OAuthTokens> {
    const { clientId, clientSecret } = this.assertOAuthConfigured();

    if (!clientSecret) {
      return {
        accessToken: `mock-google-access-token-${Date.now()}`,
        refreshToken: `mock-google-refresh-token-${Date.now()}`,
        scopes: ['https://www.googleapis.com/auth/calendar.events.readonly'],
        providerAccountId: 'user@example.com',
        accountLabel: 'user@example.com (primary)',
      };
    }

    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri || `${env.APP_BASE_URL}/api/v1/integrations/google/callback`,
    });
    if (codeVerifier) {
      params.set('code_verifier', codeVerifier);
    }

    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
    });

    const data = (await response.json()) as any;
    if (!data.access_token) {
      const codeName =
        data.error === 'invalid_grant' ? 'REAUTHORIZATION_REQUIRED' : 'PROVIDER_ERROR';
      throw new ProviderIntegrationError(
        codeName,
        `Google OAuth code exchange failed: ${data.error_description || data.error || 'Unknown error'}`
      );
    }

    let accountEmail: string | undefined;
    try {
      const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${data.access_token}` },
      });
      if (userInfoRes.ok) {
        const userInfo = (await userInfoRes.json()) as any;
        accountEmail = userInfo.email || userInfo.id;
      }
    } catch {
      // Optional account identification lookup; token exchange still succeeded
    }

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      scopes: data.scope ? String(data.scope).split(' ').filter(Boolean) : [],
      providerAccountId: accountEmail || 'primary',
      accountLabel: accountEmail ? `${accountEmail} (primary)` : 'primary',
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<OAuthTokens> {
    const { clientId, clientSecret } = this.assertOAuthConfigured();

    if (!clientSecret) {
      return {
        accessToken: `mock-refreshed-google-token-${Date.now()}`,
        scopes: ['https://www.googleapis.com/auth/calendar.events.readonly'],
      };
    }

    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    });

    const data = (await response.json()) as any;
    if (!data.access_token) {
      const codeName =
        data.error === 'invalid_grant' ? 'REAUTHORIZATION_REQUIRED' : 'PROVIDER_ERROR';
      throw new ProviderIntegrationError(
        codeName,
        `Google token refresh failed: ${data.error_description || data.error || 'Unknown error'}`
      );
    }

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || refreshToken,
      expiresIn: data.expires_in,
      scopes: data.scope ? String(data.scope).split(' ').filter(Boolean) : [],
    };
  }

  async revokeConnection(accessToken: string): Promise<boolean> {
    if (accessToken.startsWith('mock-')) return true;

    try {
      const response = await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(accessToken)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        }
      );
      return response.ok;
    } catch {
      return false;
    }
  }

  private async fetchEventsPage(url: string, accessToken: string): Promise<any> {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (response.status === 401) {
      throw new ProviderIntegrationError(
        'REAUTHORIZATION_REQUIRED',
        'Google Calendar access token expired or revoked (401).'
      );
    }
    if (response.status === 410) {
      throw new ProviderIntegrationError(
        'INVALID_SYNC_TOKEN',
        'Google Calendar sync token expired (410 Gone); full resync required.'
      );
    }
    if (response.status === 429) {
      const retryAfter = parseInt(response.headers.get('retry-after') || '60', 10);
      throw new ProviderIntegrationError(
        'RATE_LIMITED',
        `Google Calendar rate limit exceeded; retry after ${retryAfter}s`,
        Number.isFinite(retryAfter) ? retryAfter : 60
      );
    }

    const data = (await response.json()) as any;
    if (data.error) {
      const reason = data.error?.errors?.[0]?.reason;
      if (reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded') {
        throw new ProviderIntegrationError(
          'RATE_LIMITED',
          `Google Calendar rate limit exceeded: ${data.error.message}`,
          60
        );
      }
      throw new ProviderIntegrationError(
        'PROVIDER_ERROR',
        `Google Calendar events list failed: ${data.error.message}`
      );
    }

    return data;
  }

  private processEventItems(
    rawEvents: RawGoogleCalendarEventPayload[],
    calendarId: string
  ): {
    calendarBlocks: NormalizedSyncResult['calendarBlocks'];
    deletedEventIds: string[];
  } {
    const calendarBlocks: NormalizedSyncResult['calendarBlocks'] = [];
    const deletedEventIds: string[] = [];

    for (const evt of rawEvents) {
      if (evt.status === 'cancelled') {
        deletedEventIds.push(`google:${calendarId}:${evt.id}`);
        continue;
      }
      const normalized = normalizeGoogleCalendarEvent(evt, calendarId);
      if (normalized) {
        calendarBlocks.push(normalized);
      }
    }

    return { calendarBlocks, deletedEventIds };
  }

  async fetchHistoricalData(
    userId: string,
    tokens: OAuthTokens,
    timeRange: { start: string; end: string },
    cursor?: string
  ): Promise<NormalizedSyncResult> {
    if (tokens.accessToken.startsWith('mock-')) {
      if (env.NODE_ENV === 'production' || !env.ALLOW_MOCK_INTEGRATIONS) {
        throw new ProviderIntegrationError(
          'REAUTHORIZATION_REQUIRED',
          'Mock Google tokens are not permitted when mock integrations are disabled.'
        );
      }
      const mockEvents: RawGoogleCalendarEventPayload[] = [
        {
          id: 'g-evt-1',
          summary: 'Sprint Planning Meeting',
          eventType: 'default',
          status: 'confirmed',
          start: { dateTime: timeRange.start },
          end: { dateTime: new Date(new Date(timeRange.start).getTime() + 3600000).toISOString() },
          attendees: [{ email: 'alice@corp.com' }, { email: 'bob@corp.com' }],
        },
        {
          id: 'g-evt-2',
          summary: 'Deep Focus Block',
          eventType: 'focusTime',
          status: 'confirmed',
          start: { dateTime: new Date(new Date(timeRange.end).getTime() - 7200000).toISOString() },
          end: { dateTime: timeRange.end },
          attendees: [],
        },
      ];

      const { calendarBlocks, deletedEventIds } = this.processEventItems(mockEvents, 'primary');
      return {
        provider: 'google',
        interruptions: [],
        calendarBlocks,
        deletedEventIds,
        nextSyncToken: 'mock-google-sync-token-1',
        partial: false,
        coverageNotes: 'Mock Google Calendar fixture dataset (test/dev mode only)',
      };
    }

    const calendarBlocks: NormalizedSyncResult['calendarBlocks'] = [];
    const deletedEventIds: string[] = [];
    let pageToken: string | undefined = cursor;
    let nextSyncToken: string | undefined;

    do {
      const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
      url.searchParams.set('timeMin', timeRange.start);
      url.searchParams.set('timeMax', timeRange.end);
      url.searchParams.set('singleEvents', 'true');
      url.searchParams.set('orderBy', 'startTime');
      url.searchParams.set('maxResults', '250');
      if (pageToken) url.searchParams.set('pageToken', pageToken);

      const data = await this.fetchEventsPage(url.toString(), tokens.accessToken);
      const processed = this.processEventItems(data.items || [], 'primary');
      calendarBlocks.push(...processed.calendarBlocks);
      deletedEventIds.push(...processed.deletedEventIds);

      pageToken = data.nextPageToken || undefined;
      if (data.nextSyncToken) {
        nextSyncToken = data.nextSyncToken;
      }
    } while (pageToken);

    return {
      provider: 'google',
      interruptions: [],
      calendarBlocks,
      deletedEventIds,
      nextSyncToken,
      partial: false,
      coverageNotes: `Synchronized primary Google Calendar (${calendarBlocks.length} active blocks)`,
    };
  }

  /**
   * Incremental sync using Google Calendar syncToken.
   * Per Google API constraints, timeMin/timeMax/orderBy/q MUST NOT be sent with syncToken.
   */
  async fetchIncrementalData(
    userId: string,
    tokens: OAuthTokens,
    syncToken: string
  ): Promise<NormalizedSyncResult> {
    if (tokens.accessToken.startsWith('mock-')) {
      return {
        provider: 'google',
        interruptions: [],
        calendarBlocks: [],
        deletedEventIds: [],
        nextSyncToken: syncToken,
        partial: false,
        coverageNotes: 'Mock Google Calendar incremental sync (no changes)',
      };
    }

    const calendarBlocks: NormalizedSyncResult['calendarBlocks'] = [];
    const deletedEventIds: string[] = [];
    let pageToken: string | undefined;
    let nextSyncToken: string | undefined = syncToken;

    do {
      const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
      url.searchParams.set('syncToken', syncToken);
      url.searchParams.set('singleEvents', 'true');
      url.searchParams.set('maxResults', '250');
      if (pageToken) url.searchParams.set('pageToken', pageToken);

      const data = await this.fetchEventsPage(url.toString(), tokens.accessToken);
      const processed = this.processEventItems(data.items || [], 'primary');
      calendarBlocks.push(...processed.calendarBlocks);
      deletedEventIds.push(...processed.deletedEventIds);

      pageToken = data.nextPageToken || undefined;
      if (data.nextSyncToken) {
        nextSyncToken = data.nextSyncToken;
      }
    } while (pageToken);

    return {
      provider: 'google',
      interruptions: [],
      calendarBlocks,
      deletedEventIds,
      nextSyncToken,
      partial: false,
      coverageNotes: `Incremental sync applied (${calendarBlocks.length} upserted, ${deletedEventIds.length} removed)`,
    };
  }
}
