import React from 'react';
import { FocusReportPage } from '../../pages/FocusReportPage';

export function InsightsPage() {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">Focus Insights &amp; Calibration</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Mathematically verified focus opportunities, observed vs. simulated metrics, and review
          calibration.
        </p>
      </div>
      <FocusReportPage />
    </div>
  );
}
