import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from './app/providers/ThemeProvider';
import { ToastProvider } from './app/providers/ToastProvider';
import { AuthProvider, useAuth } from './app/providers/AuthProvider';
import { PublicLayout } from './app/layouts/PublicLayout';
import { AppShell } from './app/layouts/AppShell';
import { HomePage } from './features/public/HomePage';
import {
  FaqPage,
  FeaturesPage,
  HowItWorksPage,
  PrivacyPage,
  PublicIntegrationsPage,
  SecurityPage,
} from './features/public/PublicPages';
import { AuthPage } from './features/auth/AuthPage';
import {
  ForgotPasswordPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from './features/auth/RecoveryPages';
import { Skeleton } from './components/ui';

const OverviewPage = lazy(() =>
  import('./features/dashboard/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const OnboardingPage = lazy(() =>
  import('./features/onboarding/OnboardingPage').then((m) => ({ default: m.OnboardingPage }))
);
const InboxPage = lazy(() =>
  import('./features/inbox/InboxPage').then((m) => ({ default: m.InboxPage }))
);
const FocusPage = lazy(() =>
  import('./features/focus/FocusPage').then((m) => ({ default: m.FocusPage }))
);
const TimelinePage = lazy(() =>
  import('./features/timeline/TimelinePage').then((m) => ({ default: m.TimelinePage }))
);
const InsightsPage = lazy(() =>
  import('./features/insights/InsightsPage').then((m) => ({ default: m.InsightsPage }))
);
const ReplayPage = lazy(() =>
  import('./features/replay/ReplayPage').then((m) => ({ default: m.ReplayPage }))
);
const PoliciesPage = lazy(() =>
  import('./features/policies/PoliciesPage').then((m) => ({ default: m.PoliciesPage }))
);
const IntegrationsFeaturePage = lazy(() =>
  import('./features/integrations/IntegrationsFeaturePage').then((m) => ({
    default: m.IntegrationsFeaturePage,
  }))
);
const SettingsFeaturePage = lazy(() =>
  import('./features/settings/SettingsFeaturePage').then((m) => ({
    default: m.SettingsFeaturePage,
  }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 20_000,
    },
  },
});

function RequireAuth({ children }: { children: React.ReactElement }) {
  const { authenticated, checkingSession } = useAuth();
  if (checkingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] p-6">
        <div className="w-full max-w-md space-y-3">
          <Skeleton className="h-8 w-40 mx-auto" />
          <Skeleton className="h-48 w-full" />
        </div>
      </div>
    );
  }
  if (!authenticated) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function GuestOnly({ children }: { children: React.ReactElement }) {
  const { authenticated, checkingSession, user } = useAuth();
  if (!checkingSession && authenticated) {
    return (
      <Navigate to={user?.onboardingCompleted === false ? '/app/onboarding' : '/app'} replace />
    );
  }
  return children;
}

function AppRoutes() {
  return (
    <Suspense
      fallback={
        <div className="p-6 space-y-4">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-64 w-full" />
        </div>
      }
    >
      <Routes>
        {/* Public Product Website */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/features" element={<FeaturesPage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          <Route path="/integrations" element={<PublicIntegrationsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/security" element={<SecurityPage />} />
          <Route path="/faq" element={<FaqPage />} />
        </Route>

        {/* Public Authentication & Account Recovery */}
        <Route
          path="/login"
          element={
            <GuestOnly>
              <AuthPage initialMode="login" />
            </GuestOnly>
          }
        />
        <Route
          path="/register"
          element={
            <GuestOnly>
              <AuthPage initialMode="register" />
            </GuestOnly>
          }
        />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />

        {/* Authenticated SaaS Workspace (/app/*) */}
        <Route
          path="/app"
          element={
            <RequireAuth>
              <AppShell />
            </RequireAuth>
          }
        >
          <Route index element={<OverviewPage />} />
          <Route path="onboarding" element={<OnboardingPage />} />
          <Route path="inbox" element={<InboxPage />} />
          <Route path="focus" element={<FocusPage />} />
          <Route path="timeline" element={<TimelinePage />} />
          <Route path="insights" element={<InsightsPage />} />
          <Route path="replay" element={<ReplayPage />} />
          <Route path="policies" element={<PoliciesPage />} />
          <Route path="integrations" element={<IntegrationsFeaturePage />} />
          <Route path="settings" element={<SettingsFeaturePage />} />
        </Route>

        {/* Backward-compatible redirects for Phase 4 bookmarked paths */}
        <Route path="/onboarding" element={<Navigate to="/app/onboarding" replace />} />
        <Route path="/inbox" element={<Navigate to="/app/inbox" replace />} />
        <Route path="/focus" element={<Navigate to="/app/focus" replace />} />
        <Route path="/timeline" element={<Navigate to="/app/timeline" replace />} />
        <Route path="/insights" element={<Navigate to="/app/insights" replace />} />
        <Route path="/replay" element={<Navigate to="/app/replay" replace />} />
        <Route path="/policies" element={<Navigate to="/app/policies" replace />} />
        <Route path="/settings" element={<Navigate to="/app/settings" replace />} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
