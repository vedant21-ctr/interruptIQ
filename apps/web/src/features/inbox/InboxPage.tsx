import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Filter, GitBranch, Inbox, Layers, Search } from 'lucide-react';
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
  const [tab, setTab] = useState<'all' | 'developer' | 'clusters'>('all');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('');
  const [repository, setRepository] = useState('');
  const [reason, setReason] = useState('');
  const [decisionFilter, setDecisionFilter] = useState('');
  const [selected, setSelected] = useState<any | null>(null);

  const effectiveSource = tab === 'developer' ? 'GitHub' : source;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [
      'inbox-events',
      tab,
      page,
      search,
      effectiveSource,
      repository,
      reason,
      decisionFilter,
    ],
    queryFn: async () => {
      const res = await apiClient.get('/events', {
        params: {
          page,
          limit: tab === 'developer' ? 30 : 15,
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(effectiveSource ? { source: effectiveSource } : {}),
          ...(repository.trim() ? { repository: repository.trim() } : {}),
          ...(reason ? { reason } : {}),
          ...(decisionFilter ? { decision: decisionFilter } : {}),
        },
      });
      return res.data;
    },
    enabled: tab !== 'clusters',
  });

  const aiStatusQuery = useQuery({
    queryKey: ['events-ai-status'],
    queryFn: async () => (await apiClient.get('/events/ai-status')).data?.model,
  });

  const clustersQuery = useQuery({
    queryKey: ['events-clusters'],
    queryFn: async () => (await apiClient.get('/events/clusters')).data?.clusters || [],
    enabled: tab === 'clusters',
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

  const events = data?.items || data?.events || [];
  const total = data?.total || 0;
  const pageSize = tab === 'developer' ? 30 : 15;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const devQueueGroups = [
    {
      key: 'review_requested',
      label: 'Review Request Notifications (Historical)',
      items: events.filter((e: any) => e.metadata?.github?.reason === 'review_requested'),
    },
    {
      key: 'mention',
      label: 'Direct Mentions',
      items: events.filter((e: any) => e.metadata?.github?.reason === 'mention'),
    },
    {
      key: 'assign',
      label: 'Assignment-Related Notifications',
      items: events.filter((e: any) => e.metadata?.github?.reason === 'assign'),
    },
    {
      key: 'security_alert',
      label: 'Security Alerts',
      items: events.filter((e: any) => e.metadata?.github?.reason === 'security_alert'),
    },
    {
      key: 'ci_activity',
      label: 'CI Activity',
      items: events.filter((e: any) => e.metadata?.github?.reason === 'ci_activity'),
    },
    {
      key: 'other',
      label: 'Other Subscribed Activity',
      items: events.filter(
        (e: any) =>
          !['review_requested', 'mention', 'assign', 'security_alert', 'ci_activity'].includes(
            e.metadata?.github?.reason
          )
      ),
    },
  ];

  const safeExternalHref =
    selected?.metadata?.slackPermalink &&
    (String(selected.metadata.slackPermalink).startsWith('https://github.com/') ||
      String(selected.metadata.slackPermalink).startsWith('https://slack.com/'))
      ? String(selected.metadata.slackPermalink)
      : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Unified Inbox &amp; Developer Queue</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Normalized Slack, GitHub, Gmail, and Linear metadata with read-only policy
            recommendations. Raw message and email bodies are never retained. text and private
            repository code are never retained.
          </p>
        </div>
        <div className="inline-flex rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-1">
          <button
            type="button"
            onClick={() => {
              setTab('all');
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'all'
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" />
            All Events
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('developer');
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'developer'
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            Developer Queue
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('clusters');
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'clusters'
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Semantic Clusters
          </button>
        </div>
      </div>

      {aiStatusQuery.data && !aiStatusQuery.data.available && (
        <Card className="p-3 border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
          AI classification model ({aiStatusQuery.data.version}) is currently unavailable:{' '}
          {aiStatusQuery.data.lastError || 'offline'}. Deterministic rules and provider metadata
          remain active.
        </Card>
      )}

      {/* Filters */}
      <Card className="p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search authorized metadata (title, repository, sender)..."
            aria-label="Search inbox metadata"
            className="pl-8"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          {tab === 'all' && (
            <Select
              aria-label="Filter by source"
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All sources</option>
              <option value="GitHub">GitHub</option>
              <option value="Slack">Slack</option>
              <option value="Gmail">Gmail</option>
              <option value="Linear">Linear</option>
              <option value="Manual">Manual</option>
            </Select>
          )}
          <Input
            value={repository}
            onChange={(e) => {
              setRepository(e.target.value);
              setPage(1);
            }}
            placeholder="Repository (owner/repo)"
            aria-label="Filter by repository"
            className="w-44"
          />
          <Select
            aria-label="Filter by GitHub reason"
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All reasons</option>
            <option value="review_requested">Review Requested</option>
            <option value="mention">Direct Mention</option>
            <option value="assign">Assigned</option>
            <option value="security_alert">Security Alert</option>
            <option value="ci_activity">CI Activity</option>
            <option value="team_mention">Team Mention</option>
            <option value="subscribed">Subscribed</option>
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

      {tab === 'clusters' ? (
        clustersQuery.isLoading ? (
          <Skeleton className="h-72" />
        ) : clustersQuery.error ? (
          <ErrorState
            message={(clustersQuery.error as Error).message}
            onRetry={() => clustersQuery.refetch()}
          />
        ) : (clustersQuery.data || []).length === 0 ? (
          <EmptyState
            title="No semantic clusters yet"
            description="Notifications are grouped automatically once ingested and embedded by the ONNX model."
          />
        ) : (
          <div className="space-y-4">
            {(clustersQuery.data || []).map((cluster: any) => (
              <Card key={cluster.id} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">{cluster.title}</h3>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {cluster.source} • {cluster.memberCount} related event
                      {cluster.memberCount === 1 ? '' : 's'} • Model: {cluster.modelVersion}
                    </p>
                  </div>
                  <Badge variant="accent">{cluster.category}</Badge>
                </div>
                {Array.isArray(cluster.events) && cluster.events.length > 0 && (
                  <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-lg">
                    {cluster.events.map((evt: any) => (
                      <div
                        key={evt.id}
                        className="p-2.5 text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-medium truncate">{evt.title}</div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {evt.sender} • {new Date(evt.timestamp).toLocaleString()}
                          </div>
                        </div>
                        {evt.decision?.decision && (
                          <Badge variant="neutral">{evt.decision.decision}</Badge>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            ))}
          </div>
        )
      ) : isLoading ? (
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
            {tab === 'developer' ? (
              <div className="divide-y divide-[var(--border-subtle)]">
                {devQueueGroups
                  .filter((g) => g.items.length > 0)
                  .map((group) => (
                    <div key={group.key}>
                      <div className="px-4 py-2 bg-[var(--bg-canvas)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center justify-between">
                        <span>{group.label}</span>
                        <span>{group.items.length}</span>
                      </div>
                      <div className="divide-y divide-[var(--border-subtle)]">
                        {group.items.map((evt: any) => (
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
                                {evt.metadata?.github?.repositoryFullName || evt.sender} •{' '}
                                {evt.metadata?.github?.subjectType || 'Thread'}
                              </div>
                              <div className="text-[11px] text-[var(--text-secondary)] truncate">
                                {evt.title}
                              </div>
                              <div className="text-[10px] text-[var(--text-muted)]">
                                Source updated: {new Date(evt.timestamp).toLocaleString()}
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
                    </div>
                  ))}
              </div>
            ) : (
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
            )}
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
                    Sender / Repo: {selected.sender} • Source:{' '}
                    {new Date(selected.timestamp).toLocaleString()}
                  </p>
                  {selected.createdAt && (
                    <p className="text-[10px] text-[var(--text-muted)]">
                      Observed: {new Date(selected.createdAt).toLocaleString()}
                    </p>
                  )}
                  {selected.metadata?.github && (
                    <div className="pt-1 text-[11px] text-[var(--text-secondary)] space-y-0.5">
                      <div>Repository: {selected.metadata.github.repositoryFullName}</div>
                      <div>
                        Type: {selected.metadata.github.subjectType} • Reason:{' '}
                        {selected.metadata.github.reason}
                      </div>
                    </div>
                  )}
                </div>

                {selected.aiClassification && (
                  <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">AI Classification</span>
                      <Badge
                        variant={
                          selected.aiClassification.source === 'model_unavailable'
                            ? 'neutral'
                            : 'accent'
                        }
                      >
                        {selected.aiClassification.source === 'onnx_multilingual_prototype'
                          ? 'ONNX Model'
                          : selected.aiClassification.source}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      Category:{' '}
                      <span className="font-medium">{selected.aiClassification.category}</span> •
                      Urgency:{' '}
                      <span className="font-medium">{selected.aiClassification.urgency}</span> •
                      Intent:{' '}
                      <span className="font-medium">{selected.aiClassification.intent}</span>
                    </div>
                    {selected.aiClassification.evidenceType && (
                      <div className="text-[10px] text-[var(--text-muted)]">
                        Evidence analyzed:{' '}
                        {selected.aiClassification.evidenceType === 'provider_metadata'
                          ? 'Authorized Provider Metadata'
                          : selected.aiClassification.evidenceType === 'notification_text'
                            ? 'Notification Text'
                            : 'User-Supplied Content'}
                      </div>
                    )}
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {selected.aiClassification.explanation}
                    </div>
                    {selected.cluster && (
                      <div className="text-[11px] text-[var(--accent-secondary)]">
                        Semantic Cluster: {selected.cluster.title} ({selected.cluster.memberCount}{' '}
                        related)
                      </div>
                    )}
                  </div>
                )}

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

                {safeExternalHref && (
                  <a
                    href={safeExternalHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-[var(--accent-primary)] hover:underline"
                  >
                    {selected.source === 'GitHub'
                      ? 'Open on GitHub'
                      : selected.source === 'Gmail'
                        ? 'Open in Gmail'
                        : selected.source === 'Linear'
                          ? 'Open in Linear'
                          : 'Open in Slack'}{' '}
                    <ExternalLink className="w-3.5 h-3.5" />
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
