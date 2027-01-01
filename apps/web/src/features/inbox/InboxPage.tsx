import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Filter, Search } from 'lucide-react';
import { apiClient } from '../../lib/api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Skeleton,
} from '../../components/ui';
import { useToast } from '../../app/providers/ToastProvider';

export function InboxPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('');
  const [decisionFilter, setDecisionFilter] = useState('');
  const [selected, setSelected] = useState<any | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['inbox-events', page, search, source, decisionFilter],
    queryFn: async () => {
      const res = await apiClient.get('/events', {
        params: {
          page,
          limit: 15,
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(source ? { source } : {}),
          ...(decisionFilter ? { decision: decisionFilter } : {}),
        },
      });
      return res.data;
    },
  });

  const feedbackMutation = useMutation({
    mutationFn: async ({ decisionId, userAction }: { decisionId: string; userAction: string }) => {
      return apiClient.post('/feedback', { decisionId, userAction });
    },
    onSuccess: () => {
      pushToast({ title: 'Feedback recorded', variant: 'success' });
      queryClient.invalidateQueries({ queryKey: ['inbox-events'] });
    },
    onError: (err: any) => {
      pushToast({
        title: 'Feedback failed',
        description: err?.response?.data?.message || err?.message,
        variant: 'error',
      });
    },
  });

  const events = data?.events || [];
  const total = data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / 15));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Unified Inbox</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Normalized event metadata and read-only policy recommendations. Raw Slack message text
            is never retained.
          </p>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search authorized metadata (title, sender)..."
            aria-label="Search inbox metadata"
            className="pl-8"
          />
        </div>
        <div className="flex items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          <Select
            aria-label="Filter by source"
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All sources</option>
            <option value="Slack">Slack</option>
            <option value="Manual">Manual</option>
          </Select>
          <Select
            aria-label="Filter by recommendation"
            value={decisionFilter}
            onChange={(e) => {
              setDecisionFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All recommendations</option>
            <option value="NOTIFY NOW">Immediate (NOTIFY NOW)</option>
            <option value="DELAY">Deferred / Batched (DELAY)</option>
            <option value="IGNORE">Ignore</option>
          </Select>
        </div>
      </Card>

      {isLoading ? (
        <Skeleton className="h-72" />
      ) : error ? (
        <ErrorState message={(error as Error).message} onRetry={() => refetch()} />
      ) : events.length === 0 ? (
        <EmptyState
          title="No matching events"
          description="No normalized events match your filters, or no integrations have synced events yet."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <Card className="lg:col-span-2 p-0 overflow-hidden">
            <div className="divide-y divide-[var(--border-subtle)]">
              {events.map((evt: any) => (
                <button
                  key={evt.id}
                  type="button"
                  onClick={() => setSelected(evt)}
                  className={`w-full text-left p-4 hover:bg-[var(--bg-elevated)]/60 transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                    selected?.id === evt.id ? 'bg-[var(--bg-elevated)]' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {evt.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      {evt.body}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {evt.source} • {evt.sender} • {new Date(evt.timestamp).toLocaleString()}
                    </div>
                  </div>
                  <Badge
                    variant={
                      evt.decision?.decision === 'NOTIFY NOW'
                        ? 'success'
                        : evt.decision?.decision === 'DELAY'
                          ? 'accent'
                          : 'neutral'
                    }
                  >
                    {evt.decision?.decision || evt.priority}
                  </Badge>
                </button>
              ))}
            </div>
            <div className="p-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>
                Page {page} of {totalPages} ({total} total)
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </Card>

          <Card className="space-y-4 h-fit">
            {selected ? (
              <>
                <div className="space-y-1">
                  <Badge variant="accent">Policy Recommendation</Badge>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] pt-1">
                    {selected.title}
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Sender: {selected.sender} • {new Date(selected.timestamp).toLocaleString()}
                  </p>
                </div>

                {selected.decision ? (
                  <div className="space-y-2 text-xs">
                    <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
                      <div className="font-semibold">Outcome: {selected.decision.decision}</div>
                      <div className="text-[var(--text-secondary)]">{selected.decision.reason}</div>
                    </div>
                    {Array.isArray(selected.decision.signalsUsed) && (
                      <div className="flex flex-wrap gap-1.5">
                        {selected.decision.signalsUsed.map((sig: string) => (
                          <Badge key={sig} variant="neutral">
                            {sig}
                          </Badge>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-2 pt-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={feedbackMutation.isPending}
                        onClick={() =>
                          feedbackMutation.mutate({
                            decisionId: selected.decision.id,
                            userAction: 'ACCEPTED',
                          })
                        }
                      >
                        Accurate
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={feedbackMutation.isPending}
                        onClick={() =>
                          feedbackMutation.mutate({
                            decisionId: selected.decision.id,
                            userAction: 'OVERRIDDEN',
                          })
                        }
                      >
                        Disagree
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    No policy decision recorded for this event.
                  </p>
                )}

                {selected.metadata?.slackPermalink && (
                  <a
                    href={selected.metadata.slackPermalink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-[var(--accent-primary)] hover:underline"
                  >
                    Open in Slack <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                Select an event from the list to inspect its policy recommendation, signals, and
                metadata.
              </p>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
