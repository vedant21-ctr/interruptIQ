export type SupportedIntegrationProvider = 'slack' | 'google' | 'github' | 'gmail' | 'linear';
export type FutureIntegrationProvider = 'vscode';
export type IntegrationProviderId = SupportedIntegrationProvider | FutureIntegrationProvider;

export type IntegrationConnectionStatus =
  | 'NOT_CONFIGURED'
  | 'NOT_CONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'SYNCING'
  | 'PARTIALLY_SYNCED'
  | 'PAUSED'
  | 'REAUTHORIZATION_REQUIRED'
  | 'ERROR'
  | 'DISCONNECTED';

export interface IntegrationSyncState {
  phase?:
    'idle' | 'discovering' | 'syncing_history' | 'syncing_incremental' | 'completed' | 'failed';
  processedItems?: number;
  totalChannels?: number;
  coveredChannels?: number;
  partial?: boolean;
  calendarId?: string;
  lastSyncDurationMs?: number;
  rateLimitResetAt?: string | null;
  rateLimitRemaining?: number | null;
  pollIntervalSeconds?: number | null;
  nextPollAt?: string | null;
  lastModified?: string | null;
  lastJobId?: string | null;
  coverageNotes?: string;
}

export interface IntegrationStatusView {
  provider: SupportedIntegrationProvider;
  configured: boolean;
  status: IntegrationConnectionStatus;
  providerAccountId: string | null;
  workspaceExternalId: string | null;
  enterpriseId: string | null;
  accountLabel: string | null;
  scopes: string[];
  lastSyncedAt: string | null;
  pausedAt: string | null;
  errorMessage: string | null;
  lastErrorCode: string | null;
  syncState: IntegrationSyncState | null;
  createdAt: string | null;
  setupInstructions?: string;
}

export type ReportDataAvailabilityStatus =
  | 'NO_INTEGRATIONS'
  | 'SYNC_PENDING'
  | 'PARTIAL_DATA'
  | 'FULLY_SYNCHRONIZED'
  | 'STALE_SYNC'
  | 'ZERO_EVENTS_COMPLETED';

export interface ReportDataSourceCoverage {
  provider: SupportedIntegrationProvider;
  status: IntegrationConnectionStatus;
  lastSyncedAt: string | null;
  coverageNotes: string;
}

export interface FocusReportDataAvailability {
  status: ReportDataAvailabilityStatus;
  isCompleteCoverage: boolean;
  sources: ReportDataSourceCoverage[];
  limitations: string[];
}
