import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, Sliders } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { Button, Card, ErrorState, Input, Select, Skeleton } from '../../components/ui';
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

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['attention-preferences'],
    queryFn: async () => (await apiClient.get('/focus-report/preferences')).data?.preferences,
  });

  useEffect(() => {
    if (data && !form) {
      setForm(data);
      setSendersText((data.prioritySenders || []).join(', '));
      setChannelsText((data.priorityChannels || []).join(', '));
      setIncidentText((data.incidentChannelKeywords || []).join(', '));
    }
  }, [data, form]);

  const saveMutation = useMutation({
    mutationFn: async (payload: any) => apiClient.patch('/focus-report/preferences', payload),
    onSuccess: (res) => {
      if (res.data?.preferences) setForm(res.data.preferences);
      queryClient.invalidateQueries({ queryKey: ['attention-preferences'] });
      queryClient.invalidateQueries({ queryKey: ['focus-sessions'] });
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
    });
  };

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-base font-semibold flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[var(--accent-primary)]" />
          Attention Policies &amp; Schedule
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Configure your working schedule, bounded notification delay, and escalation safeguards.
        </p>
      </div>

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
                setForm({ ...form, workingHours: { ...form.workingHours, start: e.target.value } })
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

      <div className="flex justify-end">
        <Button type="submit" disabled={saveMutation.isPending}>
          <Save className="w-3.5 h-3.5" />
          {saveMutation.isPending ? 'Saving...' : 'Save Policy Preferences'}
        </Button>
      </div>
    </form>
  );
}
