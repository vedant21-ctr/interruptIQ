import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { IntegrationsPage } from '../pages/IntegrationsPage';
import { FocusPage } from '../features/focus/FocusPage';
import { ToastProvider } from '../app/providers/ToastProvider';
import { apiClient } from '../lib/api';

vi.mock('../lib/api', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe('Phase 10C: VS Code Integrations & Focus Workspace UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders VS Code connected devices and supports pause/revoke', async () => {
    vi.mocked(apiClient.get).mockImplementation(async (url: string) => {
      if (url === '/devices') {
        return {
          data: {
            devices: [
              {
                id: 'dev-1',
                deviceName: 'VS Code (MacBook)',
                extensionVersion: '0.1.0',
                scopes: ['context:write', 'focus:read'],
                status: 'ACTIVE',
                lastHeartbeatAt: new Date().toISOString(),
                currentContext: 'DEBUGGING',
                expiresAt: new Date(Date.now() + 86400_000).toISOString(),
              },
            ],
          },
        };
      }
      return { data: { connections: [], futureProviders: [] } };
    });
    vi.mocked(apiClient.post).mockResolvedValue({ data: { success: true } });

    renderWithProviders(<IntegrationsPage />);

    await waitFor(() => {
      expect(screen.getByText('VS Code (MacBook)')).toBeTruthy();
      expect(screen.getByText('DEBUGGING')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith('/devices/dev-1/pause');
    });
  });

  it('displays observed VS Code developer context on FocusPage', async () => {
    vi.mocked(apiClient.get).mockImplementation(async (url: string) => {
      if (url === '/devices') {
        return {
          data: {
            devices: [],
            aggregatedContext: {
              state: 'EDITING',
              isFresh: true,
              activeDeviceCount: 1,
              freshDeviceCount: 1,
              sourceDeviceName: 'VS Code (MacBook)',
            },
          },
        };
      }
      return {
        data: {
          activeSession: null,
          history: [],
          inferredContext: { state: 'available', reason: 'Working hours' },
          preferences: {
            timezone: 'UTC',
            workingHours: { start: '09:00', end: '18:00' },
            defaultPolicyPreset: 'BALANCED',
          },
        },
      };
    });

    renderWithProviders(<FocusPage />);

    await waitFor(() => {
      expect(screen.getByText('Observed Developer Context (VS Code)')).toBeTruthy();
      expect(screen.getByText('EDITING')).toBeTruthy();
    });
  });
});
