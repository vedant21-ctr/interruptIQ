import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Palette, Shield, Sliders, User } from 'lucide-react';
import { useAuth } from '../../app/providers/AuthProvider';
import { useTheme } from '../../app/providers/ThemeProvider';
import { useToast } from '../../app/providers/ToastProvider';
import { apiClient, API_BASE } from '../../lib/api';
import { Badge, Button, Card, Input, Select, Switch } from '../../components/ui';

export function SettingsFeaturePage() {
  const { user, logout, refreshUser } = useAuth();
  const { mode, setMode, reducedMotion, setReducedMotion } = useTheme();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState(user?.name || '');

  const { data: privacyPrefs } = useQuery({
    queryKey: ['privacy-preferences'],
    queryFn: async () => (await apiClient.get('/privacy/preferences')).data?.preferences,
  });

  const profileMutation = useMutation({
    mutationFn: async () => apiClient.patch('/users/me', { name: name.trim() }),
    onSuccess: async () => {
      await refreshUser();
      pushToast({ title: 'Profile updated', variant: 'success' });
    },
    onError: (err: any) => {
      pushToast({
        title: 'Profile update failed',
        description: err?.response?.data?.message || err?.message,
        variant: 'error',
      });
    },
  });

  const privacyMutation = useMutation({
    mutationFn: async (patch: Record<string, boolean>) =>
      apiClient.patch('/privacy/preferences', patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['privacy-preferences'] });
      pushToast({ title: 'Privacy preference updated', variant: 'success' });
    },
  });

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-base font-semibold">Settings &amp; Privacy Center</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Manage your profile, theme, privacy boundaries, and active session security.
        </p>
      </div>

      {/* Account */}
      <Card className="space-y-4">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <User className="w-4 h-4 text-[var(--accent-primary)]" />
          Account
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
              Display Name
            </label>
            <div className="flex gap-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} />
              <Button
                size="sm"
                disabled={profileMutation.isPending || !name.trim()}
                onClick={() => profileMutation.mutate()}
              >
                Save
              </Button>
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
              Account Email
            </label>
            <Input value={user?.email || ''} disabled />
          </div>
        </div>
      </Card>

      {/* Appearance */}
      <Card className="space-y-4">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Palette className="w-4 h-4 text-[var(--accent-secondary)]" />
          Appearance
        </h3>
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
          <div>
            <div className="font-medium">Color Theme</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Choose dark, light, or follow your OS preference
            </div>
          </div>
          <Select
            aria-label="Theme mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as any)}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="system">System</option>
          </Select>
        </div>
        <div className="flex items-center justify-between text-xs pt-2 border-t border-[var(--border-subtle)]">
          <div>
            <div className="font-medium">Reduced Motion</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Minimize UI transitions and animations
            </div>
          </div>
          <Switch
            checked={reducedMotion}
            onCheckedChange={setReducedMotion}
            label="Reduced Motion"
          />
        </div>
      </Card>

      {/* Attention Preferences Link */}
      <Card className="flex items-center justify-between gap-3">
        <div className="text-xs">
          <div className="font-semibold flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[var(--accent-primary)]" />
            Attention Preferences
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            Configure timezone, working hours, focus duration, and escalation rules.
          </p>
        </div>
        <Link to="/policies">
          <Button variant="secondary" size="sm">
            Open Policies
          </Button>
        </Link>
      </Card>

      {/* Privacy */}
      <Card className="space-y-4">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Shield className="w-4 h-4 text-[var(--accent-primary)]" />
          Privacy Controls
        </h3>
        {privacyPrefs ? (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium">Integration Data Collection</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Pause or resume ingestion from connected Slack and Google Calendar providers
                </div>
              </div>
              <Switch
                checked={privacyPrefs.integrationCollectionEnabled}
                onCheckedChange={(v) => privacyMutation.mutate({ integrationCollectionEnabled: v })}
                label="Integration Data Collection"
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium">Analysis Pause</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Temporarily halt background attention analysis
                </div>
              </div>
              <Switch
                checked={privacyPrefs.analysisPaused}
                onCheckedChange={(v) => privacyMutation.mutate({ analysisPaused: v })}
                label="Analysis Pause"
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium">AI Processing Preference</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Allow optional AI evaluation on retained normalized metadata
                </div>
              </div>
              <Switch
                checked={privacyPrefs.aiProcessingEnabled}
                onCheckedChange={(v) => privacyMutation.mutate({ aiProcessingEnabled: v })}
                label="AI Processing Preference"
              />
            </div>

            <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
              <strong className="text-[var(--text-primary)]">Retention Policy:</strong> Raw Slack
              message bodies and Google Calendar titles are discarded at normalization. Automated
              retention-window purging is planned and not yet enforced server-side.
            </div>
          </div>
        ) : (
          <p className="text-xs text-[var(--text-secondary)]">Loading privacy preferences...</p>
        )}
      </Card>

      {/* Security */}
      <Card className="space-y-3 text-xs">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Lock className="w-4 h-4 text-[var(--status-success)]" />
          Session Security
        </h3>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-medium">Active HttpOnly Session</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              API Base: <span className="font-mono">{API_BASE}</span> • Tokens are never stored in
              browser localStorage or rendered in the UI.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="success">HttpOnly Active</Badge>
            <Button variant="danger" size="sm" onClick={logout}>
              Sign out
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
