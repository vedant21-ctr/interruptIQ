import {
  DerivedCalendarBlock,
  FutureIntegrationProvider,
  IntegrationConnectionStatus,
  IntegrationSyncState,
  InterruptionRecord,
  SupportedIntegrationProvider,
} from '@interrupt-iq/shared';

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  expiresAt?: Date;
  scopes: string[];
  providerAccountId?: string;
  workspaceExternalId?: string;
  enterpriseId?: string;
  accountLabel?: string;
}

export interface ConnectionStatusDto {
  provider: SupportedIntegrationProvider;
  configured: boolean;
  status: IntegrationConnectionStatus;
  providerAccountId?: string | null;
  workspaceExternalId?: string | null;
  enterpriseId?: string | null;
  accountLabel?: string | null;
  scopes: string[];
  lastSyncedAt?: string | null;
  pausedAt?: string | null;
  errorMessage?: string | null;
  lastErrorCode?: string | null;
  syncState?: IntegrationSyncState | null;
  createdAt?: string | null;
  setupInstructions?: string;
}

export interface NormalizedSyncResult {
  provider: SupportedIntegrationProvider;
  interruptions: InterruptionRecord[];
  calendarBlocks: DerivedCalendarBlock[];
  deletedEventIds?: string[];
  nextCursor?: string;
  nextSyncToken?: string;
  partial?: boolean;
  coveredChannels?: number;
  totalChannels?: number;
  rateLimitResetAt?: string;
  coverageNotes?: string;
}

export class ProviderIntegrationError extends Error {
  readonly code:
    | 'NOT_CONFIGURED'
    | 'RATE_LIMITED'
    | 'REAUTHORIZATION_REQUIRED'
    | 'INVALID_SYNC_TOKEN'
    | 'PROVIDER_ERROR';
  readonly retryAfterSeconds?: number;

  constructor(
    code:
      | 'NOT_CONFIGURED'
      | 'RATE_LIMITED'
      | 'REAUTHORIZATION_REQUIRED'
      | 'INVALID_SYNC_TOKEN'
      | 'PROVIDER_ERROR',
    message: string,
    retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'ProviderIntegrationError';
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface IntegrationAdapter {
  readonly providerId: SupportedIntegrationProvider;
  isConfigured(): boolean;
  getSetupInstructions(): string;
  getAuthorizationUrl(userId: string, state: string, codeChallenge?: string): string;
  exchangeAuthorizationCode(
    code: string,
    redirectUri?: string,
    codeVerifier?: string
  ): Promise<OAuthTokens>;
  refreshAccessToken(refreshToken: string): Promise<OAuthTokens>;
  revokeConnection(accessToken: string): Promise<boolean>;
  fetchHistoricalData(
    userId: string,
    tokens: OAuthTokens,
    timeRange: { start: string; end: string },
    cursor?: string
  ): Promise<NormalizedSyncResult>;
  fetchIncrementalData?(
    userId: string,
    tokens: OAuthTokens,
    syncToken: string
  ): Promise<NormalizedSyncResult>;
}

/**
 * Extension point for future provider adapters (GitHub, Gmail, Linear, VS Code).
 * Keeps provider-specific OAuth, normalization, and sync logic encapsulated.
 */
export interface FutureIntegrationAdapterRegistryEntry {
  providerId: FutureIntegrationProvider;
  displayName: string;
  implemented: false;
  plannedCapabilities: Array<'oauth' | 'webhooks' | 'historical_sync' | 'incremental_sync'>;
}

export const FUTURE_INTEGRATION_EXTENSION_POINTS: FutureIntegrationAdapterRegistryEntry[] = [
  {
    providerId: 'github',
    displayName: 'GitHub',
    implemented: false,
    plannedCapabilities: ['oauth', 'webhooks', 'historical_sync', 'incremental_sync'],
  },
  {
    providerId: 'gmail',
    displayName: 'Gmail',
    implemented: false,
    plannedCapabilities: ['oauth', 'historical_sync', 'incremental_sync'],
  },
  {
    providerId: 'linear',
    displayName: 'Linear',
    implemented: false,
    plannedCapabilities: ['oauth', 'webhooks', 'historical_sync'],
  },
  {
    providerId: 'vscode',
    displayName: 'VS Code',
    implemented: false,
    plannedCapabilities: ['incremental_sync'],
  },
];
