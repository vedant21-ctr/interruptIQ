import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { IntegrationsPage } from '../pages/IntegrationsPage';
import { InboxPage } from '../features/inbox/InboxPage';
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

describe('Phase 10B: Linear Frontend Integrations & Inbox UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Linear card with read-only scope explanation and Sync Now action', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: {
        connections: [
          {
            provider: 'linear',
            configured: true,
            status: 'CONNECTED',
            providerAccountId: 'viewer-1',
            workspaceExternalId: 'org-1',
            enterpriseId: null,
            accountLabel: 'dev@acme.dev (Acme Corp)',
            scopes: ['read'],
            lastSyncedAt: new Date().toISOString(),
            pausedAt: null,
            errorMessage: null,
            lastErrorCode: null,
            syncState: {
              phase: 'completed',
              coverageNotes:
                'Synced authorized Linear inbox notifications and assigned issue updates using read-only OAuth scope.',
            },
            createdAt: new Date().toISOString(),
          },
        ],
        futureProviders: [],
      },
    });
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { success: true } });

    renderWithProviders(<IntegrationsPage />);

    await waitFor(() => {
      expect(screen.getByText('Linear')).toBeTruthy();
      expect(screen.getByText('dev@acme.dev (Acme Corp)')).toBeTruthy();
      expect(screen.getAllByText(/read-only OAuth scope/i).length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole('button', { name: /sync now/i }));
    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith('/integrations/linear/sync', {
        mode: 'incremental',
      });
    });
  });

  it('includes Linear option in Inbox source filter and queries /events with source=Linear', async () => {
    vi.mocked(apiClient.get).mockImplementation(async (url: string) => {
      if (url === '/events/ai-status') {
        return { data: { model: { available: false } } };
      }
      return {
        data: {
          items: [
            {
              id: 'evt-linear-1',
              title: 'Linear ENG-201: Fix payment webhook retries',
              body: 'State: Todo, Priority: Urgent',
              sender: 'pm@acme.dev',
              source: 'Linear',
              category: 'urgent',
              priority: 'high',
              timestamp: new Date().toISOString(),
              metadata: {
                slackPermalink: 'https://linear.app/acme/issue/ENG-201',
                linear: {
                  issueId: 'iss-1',
                  issueIdentifier: 'ENG-201',
                  title: 'Fix payment webhook retries',
                  priority: 1,
                  priorityLabel: 'Urgent',
                  isAssignedToUser: true,
                  isMention: false,
                  updatedAt: new Date().toISOString(),
                },
              },
            },
          ],
          total: 1,
        },
      };
    });

    renderWithProviders(<InboxPage />);

    await waitFor(() => {
      expect(screen.getByText('Linear ENG-201: Fix payment webhook retries')).toBeTruthy();
    });

    const sourceSelect = screen.getByLabelText('Filter by source');
    fireEvent.change(sourceSelect, { target: { value: 'Linear' } });

    await waitFor(() => {
      expect(apiClient.get).toHaveBeenCalledWith('/events', {
        params: expect.objectContaining({ source: 'Linear' }),
      });
    });
  });
});
