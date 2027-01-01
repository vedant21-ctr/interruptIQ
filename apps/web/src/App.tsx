import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from './app/providers/ThemeProvider';
import { ToastProvider } from './app/providers/ToastProvider';
import { AuthProvider, useAuth } from './app/providers/AuthProvider';
import { AppShell } from './app/layouts/AppShell';
import { AuthPage } from './features/auth/AuthPage';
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

function ProtectedRoutes() {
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
    return <AuthPage />;
  }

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
        <Route element={<AppShell />}>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/inbox" element={<InboxPage />} />
          <Route path="/focus" element={<FocusPage />} />
          <Route path="/timeline" element={<TimelinePage />} />
          <Route path="/insights" element={<InsightsPage />} />
          <Route path="/replay" element={<ReplayPage />} />
          <Route path="/policies" element={<PoliciesPage />} />
          <Route path="/integrations" element={<IntegrationsFeaturePage />} />
          <Route path="/settings" element={<SettingsFeaturePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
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
              <ProtectedRoutes />
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
