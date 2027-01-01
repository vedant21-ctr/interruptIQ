import crypto from 'crypto';
import {
  IntegrationAdapter,
  NormalizedSyncResult,
  OAuthTokens,
  ProviderIntegrationError,
} from '../integration.interface';
import { normalizeSlackMessage, RawSlackMessagePayload } from './slack.normalizer';
import { env } from '../../../config/env';
import { BadRequestError } from '../../../errors/app-error';

const SLACK_REAUTH_ERRORS = new Set([
  'invalid_auth',
  'account_inactive',
  'token_revoked',
  'token_expired',
  'not_authed',
]);

export class SlackAdapter implements IntegrationAdapter {
  readonly providerId = 'slack' as const;

  isConfigured(): boolean {
    return Boolean(env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET);
  }

  getSetupInstructions(): string {
    return 'Configure SLACK_CLIENT_ID, SLACK_CLIENT_SECRET, and SLACK_SIGNING_SECRET, and add the OAuth redirect URL and Events API webhook URL in your Slack App settings.';
  }

  private assertOAuthConfigured(): { clientId: string; clientSecret?: string } {
    const clientId = env.SLACK_CLIENT_ID;
    const clientSecret = env.SLACK_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      if (env.NODE_ENV === 'production' || !env.ALLOW_MOCK_INTEGRATIONS) {
        throw new BadRequestError(
          'Slack OAuth is not configured on this server. Set SLACK_CLIENT_ID and SLACK_CLIENT_SECRET.'
        );
      }
      return { clientId: clientId || 'mock-slack-client-id', clientSecret };
    }
    return { clientId, clientSecret };
  }

  getAuthorizationUrl(userId: string, state: string, codeChallenge?: string): string {
    const { clientId } = this.assertOAuthConfigured();
    const redirectUri = `${env.APP_BASE_URL}/api/v1/integrations/slack/callback`;
    const userScopes = [
      'channels:history',
      'groups:history',
      'im:history',
      'mpim:history',
      'channels:read',
      'groups:read',
      'im:read',
      'mpim:read',
      'users:read',
    ].join(',');

    let url =
      `https://slack.com/oauth/v2/authorize` +
      `?client_id=${encodeURIComponent(clientId)}` +
      `&user_scope=${encodeURIComponent(userScopes)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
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
      // Isolated test/dev mock mode only when ALLOW_MOCK_INTEGRATIONS=true and NODE_ENV !== 'production'
      return {
        accessToken: `mock-slack-access-token-${Date.now()}`,
        scopes: [
          'channels:history',
          'groups:history',
          'im:history',
          'mpim:history',
          'channels:read',
          'groups:read',
          'im:read',
          'mpim:read',
          'users:read',
        ],
        providerAccountId: 'U12345678',
        workspaceExternalId: 'T12345678',
        accountLabel: 'Mock Slack Workspace',
      };
    }

    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri || `${env.APP_BASE_URL}/api/v1/integrations/slack/callback`,
    });
    if (codeVerifier) {
      params.set('code_verifier', codeVerifier);
    }

    const response = await fetch('https://slack.com/api/oauth.v2.access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
    });

    const data = (await response.json()) as any;
    if (!data.ok) {
      throw new ProviderIntegrationError(
        SLACK_REAUTH_ERRORS.has(data.error) ? 'REAUTHORIZATION_REQUIRED' : 'PROVIDER_ERROR',
        `Slack OAuth code exchange failed: ${data.error || 'Unknown error'}`
      );
    }

    const authedUser = data.authed_user || {};
    const scopes = authedUser.scope
      ? String(authedUser.scope).split(',').filter(Boolean)
      : data.scope
        ? String(data.scope).split(',').filter(Boolean)
        : [];

    const accessToken = authedUser.access_token || data.access_token;
    if (!accessToken) {
      throw new ProviderIntegrationError(
        'PROVIDER_ERROR',
        'Slack OAuth response did not include an access token.'
      );
    }

    return {
      accessToken,
      refreshToken: authedUser.refresh_token || data.refresh_token,
      expiresIn: authedUser.expires_in || data.expires_in,
      scopes,
      providerAccountId: authedUser.id || data.bot_user_id || data.team?.id,
      workspaceExternalId: data.team?.id,
      enterpriseId: data.enterprise?.id,
      accountLabel: data.team?.name || data.team?.id || authedUser.id,
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<OAuthTokens> {
    const { clientId, clientSecret } = this.assertOAuthConfigured();

    if (!clientSecret) {
      return {
        accessToken: `mock-refreshed-slack-token-${Date.now()}`,
        scopes: [
          'channels:history',
          'groups:history',
          'im:history',
          'mpim:history',
          'channels:read',
          'groups:read',
          'im:read',
          'mpim:read',
          'users:read',
        ],
      };
    }

    const response = await fetch('https://slack.com/api/oauth.v2.access', {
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
    if (!data.ok) {
      throw new ProviderIntegrationError(
        SLACK_REAUTH_ERRORS.has(data.error) ? 'REAUTHORIZATION_REQUIRED' : 'PROVIDER_ERROR',
        `Slack token refresh failed: ${data.error || 'Unknown error'}`
      );
    }

    const authedUser = data.authed_user || {};
    return {
      accessToken: authedUser.access_token || data.access_token,
      refreshToken: authedUser.refresh_token || data.refresh_token || refreshToken,
      expiresIn: authedUser.expires_in || data.expires_in,
      scopes: (authedUser.scope || data.scope || '').split(',').filter(Boolean),
    };
  }

  async revokeConnection(accessToken: string): Promise<boolean> {
    if (accessToken.startsWith('mock-')) return true;

    try {
      const response = await fetch('https://slack.com/api/auth.revoke', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
      const data = (await response.json()) as any;
      return !!data.ok;
    } catch {
      return false;
    }
  }

  private async slackApiGet(url: string, accessToken: string): Promise<any> {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (response.status === 429) {
      const retryAfter = parseInt(response.headers.get('retry-after') || '60', 10);
      throw new ProviderIntegrationError(
        'RATE_LIMITED',
        `Slack API rate limit exceeded; retry after ${retryAfter}s`,
        Number.isFinite(retryAfter) ? retryAfter : 60
      );
    }

    const data = (await response.json()) as any;
    if (!data.ok) {
      if (data.error === 'ratelimited') {
        const retryAfter = parseInt(response.headers.get('retry-after') || '60', 10);
        throw new ProviderIntegrationError(
          'RATE_LIMITED',
          `Slack API rate limit exceeded; retry after ${retryAfter}s`,
          Number.isFinite(retryAfter) ? retryAfter : 60
        );
      }
      if (SLACK_REAUTH_ERRORS.has(data.error)) {
        throw new ProviderIntegrationError(
          'REAUTHORIZATION_REQUIRED',
          `Slack authorization invalid or revoked: ${data.error}`
        );
      }
      throw new ProviderIntegrationError('PROVIDER_ERROR', `Slack API error: ${data.error}`);
    }

    return data;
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
          'Mock Slack tokens are not permitted when mock integrations are disabled.'
        );
      }
      const mockPayloads: RawSlackMessagePayload[] = [
        {
          ts: `${Math.floor(new Date(timeRange.start).getTime() / 1000)}.000100`,
          user: 'U_DEV_ALICE',
          text: 'Hey @channel, deployment pipeline is red!',
          channel: 'C_DEV',
          channel_type: 'public',
          team: tokens.workspaceExternalId || 'T_MOCK',
        },
        {
          ts: `${Math.floor(new Date(timeRange.end).getTime() / 1000 - 3600)}.000200`,
          user: 'U_PM_BOB',
          text: 'Can you review this ASAP? Urgent blocker!',
          channel: 'D_DIRECT',
          channel_type: 'im',
          team: tokens.workspaceExternalId || 'T_MOCK',
        },
      ];

      const interruptions = mockPayloads.map((p) =>
        normalizeSlackMessage(p, userId, tokens.providerAccountId)
      );

      return {
        provider: 'slack',
        interruptions,
        calendarBlocks: [],
        partial: false,
        coveredChannels: 2,
        totalChannels: 2,
        coverageNotes: 'Mock Slack fixture dataset (test/dev mode only)',
      };
    }

    const oldest = (new Date(timeRange.start).getTime() / 1000).toString();
    const latest = (new Date(timeRange.end).getTime() / 1000).toString();

    // Limit conversation types strictly to granted scopes
    const scopeSet = new Set(tokens.scopes || []);
    const allowedTypes: string[] = [];
    if (scopeSet.size === 0 || scopeSet.has('channels:read')) allowedTypes.push('public_channel');
    if (scopeSet.size === 0 || scopeSet.has('groups:read')) allowedTypes.push('private_channel');
    if (scopeSet.size === 0 || scopeSet.has('mpim:read')) allowedTypes.push('mpim');
    if (scopeSet.size === 0 || scopeSet.has('im:read')) allowedTypes.push('im');

    if (allowedTypes.length === 0) {
      return {
        provider: 'slack',
        interruptions: [],
        calendarBlocks: [],
        partial: true,
        coveredChannels: 0,
        totalChannels: 0,
        coverageNotes: 'No conversation read scopes granted',
      };
    }

    // 1. Discover accessible conversations via conversations.list pagination
    const channels: Array<{ id: string; type?: 'im' | 'mpim' | 'private' | 'public' }> = [];
    let listCursor: string | undefined = cursor;

    do {
      const listUrl = new URL('https://slack.com/api/conversations.list');
      listUrl.searchParams.set('types', allowedTypes.join(','));
      listUrl.searchParams.set('exclude_archived', 'true');
      listUrl.searchParams.set('limit', '100');
      if (listCursor) listUrl.searchParams.set('cursor', listCursor);

      const listData = await this.slackApiGet(listUrl.toString(), tokens.accessToken);
      const rawChannels = listData.channels || [];
      for (const ch of rawChannels) {
        const type = ch.is_im ? 'im' : ch.is_mpim ? 'mpim' : ch.is_private ? 'private' : 'public';
        channels.push({ id: ch.id, type });
      }

      listCursor = listData.response_metadata?.next_cursor || undefined;
    } while (listCursor);

    // 2. Fetch history for each accessible conversation with pagination and 429 partial recovery
    const interruptions: NormalizedSyncResult['interruptions'] = [];
    let coveredChannels = 0;
    let partial = false;
    let rateLimitResetAt: string | undefined;

    for (const channel of channels) {
      let historyCursor: string | undefined = undefined;
      try {
        do {
          const histUrl = new URL('https://slack.com/api/conversations.history');
          histUrl.searchParams.set('channel', channel.id);
          histUrl.searchParams.set('oldest', oldest);
          histUrl.searchParams.set('latest', latest);
          histUrl.searchParams.set('limit', '100');
          if (historyCursor) histUrl.searchParams.set('cursor', historyCursor);

          const histData = await this.slackApiGet(histUrl.toString(), tokens.accessToken);
          const rawMessages: RawSlackMessagePayload[] = histData.messages || [];
          for (const msg of rawMessages) {
            // Skip system join/leave noise
            if (
              (msg as any).subtype === 'channel_join' ||
              (msg as any).subtype === 'channel_leave'
            ) {
              continue;
            }
            const record = normalizeSlackMessage(
              {
                ...msg,
                channel: channel.id,
                channel_type: channel.type,
                team: msg.team || tokens.workspaceExternalId,
              },
              userId,
              tokens.providerAccountId
            );
            interruptions.push(record);
          }

          historyCursor = histData.response_metadata?.next_cursor || undefined;
        } while (historyCursor);

        coveredChannels++;
      } catch (err) {
        if (err instanceof ProviderIntegrationError && err.code === 'RATE_LIMITED') {
          partial = true;
          rateLimitResetAt = new Date(
            Date.now() + (err.retryAfterSeconds ?? 60) * 1000
          ).toISOString();
          if (coveredChannels === 0 && interruptions.length === 0) {
            throw err;
          }
          break;
        }
        if (err instanceof ProviderIntegrationError && err.code === 'REAUTHORIZATION_REQUIRED') {
          throw err;
        }
        // Gracefully mark partial coverage if one channel is inaccessible (e.g. missing_scope / not_in_channel)
        partial = true;
      }
    }

    return {
      provider: 'slack',
      interruptions,
      calendarBlocks: [],
      partial,
      coveredChannels,
      totalChannels: channels.length,
      rateLimitResetAt,
      coverageNotes: partial
        ? `Partially synchronized ${coveredChannels}/${channels.length} accessible Slack conversations`
        : `Synchronized ${coveredChannels} accessible Slack conversations`,
    };
  }

  /**
   * Verifies Slack Events API Webhook HMAC-SHA256 signature.
   */
  static verifySlackSignature(
    signingSecret: string,
    signature: string,
    timestamp: string,
    rawBody: string
  ): boolean {
    if (!signingSecret || !signature || !timestamp) {
      return false;
    }

    const parsedTs = Number(timestamp);
    if (!Number.isFinite(parsedTs)) {
      return false;
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSeconds - parsedTs) > 60 * 5) {
      return false;
    }

    const sigBasestring = `v0:${timestamp}:${rawBody}`;
    const mySignature =
      'v0=' +
      crypto.createHmac('sha256', signingSecret).update(sigBasestring, 'utf8').digest('hex');

    const bufA = Buffer.from(mySignature, 'utf8');
    const bufB = Buffer.from(signature, 'utf8');

    if (bufA.length !== bufB.length) {
      return false;
    }

    return crypto.timingSafeEqual(bufA, bufB);
  }
}
