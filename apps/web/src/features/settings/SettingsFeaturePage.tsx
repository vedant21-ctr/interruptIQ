import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  KeyRound,
  Lock,
  Mail,
  Palette,
  Shield,
  Sliders,
  Trash2,
  User,
} from 'lucide-react';
import { useAuth } from '../../app/providers/AuthProvider';
import { useTheme } from '../../app/providers/ThemeProvider';
import { useToast } from '../../app/providers/ToastProvider';
import { apiClient, API_BASE } from '../../lib/api';
import { Badge, Button, Card, Dialog, Input, Select, Switch } from '../../components/ui';

export function SettingsFeaturePage() {
  const { user, logout, refreshUser } = useAuth();
  const { mode, setMode, reducedMotion, setReducedMotion } = useTheme();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState(user?.name || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');

  const { data: privacyPrefs } = useQuery({
    queryKey: ['privacy-preferences'],
    queryFn: async () => (await apiClient.get('/privacy/preferences')).data?.preferences,
  });

  const { data: sessions = [], refetch: refetchSessions } = useQuery({
    queryKey: ['active-sessions'],
    queryFn: async () => (await apiClient.get('/auth/sessions')).data?.sessions || [],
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

  const resendVerifyMutation = useMutation({
    mutationFn: async () => apiClient.post('/auth/verify-email/request'),
    onSuccess: (res) => {
      pushToast({ title: res.data?.message || 'Verification email sent', variant: 'success' });
    },
    onError: (err: any) => {
      pushToast({
        title: 'Unable to send verification email',
        description: err?.response?.data?.message || err?.message,
        variant: 'error',
      });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: async () =>
      apiClient.post('/auth/change-password', { currentPassword, newPassword }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      refetchSessions();
      pushToast({ title: 'Password updated and other sessions revoked', variant: 'success' });
    },
    onError: (err: any) => {
      pushToast({
        title: 'Password change failed',
        description: err?.response?.data?.message || err?.message,
        variant: 'error',
      });
    },
  });

  const revokeSessionMutation = useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/auth/sessions/${id}`),
    onSuccess: () => {
      refetchSessions();
      pushToast({ title: 'Session revoked', variant: 'info' });
    },
  });

  const revokeOthersMutation = useMutation({
    mutationFn: async () => apiClient.post('/auth/sessions/revoke-others'),
    onSuccess: () => {
      refetchSessions();
      pushToast({ title: 'Other active sessions revoked', variant: 'success' });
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

  const handleExport = async () => {
    try {
      const res = await apiClient.get('/users/me/export');
      const blob = new Blob([JSON.stringify(res.data?.export, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `interruptiq-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ title: 'Data export downloaded', variant: 'success' });
    } catch (err: any) {
      pushToast({
        title: 'Export failed',
        description: err?.response?.data?.message || err?.message,
        variant: 'error',
      });
    }
  };

  const deleteAccountMutation = useMutation({
    mutationFn: async () =>
      apiClient.delete('/users/me', {
        data: { password: deletePassword, confirm: deleteConfirm },
      }),
    onSuccess: async () => {
      setDeleteDialogOpen(false);
      await logout();
    },
    onError: (err: any) => {
      pushToast({
        title: 'Account deletion failed',
        description: err?.response?.data?.message || err?.message,
        variant: 'error',
      });
    },
  });

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-base font-semibold">Settings &amp; Privacy Center</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Manage your profile, email verification, password, active sessions, and privacy controls.
        </p>
      </div>

      {/* Account & Email Verification */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <User className="w-4 h-4 text-[var(--accent-primary)]" />
            Account &amp; Verification
          </h3>
          <Badge variant={user?.emailVerified ? 'success' : 'warning'}>
            {user?.emailVerified ? 'Email Verified' : 'Email Unverified'}
          </Badge>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label
              htmlFor="settings-display-name"
              className="block text-[11px] text-[var(--text-secondary)] mb-1"
            >
              Display Name
            </label>
            <div className="flex gap-2">
              <Input
                id="settings-display-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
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
            <label
              htmlFor="settings-account-email"
              className="block text-[11px] text-[var(--text-secondary)] mb-1"
            >
              Account Email
            </label>
            <div className="flex gap-2">
              <Input id="settings-account-email" value={user?.email || ''} disabled />
              {!user?.emailVerified && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={resendVerifyMutation.isPending}
                  onClick={() => resendVerifyMutation.mutate()}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Resend
                </Button>
              )}
            </div>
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
        <Link to="/app/policies">
          <Button variant="secondary" size="sm">
            Open Policies
          </Button>
        </Link>
      </Card>

      {/* Change Password & Active Sessions */}
      <Card className="space-y-4">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[var(--accent-primary)]" />
          Password &amp; Active Sessions
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <Input
            type="password"
            placeholder="Current password"
            aria-label="Current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
          <Input
            type="password"
            placeholder="New password (8+ chars)"
            aria-label="New password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <Button
            size="sm"
            disabled={
              changePasswordMutation.isPending || !currentPassword || newPassword.length < 8
            }
            onClick={() => changePasswordMutation.mutate()}
          >
            Update Password
          </Button>
        </div>

        <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium">Active Sessions ({sessions.length})</span>
            {sessions.length > 1 && (
              <Button
                size="sm"
                variant="secondary"
                disabled={revokeOthersMutation.isPending}
                onClick={() => revokeOthersMutation.mutate()}
              >
                Revoke Other Sessions
              </Button>
            )}
          </div>
          <div className="space-y-1.5">
            {sessions.map((s: any) => (
              <div
                key={s.id}
                className="p-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-medium truncate">
                    {s.current ? 'Current Session' : 'Session'} • {s.ipAddress || 'Unknown IP'}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">
                    Expires {new Date(s.expiresAt).toLocaleString()}
                  </div>
                </div>
                {s.current ? (
                  <Badge variant="success">Active</Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => revokeSessionMutation.mutate(s.id)}
                  >
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      </Card>

      {/* Privacy & Data Management */}
      <Card className="space-y-4">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Shield className="w-4 h-4 text-[var(--accent-primary)]" />
          Privacy Controls &amp; Data Management
        </h3>
        {privacyPrefs && (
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
                <div className="font-medium">VS Code Context Sharing</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Allow paired VS Code extensions to share derived editing/debugging state
                  heartbeats
                </div>
              </div>
              <Switch
                checked={privacyPrefs.vscodeContextSharingEnabled ?? true}
                onCheckedChange={(v) => privacyMutation.mutate({ vscodeContextSharingEnabled: v })}
                label="VS Code Context Sharing"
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
          </div>
        )}

        <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs">
          <Button size="sm" variant="secondary" onClick={handleExport}>
            <Download className="w-3.5 h-3.5" />
            Export Normalized Data (JSON)
          </Button>
          <Button size="sm" variant="danger" onClick={() => setDeleteDialogOpen(true)}>
            <Trash2 className="w-3.5 h-3.5" />
            Delete Account
          </Button>
        </div>
      </Card>

      {/* Security Summary */}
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
          <Button variant="danger" size="sm" onClick={logout}>
            Sign out
          </Button>
        </div>
      </Card>

      <Dialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        title="Permanently Delete Account"
      >
        <div className="space-y-3 text-xs">
          <p className="text-[var(--text-secondary)]">
            This permanently deletes your profile, sessions, integration connections, normalized
            events, decisions, focus sessions, and calendar blocks.
          </p>
          <Input
            type="password"
            placeholder="Enter current password"
            aria-label="Confirm password for deletion"
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
          />
          <Input
            placeholder="Type DELETE to confirm"
            aria-label="Type DELETE to confirm"
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={
                deleteAccountMutation.isPending || deleteConfirm !== 'DELETE' || !deletePassword
              }
              onClick={() => deleteAccountMutation.mutate()}
            >
              Confirm Permanent Deletion
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
