import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, RefreshCw } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { Badge, Button, Card, EmptyState, ErrorState, Input, Skeleton } from '../../components/ui';

export function ReplayPage() {
  const [startAt, setStartAt] = useState(() =>
    new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
  const [endAt, setEndAt] = useState(() => new Date().toISOString().slice(0, 10));

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['policy-comparison', startAt, endAt],
    queryFn: async () => {
      const res = await apiClient.post('/focus-report/compare-policies', {
        startAt: new Date(`${startAt}T00:00:00`).toISOString(),
        endAt: new Date(`${endAt}T23:59:59`).toISOString(),
      });
      return res.data?.comparison;
    },
  });

  if (isLoading) return <Skeleton className="h-80" />;
  if (error) return <ErrorState message={(error as Error).message} onRetry={() => refetch()} />;

  const comparisons = data?.comparisons || [];
  const totalInterruptions = data?.totalUniqueInterruptions ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Activity className="w-4 h-4 text-[var(--accent-primary)]" />
            Attention Replay — Policy Comparison
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Counterfactual comparison across BALANCED, DEEP_FOCUS, and RESPONSIVE on your actual
            historical events. Read-only: never alters live notifications.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            aria-label="Replay start date"
            value={startAt}
            onChange={(e) => setStartAt(e.target.value)}
            className="w-auto"
          />
          <Input
            type="date"
            aria-label="Replay end date"
            value={endAt}
            onChange={(e) => setEndAt(e.target.value)}
            className="w-auto"
          />
          <Button size="sm" variant="secondary" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            Run Replay
          </Button>
        </div>
      </div>

      {totalInterruptions === 0 ? (
        <EmptyState
          title="No historical events available for replay"
          description="Connect Slack or Google Calendar or expand your date range to compare how BALANCED, DEEP_FOCUS, and RESPONSIVE policies behave on your real data."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {comparisons.map((item: any) => (
              <Card key={item.preset} className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">{item.preset}</h3>
                  <Badge variant="accent">SIMULATED</Badge>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[var(--text-muted)] block text-[11px]">Immediate</span>
                    <span className="font-semibold tabular-nums">{item.immediateDeliveries}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block text-[11px]">Deferred</span>
                    <span className="font-semibold tabular-nums">{item.delayedEvents}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block text-[11px]">Batched</span>
                    <span className="font-semibold tabular-nums">{item.batchedEvents}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block text-[11px]">
                      Avg / Max Delay
                    </span>
                    <span className="font-semibold tabular-nums">
                      {item.averageDelayMinutes ?? 'N/A'}m / {item.maxDelayMinutes ?? 'N/A'}m
                    </span>
                  </div>
                </div>
                <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                  Longest focus opportunity: {item.longestSimulatedGapMinutes ?? 'N/A'}m • Harmful
                  reviews: {item.reviewedHarmfulDelays}
                </div>
              </Card>
            ))}
          </div>

          <Card className="space-y-3">
            <h3 className="text-sm font-semibold">
              Delivery Distribution &amp; Trade-off Visualization
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Longer protected focus blocks trade off against higher average notification delay. All
              presets preserve configured critical-incident and priority-sender safeguards.
            </p>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={comparisons}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272f" />
                  <XAxis dataKey="preset" stroke="#a1a1aa" fontSize={12} />
                  <YAxis stroke="#a1a1aa" fontSize={12} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="immediateDeliveries" name="Immediate" fill="#2DD4BF" />
                  <Bar dataKey="delayedEvents" name="Deferred" fill="#8B7CF6" />
                  <Bar dataKey="batchedEvents" name="Batched" fill="#FBBF24" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
