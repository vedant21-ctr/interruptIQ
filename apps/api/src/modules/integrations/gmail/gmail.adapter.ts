import {
  IntegrationAdapter,
  NormalizedSyncResult,
  OAuthTokens,
  ProviderIntegrationError,
} from '../integration.interface';
import { normalizeGmailMessage, RawGmailMessage } from './gmail.normalizer';
import { env } from '../../../config/env';
import { BadRequestError } from '../../../errors/app-error';

export const GMAIL_METADATA_SCOPE = 'https://www.googleapis.com/auth/gmail.metadata';
export const GOOGLE_USERINFO_EMAIL_SCOPE = 'https://www.googleapis.com/auth/userinfo.email';
const MAX_INITIAL_MESSAGES = 100;
const LIST_PAGE_SIZE = 50;

export class GmailAdapter implements IntegrationAdapter {
  readonly providerId = 'gmail' as const;

  isConfigured(): boolean {
    return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  }

  getSetupInstructions(): string {
    return (
      'Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Google Cloud Console with the Gmail API enabled, ' +
      `the ${GMAIL_METADATA_SCOPE} read-only metadata scope, and redirect URI ` +
      `${env.APP_BASE_URL}/api/v1/integrations/gmail/callback.`
    );
  }

  private assertOAuthConfigured(): { clientId: string; clientSecret?: string } {
    const clientId = env.GOOGLE_CLIENT_ID;
    const clientSecret = env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      if (env.NODE_ENV === 'production' || !env.ALLOW_MOCK_INTEGRATIONS) {
        throw new BadRequestError(
          'Gmail OAuth is not configured on this server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.'
        );
      }
      return { clientId: clientId || 'mock-google-client-id', clientSecret };
    }
    return { clientId, clientSecret };
  }

  getAuthorizationUrl(_userId: string, state: string, codeChallenge?: string): string {
    const { clientId } = this.assertOAuthConfigured();
    const redirectUri = `${env.APP_BASE_URL}/api/v1/integrations/gmail/callback`;
    const scopes = [GMAIL_METADATA_SCOPE, GOOGLE_USERINFO_EMAIL_SCOPE].join(' ');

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
        accessToken: `mock-gmail-access-token-${Date.now()}`,
        refreshToken: `mock-gmail-refresh-token-${Date.now()}`,
        scopes: [GMAIL_METADATA_SCOPE, GOOGLE_USERINFO_EMAIL_SCOPE],
        providerAccountId: 'user@example.com',
        accountLabel: 'user@example.com (Gmail)',
      };
    }

    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri || `${env.APP_BASE_URL}/api/v1/integrations/gmail/callback`,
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
        `Gmail OAuth exchange failed: ${data.error_description || data.error || 'Unknown error'}`
      );
    }

    const grantedScopes =
      typeof data.scope === 'string'
        ? data.scope.split(/\s+/).filter(Boolean)
        : [GMAIL_METADATA_SCOPE];

    if (typeof data.scope === 'string' && !grantedScopes.includes(GMAIL_METADATA_SCOPE)) {
      throw new ProviderIntegrationError(
        'REAUTHORIZATION_REQUIRED',
        'Gmail metadata read-only permission (gmail.metadata) was not granted.'
      );
    }

    let providerAccountId: string | undefined;
    let accountLabel: string | undefined;
    try {
      const profileRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
        headers: { Authorization: `Bearer ${data.access_token}` },
      });
      if (profileRes.ok) {
        const profile = (await profileRes.json()) as any;
        if (profile.emailAddress) {
          providerAccountId = profile.emailAddress;
          accountLabel = `${profile.emailAddress} (Gmail)`;
        }
      }
    } catch {
      // Fallback to userinfo if profile endpoint is temporarily unreachable
    }

    if (!providerAccountId) {
      try {
        const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${data.access_token}` },
        });
        if (userRes.ok) {
          const userInfo = (await userRes.json()) as any;
          if (userInfo.email) {
            providerAccountId = userInfo.email;
            accountLabel = `${userInfo.email} (Gmail)`;
          }
        }
      } catch {
        // Non-fatal
      }
    }

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : undefined,
      scopes: grantedScopes,
      providerAccountId,
      accountLabel,
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<OAuthTokens> {
    const { clientId, clientSecret } = this.assertOAuthConfigured();
    if (!clientSecret) {
      return {
        accessToken: `mock-gmail-access-token-${Date.now()}`,
        refreshToken,
        scopes: [GMAIL_METADATA_SCOPE, GOOGLE_USERINFO_EMAIL_SCOPE],
      };
    }

    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });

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
        `Gmail token refresh failed: ${data.error_description || data.error || 'Unknown error'}`
      );
    }

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || refreshToken,
      expiresIn: data.expires_in,
      expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : undefined,
      scopes:
        typeof data.scope === 'string'
          ? data.scope.split(/\s+/).filter(Boolean)
          : [GMAIL_METADATA_SCOPE],
    };
  }

  async revokeConnection(accessToken: string): Promise<boolean> {
    if (!env.GOOGLE_CLIENT_SECRET) return true;
    try {
      const res = await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(accessToken)}`,
        { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  private async gmailGet<T>(url: string, accessToken: string): Promise<T> {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (res.status === 401) {
      throw new ProviderIntegrationError(
        'REAUTHORIZATION_REQUIRED',
        'Gmail access token expired or revoked.'
      );
    }
    if (res.status === 404) {
      throw new ProviderIntegrationError(
        'INVALID_SYNC_TOKEN',
        'Gmail historyId cursor expired or not found; full resync required.'
      );
    }
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get('retry-after')) || 60;
      throw new ProviderIntegrationError(
        'RATE_LIMITED',
        'Gmail API rate limit exceeded',
        retryAfter
      );
    }

    const data = (await res.json()) as any;
    if (!res.ok) {
      const reason = data?.error?.errors?.[0]?.reason || '';
      if (
        res.status === 403 &&
        (reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded')
      ) {
        const retryAfter = Number(res.headers.get('retry-after')) || 60;
        throw new ProviderIntegrationError(
          'RATE_LIMITED',
          'Gmail API quota rate limit exceeded',
          retryAfter
        );
      }
      if (res.status === 403 && reason === 'insufficientPermissions') {
        throw new ProviderIntegrationError(
          'REAUTHORIZATION_REQUIRED',
          'Gmail metadata permission is missing; please reconnect Gmail.'
        );
      }
      throw new ProviderIntegrationError(
        'PROVIDER_ERROR',
        `Gmail API error (${res.status}): ${data?.error?.message || 'Request failed'}`
      );
    }

    return data as T;
  }

  private async fetchMessageMetadata(
    messageId: string,
    accessToken: string
  ): Promise<RawGmailMessage> {
    const url =
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}` +
      `?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`;
    return this.gmailGet<RawGmailMessage>(url, accessToken);
  }

  async fetchHistoricalData(
    userId: string,
    tokens: OAuthTokens,
    timeRange: { start: string; end: string },
    cursor?: string
  ): Promise<NormalizedSyncResult> {
    const startMs = new Date(timeRange.start).getTime();
    const profile = await this.gmailGet<{ emailAddress?: string; historyId?: string }>(
      'https://gmail.googleapis.com/gmail/v1/users/me/profile',
      tokens.accessToken
    );

    const accountId = tokens.providerAccountId || profile.emailAddress || 'me';
    const interruptions: NormalizedSyncResult['interruptions'] = [];

    let pageToken: string | undefined = cursor;
    let fetchedCount = 0;
    let reachedOlderThanWindow = false;
    let highestHistoryId = profile.historyId;

    do {
      // Note: gmail.metadata scope strictly forbids the `q` parameter on messages.list.
      let listUrl =
        `https://gmail.googleapis.com/gmail/v1/users/me/messages` +
        `?maxResults=${LIST_PAGE_SIZE}&includeSpamTrash=false`;
      if (pageToken) {
        listUrl += `&pageToken=${encodeURIComponent(pageToken)}`;
      }

      const listData = await this.gmailGet<{
        messages?: Array<{ id: string; threadId?: string }>;
        nextPageToken?: string;
      }>(listUrl, tokens.accessToken);

      const batch = listData.messages || [];
      if (batch.length === 0) {
        pageToken = undefined;
        break;
      }

      for (const item of batch) {
        if (fetchedCount >= MAX_INITIAL_MESSAGES) break;
        const raw = await this.fetchMessageMetadata(item.id, tokens.accessToken);
        fetchedCount += 1;

        if (
          raw.historyId &&
          (!highestHistoryId || BigInt(raw.historyId) > BigInt(highestHistoryId))
        ) {
          highestHistoryId = raw.historyId;
        }

        const internalMs = raw.internalDate ? Number(raw.internalDate) : NaN;
        if (!Number.isNaN(internalMs) && internalMs < startMs) {
          reachedOlderThanWindow = true;
          continue;
        }

        const normalized = normalizeGmailMessage(raw, userId, accountId);
        if (normalized) {
          interruptions.push(normalized);
        }
      }

      pageToken =
        fetchedCount < MAX_INITIAL_MESSAGES && !reachedOlderThanWindow
          ? listData.nextPageToken
          : undefined;
    } while (pageToken);

    return {
      provider: 'gmail',
      interruptions,
      calendarBlocks: [],
      nextSyncToken: highestHistoryId,
      partial: fetchedCount >= MAX_INITIAL_MESSAGES && !reachedOlderThanWindow,
      coverageNotes:
        'Synced Gmail message metadata only (From, Subject, Date, labels, threadId) using gmail.metadata scope; message bodies and attachments are not accessed.',
    };
  }

  async fetchIncrementalData(
    userId: string,
    tokens: OAuthTokens,
    syncToken: string
  ): Promise<NormalizedSyncResult> {
    const accountId = tokens.providerAccountId || 'me';
    const seenMessageIds = new Set<string>();
    const interruptions: NormalizedSyncResult['interruptions'] = [];

    let pageToken: string | undefined;
    let latestHistoryId = syncToken;

    do {
      let historyUrl =
        `https://gmail.googleapis.com/gmail/v1/users/me/history` +
        `?startHistoryId=${encodeURIComponent(syncToken)}` +
        `&historyTypes=messageAdded&maxResults=100`;
      if (pageToken) {
        historyUrl += `&pageToken=${encodeURIComponent(pageToken)}`;
      }

      const data = await this.gmailGet<{
        history?: Array<{
          id?: string;
          messagesAdded?: Array<{ message?: { id?: string } }>;
        }>;
        historyId?: string;
        nextPageToken?: string;
      }>(historyUrl, tokens.accessToken);

      if (data.historyId) {
        latestHistoryId = data.historyId;
      }

      for (const entry of data.history || []) {
        for (const added of entry.messagesAdded || []) {
          const msgId = added.message?.id;
          if (msgId && !seenMessageIds.has(msgId)) {
            seenMessageIds.add(msgId);
          }
        }
      }

      pageToken = data.nextPageToken;
    } while (pageToken);

    for (const msgId of seenMessageIds) {
      try {
        const raw = await this.fetchMessageMetadata(msgId, tokens.accessToken);
        const normalized = normalizeGmailMessage(raw, userId, accountId);
        if (normalized) {
          interruptions.push(normalized);
        }
      } catch (err) {
        // If a newly added message was deleted before metadata fetch, skip it gracefully
        if (err instanceof ProviderIntegrationError && err.code === 'INVALID_SYNC_TOKEN') {
          continue;
        }
        throw err;
      }
    }

    return {
      provider: 'gmail',
      interruptions,
      calendarBlocks: [],
      nextSyncToken: latestHistoryId,
      coverageNotes:
        'Incremental Gmail metadata sync via History API (messageAdded); message bodies and attachments are not accessed.',
    };
  }
}
