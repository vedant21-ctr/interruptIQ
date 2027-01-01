import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import App from './App';
import { SettingsPage } from './pages/SettingsPage';
import { Header } from './components/Header';
import { apiClient, checkApiHealth } from './lib/api';

vi.mock('./lib/api', async () => {
  const actual = await vi.importActual<typeof import('./lib/api')>('./lib/api');
  return {
    ...actual,
    checkApiHealth: vi.fn().mockResolvedValue(true),
    apiClient: {
      get: vi.fn(),
      post: vi.fn(),
      patch: vi.fn(),
      interceptors: {
        response: { use: vi.fn() },
      },
    },
  };
});

describe('Frontend Security & Settings Controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkApiHealth).mockResolvedValue(true);
    vi.mocked(apiClient.get).mockRejectedValue({ response: { status: 401 } });
  });

  it('should render public homepage at / and unprefilled login form at /login', async () => {
    window.history.pushState({}, '', '/');
    render(<App />);
    expect(
      await screen.findByRole('heading', {
        name: /Protect your focus\. Never miss what matters\./i,
      })
    ).toBeInTheDocument();

    window.history.pushState({}, '', '/login');
    render(<App />);
    const emailInput = await screen.findByLabelText(/Work email/i);
    const passwordInput = screen.getByLabelText(/^Password$/i);

    expect(emailInput).toHaveValue('');
    expect(passwordInput).toHaveValue('');
    expect(screen.queryByDisplayValue('operator@interrupt-iq.com')).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue('Password123!')).not.toBeInTheDocument();
  });

  it('should never render raw authentication tokens in SettingsPage and should show real health', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: {
        preferences: {
          integrationCollectionEnabled: true,
          analysisPaused: false,
          aiProcessingEnabled: true,
          retentionDays: null,
          retentionEnforced: false,
        },
      },
    });

    const { container } = render(
      <SettingsPage apiBase="/api/v1" apiHealthy={false} userEmail="alice@example.com" />
    );

    await waitFor(() => {
      expect(screen.getByText(/Unreachable/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/HttpOnly Cookie Active/i)).toBeInTheDocument();
    expect(container.textContent).not.toContain('eyJ');
  });

  it('should render dynamic host health status in Header', () => {
    const onLogout = vi.fn();
    render(
      <Header
        activePage="dashboard"
        setActivePage={vi.fn()}
        loading={false}
        sync={vi.fn()}
        handleLogout={onLogout}
        authenticated={true}
        apiHealthy={false}
      />
    );

    expect(screen.getByText('Host: Unreachable')).toBeInTheDocument();
    const logoutBtn = screen.getByRole('button', { name: /Log out/i });
    logoutBtn.click();
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
