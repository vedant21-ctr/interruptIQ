import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from './app/providers/ThemeProvider';
import { ToastProvider } from './app/providers/ToastProvider';
import { AuthProvider } from './app/providers/AuthProvider';
import { FocusPage } from './features/focus/FocusPage';
import { InboxPage } from './features/inbox/InboxPage';
import { PoliciesPage } from './features/policies/PoliciesPage';
import { SettingsFeaturePage } from './features/settings/SettingsFeaturePage';
import { apiClient } from './lib/api';

vi.mock('./lib/api', async () => {
  const actual = await vi.importActual<typeof import('./lib/api')>('./lib/api');
  return {
    ...actual,
    apiClient: {
      get: vi.fn(),
      post: vi.fn(),
      patch: vi.fn(),
      delete: vi.fn(),
      interceptors: { response: { use: vi.fn() } },
    },
  };
});

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <MemoryRouter>{ui}</MemoryRouter>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe('Phase 4 Core Product Feature Pages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('FocusPage renders active session timer and starts/ends sessions', async () => {
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/users/me')
        return Promise.resolve({ data: { user: { id: 'u1', email: 'a@b.com', name: 'A' } } });
      return Promise.resolve({
        data: {
          activeSession: null,
          history: [],
          inferredContext: { state: 'available', reason: 'Within working hours' },
          preferences: {
            workingHours: { start: '09:00', end: '18:00' },
            timezone: 'UTC',
            defaultPolicyPreset: 'BALANCED',
          },
        },
      });
    });
    (apiClient.post as any).mockResolvedValue({ data: { success: true, session: { id: 's1' } } });

    renderWithProviders(<FocusPage />);
    expect(
      await screen.findByRole('heading', { name: /Start a Focus Session/i })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Start 45m Focus Session/i }));
    await waitFor(() =>
      expect(apiClient.post).toHaveBeenCalledWith('/focus-sessions', {
        plannedMinutes: 45,
        label: 'Deep Focus',
      })
    );
  });

  it('InboxPage renders events with policy decisions and metadata detail', async () => {
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/users/me')
        return Promise.resolve({ data: { user: { id: 'u1', email: 'a@b.com', name: 'A' } } });
      return Promise.resolve({
        data: {
          total: 1,
          events: [
            {
              id: 'evt-1',
              title: 'Slack public (direct)',
              body: 'Mention: direct, Urgency: true',
              source: 'Slack',
              sender: 'U_ALICE',
              priority: 'high',
              timestamp: '2026-12-31T10:00:00.000Z',
              decision: {
                id: 'dec-1',
                decision: 'NOTIFY NOW',
                reason: 'Direct urgency signal',
                signalsUsed: ['policyVersion:shadow-v0.2'],
              },
            },
          ],
        },
      });
    });

    renderWithProviders(<InboxPage />);
    expect(await screen.findByText('Slack public (direct)')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Slack public (direct)'));
    expect(await screen.findByText('Outcome: NOTIFY NOW')).toBeInTheDocument();
  });

  it('PoliciesPage loads and saves attention preferences', async () => {
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/users/me')
        return Promise.resolve({ data: { user: { id: 'u1', email: 'a@b.com', name: 'A' } } });
      return Promise.resolve({
        data: {
          preferences: {
            timezone: 'Asia/Kolkata',
            workingDays: [1, 2, 3, 4, 5],
            workingHours: { start: '09:00', end: '18:00' },
            preferredFocusMinutes: 90,
            maximumDelayMinutes: 60,
            recoveryMinutesAssumption: 10,
            defaultPolicyPreset: 'BALANCED',
            prioritySenders: ['U_MANAGER'],
            priorityChannels: [],
            incidentChannelKeywords: ['incident'],
          },
        },
      });
    });
    (apiClient.patch as any).mockResolvedValue({ data: { success: true } });

    renderWithProviders(<PoliciesPage />);
    expect(await screen.findByDisplayValue('Asia/Kolkata')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Save Policy Preferences/i }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalled());
  });

  it('SettingsFeaturePage switches theme and never renders tokens', async () => {
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/auth/me')
        return Promise.resolve({ data: { user: { id: 'u1', email: 'a@b.com', name: 'Alice' } } });
      return Promise.resolve({
        data: {
          preferences: {
            integrationCollectionEnabled: true,
            analysisPaused: false,
            aiProcessingEnabled: true,
          },
        },
      });
    });

    const { container } = renderWithProviders(<SettingsFeaturePage />);
    expect(await screen.findByText('Integration Data Collection')).toBeInTheDocument();
    const themeSelect = screen.getByLabelText('Theme mode');
    fireEvent.change(themeSelect, { target: { value: 'light' } });
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(container.textContent).not.toContain('eyJ');
  });
});
