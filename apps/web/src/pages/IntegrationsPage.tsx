import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitBranch,
  KeyRound,
  Layers,
  Link2,
  Mail,
  MessageSquare,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { IntegrationStatusView, SupportedIntegrationProvider } from '@interrupt-iq/shared';
import { apiClient } from '../lib/api';

interface FutureProviderItem {
  providerId: string;
  displayName: string;
  implemented: false;
  plannedCapabilities: string[];
}

interface ConnectedDeviceItem {
  id: string;
  deviceName: string;
  extensionVersion: string;
  scopes: string[];
  status: 'ACTIVE' | 'PAUSED' | 'REVOKED' | string;
  lastHeartbeatAt: string | null;
  currentContext: string | null;
  currentContextReason: string | null;
  expiresAt: string;
}

interface PairingChallengePreview {
  challengeCode: string;
  deviceName: string;
  extensionVersion: string;
  requestedScopes: string[];
  status: string;
  expiresAt: string;
}

const STATUS_BADGE_MAP: Record<string, { label: string; className: string }> = {
  NOT_CONFIGURED: {
    label: 'Not Configured',
    className: 'bg-zinc-800 text-zinc-400 border-zinc-700',
  },
  NOT_CONNECTED: {
    label: 'Not Connected',
    className: 'bg-zinc-800/80 text-zinc-300 border-zinc-700',
  },
  CONNECTING: {
    label: 'Connecting',
    className: 'bg-sky-500/10 text-sky-300 border-sky-500/30',
  },
  CONNECTED: {
    label: 'Connected',
    className: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  },
  SYNCING: {
    label: 'Syncing',
    className: 'bg-violet-500/10 text-violet-300 border-violet-500/30',
  },
  PARTIALLY_SYNCED: {
    label: 'Partially Synced',
    className: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  },
  PAUSED: {
    label: 'Paused',
    className: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  },
  REAUTHORIZATION_REQUIRED: {
    label: 'Reauthorization Required',
    className: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  },
  ERROR: {
    label: 'Error',
    className: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  },
  DISCONNECTED: {
    label: 'Disconnected',
    className: 'bg-zinc-800 text-zinc-400 border-zinc-700',
  },
};

export function IntegrationsPage() {
  const [connections, setConnections] = useState<IntegrationStatusView[]>([]);
  const [futureProviders, setFutureProviders] = useState<FutureProviderItem[]>([]);
  const [devices, setDevices] = useState<ConnectedDeviceItem[]>([]);
  const [pairingChallenge, setPairingChallenge] = useState<PairingChallengePreview | null>(null);
  const [pairBusy, setPairBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState<SupportedIntegrationProvider | null>(
    null
  );
  const [expandedProvider, setExpandedProvider] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [githubToken, setGithubToken] = useState('');
  const [showGithubTokenForm, setShowGithubTokenForm] = useState(false);

  const loadConnections = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [intRes, devRes] = await Promise.all([
        apiClient.get('/integrations'),
        Promise.resolve(apiClient.get('/devices')).catch(() => ({ data: { devices: [] } })),
      ]);
      if (intRes.data?.connections) {
        setConnections(intRes.data.connections);
      }
      if (Array.isArray(intRes.data?.futureProviders)) {
        setFutureProviders(intRes.data.futureProviders);
      }
      if (Array.isArray(devRes.data?.devices)) {
        setDevices(devRes.data.devices);
      }
      setError(null);
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Failed to load integrations.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConnections();

    const params = new URLSearchParams(window.location.search);
    const pairCode = params.get('pair');
    if (pairCode) {
      apiClient
        .get(`/devices/pair/challenge/${encodeURIComponent(pairCode)}`)
        .then((res) => {
          if (res.data?.challenge) {
            setPairingChallenge(res.data.challenge);
          }
        })
        .catch(() => {
          setError('VS Code pairing challenge is invalid or expired.');
        });
    }
  }, [loadConnections]);

  // Poll every 5s when a sync is in progress
  useEffect(() => {
    const isSyncing = connections.some((c) => c.status === 'SYNCING');
    if (!isSyncing) return;
    const timer = setInterval(() => {
      loadConnections(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [connections, loadConnections]);

  const handleConnect = async (provider: SupportedIntegrationProvider) => {
    if (provider === 'github') {
      setShowGithubTokenForm(true);
      return;
    }
    setBusyProvider(provider);
    setError(null);
    setNotice(null);
    try {
      const redirect = typeof window !== 'undefined' ? window.location.origin : '';
      const res = await apiClient.get(`/integrations/${provider}/connect`, {
        params: redirect ? { redirect } : undefined,
      });
      if (res.data?.url) {
        window.location.assign(res.data.url);
      }
    } catch (err: any) {
      setError(
        err?.response?.data?.message || err?.message || `Failed to initiate ${provider} OAuth.`
      );
    } finally {
      setBusyProvider(null);
    }
  };

  const handleGitHubConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = githubToken.trim();
    if (!token) return;
    setBusyProvider('github');
    setError(null);
    setNotice(null);
    try {
      await apiClient.post('/integrations/github/connect', { accessToken: token });
      setGithubToken('');
      setShowGithubTokenForm(false);
      setNotice('GitHub connected and initial notification sync started.');
      await loadConnections(true);
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          err?.message ||
          'Failed to validate GitHub Personal Access Token.'
      );
    } finally {
      setBusyProvider(null);
    }
  };

  const handleSync = async (provider: SupportedIntegrationProvider) => {
    setBusyProvider(provider);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.post(`/integrations/${provider}/sync`, { mode: 'incremental' });
      setNotice(
        res.data?.queued
          ? `Queued background sync for ${provider}.`
          : `Synchronized ${provider} (${res.data?.summary?.interruptionsCount ?? 0} events, ${res.data?.summary?.calendarBlocksCount ?? 0} calendar blocks).`
      );
      await loadConnections(true);
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || `Sync failed for ${provider}.`);
      await loadConnections(true);
    } finally {
      setBusyProvider(null);
    }
  };

  const handlePauseResume = async (
    provider: SupportedIntegrationProvider,
    action: 'pause' | 'resume'
  ) => {
    setBusyProvider(provider);
    setError(null);
    setNotice(null);
    try {
      await apiClient.post(`/integrations/${provider}/${action}`);
      setNotice(`${provider} integration ${action === 'pause' ? 'paused' : 'resumed'}.`);
      await loadConnections(true);
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || `Failed to ${action} ${provider}.`);
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDisconnect = async (provider: SupportedIntegrationProvider) => {
    setBusyProvider(provider);
    setError(null);
    setNotice(null);
    try {
      await apiClient.delete(`/integrations/${provider}`);
      setConfirmDisconnect(null);
      setNotice(`Disconnected ${provider} integration.`);
      await loadConnections(true);
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || `Failed to disconnect ${provider}.`);
    } finally {
      setBusyProvider(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-zinc-900/40 border border-zinc-800 rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-widest text-zinc-200 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-violet-400" />
              Provider Integrations
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              Connect authorized Slack workspaces, Google Calendars, GitHub notifications, Gmail
              metadata, and Linear workspaces. Raw Slack message bodies, email bodies, calendar
              titles, and private repository code are never retained.
            </p>
          </div>
          <button
            onClick={() => loadConnections()}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="mt-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {loading && connections.length === 0 ? (
          <div className="mt-6 text-xs text-zinc-400">Loading integration status...</div>
        ) : (
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-4">
            {connections.map((conn) => {
              const badge = STATUS_BADGE_MAP[conn.status] || STATUS_BADGE_MAP.NOT_CONNECTED;
              const isConnected = !['NOT_CONFIGURED', 'NOT_CONNECTED', 'DISCONNECTED'].includes(
                conn.status
              );
              const isPaused = conn.status === 'PAUSED';
              const needsReauth = conn.status === 'REAUTHORIZATION_REQUIRED';
              const isBusy = busyProvider === conn.provider;
              const isExpanded = expandedProvider === conn.provider;

              return (
                <article
                  key={conn.provider}
                  className="p-5 rounded-2xl bg-zinc-950/70 border border-zinc-800 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center">
                        {conn.provider === 'slack' ? (
                          <MessageSquare className="w-5 h-5 text-violet-400" />
                        ) : conn.provider === 'github' ? (
                          <GitBranch className="w-5 h-5 text-sky-400" />
                        ) : conn.provider === 'gmail' ? (
                          <Mail className="w-5 h-5 text-rose-400" />
                        ) : conn.provider === 'linear' ? (
                          <Layers className="w-5 h-5 text-indigo-400" />
                        ) : (
                          <Calendar className="w-5 h-5 text-emerald-400" />
                        )}
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-zinc-100">
                          {conn.provider === 'slack'
                            ? 'Slack'
                            : conn.provider === 'github'
                              ? 'GitHub Notifications'
                              : conn.provider === 'gmail'
                                ? 'Gmail'
                                : conn.provider === 'linear'
                                  ? 'Linear'
                                  : 'Google Calendar'}
                        </h3>
                        <p className="text-[11px] text-zinc-400">
                          {conn.accountLabel ||
                            conn.workspaceExternalId ||
                            conn.providerAccountId ||
                            'No account linked'}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  {!conn.configured && conn.setupInstructions && (
                    <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-400">
                      <span className="font-semibold text-zinc-300">Setup Required: </span>
                      {conn.setupInstructions}
                    </div>
                  )}

                  {conn.errorMessage && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-[11px] text-rose-300">
                      {conn.errorMessage}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-[11px] text-zinc-400">
                    <div>
                      <span className="text-zinc-500 block">Last Sync</span>
                      <span className="text-zinc-200">
                        {conn.lastSyncedAt ? new Date(conn.lastSyncedAt).toLocaleString() : 'Never'}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500 block">Coverage</span>
                      <span className="text-zinc-200">
                        {conn.syncState?.coverageNotes ||
                          (conn.scopes.length > 0
                            ? `${conn.scopes.length} granted scopes`
                            : 'No scopes granted')}
                      </span>
                    </div>
                    {conn.provider === 'linear' && (
                      <div className="col-span-2 text-[11px] text-zinc-400">
                        Uses read-only OAuth scope (<code className="text-zinc-300">read</code>) for
                        inbox notifications and assigned issue updates. Issues and assignments are
                        never modified.
                      </div>
                    )}
                    {conn.provider === 'gmail' && (
                      <div className="col-span-2 text-[11px] text-zinc-400">
                        Uses read-only <code className="text-zinc-300">gmail.metadata</code> scope
                        (sender, subject, timestamp, labels, thread ID). Email bodies and
                        attachments are never fetched.
                      </div>
                    )}
                    {conn.provider === 'github' && (
                      <div className="col-span-2 flex flex-wrap gap-3 text-[11px] text-zinc-400">
                        {typeof conn.syncState?.pollIntervalSeconds === 'number' && (
                          <span>Poll interval: {conn.syncState.pollIntervalSeconds}s</span>
                        )}
                        {typeof conn.syncState?.rateLimitRemaining === 'number' && (
                          <span>Rate limit remaining: {conn.syncState.rateLimitRemaining}</span>
                        )}
                      </div>
                    )}
                  </div>

                  {conn.provider === 'github' &&
                    (!isConnected || needsReauth || showGithubTokenForm) && (
                      <form
                        onSubmit={handleGitHubConnectSubmit}
                        className="p-3.5 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="github-pat-input"
                            className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                            GitHub Classic Personal Access Token (notifications scope)
                          </label>
                          <a
                            href="https://github.com/settings/tokens"
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-sky-400 hover:underline inline-flex items-center gap-1"
                          >
                            GitHub Token Settings <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                        <p className="text-[11px] text-zinc-400">
                          Read-only access. GitHub’s REST /notifications endpoint requires a Classic
                          PAT with the <code className="text-zinc-200">notifications</code> scope
                          (fine-grained PATs are rejected by GitHub). Tokens are encrypted with
                          AES-256-GCM and never stored in browser storage.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <input
                            id="github-pat-input"
                            type="password"
                            autoComplete="off"
                            value={githubToken}
                            onChange={(e) => setGithubToken(e.target.value)}
                            placeholder="ghp_..."
                            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 focus:outline-none focus:border-sky-500"
                          />
                          <button
                            type="submit"
                            disabled={isBusy || !githubToken.trim()}
                            className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-semibold text-white"
                          >
                            {isConnected ? 'Replace Credential' : 'Connect GitHub'}
                          </button>
                          {showGithubTokenForm && isConnected && (
                            <button
                              type="button"
                              onClick={() => {
                                setShowGithubTokenForm(false);
                                setGithubToken('');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </form>
                    )}

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/80">
                    {conn.provider !== 'github' && (!isConnected || needsReauth) && (
                      <button
                        onClick={() => handleConnect(conn.provider)}
                        disabled={!conn.configured || isBusy}
                        className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-xs font-semibold text-white"
                      >
                        {needsReauth ? 'Reconnect' : 'Connect'}
                      </button>
                    )}

                    {isConnected && !needsReauth && (
                      <button
                        onClick={() => handleSync(conn.provider)}
                        disabled={isPaused || isBusy}
                        className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-semibold text-zinc-100 flex items-center gap-1"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Sync Now
                      </button>
                    )}

                    {isConnected && !isPaused && (
                      <button
                        onClick={() => handlePauseResume(conn.provider, 'pause')}
                        disabled={isBusy}
                        className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 flex items-center gap-1"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        Pause
                      </button>
                    )}

                    {isPaused && (
                      <button
                        onClick={() => handlePauseResume(conn.provider, 'resume')}
                        disabled={isBusy}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Resume
                      </button>
                    )}

                    {conn.provider === 'github' &&
                      isConnected &&
                      !needsReauth &&
                      !showGithubTokenForm && (
                        <button
                          onClick={() => setShowGithubTokenForm(true)}
                          disabled={isBusy}
                          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 flex items-center gap-1"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Replace Credential
                        </button>
                      )}

                    {conn.provider === 'github' &&
                      isConnected &&
                      !needsReauth &&
                      !showGithubTokenForm && (
                        <button
                          onClick={() => setShowGithubTokenForm(true)}
                          disabled={isBusy}
                          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 flex items-center gap-1"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Replace Credential
                        </button>
                      )}

                    {isConnected && (
                      <button
                        onClick={() => setConfirmDisconnect(conn.provider)}
                        disabled={isBusy}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-xs font-semibold text-rose-300 flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Disconnect
                      </button>
                    )}

                    <button
                      onClick={() => setExpandedProvider(isExpanded ? null : conn.provider)}
                      className="ml-auto px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200 flex items-center gap-1"
                    >
                      Details
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {confirmDisconnect === conn.provider && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-2 text-xs">
                      <span className="text-rose-200">
                        Disconnect {conn.provider} and revoke tokens?
                      </span>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleDisconnect(conn.provider)}
                          className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold"
                        >
                          Confirm
                        </button>
                        <button
                          onClick={() => setConfirmDisconnect(null)}
                          className="px-2.5 py-1 rounded bg-zinc-800 text-zinc-300"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {isExpanded && (
                    <div className="p-3 rounded-xl bg-zinc-900/70 border border-zinc-800 text-[11px] text-zinc-400 space-y-1">
                      <div>Provider Account ID: {conn.providerAccountId || 'N/A'}</div>
                      <div>Workspace ID: {conn.workspaceExternalId || 'N/A'}</div>
                      <div>Sync Phase: {conn.syncState?.phase || 'idle'}</div>
                      <div>Scopes: {conn.scopes.length > 0 ? conn.scopes.join(', ') : 'None'}</div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {pairingChallenge && (
        <div className="bg-violet-500/10 border border-violet-500/30 rounded-3xl p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
                <Monitor className="w-4 h-4 text-violet-400" />
                Approve VS Code Device Pairing
              </h3>
              <p className="text-xs text-zinc-300 mt-1">
                Device <strong>{pairingChallenge.deviceName}</strong> (v
                {pairingChallenge.extensionVersion}) is requesting scoped permissions:{' '}
                <code className="text-violet-300">
                  {pairingChallenge.requestedScopes.join(', ')}
                </code>
                . Source code, keystrokes, and file paths are never collected.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-violet-500/20 text-violet-200 border border-violet-500/30">
              {pairingChallenge.status}
            </span>
          </div>
          <div className="flex gap-2">
            <button
              disabled={pairBusy || pairingChallenge.status !== 'PENDING'}
              onClick={async () => {
                setPairBusy(true);
                try {
                  await apiClient.post('/devices/pair/approve', {
                    challengeCode: pairingChallenge.challengeCode,
                  });
                  setPairingChallenge(null);
                  setNotice('VS Code device paired! Return to VS Code to finish setup.');
                  await loadConnections(true);
                } catch (err: any) {
                  setError(
                    err?.response?.data?.message || err?.message || 'Failed to approve pairing.'
                  );
                } finally {
                  setPairBusy(false);
                }
              }}
              className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-xs font-semibold text-white"
            >
              {pairBusy ? 'Approving...' : 'Approve VS Code Connection'}
            </button>
            <button
              onClick={() => setPairingChallenge(null)}
              className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="bg-zinc-900/30 border border-zinc-800/80 rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-200 flex items-center gap-2">
              <Monitor className="w-4 h-4 text-teal-400" />
              VS Code Extension &amp; Connected Devices
            </h3>
            <p className="text-[11px] text-zinc-400 mt-1">
              Local device pairing via VS Code SecretStorage. Shares derived activity states only
              (never code, keystrokes, or file paths).
            </p>
          </div>
        </div>

        {devices.length === 0 ? (
          <div className="p-4 rounded-2xl bg-zinc-950/60 border border-zinc-800/70 text-xs text-zinc-400 space-y-1.5">
            <div className="font-semibold text-zinc-200">No VS Code devices connected</div>
            <p>
              Install the InterruptIQ VS Code extension and run{' '}
              <code className="text-zinc-200">InterruptIQ: Connect Account</code> from the Command
              Palette to pair this device securely.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {devices.map((dev) => (
              <div
                key={dev.id}
                className="p-4 rounded-2xl bg-zinc-950/70 border border-zinc-800 space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-zinc-100">{dev.deviceName}</div>
                    <div className="text-[11px] text-zinc-400">
                      Extension v{dev.extensionVersion} • Context:{' '}
                      <span className="text-teal-300">{dev.currentContext || 'UNKNOWN'}</span>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-800 text-zinc-200 border border-zinc-700">
                    {dev.status}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-400">
                  Last heartbeat:{' '}
                  {dev.lastHeartbeatAt ? new Date(dev.lastHeartbeatAt).toLocaleString() : 'Never'}
                </div>
                {dev.status !== 'REVOKED' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {dev.status === 'ACTIVE' ? (
                      <button
                        onClick={async () => {
                          await apiClient.post(`/devices/${dev.id}/pause`);
                          await loadConnections(true);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                      >
                        Pause
                      </button>
                    ) : (
                      <button
                        onClick={async () => {
                          await apiClient.post(`/devices/${dev.id}/resume`);
                          await loadConnections(true);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                      >
                        Resume
                      </button>
                    )}
                    <button
                      onClick={async () => {
                        await apiClient.delete(`/devices/${dev.id}`);
                        await loadConnections(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20"
                    >
                      Revoke
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {futureProviders.length > 0 && (
        <div className="bg-zinc-900/30 border border-zinc-800/80 rounded-3xl p-5">
          <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-3">
            Planned Provider Extension Points
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {futureProviders.map((fp) => (
              <div
                key={fp.providerId}
                className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/70 text-xs"
              >
                <div className="font-semibold text-zinc-300">{fp.displayName}</div>
                <div className="text-[10px] text-zinc-500 mt-0.5">Planned</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
