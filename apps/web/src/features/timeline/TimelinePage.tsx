import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Calendar, Clock } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { Badge, Card, EmptyState, ErrorState, Input, Select, Skeleton } from '../../components/ui';

export function TimelinePage() {
  const [daysBack, setDaysBack] = useState(7);
  const [outcomeFilter, setOutcomeFilter] = useState('');

  const startAt = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const endAt = new Date().toISOString().slice(0, 10);

  const {
    data: report,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['timeline-report', startAt, endAt],
    queryFn: async () => {
      const res = await apiClient.post('/focus-report/generate', {
        startAt: new Date(`${startAt}T00:00:00`).toISOString(),
        endAt: new Date(`${endAt}T23:59:59`).toISOString(),
      });
      return res.data?.report;
    },
  });

  if (isLoading) return <Skeleton className="h-72" />;
  if (error) return <ErrorState message={(error as Error).message} onRetry={() => refetch()} />;

  const deliveries = (report?.simulatedDeliveries || []).filter(
    (d: any) => !outcomeFilter || d.outcome === outcomeFilter
  );
  const tz = report?.assumptions?.workingHours?.tz || 'UTC';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Attention Timeline</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Historical arrivals vs. counterfactual simulated delivery timestamps in {tz}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select
            aria-label="Time window"
            value={String(daysBack)}
            onChange={(e) => setDaysBack(Number(e.target.value))}
          >
            <option value="1">Last 24 hours</option>
            <option value="7">Last 7 days</option>
            <option value="14">Last 14 days</option>
            <option value="30">Last 30 days</option>
          </Select>
          <Select
            aria-label="Filter by outcome"
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value)}
          >
            <option value="">All outcomes</option>
            <option value="DELIVER">DELIVER</option>
            <option value="DELAY_TO_MEETING_END">DELAY_TO_MEETING_END</option>
            <option value="DELAY_TO_BOUNDARY">DELAY_TO_BOUNDARY</option>
            <option value="BATCH">BATCH</option>
          </Select>
        </div>
      </div>

      {deliveries.length === 0 ? (
        <EmptyState
          icon={<Calendar className="w-5 h-5" />}
          title="No timeline events in this window"
          description="Synchronize Slack or Google Calendar, or expand your date window to inspect historical arrivals and simulated deliveries."
        />
      ) : (
        <Card className="p-0 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 px-4">Interruption ID</th>
                <th className="py-2.5 px-4">Observed Arrival ({tz})</th>
                <th className="py-2.5 px-4">Simulated Delivery ({tz})</th>
                <th className="py-2.5 px-4">Delay</th>
                <th className="py-2.5 px-4">Policy Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {deliveries.map((item: any) => (
                <tr key={item.interruptionId} className="hover:bg-[var(--bg-elevated)]/40">
                  <td className="py-2.5 px-4 font-mono text-[11px]">{item.interruptionId}</td>
                  <td className="py-2.5 px-4">
                    {new Date(item.originalArrivalAt).toLocaleString(undefined, { timeZone: tz })}
                  </td>
                  <td className="py-2.5 px-4 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[var(--accent-secondary)]" />
                    {new Date(item.simulatedDeliveryAt).toLocaleString(undefined, { timeZone: tz })}
                  </td>
                  <td className="py-2.5 px-4 tabular-nums">{item.delayMinutes}m</td>
                  <td className="py-2.5 px-4">
                    <Badge variant={item.outcome === 'DELIVER' ? 'success' : 'accent'}>
                      {item.outcome}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
