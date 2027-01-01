import {
  IntegrationAdapter,
  NormalizedSyncResult,
  OAuthTokens,
  ProviderIntegrationError,
} from '../integration.interface';
import { GitHubNotificationThread, normalizeGitHubNotification } from './github.normalizer';

export interface GitHubSyncMetadata {
  notModified: boolean;
  lastModified?: string | null;
  pollIntervalSeconds?: number | null;
  rateLimitRemaining?: number | null;
  rateLimitResetAt?: string | null;
}

export interface GitHubNormalizedSyncResult extends NormalizedSyncResult {
  githubSyncMeta: GitHubSyncMetadata;
}

export interface GitHubTokenValidationResult {
  providerAccountId: string;
  accountLabel: string;
  scopes: string[];
}

export class GitHubAdapter implements IntegrationAdapter {
  readonly providerId = 'github' as const;
  private readonly apiBaseUrl = 'https://api.github.com';

  isConfigured(): boolean {
    // Classic PAT connections are user-supplied per connection; no global OAuth app secret is required.
    return true;
  }

  getSetupInstructions(): string {
    return (
      'Generate a GitHub Classic Personal Access Token with the "notifications" scope at ' +
      'https://github.com/settings/tokens. Fine-grained PATs and GitHub App tokens are not ' +
      'supported by GitHub’s REST /notifications endpoint.'
    );
  }

  getAuthorizationUrl(): string {
    throw new ProviderIntegrationError(
      'NOT_CONFIGURED',
      'GitHub personal notifications use a Classic Personal Access Token connection form rather than OAuth redirect.'
    );
  }

  async exchangeAuthorizationCode(): Promise<OAuthTokens> {
    throw new ProviderIntegrationError(
      'NOT_CONFIGURED',
      'GitHub personal notifications use a Classic Personal Access Token connection form rather than OAuth code exchange.'
    );
  }

  async refreshAccessToken(): Promise<OAuthTokens> {
    throw new ProviderIntegrationError(
      'REAUTHORIZATION_REQUIRED',
      'GitHub Classic Personal Access Tokens cannot be refreshed automatically; please replace your token.'
    );
  }

  async revokeConnection(): Promise<boolean> {
    // Classic PATs must be revoked by the user in GitHub Settings -> Developer Settings -> Tokens;
    // InterruptIQ deletes the encrypted local credential immediately.
    return true;
  }

  async validatePersonalAccessToken(token: string): Promise<GitHubTokenValidationResult> {
    const trimmed = token.trim();
    if (!trimmed) {
      throw new ProviderIntegrationError('REAUTHORIZATION_REQUIRED', 'GitHub token is required.');
    }

    if (trimmed.startsWith('github_pat_')) {
      throw new ProviderIntegrationError(
        'REAUTHORIZATION_REQUIRED',
        'Fine-grained personal access tokens (github_pat_*) are not supported by GitHub’s /notifications endpoint. Please use a Classic Personal Access Token with the "notifications" scope.'
      );
    }

    const res = await fetch(`${this.apiBaseUrl}/user`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmed}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'InterruptIQ-Integration',
      },
    });

    if (res.status === 401) {
      throw new ProviderIntegrationError(
        'REAUTHORIZATION_REQUIRED',
        'GitHub token is invalid, expired, or has been revoked.'
      );
    }

    if (res.status === 403 || res.status === 429) {
      const retryAfterHeader = res.headers.get('retry-after');
      const remaining = res.headers.get('x-ratelimit-remaining');
      const resetEpoch = res.headers.get('x-ratelimit-reset');
      if (retryAfterHeader || remaining === '0') {
        const retryAfterSeconds = retryAfterHeader
          ? Math.max(1, Number(retryAfterHeader) || 60)
          : resetEpoch
            ? Math.max(1, Number(resetEpoch) - Math.floor(Date.now() / 1000))
            : 60;
        throw new ProviderIntegrationError(
          'RATE_LIMITED',
          'GitHub API rate limit reached while validating token.',
          retryAfterSeconds
        );
      }
      throw new ProviderIntegrationError(
        'REAUTHORIZATION_REQUIRED',
        'GitHub token was rejected with HTTP 403 Forbidden.'
      );
    }

    if (!res.ok) {
      throw new ProviderIntegrationError(
        'PROVIDER_ERROR',
        `GitHub /user validation failed with HTTP ${res.status}.`
      );
    }

    const scopesHeader = res.headers.get('x-oauth-scopes');
    const scopes = scopesHeader
      ? scopesHeader
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    if (scopesHeader !== null && !scopes.includes('notifications') && !scopes.includes('repo')) {
      throw new ProviderIntegrationError(
        'REAUTHORIZATION_REQUIRED',
        'GitHub token is missing the required "notifications" scope.'
      );
    }

    const user = (await res.json()) as { id?: number | string; login?: string };
    if (!user?.id || !user?.login) {
      throw new ProviderIntegrationError(
        'PROVIDER_ERROR',
        'GitHub /user response did not include account identity.'
      );
    }

    return {
      providerAccountId: String(user.id),
      accountLabel: user.login,
      scopes: scopes.length > 0 ? scopes : ['notifications'],
    };
  }

  async fetchHistoricalData(
    userId: string,
    tokens: OAuthTokens,
    _timeRange: { start: string; end: string },
    cursor?: string
  ): Promise<GitHubNormalizedSyncResult> {
    return this.fetchNotifications(userId, tokens, {
      lastModified: undefined,
      cursor,
      maxPages: 5,
    });
  }

  async fetchIncrementalData(
    userId: string,
    tokens: OAuthTokens,
    syncToken: string
  ): Promise<GitHubNormalizedSyncResult> {
    return this.fetchNotifications(userId, tokens, {
      lastModified: syncToken || undefined,
      maxPages: 5,
    });
  }

  private parseNextPageUrl(linkHeader: string | null): string | null {
    if (!linkHeader) return null;
    const links = linkHeader.split(',');
    for (const part of links) {
      const match = part.match(/<([^>]+)>;\s*rel="next"/);
      if (match && match[1]) {
        try {
          const parsed = new URL(match[1]);
          if (parsed.hostname === 'api.github.com') {
            return parsed.toString();
          }
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  async fetchNotifications(
    userId: string,
    tokens: OAuthTokens,
    options: { lastModified?: string; cursor?: string; maxPages?: number } = {}
  ): Promise<GitHubNormalizedSyncResult> {
    const accountId = tokens.providerAccountId || 'github-user';
    const maxPages = options.maxPages ?? 5;
    let nextUrl: string | null =
      options.cursor && options.cursor.startsWith('https://api.github.com/')
        ? options.cursor
        : `${this.apiBaseUrl}/notifications?all=true&per_page=50`;

    const interruptions = [];
    let pagesFetched = 0;
    let latestLastModified: string | null = options.lastModified ?? null;
    let pollIntervalSeconds: number | null = 60;
    let rateLimitRemaining: number | null = null;
    let rateLimitResetAt: string | null = null;
    let notModified = false;

    while (nextUrl && pagesFetched < maxPages) {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${tokens.accessToken}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'InterruptIQ-Integration',
      };
      if (pagesFetched === 0 && options.lastModified) {
        headers['If-Modified-Since'] = options.lastModified;
      }

      const res = await fetch(nextUrl, { method: 'GET', headers });

      const pollHeader = res.headers.get('x-poll-interval');
      if (pollHeader) {
        const parsedPoll = Number(pollHeader);
        if (Number.isFinite(parsedPoll) && parsedPoll > 0) {
          pollIntervalSeconds = Math.max(60, parsedPoll);
        }
      }

      const remainingHeader = res.headers.get('x-ratelimit-remaining');
      if (remainingHeader !== null) {
        const parsedRem = Number(remainingHeader);
        if (Number.isFinite(parsedRem)) {
          rateLimitRemaining = parsedRem;
        }
      }

      const resetHeader = res.headers.get('x-ratelimit-reset');
      if (resetHeader) {
        const resetSec = Number(resetHeader);
        if (Number.isFinite(resetSec) && resetSec > 0) {
          rateLimitResetAt = new Date(resetSec * 1000).toISOString();
        }
      }

      const lastModHeader = res.headers.get('last-modified');
      if (lastModHeader) {
        latestLastModified = lastModHeader;
      }

      if (res.status === 304) {
        notModified = true;
        nextUrl = null;
        break;
      }

      if (res.status === 401) {
        throw new ProviderIntegrationError(
          'REAUTHORIZATION_REQUIRED',
          'GitHub token is invalid, expired, or has been revoked.'
        );
      }

      if (res.status === 403 || res.status === 429) {
        const retryAfterHeader = res.headers.get('retry-after');
        if (retryAfterHeader || rateLimitRemaining === 0) {
          const retryAfterSeconds = retryAfterHeader
            ? Math.max(1, Number(retryAfterHeader) || pollIntervalSeconds || 60)
            : resetHeader
              ? Math.max(1, Number(resetHeader) - Math.floor(Date.now() / 1000))
              : pollIntervalSeconds || 60;
          throw new ProviderIntegrationError(
            'RATE_LIMITED',
            'GitHub API rate limit reached during notification sync.',
            retryAfterSeconds
          );
        }
        throw new ProviderIntegrationError(
          'REAUTHORIZATION_REQUIRED',
          'GitHub notifications endpoint returned HTTP 403 Forbidden.'
        );
      }

      if (!res.ok) {
        throw new ProviderIntegrationError(
          'PROVIDER_ERROR',
          `GitHub /notifications failed with HTTP ${res.status}.`
        );
      }

      const threads = (await res.json()) as GitHubNotificationThread[];
      for (const thread of threads) {
        interruptions.push(
          normalizeGitHubNotification({
            userId,
            accountId,
            thread,
          })
        );
      }

      pagesFetched += 1;
      nextUrl = this.parseNextPageUrl(res.headers.get('link'));
    }

    const partial = Boolean(nextUrl);

    return {
      provider: 'github',
      interruptions,
      calendarBlocks: [],
      nextCursor: nextUrl ?? undefined,
      nextSyncToken: latestLastModified ?? undefined,
      partial,
      rateLimitResetAt: rateLimitResetAt ?? undefined,
      coverageNotes: notModified
        ? 'No new GitHub notification changes (HTTP 304 Not Modified).'
        : partial
          ? `Fetched ${interruptions.length} GitHub notification threads across ${pagesFetched} pages (more pages available).`
          : `Synced ${interruptions.length} GitHub notification threads (${pagesFetched} page${pagesFetched === 1 ? '' : 's'}).`,
      githubSyncMeta: {
        notModified,
        lastModified: latestLastModified,
        pollIntervalSeconds,
        rateLimitRemaining,
        rateLimitResetAt,
      },
    };
  }
}
