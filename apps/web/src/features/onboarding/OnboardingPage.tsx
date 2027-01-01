import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Link2, Shield, Sliders } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { Button, Card, Input, Select, Switch } from '../../components/ui';
import { useToast } from '../../app/providers/ToastProvider';

const TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Kolkata',
  'Asia/Tokyo',
];

export function OnboardingPage() {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  );
  const [workStart, setWorkStart] = useState('09:00');
  const [workEnd, setWorkEnd] = useState('18:00');
  const [preset, setPreset] = useState<'BALANCED' | 'DEEP_FOCUS' | 'RESPONSIVE'>('BALANCED');
  const [preferredFocusMinutes, setPreferredFocusMinutes] = useState(90);
  const [maximumDelayMinutes, setMaximumDelayMinutes] = useState(60);
  const [integrationCollectionEnabled, setIntegrationCollectionEnabled] = useState(true);
  const [aiProcessingEnabled, setAiProcessingEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  const { data: connections = [] } = useQuery({
    queryKey: ['integrations-onboarding'],
    queryFn: async () => {
      const res = await apiClient.get('/integrations');
      return res.data?.connections || [];
    },
  });

  const handleFinish = async () => {
    setSaving(true);
    try {
      await apiClient.patch('/focus-report/preferences', {
        timezone,
        workingHours: { start: workStart, end: workEnd },
        defaultPolicyPreset: preset,
        preferredFocusMinutes,
        maximumDelayMinutes,
        onboardingCompleted: true,
      });
      await apiClient.patch('/privacy/preferences', {
        integrationCollectionEnabled,
        aiProcessingEnabled,
      });
      localStorage.setItem('iiq_onboarded', 'true');
      pushToast({ title: 'Workspace configured', variant: 'success' });
      navigate('/app');
    } catch (err: any) {
      pushToast({
        title: 'Failed to save preferences',
        description: err?.response?.data?.message || err?.message,
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto py-6 space-y-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
          Set up your InterruptIQ workspace
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Step {step} of 4 — Configure working hours, attention policy, privacy boundaries, and real
          data sources.
        </p>
      </div>

      <Card className="space-y-5">
        {step === 1 && (
          <div className="space-y-4">
            <h3 className="text-sm font-semibold">1. Timezone &amp; Working Hours</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Timezone
                </label>
                <Select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full"
                >
                  {Array.from(new Set([timezone, ...TIMEZONES])).map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Start</label>
                <Input
                  type="time"
                  value={workStart}
                  onChange={(e) => setWorkStart(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">End</label>
                <Input type="time" value={workEnd} onChange={(e) => setWorkEnd(e.target.value)} />
              </div>
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setStep(2)}>
                Continue <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[var(--accent-primary)]" />
              2. Attention Policy Preferences
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(['BALANCED', 'DEEP_FOCUS', 'RESPONSIVE'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPreset(p)}
                  className={`p-3 rounded-lg border text-left text-xs cursor-pointer ${
                    preset === p
                      ? 'border-[var(--accent-primary)] bg-[#8B7CF6]/10'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                  }`}
                >
                  <div className="font-semibold">{p}</div>
                  <div className="text-[11px] text-[var(--text-secondary)] mt-1">
                    {p === 'BALANCED'
                      ? 'Context-aware batching with 60m max delay.'
                      : p === 'DEEP_FOCUS'
                        ? 'Longer protected intervals up to 90m delay.'
                        : 'Fastest delivery with 20m max delay.'}
                  </div>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Preferred Focus Block (min)
                </label>
                <Input
                  type="number"
                  min={15}
                  max={240}
                  value={preferredFocusMinutes}
                  onChange={(e) => setPreferredFocusMinutes(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Max Acceptable Delay (min)
                </label>
                <Input
                  type="number"
                  min={5}
                  max={240}
                  value={maximumDelayMinutes}
                  onChange={(e) => setMaximumDelayMinutes(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button onClick={() => setStep(3)}>
                Continue <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Shield className="w-4 h-4 text-[var(--accent-secondary)]" />
              3. Privacy Boundaries
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Raw Slack message bodies and Google Calendar titles are discarded during
              normalization.
            </p>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 rounded-lg border border-[var(--border-subtle)]">
                <div>
                  <div className="text-xs font-medium">Integration Data Collection</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Allow authorized Slack &amp; Google Calendar metadata sync
                  </div>
                </div>
                <Switch
                  checked={integrationCollectionEnabled}
                  onCheckedChange={setIntegrationCollectionEnabled}
                  label="Integration Data Collection"
                />
              </div>
              <div className="flex items-center justify-between p-3 rounded-lg border border-[var(--border-subtle)]">
                <div>
                  <div className="text-xs font-medium">AI Processing Preference</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Enable optional AI evaluation on retained normalized metadata
                  </div>
                </div>
                <Switch
                  checked={aiProcessingEnabled}
                  onCheckedChange={setAiProcessingEnabled}
                  label="AI Processing Preference"
                />
              </div>
            </div>
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStep(2)}>
                Back
              </Button>
              <Button onClick={() => setStep(4)}>
                Continue <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[var(--accent-primary)]" />
              4. Connect Data Sources
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Connect Slack or Google Calendar now, or continue with limited functionality until an
              integration is connected. Insights and Attention Replay require historical events or
              calendar blocks to compute full metrics.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {connections.map((c: any) => (
                <div
                  key={c.provider}
                  className="p-3 rounded-lg border border-[var(--border-subtle)] flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-semibold capitalize">{c.provider}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{c.status}</div>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => navigate('/integrations')}>
                    Manage
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex justify-between pt-2">
              <Button variant="secondary" onClick={() => setStep(3)}>
                Back
              </Button>
              <Button onClick={handleFinish} disabled={saving}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Open Overview Dashboard'}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
