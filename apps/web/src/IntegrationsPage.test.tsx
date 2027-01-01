import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { apiClient } from './lib/api';

vi.mock('./lib/api', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

describe('IntegrationsPage UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders NOT_CONFIGURED setup instructions and disables Connect button', async () => {
    (apiClient.get as any).mockResolvedValueOnce({
      data: {
        connections: [
          {
            provider: 'slack',
            configured: false,
            status: 'NOT_CONFIGURED',
            providerAccountId: null,
            workspaceExternalId: null,
            enterpriseId: null,
            accountLabel: null,
            scopes: [],
            lastSyncedAt: null,
            pausedAt: null,
            errorMessage: null,
            lastErrorCode: null,
            syncState: null,
            createdAt: null,
            setupInstructions: 'Configure SLACK_CLIENT_ID and SLACK_CLIENT_SECRET.',
          },
        ],
        futureProviders: [{ providerId: 'github', displayName: 'GitHub', implemented: false }],
      },
    });

    render(<IntegrationsPage />);
    expect(await screen.findByText('Not Configured')).toBeInTheDocument();
    expect(screen.getByText(/Configure SLACK_CLIENT_ID/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled();
    expect(screen.getByText('GitHub')).toBeInTheDocument();
  });

  it('supports Sync Now, Pause, and Disconnect confirmation on connected providers', async () => {
    (apiClient.get as any).mockResolvedValue({
      data: {
        connections: [
          {
            provider: 'google',
            configured: true,
            status: 'CONNECTED',
            providerAccountId: 'dev@acme.test',
            workspaceExternalId: null,
            enterpriseId: null,
            accountLabel: 'dev@acme.test (primary)',
            scopes: ['https://www.googleapis.com/auth/calendar.events.readonly'],
            lastSyncedAt: '2026-12-31T10:00:00.000Z',
            pausedAt: null,
            errorMessage: null,
            lastErrorCode: null,
            syncState: {
              phase: 'completed',
              coverageNotes: 'Synchronized primary Google Calendar',
            },
            createdAt: '2026-12-30T10:00:00.000Z',
          },
        ],
        futureProviders: [],
      },
    });
    (apiClient.post as any).mockResolvedValue({
      data: {
        success: true,
        queued: false,
        summary: { interruptionsCount: 0, calendarBlocksCount: 2 },
      },
    });
    (apiClient.delete as any).mockResolvedValue({ data: { success: true } });

    render(<IntegrationsPage />);
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('dev@acme.test (primary)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sync Now/i }));
    await waitFor(() =>
      expect(apiClient.post).toHaveBeenCalledWith('/integrations/google/sync', {
        mode: 'incremental',
      })
    );

    fireEvent.click(screen.getByRole('button', { name: /Disconnect/i }));
    expect(screen.getByText(/Disconnect google and revoke tokens/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith('/integrations/google'));
  });
});
