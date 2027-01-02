import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Play, Square, Timer } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { Badge, Button, Card, EmptyState, ErrorState, Input, Skeleton } from '../../components/ui';
import { useToast } from '../../app/providers/ToastProvider';

export function FocusPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [plannedMinutes, setPlannedMinutes] = useState(45);
  const [label, setLabel] = useState('Deep Focus');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['focus-sessions'],
    queryFn: async () => (await apiClient.get('/focus-sessions')).data,
    refetchInterval: 30_000,
  });

  const { data: devicesData } = useQuery({
    queryKey: ['devices-context'],
    queryFn: async () => (await apiClient.get('/devices')).data,
    refetchInterval: 30_000,
  });

  const activeSession = data?.activeSession;
  const devContext = devicesData?.aggregatedContext;

  useEffect(() => {
    if (!activeSession) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [activeSession]);

  const startMutation = useMutation({
    mutationFn: async () =>
      apiClient.post('/focus-sessions', { plannedMinutes, label: label.trim() || 'Deep Focus' }),
    onSuccess: () => {
      pushToast({ title: 'Focus session started', variant: 'success' });
      queryClient.invalidateQueries({ queryKey: ['focus-sessions'] });
    },
    onError: (err: any) => {
      pushToast({
        title: 'Unable to start focus session',
        description: err?.response?.data?.message || err?.message,
        variant: 'error',
      });
    },
  });

  const endMutation = useMutation({
    mutationFn: async (id: string) => apiClient.post(`/focus-sessions/${id}/end`),
    onSuccess: () => {
      pushToast({ title: 'Focus session ended', variant: 'info' });
      queryClient.invalidateQueries({ queryKey: ['focus-sessions'] });
    },
  });

  if (isLoading) return <Skeleton className="h-64" />;
  if (error) return <ErrorState message={(error as Error).message} onRetry={() => refetch()} />;

  const remainingMs = activeSession
    ? Math.max(0, new Date(activeSession.plannedEndAt).getTime() - nowMs)
    : 0;
  const mins = Math.floor(remainingMs / 60000);
  const secs = Math.floor((remainingMs % 60000) / 1000);
  const history = data?.history || [];
  const inferred = data?.inferredContext;
  const prefs = data?.preferences;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold">Focus Workspace</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Server-persisted focus sessions update your inferred attention context across tabs and
          refreshes. Native provider notifications remain read-only.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2 space-y-5">
          {activeSession ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <Badge variant="teal">ACTIVE FOCUS SESSION</Badge>
                <span className="text-xs text-[var(--text-secondary)]">
                  Ends at {new Date(activeSession.plannedEndAt).toLocaleTimeString()}
                </span>
              </div>
              <div className="text-3xl font-semibold tabular-nums tracking-tight">
                {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                Label:{' '}
                <span className="text-[var(--text-primary)] font-medium">
                  {activeSession.label}
                </span>{' '}
                • Planned: {activeSession.plannedMinutes} minutes
              </div>
              <Button
                variant="danger"
                disabled={endMutation.isPending}
                onClick={() => endMutation.mutate(activeSession.id)}
              >
                <Square className="w-3.5 h-3.5" />
                End Session Early
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Timer className="w-4 h-4 text-[var(--accent-primary)]" />
                Start a Focus Session
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    Session label
                  </label>
                  <Input
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Deep Focus"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    Duration (minutes)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[25, 45, 60, 90].map((m) => (
                      <Button
                        key={m}
                        type="button"
                        size="sm"
                        variant={plannedMinutes === m ? 'primary' : 'secondary'}
                        onClick={() => setPlannedMinutes(m)}
                      >
                        {m}m
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
              <Button disabled={startMutation.isPending} onClick={() => startMutation.mutate()}>
                <Play className="w-3.5 h-3.5" />
                {startMutation.isPending ? 'Starting...' : `Start ${plannedMinutes}m Focus Session`}
              </Button>
            </div>
          )}
        </Card>

        <Card className="space-y-3 text-xs">
          <h3 className="text-sm font-semibold">Current Context &amp; Schedule</h3>
          <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
            <div className="text-[11px] text-[var(--text-muted)]">Inferred Attention State</div>
            <div className="font-semibold capitalize">
              {String(inferred?.state || 'available').replace(/_/g, ' ')}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">{inferred?.reason}</div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
            <div className="text-[11px] text-[var(--text-muted)]">Working Schedule</div>
            <div className="font-medium">
              {prefs?.workingHours?.start} – {prefs?.workingHours?.end} ({prefs?.timezone})
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Policy Preset: {prefs?.defaultPolicyPreset || 'BALANCED'}
            </div>
          </div>
        </Card>
      </div>

      <Card className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Observed Developer Context (VS Code)</h3>
          <Badge variant={devContext?.isFresh ? 'teal' : 'neutral'}>
            {devContext?.isFresh ? devContext.state : 'UNAVAILABLE'}
          </Badge>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          {devContext?.isFresh
            ? `Active signal from ${devContext.sourceDeviceName || 'VS Code'} (${devContext.freshDeviceCount} fresh device). Used to protect debugging/editing focus windows without overriding meetings or out-of-office blocks.`
            : 'No fresh VS Code context signal observed. Connect the VS Code extension on the Integrations page to include IDE activity.'}
        </p>
      </Card>

      <Card className="space-y-3">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Clock className="w-4 h-4 text-[var(--accent-secondary)]" />
          Session History
        </h3>
        {history.length === 0 ? (
          <EmptyState
            title="No focus sessions recorded yet"
            description="Start a focus session above to track protected blocks on your timeline."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="py-2 pr-4">Label</th>
                  <th className="py-2 pr-4">Started</th>
                  <th className="py-2 pr-4">Planned</th>
                  <th className="py-2 pr-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {history.map((s: any) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-4 font-medium">{s.label}</td>
                    <td className="py-2 pr-4 text-[var(--text-secondary)]">
                      {new Date(s.startedAt).toLocaleString()}
                    </td>
                    <td className="py-2 pr-4">{s.plannedMinutes}m</td>
                    <td className="py-2 pr-4">
                      <Badge
                        variant={
                          s.status === 'ACTIVE'
                            ? 'teal'
                            : s.status === 'COMPLETED'
                              ? 'success'
                              : 'neutral'
                        }
                      >
                        {s.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
