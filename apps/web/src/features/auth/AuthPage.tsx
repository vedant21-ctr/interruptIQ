import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Eye, EyeOff, Lock, UserPlus } from 'lucide-react';
import { useAuth } from '../../app/providers/AuthProvider';
import { Logo } from '../../components/navigation/Logo';
import { Button, Card, Input } from '../../components/ui';
import { usePageMeta } from '../../lib/seo';

interface AuthFormValues {
  name: string;
  email: string;
  password: string;
}

export function AuthPage({ initialMode = 'login' }: { initialMode?: 'login' | 'register' }) {
  const { login, register: registerUser, sessionNotice, clearSessionNotice } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  usePageMeta({
    title: mode === 'login' ? 'Sign in — InterruptIQ' : 'Create account — InterruptIQ',
    description: 'Sign in or create your InterruptIQ account.',
    noIndex: true,
  });
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
  } = useForm<AuthFormValues>({
    defaultValues: { name: '', email: '', password: '' },
  });

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setServerError(null);
    clearSessionNotice();
    reset({ name: '', email: '', password: '' });
  };

  const onSubmit = async (values: AuthFormValues) => {
    setSubmitting(true);
    setServerError(null);
    try {
      if (mode === 'login') {
        await login(values.email.trim(), values.password);
        navigate('/app');
      } else {
        await registerUser(values.name.trim(), values.email.trim(), values.password);
        navigate('/app/onboarding');
      }
    } catch (err: any) {
      setServerError(
        err?.response?.data?.message || err?.message || 'Authentication failed. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <Logo />
          <p className="text-xs text-[var(--text-secondary)] max-w-sm">
            Calm, privacy-first attention intelligence for engineers and knowledge workers.
          </p>
        </div>

        <Card className="p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <h1 className="text-base font-semibold text-[var(--text-primary)]">
              {mode === 'login' ? 'Sign in to InterruptIQ' : 'Create your account'}
            </h1>
            <button
              type="button"
              onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
              className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              {mode === 'login' ? 'Create account' : 'Sign in instead'}
            </button>
          </div>

          {(serverError || sessionNotice) && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-[var(--status-danger)]"
            >
              {serverError || sessionNotice}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            {mode === 'register' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Full name
                </label>
                <Input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  placeholder="Alex Rivera"
                  {...register('name', {
                    validate: (v) =>
                      mode !== 'register' || v.trim().length > 0 || 'Name is required',
                  })}
                />
                {errors.name && (
                  <p className="text-[11px] text-[var(--status-danger)]">{errors.name.message}</p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Work email
              </label>
              <Input
                id="auth-email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                {...register('email', {
                  required: 'Email is required',
                  pattern: {
                    value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                    message: 'Enter a valid email address',
                  },
                })}
              />
              {errors.email && (
                <p className="text-[11px] text-[var(--status-danger)]">{errors.email.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Password
              </label>
              <div className="relative">
                <Input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  placeholder="••••••••"
                  className="pr-9"
                  {...register('password', {
                    required: 'Password is required',
                    minLength:
                      mode === 'register'
                        ? { value: 8, message: 'Password must be at least 8 characters' }
                        : undefined,
                    validate: (val) =>
                      mode !== 'register' ||
                      new TextEncoder().encode(val).length <= 72 ||
                      'Password must be at most 72 bytes',
                  })}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {mode === 'register' && (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Minimum 8 characters (max 72 bytes). Stored with bcrypt and HttpOnly session
                  cookies.
                </p>
              )}
              {errors.password && (
                <p className="text-[11px] text-[var(--status-danger)]">{errors.password.message}</p>
              )}
              {mode === 'login' && (
                <div className="flex justify-end">
                  <Link
                    to="/forgot-password"
                    className="text-[11px] text-[var(--accent-primary)] hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
              )}
            </div>

            <Button type="submit" disabled={submitting} className="w-full py-2.5">
              {mode === 'login' ? (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  {submitting ? 'Signing in...' : 'Sign in'}
                </>
              ) : (
                <>
                  <UserPlus className="w-3.5 h-3.5" />
                  {submitting ? 'Creating account...' : 'Create account'}
                </>
              )}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
