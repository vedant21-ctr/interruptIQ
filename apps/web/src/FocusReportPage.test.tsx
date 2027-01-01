import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { FocusReportPage } from './pages/FocusReportPage';
import { apiClient } from './lib/api';

vi.mock('./lib/api', () => ({
  API_BASE: '/api/v1',
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    interceptors: { response: { use: vi.fn() } },
  },
  checkApiHealth: vi.fn().mockResolvedValue(true),
  registerUnauthorizedHandler: vi.fn(),
}));

describe('FocusReportPage v2 UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.get).mockResolvedValue({
      data: {
        preferences: {
          timezone: 'Asia/Kolkata',
          workingDays: [1, 2, 3, 4, 5],
          workingHours: { start: '09:00', end: '18:00' },
          recoveryMinutesAssumption: 10,
          defaultPolicyPreset: 'BALANCED',
        },
      },
    });
  });

  it('displays loading state while generating report', () => {
    vi.mocked(apiClient.post).mockImplementation(() => new Promise(() => {}));
    render(<FocusReportPage authenticated={true} />);
    expect(screen.getByText(/Evaluating Shadow Policy/i)).toBeInTheDocument();
  });

  it('renders Unavailable states and honest labels for empty reports', async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: {
        report: {
          id: 'rep-empty',
          periodStart: '2026-09-22T00:00:00.000Z',
          periodEnd: '2026-09-23T00:00:00.000Z',
          policyVersion: 'shadow-v0.2',
          policyPreset: 'BALANCED',
          metrics: {
            totalInterruptions: { value: 0, type: 'OBSERVED' },
            eligibleWorkingMinutes: { value: 540, type: 'DERIVED' },
            interruptionsByState: { value: {} },
            outcomeBreakdown: {
              value: { DELIVER: 0, DELAY_TO_MEETING_END: 0, DELAY_TO_BOUNDARY: 0, BATCH: 0 },
            },
            estimatedAvoidableShare: {
              value: null,
              type: 'UNAVAILABLE',
              reason: 'No interruption records observed in period',
            },
            longestObservedGapMinutes: {
              value: null,
              type: 'UNAVAILABLE',
              reason: 'Insufficient eligible working hours or events in period',
            },
            longestSimulatedGapMinutes: {
              value: null,
              type: 'UNAVAILABLE',
              reason: 'Insufficient eligible working hours or events in period',
            },
            estimatedRecoveryCostMinutes: {
              value: 0,
              type: 'ESTIMATED',
              assumptionNote: 'Estimated using 10-minute recovery assumption',
            },
            criticalDelayRate: {
              value: null,
              type: 'UNAVAILABLE',
              reason: 'No reviewed decisions available',
            },
          },
          sampledReviewQueue: [],
        },
      },
    });

    render(<FocusReportPage authenticated={true} />);

    await waitFor(() => {
      expect(screen.getByText(/Observed Pings \(OBSERVED\)/i)).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/Policy Preset/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Unavailable/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Estimated using 10-minute recovery assumption/i)).toBeInTheDocument();
  });

  it('displays error banner when report generation fails', async () => {
    vi.mocked(apiClient.post).mockRejectedValueOnce({
      response: { data: { message: 'Invalid date range' } },
    });

    render(<FocusReportPage authenticated={true} />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Invalid date range');
    });
  });
});
