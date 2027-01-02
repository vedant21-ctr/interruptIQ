import {
  IntegrationAdapter,
  NormalizedSyncResult,
  OAuthTokens,
  ProviderIntegrationError,
} from '../integration.interface';
import {
  LinearWorkspaceContext,
  normalizeLinearAssignedIssue,
  normalizeLinearNotification,
  RawLinearIssue,
  RawLinearNotification,
} from './linear.normalizer';
import { env } from '../../../config/env';
import { BadRequestError } from '../../../errors/app-error';

export const LINEAR_READ_SCOPE = 'read';
const MAX_PAGES = 5;
const MAX_ITEMS = 150;
const PAGE_SIZE = 50;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

const VIEWER_QUERY = `
  query InterruptIqViewer {
    viewer {
      id
      name
      email
      organization {
        id
        name
        urlKey
      }
    }
  }
`;

const NOTIFICATIONS_QUERY = `
  query InterruptIqLinearNotifications($after: String) {
    viewer {
      id
      organization {
        id
        name
      }
    }
    notifications(first: ${PAGE_SIZE}, after: $after) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        id
        type
        createdAt
        readAt
        actor { id name email }
        ... on IssueNotification {
          issue {
            id
            identifier
            title
            priority
            priorityLabel
            dueDate
            url
            updatedAt
            assignee { id }
            state { name type }
            project { id name }
            team { id key name }
          }
        }
      }
    }
  }
`;

const ASSIGNED_ISSUES_QUERY = `
  query InterruptIqLinearAssignedIssues($after: String, $since: DateTimeOrDuration!) {
    viewer {
      id
      organization {
        id
        name
      }
      assignedIssues(
        first: ${PAGE_SIZE}
        after: $after
        filter: { updatedAt: { gte: $since } }
      ) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          id
          identifier
          title
          priority
          priorityLabel
          dueDate
          url
          updatedAt
          assignee { id }
          state { name type }
          project { id name }
          team { id key name }
        }
      }
    }
  }
`;

const OVERLAP_MS = 60_000; // 60s overlap window; idempotent deduplication prevents duplicates

export interface LinearSyncCursor {
  v: 1;
  since: string;
  notificationsCursor?: string | null;
  notificationsDone?: boolean;
  issuesCursor?: string | null;
  issuesDone?: boolean;
  latestTimestampMs?: number;
}

export function parseLinearSyncCursor(raw: string): LinearSyncCursor {
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Partial<LinearSyncCursor>;
      if (parsed && parsed.v === 1 && typeof parsed.since === 'string') {
        return {
          v: 1,
          since: parsed.since,
          notificationsCursor: parsed.notificationsCursor ?? null,
          notificationsDone: Boolean(parsed.notificationsDone),
          issuesCursor: parsed.issuesCursor ?? null,
          issuesDone: Boolean(parsed.issuesDone),
          latestTimestampMs:
            typeof parsed.latestTimestampMs === 'number' ? parsed.latestTimestampMs : undefined,
        };
      }
    } catch {
      // Fall through to ISO timestamp handling
    }
  }
  return {
    v: 1,
    since: raw,
    notificationsCursor: null,
    notificationsDone: false,
    issuesCursor: null,
    issuesDone: false,
  };
}

export class LinearAdapter implements IntegrationAdapter {
  readonly providerId = 'linear' as const;
  private readonly requestTimeoutMs: number;

  constructor(options?: { requestTimeoutMs?: number }) {
    this.requestTimeoutMs = options?.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  isConfigured(): boolean {
    return Boolean(env.LINEAR_CLIENT_ID && env.LINEAR_CLIENT_SECRET);
  }

  getSetupInstructions(): string {
    return (
      'Configure LINEAR_CLIENT_ID and LINEAR_CLIENT_SECRET in Linear OAuth Application settings ' +
      `with read scope and redirect URI ${env.APP_BASE_URL}/api/v1/integrations/linear/callback.`
    );
  }

  private assertOAuthConfigured(): { clientId: string; clientSecret?: string } {
    const clientId = env.LINEAR_CLIENT_ID;
    const clientSecret = env.LINEAR_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      if (env.NODE_ENV === 'production' || !env.ALLOW_MOCK_INTEGRATIONS) {
        throw new BadRequestError(
          'Linear OAuth is not configured on this server. Set LINEAR_CLIENT_ID and LINEAR_CLIENT_SECRET.'
        );
      }
      return { clientId: clientId || 'mock-linear-client-id', clientSecret };
    }
    return { clientId, clientSecret };
  }

  private async fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
    try {
      return await fetch(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(this.requestTimeoutMs),
      });
    } catch (err: any) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new ProviderIntegrationError(
          'PROVIDER_ERROR',
          `Linear API request timed out after ${this.requestTimeoutMs}ms`
        );
      }
      throw err;
    }
  }

  getAuthorizationUrl(_userId: string, state: string, codeChallenge?: string): string {
    const { clientId } = this.assertOAuthConfigured();
    const redirectUri = `${env.APP_BASE_URL}/api/v1/integrations/linear/callback`;

    let url =
      `https://linear.app/oauth/authorize` +
      `?client_id=${encodeURIComponent(clientId)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&response_type=code` +
      `&scope=${encodeURIComponent(LINEAR_READ_SCOPE)}` +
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
        accessToken: `mock-linear-access-token-${Date.now()}`,
        refreshToken: `mock-linear-refresh-token-${Date.now()}`,
        scopes: [LINEAR_READ_SCOPE],
        providerAccountId: 'linear-user-1',
        workspaceExternalId: 'linear-org-1',
        accountLabel: 'dev@example.com (Linear)',
      };
    }

    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri || `${env.APP_BASE_URL}/api/v1/integrations/linear/callback`,
    });
    if (codeVerifier) {
      params.set('code_verifier', codeVerifier);
    }

    const response = await this.fetchWithTimeout('https://api.linear.app/oauth/token', {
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
        `Linear OAuth exchange failed: ${data.error_description || data.error || 'Unknown error'}`
      );
    }

    const grantedScopes =
      typeof data.scope === 'string'
        ? data.scope
            .split(/[,\s]+/)
            .map((s: string) => s.trim())
            .filter(Boolean)
        : [LINEAR_READ_SCOPE];

    if (typeof data.scope === 'string' && !grantedScopes.includes(LINEAR_READ_SCOPE)) {
      throw new ProviderIntegrationError(
        'REAUTHORIZATION_REQUIRED',
        'Linear read permission (read) was not granted.'
      );
    }

    const viewerData = await this.graphqlQuery<{
      viewer?: {
        id: string;
        name?: string;
        email?: string;
        organization?: { id: string; name?: string; urlKey?: string };
      };
    }>(data.access_token, VIEWER_QUERY);

    const viewer = viewerData.viewer;
    const identity = viewer?.email || viewer?.name || viewer?.id || 'Linear User';
    const orgName = viewer?.organization?.name || 'Linear';

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : undefined,
      scopes: grantedScopes,
      providerAccountId: viewer?.id,
      workspaceExternalId: viewer?.organization?.id,
      accountLabel: `${identity} (${orgName})`,
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<OAuthTokens> {
    const { clientId, clientSecret } = this.assertOAuthConfigured();
    if (!clientSecret) {
      return {
        accessToken: `mock-linear-access-token-${Date.now()}`,
        refreshToken,
        scopes: [LINEAR_READ_SCOPE],
      };
    }

    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });

    const response = await this.fetchWithTimeout('https://api.linear.app/oauth/token', {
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
        `Linear token refresh failed: ${data.error_description || data.error || 'Unknown error'}`
      );
    }

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || refreshToken,
      expiresIn: data.expires_in,
      expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : undefined,
      scopes:
        typeof data.scope === 'string'
          ? data.scope
              .split(/[,\s]+/)
              .map((s: string) => s.trim())
              .filter(Boolean)
          : [LINEAR_READ_SCOPE],
    };
  }

  async revokeConnection(accessToken: string): Promise<boolean> {
    if (!env.LINEAR_CLIENT_SECRET) return true;
    try {
      const params = new URLSearchParams({ token: accessToken });
      const res = await this.fetchWithTimeout('https://api.linear.app/oauth/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params,
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async graphqlQuery<T>(
    accessToken: string,
    query: string,
    variables: Record<string, unknown> = {}
  ): Promise<T> {
    const res = await this.fetchWithTimeout('https://api.linear.app/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    });

    if (res.status === 401) {
      throw new ProviderIntegrationError(
        'REAUTHORIZATION_REQUIRED',
        'Linear access token expired or revoked.'
      );
    }

    if (res.status === 429) {
      const retryAfterHeader = Number(res.headers.get('retry-after'));
      const resetEpoch = Number(res.headers.get('x-ratelimit-requests-reset'));
      const retryAfterSeconds =
        retryAfterHeader > 0
          ? retryAfterHeader
          : resetEpoch > Date.now() / 1000
            ? Math.ceil(resetEpoch - Date.now() / 1000)
            : 60;
      throw new ProviderIntegrationError(
        'RATE_LIMITED',
        'Linear API rate limit exceeded',
        retryAfterSeconds
      );
    }

    const payload = (await res.json()) as any;
    if (!res.ok) {
      throw new ProviderIntegrationError(
        'PROVIDER_ERROR',
        `Linear GraphQL HTTP error (${res.status})`
      );
    }

    if (Array.isArray(payload.errors) && payload.errors.length > 0) {
      const firstErr = payload.errors[0];
      const extCode = firstErr?.extensions?.code;
      if (extCode === 'RATELIMITED') {
        const retryAfter = Number(res.headers.get('retry-after')) || 60;
        throw new ProviderIntegrationError(
          'RATE_LIMITED',
          'Linear GraphQL rate limited',
          retryAfter
        );
      }
      if (extCode === 'AUTHENTICATION_ERROR') {
        throw new ProviderIntegrationError(
          'REAUTHORIZATION_REQUIRED',
          firstErr.message || 'Linear authentication failed.'
        );
      }
      throw new ProviderIntegrationError(
        'PROVIDER_ERROR',
        `Linear GraphQL error: ${firstErr?.message || 'Unknown GraphQL error'}`
      );
    }

    return (payload.data || {}) as T;
  }

  private async syncSince(
    userId: string,
    tokens: OAuthTokens,
    rawCursor: string
  ): Promise<NormalizedSyncResult> {
    const cursorState = parseLinearSyncCursor(rawCursor);
    const sinceMs = Date.parse(cursorState.since);
    const interruptions: NormalizedSyncResult['interruptions'] = [];
    const seenNotificationIssueIds = new Set<string>();

    let notificationsCursor: string | null = cursorState.notificationsCursor ?? null;
    let notificationsDone = Boolean(cursorState.notificationsDone);
    let issuesCursor: string | null = cursorState.issuesCursor ?? null;
    let issuesDone = Boolean(cursorState.issuesDone);
    let latestTimestampMs = cursorState.latestTimestampMs ?? (Number.isNaN(sinceMs) ? 0 : sinceMs);

    let totalPagesUsed = 0;
    let truncated = false;

    const seenNotifCursors = new Set<string>();
    const seenIssueCursors = new Set<string>();

    // 1. Independently paginate notifications until done or bounded cap reached
    while (!notificationsDone && totalPagesUsed < MAX_PAGES && interruptions.length < MAX_ITEMS) {
      totalPagesUsed += 1;
      const data: {
        viewer?: { id?: string; organization?: { id?: string; name?: string } };
        notifications?: {
          pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
          nodes?: RawLinearNotification[];
        };
      } = await this.graphqlQuery(tokens.accessToken, NOTIFICATIONS_QUERY, {
        after: notificationsCursor,
      });

      const ctx: LinearWorkspaceContext = {
        viewerId: data.viewer?.id || tokens.providerAccountId,
        workspaceId: data.viewer?.organization?.id || tokens.workspaceExternalId,
        workspaceName: data.viewer?.organization?.name,
      };

      const nodes = data.notifications?.nodes || [];
      let allOlderThanWindow = nodes.length > 0;
      let hitItemCap = false;

      for (const notif of nodes) {
        const createdMs = Date.parse(notif.createdAt);
        if (Number.isNaN(createdMs) || Number.isNaN(sinceMs) || createdMs >= sinceMs) {
          allOlderThanWindow = false;
        } else {
          // Do not assume strict global ordering within a page; skip old items and only stop
          // paginating once an entire page falls before the window.
          continue;
        }

        if (interruptions.length >= MAX_ITEMS) {
          hitItemCap = true;
          truncated = true;
          break;
        }

        const normalized = normalizeLinearNotification(notif, userId, ctx);
        if (normalized) {
          interruptions.push(normalized);
          if (notif.issue?.id) {
            seenNotificationIssueIds.add(notif.issue.id);
          }
          if (!Number.isNaN(createdMs) && createdMs > latestTimestampMs) {
            latestTimestampMs = createdMs;
          }
        }
      }

      const hasNextPage = Boolean(data.notifications?.pageInfo?.hasNextPage);
      const endCursor = data.notifications?.pageInfo?.endCursor || null;

      if (hitItemCap) {
        // Keep notificationsCursor before the unconsumed remainder so next run can resume
        notificationsDone = false;
        truncated = true;
        break;
      }

      if (!hasNextPage || allOlderThanWindow || !endCursor || seenNotifCursors.has(endCursor)) {
        notificationsDone = true;
        notificationsCursor = null;
      } else {
        seenNotifCursors.add(endCursor);
        notificationsCursor = endCursor;
      }
    }

    // 2. Independently paginate assignedIssues until done or bounded cap reached
    while (!issuesDone && totalPagesUsed < MAX_PAGES && interruptions.length < MAX_ITEMS) {
      totalPagesUsed += 1;
      const data: {
        viewer?: {
          id?: string;
          organization?: { id?: string; name?: string };
          assignedIssues?: {
            pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
            nodes?: RawLinearIssue[];
          };
        };
      } = await this.graphqlQuery(tokens.accessToken, ASSIGNED_ISSUES_QUERY, {
        after: issuesCursor,
        since: cursorState.since,
      });

      const ctx: LinearWorkspaceContext = {
        viewerId: data.viewer?.id || tokens.providerAccountId,
        workspaceId: data.viewer?.organization?.id || tokens.workspaceExternalId,
        workspaceName: data.viewer?.organization?.name,
      };

      const nodes = data.viewer?.assignedIssues?.nodes || [];
      let hitItemCap = false;

      for (const issue of nodes) {
        if (interruptions.length >= MAX_ITEMS) {
          hitItemCap = true;
          truncated = true;
          break;
        }
        if (seenNotificationIssueIds.has(issue.id)) {
          continue;
        }
        const normalized = normalizeLinearAssignedIssue(issue, userId, ctx);
        if (normalized) {
          interruptions.push(normalized);
          const updatedMs = Date.parse(issue.updatedAt);
          if (!Number.isNaN(updatedMs) && updatedMs > latestTimestampMs) {
            latestTimestampMs = updatedMs;
          }
        }
      }

      const hasNextPage = Boolean(data.viewer?.assignedIssues?.pageInfo?.hasNextPage);
      const endCursor = data.viewer?.assignedIssues?.pageInfo?.endCursor || null;

      if (hitItemCap) {
        issuesDone = false;
        truncated = true;
        break;
      }

      if (!hasNextPage || !endCursor || seenIssueCursors.has(endCursor)) {
        issuesDone = true;
        issuesCursor = null;
      } else {
        seenIssueCursors.add(endCursor);
        issuesCursor = endCursor;
      }
    }

    if (!notificationsDone || !issuesDone) {
      truncated = true;
    }

    let nextSyncToken: string;
    if (truncated) {
      // Persist durable continuation state so the next sync resumes where this bounded run stopped
      const continuation: LinearSyncCursor = {
        v: 1,
        since: cursorState.since,
        notificationsCursor,
        notificationsDone,
        issuesCursor,
        issuesDone,
        latestTimestampMs,
      };
      nextSyncToken = JSON.stringify(continuation);
    } else {
      // Use a bounded 60s overlap instead of +1ms so same-timestamp or slightly skewed updates
      // are never skipped; deterministic providerEventId prevents duplicate records.
      const nextSinceMs = Math.max(0, latestTimestampMs - OVERLAP_MS);
      const nextWindow: LinearSyncCursor = {
        v: 1,
        since: new Date(nextSinceMs).toISOString(),
        notificationsCursor: null,
        notificationsDone: false,
        issuesCursor: null,
        issuesDone: false,
      };
      nextSyncToken = JSON.stringify(nextWindow);
    }

    return {
      provider: 'linear',
      interruptions,
      calendarBlocks: [],
      nextSyncToken,
      partial: truncated,
      coverageNotes: truncated
        ? 'Partially synced Linear notifications and assigned issues; continuation cursor saved for automatic resumption.'
        : 'Synced authorized Linear inbox notifications and assigned issue updates using read-only OAuth scope.',
    };
  }

  async fetchHistoricalData(
    userId: string,
    tokens: OAuthTokens,
    timeRange: { start: string; end: string }
  ): Promise<NormalizedSyncResult> {
    return this.syncSince(userId, tokens, timeRange.start);
  }

  async fetchIncrementalData(
    userId: string,
    tokens: OAuthTokens,
    syncToken: string
  ): Promise<NormalizedSyncResult> {
    return this.syncSince(userId, tokens, syncToken);
  }
}
