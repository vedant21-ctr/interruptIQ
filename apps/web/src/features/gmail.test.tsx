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

describe('Phase 10A: Gmail Frontend Integrations & Inbox UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Gmail card with metadata privacy explanation and sync/pause controls', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: {
        connections: [
          {
            provider: 'gmail',
            configured: true,
            status: 'CONNECTED',
            providerAccountId: 'dev@example.com',
            workspaceExternalId: null,
            enterpriseId: null,
            accountLabel: 'dev@example.com (Gmail)',
            scopes: ['https://www.googleapis.com/auth/gmail.metadata'],
            lastSyncedAt: new Date().toISOString(),
            pausedAt: null,
            errorMessage: null,
            lastErrorCode: null,
            syncState: {
              phase: 'completed',
              coverageNotes:
                'Synced Gmail message metadata only using gmail.metadata scope; message bodies and attachments are not accessed.',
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
      expect(screen.getByText('Gmail')).toBeTruthy();
      expect(screen.getByText('dev@example.com (Gmail)')).toBeTruthy();
      expect(screen.getAllByText(/gmail\.metadata/i).length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole('button', { name: /sync now/i }));
    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith('/integrations/gmail/sync', {
        mode: 'incremental',
      });
    });
  });

  it('includes Gmail option in Inbox source filter and queries /events with source=Gmail', async () => {
    vi.mocked(apiClient.get).mockImplementation(async (url: string) => {
      if (url === '/events/ai-status') {
        return { data: { model: { available: false } } };
      }
      return {
        data: {
          items: [
            {
              id: 'evt-gmail-1',
              title: 'Gmail: Urgent review',
              body: 'From: lead@example.com, Subject: Urgent review, Labels: INBOX, IMPORTANT',
              sender: 'lead@example.com',
              source: 'Gmail',
              category: 'urgent',
              priority: 'high',
              timestamp: new Date().toISOString(),
              metadata: {
                slackPermalink: 'https://mail.google.com/mail/u/0/#inbox/m1',
                gmail: {
                  messageId: 'm1',
                  threadId: 't1',
                  subject: 'Urgent review',
                  labelIds: ['INBOX', 'IMPORTANT'],
                  isImportant: true,
                  isUnread: true,
                  isPrimary: true,
                  internalDate: new Date().toISOString(),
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
      expect(screen.getByText('Gmail: Urgent review')).toBeTruthy();
    });

    const sourceSelect = screen.getByLabelText('Filter by source');
    expect(sourceSelect).toBeTruthy();
    fireEvent.change(sourceSelect, { target: { value: 'Gmail' } });

    await waitFor(() => {
      expect(apiClient.get).toHaveBeenCalledWith('/events', {
        params: expect.objectContaining({ source: 'Gmail' }),
      });
    });
  });
});
