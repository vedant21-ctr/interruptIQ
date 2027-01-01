import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, Mail } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { Button, Card, Input } from '../../components/ui';
import { Logo } from '../../components/navigation/Logo';
import { usePageMeta } from '../../lib/seo';

export function ForgotPasswordPage() {
  usePageMeta({
    title: 'Forgot Password — InterruptIQ',
    description: 'Request a password reset link for your InterruptIQ account.',
    noIndex: true,
  });

  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiClient.post('/auth/forgot-password', { email: email.trim() });
      setMessage(
        res.data?.message ||
          'If an account with that email exists, a password reset link has been sent.'
      );
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Unable to send reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <Link to="/">
            <Logo />
          </Link>
        </div>
        <Card className="p-6 space-y-4">
          <h1 className="text-base font-semibold flex items-center gap-2">
            <Mail className="w-4 h-4 text-[var(--accent-primary)]" />
            Reset your password
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Enter your account email address and we will send a single-use password recovery link.
          </p>
          {message && (
            <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-[var(--status-success)]">
              {message}
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-[var(--status-danger)]"
            >
              {error}
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label htmlFor="forgot-email" className="block text-xs font-medium mb-1">
                Email address
              </label>
              <Input
                id="forgot-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
              />
            </div>
            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? 'Sending...' : 'Send reset link'}
            </Button>
          </form>
          <div className="text-xs text-center pt-2">
            <Link to="/login" className="text-[var(--accent-primary)] hover:underline">
              Back to sign in
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function ResetPasswordPage() {
  usePageMeta({
    title: 'Set New Password — InterruptIQ',
    description: 'Complete password recovery for your InterruptIQ account.',
    noIndex: true,
  });

  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiClient.post('/auth/reset-password', { token, password });
      setDone(true);
    } catch (err: any) {
      setError(
        err?.response?.data?.message || err?.message || 'Reset link is invalid or has expired.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <Link to="/">
            <Logo />
          </Link>
        </div>
        <Card className="p-6 space-y-4">
          <h1 className="text-base font-semibold flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[var(--accent-primary)]" />
            Choose a new password
          </h1>
          {done ? (
            <div className="space-y-4">
              <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-[var(--status-success)] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Password updated and previous sessions revoked.</span>
              </div>
              <Link to="/login">
                <Button className="w-full">Return to sign in</Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-[var(--status-danger)]"
                >
                  {error}
                </div>
              )}
              <div>
                <label htmlFor="reset-password" className="block text-xs font-medium mb-1">
                  New password (8+ chars, max 72 bytes)
                </label>
                <Input
                  id="reset-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={submitting || !token} className="w-full">
                {submitting ? 'Resetting...' : 'Reset password'}
              </Button>
              {!token && (
                <p className="text-[11px] text-[var(--status-danger)]">
                  Missing password reset token in URL.
                </p>
              )}
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}

export function VerifyEmailPage() {
  usePageMeta({
    title: 'Verify Email — InterruptIQ',
    description: 'Verify email address ownership for your InterruptIQ account.',
    noIndex: true,
  });

  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>(
    token ? 'loading' : 'error'
  );
  const [message, setMessage] = useState(
    token ? 'Verifying your email address...' : 'Missing verification token.'
  );

  useEffect(() => {
    if (!token) return;
    apiClient
      .post('/auth/verify-email/confirm', { token })
      .then((res) => {
        setStatus('success');
        setMessage(res.data?.message || 'Email address verified successfully.');
      })
      .catch((err) => {
        setStatus('error');
        setMessage(
          err?.response?.data?.message ||
            err?.message ||
            'Verification token is invalid or expired.'
        );
      });
  }, [token]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <Link to="/">
            <Logo />
          </Link>
        </div>
        <Card className="p-6 space-y-4 text-xs">
          <h1 className="text-base font-semibold">Email Verification</h1>
          <div
            role={status === 'error' ? 'alert' : 'status'}
            className={`p-3 rounded-lg border ${
              status === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-[var(--status-success)]'
                : status === 'error'
                  ? 'border-rose-500/30 bg-rose-500/10 text-[var(--status-danger)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
            }`}
          >
            {message}
          </div>
          <div className="flex gap-2">
            <Link to="/app" className="flex-1">
              <Button className="w-full">Open App</Button>
            </Link>
            <Link to="/login" className="flex-1">
              <Button variant="secondary" className="w-full">
                Sign in
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
