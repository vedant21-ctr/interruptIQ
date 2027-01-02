import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { apiClient } from '../../lib/api';
import { Badge, Button, Card, ErrorState, Input, Select, Skeleton } from '../../components/ui';
import { useToast } from '../../app/providers/ToastProvider';

const DAYS = [
  { id: 1, label: 'Mon' },
  { id: 2, label: 'Tue' },
  { id: 3, label: 'Wed' },
  { id: 4, label: 'Thu' },
  { id: 5, label: 'Fri' },
  { id: 6, label: 'Sat' },
  { id: 0, label: 'Sun' },
];

export function PoliciesPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [form, setForm] = useState<any>(null);
  const [sendersText, setSendersText] = useState('');
  const [channelsText, setChannelsText] = useState('');
  const [incidentText, setIncidentText] = useState('');
  const [priorityReposText, setPriorityReposText] = useState('');
  const [includedReposText, setIncludedReposText] = useState('');
  const [excludedReposText, setExcludedReposText] = useState('');
  const [nlInstruction, setNlInstruction] = useState('');
  const [nlPreview, setNlPreview] = useState<any | null>(null);
  const [previousSnapshot, setPreviousSnapshot] = useState<any | null>(null);
  const [dismissedRecs, setDismissedRecs] = useState<string[]>([]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['attention-preferences'],
    queryFn: async () => (await apiClient.get('/focus-report/preferences')).data?.preferences,
  });

  const recsQuery = useQuery({
    queryKey: ['policy-recommendations'],
    queryFn: async () => (await apiClient.get('/focus-report/recommendations')).data,
  });

  const syncFormState = (prefs: any) => {
    setForm(prefs);
    setSendersText((prefs.prioritySenders || []).join(', '));
    setChannelsText((prefs.priorityChannels || []).join(', '));
    setIncidentText((prefs.incidentChannelKeywords || []).join(', '));
    setPriorityReposText((prefs.priorityRepositories || []).join(', '));
    setIncludedReposText((prefs.includedRepositories || []).join(', '));
    setExcludedReposText((prefs.excludedRepositories || []).join(', '));
  };

  useEffect(() => {
    if (data && !form) {
      syncFormState(data);
    }
  }, [data, form]);

  const previewMutation = useMutation({
    mutationFn: async (instruction: string) =>
      (await apiClient.post('/focus-report/nl-policy/preview', { instruction })).data,
    onSuccess: (res) => {
      setNlPreview(res);
    },
    onError: (err: any) => {
      pushToast({
        title: 'Preview failed',
        description: err?.response?.data?.message || err?.message,
        variant: 'error',
      });
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (payload: any) => apiClient.patch('/focus-report/preferences', payload),
    onSuccess: (res) => {
      if (res.data?.preferences) {
        syncFormState(res.data.preferences);
      }
      queryClient.invalidateQueries({ queryKey: ['attention-preferences'] });
      queryClient.invalidateQueries({ queryKey: ['focus-sessions'] });
      queryClient.invalidateQueries({ queryKey: ['policy-recommendations'] });
      pushToast({ title: 'Policy preferences saved', variant: 'success' });
    },
    onError: (err: any) => {
      pushToast({
        title: 'Failed to save policies',
        description: err?.response?.data?.message || err?.message,
        variant: 'error',
      });
    },
  });

  if (isLoading || !form) return <Skeleton className="h-80" />;
  if (error) return <ErrorState message={(error as Error).message} onRetry={() => refetch()} />;

  const toggleDay = (dayId: number) => {
    const exists = form.workingDays.includes(dayId);
    const next = exists
      ? form.workingDays.filter((d: number) => d !== dayId)
      : [...form.workingDays, dayId];
    if (next.length > 0) setForm({ ...form, workingDays: next });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const parseCsv = (raw: string) =>
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    saveMutation.mutate({
      timezone: form.timezone,
      workingDays: form.workingDays,
      workingHours: form.workingHours,
      preferredFocusMinutes: Number(form.preferredFocusMinutes),
      maximumDelayMinutes: Number(form.maximumDelayMinutes),
      recoveryMinutesAssumption: Number(form.recoveryMinutesAssumption),
      defaultPolicyPreset: form.defaultPolicyPreset,
      prioritySenders: parseCsv(sendersText),
      priorityChannels: parseCsv(channelsText),
      incidentChannelKeywords: parseCsv(incidentText),
      priorityRepositories: parseCsv(priorityReposText),
      includedRepositories: parseCsv(includedReposText),
      excludedRepositories: parseCsv(excludedReposText),
      prioritizeReviewRequests: form.prioritizeReviewRequests ?? true,
      prioritizeMentions: form.prioritizeMentions ?? true,
      prioritizeAssignments: form.prioritizeAssignments ?? true,
      batchGeneralGithubActivity: form.batchGeneralGithubActivity ?? true,
    });
  };

  const applyPatchWithConfirmation = (patch: Record<string, any>) => {
    setPreviousSnapshot(form);
    saveMutation.mutate(patch, {
      onSuccess: () => {
        setNlPreview(null);
      },
    });
  };

  const handleRestorePrevious = () => {
    if (!previousSnapshot) return;
    const toRestore = previousSnapshot;
    setPreviousSnapshot(null);
    saveMutation.mutate(toRestore);
  };

  const visibleRecs = (recsQuery.data?.recommendations || []).filter(
    (r: any) => !dismissedRecs.includes(r.id)
  );

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[var(--accent-primary)]" />
            Attention Policies &amp; Natural-Language Rules
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Draft policies in plain English, preview historical impact before saving, and manage
            working schedule &amp; safety rules.
          </p>
        </div>
        {previousSnapshot && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={saveMutation.isPending}
            onClick={handleRestorePrevious}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restore Previous Preferences
          </Button>
        )}
      </div>

      {/* Natural-Language Policy Builder */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold flex items-center gap-1.5">
            <Wand2 className="w-4 h-4 text-[var(--accent-primary)]" />
            Natural-Language Policy Builder
          </h3>
          <Badge variant="neutral">Read-Only Preview First</Badge>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            'Prioritize GitHub review requests',
            'Batch general GitHub notifications',
            'Limit notification delays to 30 minutes',
            'Set my working hours from 9 AM to 6 PM',
            'Use Deep Focus mode during working hours',
          ].map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setNlInstruction(ex);
                setNlPreview(null);
              }}
              className="px-2.5 py-1 rounded-full text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {ex}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <Input
            value={nlInstruction}
            onChange={(e) => {
              setNlInstruction(e.target.value);
              setNlPreview(null);
            }}
            placeholder='e.g. "Limit notification delays to 30 minutes and batch general GitHub notifications"'
            aria-label="Natural-language policy instruction"
            className="flex-1 min-w-[240px]"
          />
          <Button
            type="button"
            disabled={previewMutation.isPending || !nlInstruction.trim()}
            onClick={() => previewMutation.mutate(nlInstruction)}
          >
            {previewMutation.isPending ? 'Simulating...' : 'Preview Impact'}
          </Button>
        </div>

        {nlPreview && (
          <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Policy Draft &amp; Historical Impact Preview</span>
              <Badge
                variant={
                  nlPreview.compilation?.status === 'ready'
                    ? 'success'
                    : nlPreview.compilation?.status === 'needs_clarification'
                      ? 'neutral'
                      : 'danger'
                }
              >
                {nlPreview.compilation?.status}
              </Badge>
            </div>

            {nlPreview.compilation?.errors?.length > 0 && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  {nlPreview.compilation.errors.map((err: string) => (
                    <div key={err}>{err}</div>
                  ))}
                </div>
              </div>
            )}

            {nlPreview.compilation?.clarificationPrompt && (
              <div className="text-[var(--text-secondary)]">
                {nlPreview.compilation.clarificationPrompt}
              </div>
            )}

            {nlPreview.compilation?.warnings?.length > 0 && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-200 space-y-1">
                {nlPreview.compilation.warnings.map((w: string) => (
                  <div key={w}>{w}</div>
                ))}
              </div>
            )}

            {nlPreview.compilation?.status === 'ready' && (
              <>
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Proposed Changes (not saved yet):
                  </div>
                  {nlPreview.compilation.changes.length === 0 ? (
                    <div className="text-[var(--text-muted)]">
                      Your current preferences already match this instruction.
                    </div>
                  ) : (
                    <ul className="space-y-1">
                      {nlPreview.compilation.changes.map((c: any) => (
                        <li key={c.field} className="text-[11px]">
                          <span className="font-semibold">{c.label}:</span>{' '}
                          <span className="text-[var(--text-muted)]">
                            {JSON.stringify(c.previousValue)}
                          </span>{' '}
                          →{' '}
                          <span className="text-[var(--accent-secondary)]">
                            {JSON.stringify(c.proposedValue)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {nlPreview.simulation?.paused ? (
                  <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-200">
                    Historical simulation is paused by your Privacy Settings.
                  </div>
                ) : nlPreview.simulation?.current && nlPreview.simulation?.proposed ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-subtle)]">
                    <div className="p-2.5 rounded-lg border border-[var(--border-subtle)]">
                      <div className="font-semibold mb-1">
                        Current Policy (Simulated on {nlPreview.simulation.totalObservedEvents}{' '}
                        observed events)
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Immediate: {nlPreview.simulation.current.immediateNotifications} • Deferred:{' '}
                        {nlPreview.simulation.current.deferredNotifications} • Batched:{' '}
                        {nlPreview.simulation.current.batchedNotifications} • Max delay:{' '}
                        {nlPreview.simulation.current.maximumDelayMinutes}m
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg border border-[var(--accent-primary)]/40">
                      <div className="font-semibold mb-1">Proposed Policy (Simulated)</div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Immediate: {nlPreview.simulation.proposed.immediateNotifications} •
                        Deferred: {nlPreview.simulation.proposed.deferredNotifications} • Batched:{' '}
                        {nlPreview.simulation.proposed.batchedNotifications} • Max delay:{' '}
                        {nlPreview.simulation.proposed.maximumDelayMinutes}m
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={saveMutation.isPending || nlPreview.compilation.changes.length === 0}
                    onClick={() => applyPatchWithConfirmation(nlPreview.compilation.proposedPatch)}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Confirm &amp; Apply Policy
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setNlPreview(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </Card>

      {/* Intelligent Recommendations */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[var(--accent-secondary)]" />
            Intelligent Policy Recommendations
          </h3>
          <span className="text-[11px] text-[var(--text-muted)]">
            Derived strictly from your observed events &amp; reviews
          </span>
        </div>

        {recsQuery.isLoading ? (
          <Skeleton className="h-20" />
        ) : recsQuery.data?.status === 'paused' ? (
          <p className="text-xs text-[var(--text-secondary)]">
            Recommendations are paused while AI/analysis is paused in Privacy Settings.
          </p>
        ) : recsQuery.data?.status === 'insufficient_data' || visibleRecs.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">
            Not enough observed historical events yet to generate evidence-backed recommendations.
            Connect Slack or GitHub and sync events first.
          </p>
        ) : (
          <div className="space-y-3">
            {visibleRecs.map((rec: any) => (
              <div
                key={rec.id}
                className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2 text-xs"
              >
                <div className="font-semibold">{rec.title}</div>
                <p className="text-[var(--text-secondary)]">{rec.why}</p>
                <div className="text-[11px] text-[var(--text-muted)]">Evidence: {rec.evidence}</div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setNlInstruction(rec.instruction);
                      previewMutation.mutate(rec.instruction);
                    }}
                  >
                    Preview
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={saveMutation.isPending}
                    onClick={() => applyPatchWithConfirmation(rec.proposedPatch)}
                  >
                    Apply
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setDismissedRecs((prev) => [...prev, rec.id])}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <form onSubmit={handleSave} className="space-y-6">
        <Card className="space-y-4">
          <h3 className="text-sm font-semibold">Working Schedule</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                IANA Timezone
              </label>
              <Input
                value={form.timezone}
                onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                placeholder="Asia/Kolkata"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Working Hours Start
              </label>
              <Input
                type="time"
                value={form.workingHours.start}
                onChange={(e) =>
                  setForm({
                    ...form,
                    workingHours: { ...form.workingHours, start: e.target.value },
                  })
                }
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Working Hours End
              </label>
              <Input
                type="time"
                value={form.workingHours.end}
                onChange={(e) =>
                  setForm({ ...form, workingHours: { ...form.workingHours, end: e.target.value } })
                }
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] text-[var(--text-secondary)]">Working Days</span>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map((d) => (
                <Button
                  key={d.id}
                  type="button"
                  size="sm"
                  variant={form.workingDays.includes(d.id) ? 'primary' : 'secondary'}
                  onClick={() => toggleDay(d.id)}
                >
                  {d.label}
                </Button>
              ))}
            </div>
          </div>
        </Card>

        <Card className="space-y-4">
          <h3 className="text-sm font-semibold">Policy Preset &amp; Timing Bounds</h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Default Preset
              </label>
              <Select
                value={form.defaultPolicyPreset}
                onChange={(e) => setForm({ ...form, defaultPolicyPreset: e.target.value })}
                className="w-full"
              >
                <option value="BALANCED">BALANCED</option>
                <option value="DEEP_FOCUS">DEEP_FOCUS</option>
                <option value="RESPONSIVE">RESPONSIVE</option>
              </Select>
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Preferred Focus (min)
              </label>
              <Input
                type="number"
                min={15}
                max={480}
                value={form.preferredFocusMinutes}
                onChange={(e) => setForm({ ...form, preferredFocusMinutes: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Max Delay (min)
              </label>
              <Input
                type="number"
                min={5}
                max={240}
                value={form.maximumDelayMinutes}
                onChange={(e) => setForm({ ...form, maximumDelayMinutes: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Recovery Assumption (min)
              </label>
              <Input
                type="number"
                min={1}
                max={120}
                value={form.recoveryMinutesAssumption}
                onChange={(e) => setForm({ ...form, recoveryMinutesAssumption: e.target.value })}
              />
            </div>
          </div>
        </Card>

        <Card className="space-y-4">
          <h3 className="text-sm font-semibold">Escalation Safeguards</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Priority Senders (comma-separated IDs)
              </label>
              <Input
                value={sendersText}
                onChange={(e) => setSendersText(e.target.value)}
                placeholder="U_MANAGER, U_ONCALL"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Priority Channels (comma-separated IDs)
              </label>
              <Input
                value={channelsText}
                onChange={(e) => setChannelsText(e.target.value)}
                placeholder="C_PROD_ALERTS"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Incident Keywords
              </label>
              <Input
                value={incidentText}
                onChange={(e) => setIncidentText(e.target.value)}
                placeholder="incident, oncall, sev1"
              />
            </div>
          </div>
        </Card>

        <Card className="space-y-4">
          <h3 className="text-sm font-semibold">GitHub Repository &amp; Developer Preferences</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Priority Repositories (comma-separated owner/repo)
              </label>
              <Input
                value={priorityReposText}
                onChange={(e) => setPriorityReposText(e.target.value)}
                placeholder="acme/core-api"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Included Repositories (optional allowlist)
              </label>
              <Input
                value={includedReposText}
                onChange={(e) => setIncludedReposText(e.target.value)}
                placeholder="acme/core-api, acme/web"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Excluded Repositories (ignored during sync)
              </label>
              <Input
                value={excludedReposText}
                onChange={(e) => setExcludedReposText(e.target.value)}
                placeholder="acme/noisy-bot-repo"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.prioritizeReviewRequests ?? true}
                onChange={(e) => setForm({ ...form, prioritizeReviewRequests: e.target.checked })}
              />
              Prioritize PR review_requested notifications during focus
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.prioritizeMentions ?? true}
                onChange={(e) => setForm({ ...form, prioritizeMentions: e.target.checked })}
              />
              Prioritize direct GitHub @mentions during focus
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.prioritizeAssignments ?? true}
                onChange={(e) => setForm({ ...form, prioritizeAssignments: e.target.checked })}
              />
              Prioritize issue/PR assignment notifications
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.batchGeneralGithubActivity ?? true}
                onChange={(e) => setForm({ ...form, batchGeneralGithubActivity: e.target.checked })}
              />
              Batch general subscribed GitHub repository activity
            </label>
          </div>
        </Card>

        <div className="flex justify-end">
          <Button type="submit" disabled={saveMutation.isPending}>
            <Save className="w-3.5 h-3.5" />
            {saveMutation.isPending ? 'Saving...' : 'Save Policy Preferences'}
          </Button>
        </div>
      </form>
    </div>
  );
}
