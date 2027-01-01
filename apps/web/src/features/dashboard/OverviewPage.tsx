import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, ArrowRight, Calendar, Inbox, Link2, ShieldAlert, Timer } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '../../components/ui';

export function OverviewPage() {
  const {
    data: focusData,
    isLoading: focusLoading,
    error: focusError,
    refetch: refetchFocus,
  } = useQuery({
    queryKey: ['focus-sessions'],
    queryFn: async () => (await apiClient.get('/focus-sessions')).data,
  });

  const { data: integrations = [] } = useQuery({
    queryKey: ['integrations'],
    queryFn: async () => (await apiClient.get('/integrations')).data?.connections || [],
  });

  const {
    data: report,
    isLoading: reportLoading,
    error: reportError,
    refetch: refetchReport,
  } = useQuery({
    queryKey: ['overview-report'],
    queryFn: async () => (await apiClient.post('/focus-report/generate', {})).data?.report,
  });

  const { data: recentEvents = [] } = useQuery({
    queryKey: ['overview-events'],
    queryFn: async () =>
      (await apiClient.get('/events', { params: { limit: 5 } })).data?.events || [],
  });

  if (focusLoading || reportLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (focusError || reportError) {
    return (
      <ErrorState
        message={(focusError || reportError)?.message || 'Failed to load workspace overview'}
        onRetry={() => {
          refetchFocus();
          refetchReport();
        }}
      />
    );
  }

  const metrics = report?.metrics;
  const totalEvents = metrics?.totalInterruptions?.value ?? 0;
  const outcomes = metrics?.outcomeBreakdown?.value || {
    DELIVER: 0,
    DELAY_TO_MEETING_END: 0,
    DELAY_TO_BOUNDARY: 0,
    BATCH: 0,
  };
  const deferredCount = (outcomes.DELAY_TO_MEETING_END || 0) + (outcomes.DELAY_TO_BOUNDARY || 0);
  const longestGap = metrics?.longestSimulatedGapMinutes?.value;
  const availability = report?.dataAvailability;
  const inferred = focusData?.inferredContext;
  const activeSession = focusData?.activeSession;

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Workspace Overview</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Timezone: {focusData?.preferences?.timezone || 'UTC'} • 14-day rolling window
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/app/focus">
            <Button variant="secondary" size="sm">
              <Timer className="w-3.5 h-3.5" />
              {activeSession ? 'Active Focus Session' : 'Start Focus Session'}
            </Button>
          </Link>
          <Link to="/app/onboarding">
            <Button variant="ghost" size="sm">
              Setup Guide
            </Button>
          </Link>
        </div>
      </div>

      {/* Data Coverage & Status */}
      {availability && availability.status !== 'FULLY_SYNCHRONIZED' && (
        <Card className="p-4 flex flex-wrap items-center justify-between gap-3 border-amber-500/30 bg-amber-500/5">
          <div className="flex items-start gap-2.5 text-xs">
            <ShieldAlert className="w-4 h-4 text-[var(--status-warning)] shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-[var(--text-primary)]">
                Coverage Status: {availability.status}
              </div>
              <div className="text-[var(--text-secondary)]">
                {availability.limitations?.[0] ||
                  'Connect Slack or Google Calendar to analyze real historical activity.'}
              </div>
            </div>
          </div>
          <Link to="/app/integrations">
            <Button size="sm" variant="secondary">
              <Link2 className="w-3.5 h-3.5" /> Manage Integrations
            </Button>
          </Link>
        </Card>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Inferred Attention State
            </span>
            <Badge variant="accent">INFERRED</Badge>
          </div>
          <div className="text-lg font-semibold capitalize">
            {String(inferred?.state || 'available').replace(/_/g, ' ')}
          </div>
          <p className="text-[11px] text-[var(--text-muted)] line-clamp-2">
            {inferred?.reason || 'Evaluated against working hours and calendar blocks.'}
          </p>
        </Card>

        <Card className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Observed Events
            </span>
            <Badge variant="teal">OBSERVED</Badge>
          </div>
          <div className="text-2xl font-semibold tabular-nums">{totalEvents}</div>
          <p className="text-[11px] text-[var(--text-muted)]">
            Immediate recommendations: {outcomes.DELIVER || 0}
          </p>
        </Card>

        <Card className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Simulated Deferrals &amp; Batches
            </span>
            <Badge variant="neutral">SIMULATED</Badge>
          </div>
          <div className="text-2xl font-semibold tabular-nums">
            {deferredCount + (outcomes.BATCH || 0)}
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            {deferredCount} deferred • {outcomes.BATCH || 0} batched (read-only)
          </p>
        </Card>

        <Card className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Longest Focus Opportunity
            </span>
            <Badge variant={longestGap == null ? 'warning' : 'neutral'}>
              {longestGap == null ? 'UNAVAILABLE' : 'SIMULATED'}
            </Badge>
          </div>
          <div className="text-2xl font-semibold tabular-nums">
            {longestGap == null ? 'N/A' : `${longestGap}m`}
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            {metrics?.eligibleWorkingMinutes?.value ?? 0}m eligible working window
          </p>
        </Card>
      </div>

      {/* Main Content Split: Priority Events + Integration Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Inbox className="w-4 h-4 text-[var(--accent-primary)]" />
              Recent Events &amp; Recommendations
            </h3>
            <Link
              to="/app/inbox"
              className="text-xs text-[var(--accent-primary)] hover:underline flex items-center gap-1"
            >
              Open Inbox <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          {recentEvents.length === 0 ? (
            <EmptyState
              title="No observed events yet"
              description="Connect Slack or Google Calendar to analyze real incoming messages and meetings."
              action={
                <Link to="/app/integrations">
                  <Button size="sm">Connect an integration</Button>
                </Link>
              }
            />
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {recentEvents.map((evt: any) => (
                <div
                  key={evt.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)] truncate">
                      {evt.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {evt.source} • {evt.sender} • {new Date(evt.timestamp).toLocaleString()}
                    </div>
                  </div>
                  <Badge variant={evt.decision?.decision === 'NOTIFY NOW' ? 'success' : 'accent'}>
                    {evt.decision?.decision || evt.priority}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[var(--accent-secondary)]" />
              Integration Health
            </h3>
            <Link
              to="/integrations"
              className="text-xs text-[var(--accent-primary)] hover:underline"
            >
              Configure
            </Link>
          </div>
          <div className="space-y-2.5">
            {integrations.map((conn: any) => (
              <div
                key={conn.provider}
                className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-medium capitalize">{conn.provider}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {conn.lastSyncedAt
                      ? `Synced ${new Date(conn.lastSyncedAt).toLocaleDateString()}`
                      : 'Not synced yet'}
                  </div>
                </div>
                <Badge
                  variant={
                    conn.status === 'CONNECTED'
                      ? 'success'
                      : conn.status === 'PAUSED'
                        ? 'warning'
                        : 'neutral'
                  }
                >
                  {conn.status}
                </Badge>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Compare policies on your data</span>
            <Link to="/app/replay">
              <Button size="sm" variant="secondary">
                <Activity className="w-3.5 h-3.5" /> Replay
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
