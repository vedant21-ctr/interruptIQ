import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Link2,
  MessageSquare,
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
  const [loading, setLoading] = useState(true);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState<SupportedIntegrationProvider | null>(
    null
  );
  const [expandedProvider, setExpandedProvider] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadConnections = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiClient.get('/integrations');
      if (res.data?.connections) {
        setConnections(res.data.connections);
      }
      if (Array.isArray(res.data?.futureProviders)) {
        setFutureProviders(res.data.futureProviders);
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
              Connect authorized Slack workspaces and Google Calendars. Raw message bodies and
              calendar titles are discarded during normalization.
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
                        ) : (
                          <Calendar className="w-5 h-5 text-emerald-400" />
                        )}
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-zinc-100">
                          {conn.provider === 'slack' ? 'Slack' : 'Google Calendar'}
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
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/80">
                    {(!isConnected || needsReauth) && (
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
