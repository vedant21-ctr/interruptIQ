import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IntegrationsPage } from '../pages/IntegrationsPage';
import { InboxPage } from './inbox/InboxPage';
import { ToastProvider } from '../app/providers/ToastProvider';
import { apiClient } from '../lib/api';

vi.mock('../lib/api', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

describe('Phase 6 Frontend: GitHub Integrations & Developer Queue', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders GitHub PAT connection form and submits token securely', async () => {
    (apiClient.get as any).mockResolvedValue({
      data: {
        connections: [
          {
            provider: 'github',
            configured: true,
            status: 'NOT_CONNECTED',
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
          },
        ],
        futureProviders: [],
      },
    });
    (apiClient.post as any).mockResolvedValue({ data: { success: true } });

    const view = render(<IntegrationsPage />);
    const q = within(view.container);

    const input = await q.findByLabelText(/GitHub Classic Personal Access Token/i);
    expect(input).toHaveAttribute('type', 'password');

    fireEvent.change(input, { target: { value: 'ghp_test_token_1234567890' } });
    fireEvent.click(q.getByRole('button', { name: 'Connect GitHub' }));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith('/integrations/github/connect', {
        accessToken: 'ghp_test_token_1234567890',
      });
    });
  });

  it('renders Developer Queue tab and GitHub notification details in InboxPage', async () => {
    (apiClient.get as any).mockResolvedValue({
      data: {
        items: [
          {
            id: 'evt-1',
            source: 'GitHub',
            sender: 'acme/core-api',
            title: 'GitHub PullRequest (review_requested)',
            body: 'Repo: acme/core-api, Reason: review_requested',
            priority: 'high',
            timestamp: '2026-12-01T10:00:00Z',
            createdAt: '2026-12-01T10:01:00Z',
            metadata: {
              slackPermalink: 'https://github.com/acme/core-api/pull/42',
              github: {
                threadId: 'th-1',
                repositoryFullName: 'acme/core-api',
                subjectType: 'PullRequest',
                reason: 'review_requested',
              },
            },
            decision: {
              id: 'dec-1',
              decision: 'NOTIFY NOW',
              reason: 'Prioritized PR review request',
              signalsUsed: ['GITHUB_REVIEW_REQUEST_PRIORITY'],
            },
          },
        ],
        total: 1,
      },
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <InboxPage />
        </ToastProvider>
      </QueryClientProvider>
    );
    const q = within(view.container);

    const devTab = await q.findByRole('button', { name: /Developer Queue/i });
    fireEvent.click(devTab);

    expect(await q.findByText(/Review Request Notifications \(Historical\)/i)).toBeInTheDocument();
    fireEvent.click(q.getByText(/acme\/core-api • PullRequest/i));

    expect(await q.findByRole('link', { name: /Open on GitHub/i })).toHaveAttribute(
      'href',
      'https://github.com/acme/core-api/pull/42'
    );
  });
});
