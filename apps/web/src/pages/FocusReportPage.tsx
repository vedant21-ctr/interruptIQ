import { useState, useEffect, useCallback } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  HelpCircle,
  RefreshCw,
  ShieldCheck,
  Sliders,
  ZapOff,
  XCircle,
} from 'lucide-react';
import { apiClient } from '../lib/api';

type PolicyPreset = 'BALANCED' | 'DEEP_FOCUS' | 'RESPONSIVE';

interface AttentionPreferences {
  timezone: string;
  workingDays: number[];
  workingHours: { start: string; end: string };
  recoveryMinutesAssumption: number;
  defaultPolicyPreset: PolicyPreset;
}

interface FocusReportPageProps {
  authenticated?: boolean;
  report?: any | null;
  onRefreshReport?: () => void;
  loading?: boolean;
}

export function FocusReportPage({
  authenticated = true,
  report: initialReport,
  onRefreshReport: externalRefresh,
  loading: externalLoading = false,
}: FocusReportPageProps) {
  const [internalReport, setInternalReport] = useState<any | null>(initialReport || null);
  const [internalLoading, setInternalLoading] = useState<boolean>(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [submittingReviewId, setSubmittingReviewId] = useState<string | null>(null);
  const [userReviews, setUserReviews] = useState<Record<string, 'AGREE' | 'UNSURE' | 'DISAGREE'>>(
    {}
  );

  // Controls state
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [preset, setPreset] = useState<PolicyPreset>('BALANCED');
  const [prefs, setPrefs] = useState<AttentionPreferences | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const report = initialReport ?? internalReport;
  const loading = externalLoading || internalLoading;

  useEffect(() => {
    if (!authenticated) return;
    let active = true;
    apiClient
      .get('/focus-report/preferences')
      .then((res) => {
        if (!active || !res.data?.preferences) return;
        setPrefs(res.data.preferences);
        setPreset(res.data.preferences.defaultPolicyPreset || 'BALANCED');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authenticated]);

  const fetchReport = useCallback(async () => {
    if (!authenticated) return;
    setInternalLoading(true);
    setReportError(null);
    try {
      const payload: Record<string, any> = { preset };
      if (startDate) payload.startAt = new Date(`${startDate}T00:00:00Z`).toISOString();
      if (endDate) payload.endAt = new Date(`${endDate}T23:59:59Z`).toISOString();
      const res = await apiClient.post('/focus-report/generate', payload);
      setInternalReport(res.data.report);
    } catch (err: any) {
      setReportError(
        err?.response?.data?.message || err?.message || 'Failed to generate Focus Report'
      );
    } finally {
      setInternalLoading(false);
    }
  }, [authenticated, preset, startDate, endDate]);

  const handleSavePrefs = async () => {
    if (!prefs || savingPrefs) return;
    setSavingPrefs(true);
    setReportError(null);
    try {
      const res = await apiClient.patch('/focus-report/preferences', {
        timezone: prefs.timezone,
        workingHours: prefs.workingHours,
        defaultPolicyPreset: preset,
      });
      if (res.data?.preferences) {
        setPrefs(res.data.preferences);
      }
      await fetchReport();
    } catch (err: any) {
      setReportError(err?.response?.data?.message || err?.message || 'Failed to save preferences');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleRefresh = () => {
    if (externalRefresh) {
      externalRefresh();
    } else {
      fetchReport();
    }
  };

  const handleReviewSubmit = async (
    interruptionId: string,
    verdict: 'AGREE' | 'UNSURE' | 'DISAGREE'
  ) => {
    if (!authenticated || !report) return;

    setSubmittingReviewId(interruptionId);
    try {
      await apiClient.post('/focus-report/reviews', {
        reportId: report.id,
        interruptionId,
        verdict,
      });

      setUserReviews((prev) => ({
        ...prev,
        [interruptionId]: verdict,
      }));
    } catch (err: any) {
      setReportError(err?.response?.data?.message || 'Failed to submit decision review');
    } finally {
      setSubmittingReviewId(null);
    }
  };

  useEffect(() => {
    if (!report && authenticated && !loading) {
      fetchReport();
    }
  }, [authenticated, report, loading, fetchReport]);

  if (loading && !report) {
    return (
      <div className="p-12 text-center bg-zinc-900/40 border border-zinc-800 rounded-2xl space-y-4">
        <div className="w-8 h-8 rounded-full border-2 border-violet-500 border-t-transparent animate-spin mx-auto" />
        <p className="text-xs font-semibold text-zinc-400">
          Evaluating Shadow Policy &amp; Focus State Timelines...
        </p>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="p-12 text-center bg-zinc-900/40 border border-zinc-800 rounded-2xl space-y-4">
        <Clock className="w-10 h-10 text-zinc-600 mx-auto" />
        <h3 className="text-sm font-bold text-white uppercase tracking-wider">
          No Focus Report Generated
        </h3>
        {reportError && (
          <div
            role="alert"
            className="text-xs text-rose-300 bg-rose-950/60 border border-rose-800 rounded-xl px-4 py-2 max-w-md mx-auto flex items-center gap-2 justify-center"
          >
            <AlertTriangle className="w-4 h-4 text-rose-400" />
            <span>{reportError}</span>
          </div>
        )}
        <p className="text-xs text-zinc-500 max-w-md mx-auto">
          Generate a read-only Focus Report evaluating historical Slack and Google Calendar data
          against the Shadow Policy.
        </p>
        <button
          onClick={handleRefresh}
          className="px-5 py-2.5 bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-lg transition-all"
        >
          Generate Focus Report
        </button>
      </div>
    );
  }

  const metrics = report.metrics || {};
  const total = metrics.totalInterruptions?.value ?? 0;
  const eligibleMinutes = metrics.eligibleWorkingMinutes?.value ?? 0;
  const stateCounts = metrics.interruptionsByState?.value || {
    ooo: 0,
    meeting: 0,
    focus_block: 0,
    quiet_window: 0,
    available: 0,
    non_working_hours: 0,
    unknown: 0,
  };
  const outcomes = metrics.outcomeBreakdown?.value || {
    DELIVER: 0,
    DELAY_TO_MEETING_END: 0,
    DELAY_TO_BOUNDARY: 0,
    BATCH: 0,
  };

  const totalDelayed = (outcomes.DELAY_TO_MEETING_END || 0) + (outcomes.DELAY_TO_BOUNDARY || 0);
  const totalBatched = outcomes.BATCH || 0;
  const avoidableShareItem = metrics.estimatedAvoidableShare;
  const avoidableShareText =
    avoidableShareItem?.type === 'UNAVAILABLE' || avoidableShareItem?.value === null
      ? 'Unavailable'
      : `${Math.round((avoidableShareItem?.value || 0) * 100)}%`;

  const longestSimGap = metrics.longestSimulatedGapMinutes;
  const longestObsGap = metrics.longestObservedGapMinutes;
  const criticalDelay = metrics.criticalDelayRate;

  const startDateStr = new Date(report.periodStart).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const endDateStr = new Date(report.periodEnd).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="space-y-6">
      {reportError && (
        <div
          role="alert"
          className="bg-rose-950/60 border border-rose-800 text-rose-200 text-xs px-4 py-2.5 rounded-xl flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-rose-400" />
          <span>{reportError}</span>
        </div>
      )}

      {/* Data Availability & Synchronization Coverage */}
      {report.dataAvailability && (
        <div
          data-testid="report-data-availability"
          className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 space-y-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-zinc-200">
              Data Availability: {report.dataAvailability.status}
            </span>
            <span className="text-[11px] text-zinc-400">
              {report.dataAvailability.isCompleteCoverage
                ? 'Complete available provider scope'
                : 'Partial or unconfigured provider scope'}
            </span>
          </div>
          {report.dataAvailability.sources?.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {report.dataAvailability.sources.map((src: any) => (
                <span
                  key={src.provider}
                  className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-300"
                >
                  {src.provider}: {src.status}
                </span>
              ))}
            </div>
          )}
          {report.dataAvailability.limitations?.length > 0 && (
            <p className="text-[11px] text-zinc-400">{report.dataAvailability.limitations[0]}</p>
          )}
        </div>
      )}

      {/* 1. Header Banner & Period */}
      <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-violet-400" />
              <h2 className="text-lg font-black tracking-tight text-white">
                Focus Report{' '}
                <span className="text-xs px-2 py-0.5 rounded bg-violet-500/10 border border-violet-500/20 text-violet-400 font-mono">
                  {report.policyVersion || 'shadow-v0.2'} ({report.policyPreset || preset})
                </span>
              </h2>
            </div>
            <p className="text-xs text-zinc-400 mt-1 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-zinc-500" />
              Period:{' '}
              <span className="font-semibold text-zinc-200">
                {startDateStr} – {endDateStr}
              </span>{' '}
              | Eligible working time:{' '}
              <span className="font-semibold text-zinc-200">{eligibleMinutes} min</span>
            </p>
          </div>

          <button
            onClick={handleRefresh}
            disabled={loading}
            className="px-4 py-2 bg-zinc-800 hover:bg-zinc-750 border border-zinc-700 text-xs font-bold uppercase tracking-wider text-zinc-200 rounded-xl flex items-center gap-2 transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Report
          </button>
        </div>

        {/* Date Range, Policy Preset & Working Hours Controls */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-3 border-t border-zinc-800/80 text-xs">
          <div>
            <label
              htmlFor="fr-start"
              className="block text-[10px] uppercase font-bold text-zinc-500 mb-1"
            >
              Start Date
            </label>
            <input
              id="fr-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
            />
          </div>
          <div>
            <label
              htmlFor="fr-end"
              className="block text-[10px] uppercase font-bold text-zinc-500 mb-1"
            >
              End Date
            </label>
            <input
              id="fr-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
            />
          </div>
          <div>
            <label
              htmlFor="fr-preset"
              className="block text-[10px] uppercase font-bold text-zinc-500 mb-1"
            >
              Policy Preset
            </label>
            <select
              id="fr-preset"
              value={preset}
              onChange={(e) => setPreset(e.target.value as PolicyPreset)}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
            >
              <option value="BALANCED">BALANCED</option>
              <option value="DEEP_FOCUS">DEEP_FOCUS</option>
              <option value="RESPONSIVE">RESPONSIVE</option>
            </select>
          </div>
          {prefs && (
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label
                  htmlFor="fr-tz"
                  className="block text-[10px] uppercase font-bold text-zinc-500 mb-1"
                >
                  Timezone ({prefs.workingHours.start}–{prefs.workingHours.end})
                </label>
                <input
                  id="fr-tz"
                  type="text"
                  value={prefs.timezone}
                  onChange={(e) => setPrefs({ ...prefs, timezone: e.target.value })}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
                />
              </div>
              <button
                type="button"
                onClick={handleSavePrefs}
                disabled={savingPrefs}
                className="px-3 py-1.5 bg-violet-600 hover:bg-violet-500 text-white font-bold rounded-lg text-[10px] uppercase flex items-center gap-1"
              >
                <Sliders className="w-3 h-3" />
                Save
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 2. Key High-Level Metrics Matrix */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-zinc-900/40 border border-zinc-800/80 p-4 rounded-xl">
          <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
            Observed Pings ({metrics.totalInterruptions?.type || 'OBSERVED'})
          </p>
          <p className="text-xl font-black text-white mt-1">{total}</p>
          <p className="text-[9px] text-zinc-500 mt-0.5">Unique inbound events</p>
        </div>

        <div className="bg-zinc-900/40 border border-zinc-800/80 p-4 rounded-xl">
          <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
            Simulated Immediate
          </p>
          <p className="text-xl font-black text-emerald-400 mt-1">{outcomes.DELIVER || 0}</p>
          <p className="text-[9px] text-zinc-500 mt-0.5">SIMULATED outcome</p>
        </div>

        <div className="bg-zinc-900/40 border border-zinc-800/80 p-4 rounded-xl">
          <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
            Simulated Delayed
          </p>
          <p className="text-xl font-black text-violet-400 mt-1">{totalDelayed}</p>
          <p className="text-[9px] text-zinc-500 mt-0.5">SIMULATED deferral</p>
        </div>

        <div className="bg-zinc-900/40 border border-zinc-800/80 p-4 rounded-xl">
          <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
            Simulated Batched
          </p>
          <p className="text-xl font-black text-amber-400 mt-1">{totalBatched}</p>
          <p className="text-[9px] text-zinc-500 mt-0.5">SIMULATED batch window</p>
        </div>

        <div className="bg-zinc-900/40 border border-zinc-800/80 p-4 rounded-xl col-span-2 md:col-span-1">
          <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
            Simulated Deferral Share
          </p>
          <p className="text-xl font-black text-fuchsia-400 mt-1">{avoidableShareText}</p>
          <p className="text-[9px] text-zinc-500 mt-0.5">
            {avoidableShareItem?.reason || 'Counterfactual simulation'}
          </p>
        </div>
      </div>

      {/* Focus Opportunity & Estimation Assumptions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-zinc-900/40 border border-zinc-800 rounded-xl p-4">
          <p className="text-[10px] font-bold text-zinc-500 uppercase">
            Longest Observed Gap ({longestObsGap?.type || 'UNAVAILABLE'})
          </p>
          <p className="text-lg font-black text-zinc-100 mt-1">
            {longestObsGap?.value !== null && longestObsGap?.value !== undefined
              ? `${longestObsGap.value} min`
              : 'Unavailable'}
          </p>
          <p className="text-[10px] text-zinc-500 mt-1">
            {longestObsGap?.reason || longestObsGap?.description}
          </p>
        </div>

        <div className="bg-zinc-900/40 border border-zinc-800 rounded-xl p-4">
          <p className="text-[10px] font-bold text-zinc-500 uppercase">
            Longest Simulated Opportunity ({longestSimGap?.type || 'UNAVAILABLE'})
          </p>
          <p className="text-lg font-black text-violet-300 mt-1">
            {longestSimGap?.value !== null && longestSimGap?.value !== undefined
              ? `${longestSimGap.value} min`
              : 'Unavailable'}
          </p>
          <p className="text-[10px] text-zinc-500 mt-1">
            {longestSimGap?.reason ||
              'Simulated interruption-free eligible interval (not measured productive work)'}
          </p>
        </div>

        <div className="bg-zinc-900/40 border border-zinc-800 rounded-xl p-4">
          <p className="text-[10px] font-bold text-zinc-500 uppercase">
            Estimated Recovery Exposure ({metrics.estimatedRecoveryCostMinutes?.type || 'ESTIMATED'}
            )
          </p>
          <p className="text-lg font-black text-amber-300 mt-1">
            {metrics.estimatedRecoveryCostMinutes?.value ?? 0} min
          </p>
          <p className="text-[10px] text-zinc-500 mt-1">
            {metrics.estimatedRecoveryCostMinutes?.assumptionNote}
          </p>
        </div>
      </div>

      {/* 3. Breakdown Grids: Focus State & Shadow Outcome */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-zinc-900/40 border border-zinc-800 rounded-2xl p-5">
          <h3 className="text-xs font-bold uppercase text-zinc-400 tracking-widest mb-4 flex items-center gap-2">
            <Clock className="w-4 h-4 text-violet-400" />
            Observed Interruptions by Focus State
          </h3>
          <div className="space-y-2.5">
            {[
              {
                label: 'Meeting',
                count: stateCounts.meeting,
                color: 'bg-red-500/15 border-red-500/30 text-red-400',
              },
              {
                label: 'Focus Block',
                count: stateCounts.focus_block,
                color: 'bg-violet-500/15 border-violet-500/30 text-violet-400',
              },
              {
                label: 'Quiet Window',
                count: stateCounts.quiet_window,
                color: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
              },
              {
                label: 'Available',
                count: stateCounts.available,
                color: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400',
              },
              {
                label: 'Non-Working Hours',
                count: stateCounts.non_working_hours,
                color: 'bg-zinc-800 border-zinc-700 text-zinc-400',
              },
              {
                label: 'Out of Office (OOO)',
                count: stateCounts.ooo,
                color: 'bg-zinc-800 border-zinc-700 text-zinc-400',
              },
            ].map((item) => (
              <div
                key={item.label}
                className="p-3 bg-zinc-900/80 border border-zinc-800 rounded-xl flex justify-between items-center"
              >
                <span className="text-xs font-semibold text-zinc-300">{item.label}</span>
                <span className={`text-xs font-black px-2.5 py-0.5 rounded border ${item.color}`}>
                  {item.count || 0}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-zinc-900/40 border border-zinc-800 rounded-2xl p-5">
          <h3 className="text-xs font-bold uppercase text-zinc-400 tracking-widest mb-4 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-fuchsia-400" />
            Counterfactual Shadow Outcomes &amp; Review Evidence
          </h3>
          <div className="space-y-2.5">
            {[
              {
                label: 'Delivered Immediately',
                code: 'DELIVER',
                count: outcomes.DELIVER,
                color: 'text-emerald-400',
              },
              {
                label: 'Delayed to Meeting End',
                code: 'DELAY_TO_MEETING_END',
                count: outcomes.DELAY_TO_MEETING_END,
                color: 'text-violet-400',
              },
              {
                label: 'Delayed to Focus Boundary',
                code: 'DELAY_TO_BOUNDARY',
                count: outcomes.DELAY_TO_BOUNDARY,
                color: 'text-fuchsia-400',
              },
              {
                label: 'Batched into Batch Window',
                code: 'BATCH',
                count: outcomes.BATCH,
                color: 'text-amber-400',
              },
            ].map((item) => (
              <div
                key={item.code}
                className="p-3 bg-zinc-900/80 border border-zinc-800 rounded-xl flex justify-between items-center"
              >
                <div>
                  <span className="text-xs font-semibold text-zinc-300">{item.label}</span>
                  <span className="block text-[9px] font-mono text-zinc-500 mt-0.5">
                    {item.code}
                  </span>
                </div>
                <span className={`text-sm font-black ${item.color}`}>{item.count || 0}</span>
              </div>
            ))}
            <div className="p-3 bg-zinc-950/60 border border-zinc-800 rounded-xl flex justify-between items-center">
              <span className="text-xs text-zinc-400">Reviewed Harmful Delay Rate</span>
              <span className="text-xs font-bold text-rose-400">
                {criticalDelay?.value !== null && criticalDelay?.value !== undefined
                  ? `${Math.round(criticalDelay.value * 100)}%`
                  : 'No reviews yet'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Sampled Review Queue */}
      <div className="bg-zinc-900/40 border border-zinc-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-2 pb-4 border-b border-zinc-800">
          <div>
            <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
              <ZapOff className="w-4 h-4 text-amber-400" />
              Sampled Policy Decisions Review Queue
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Stratified counterfactual delays sampled for human validation.
            </p>
          </div>
          <div className="text-xs px-3 py-1 bg-amber-500/10 border border-amber-500/20 text-amber-400 font-semibold rounded-lg flex items-center gap-1.5">
            <HelpCircle className="w-3.5 h-3.5" />
            Evaluation Prompt: &quot;Would this decision have been reasonable?&quot;
          </div>
        </div>

        {report.sampledReviewQueue && report.sampledReviewQueue.length > 0 ? (
          <div className="space-y-4 pt-2">
            {report.sampledReviewQueue.map((item: any, idx: number) => {
              const record = item.interruption;
              const decision = item.decision;
              const existingReview = item.existingReview;

              const activeVerdict =
                userReviews[record.id] ||
                (existingReview
                  ? existingReview.verdict === 'hurt'
                    ? 'DISAGREE'
                    : existingReview.verdict === 'fine'
                      ? 'AGREE'
                      : 'UNSURE'
                  : null);

              const timeStr = new Date(record.receivedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <div
                  key={record.id || idx}
                  className="p-5 bg-zinc-900/90 border border-zinc-800 hover:border-zinc-700 rounded-xl space-y-4 transition-all"
                >
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-zinc-400 bg-zinc-800 px-2 py-0.5 rounded">
                        #{idx + 1}
                      </span>
                      <span className="text-xs font-bold text-white">
                        {record.source || 'slack'} ping ({record.channelType || 'public'})
                      </span>
                      <span className="text-[10px] text-zinc-500">at {timeStr}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10px] uppercase font-bold text-zinc-400 px-2 py-0.5 bg-zinc-800 rounded">
                        State: {record.stateAtArrival || 'meeting'}
                      </span>
                      {record.slackPermalink && (
                        <a
                          href={record.slackPermalink}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[10px] text-violet-400 hover:text-violet-300 font-semibold flex items-center gap-1 hover:underline"
                        >
                          Open in Slack <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="p-3 bg-zinc-950/60 border border-zinc-850 rounded-lg flex flex-col md:flex-row justify-between items-start md:items-center gap-2">
                    <div>
                      <p className="text-xs font-semibold text-zinc-300">
                        Suggested Shadow Outcome:{' '}
                        <span className="font-bold text-violet-400">{decision.outcome}</span>
                      </p>
                      <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
                        Reason: {decision.reasonCode}
                      </p>
                    </div>

                    {record.hasUrgencySignal && (
                      <span className="text-[10px] font-bold text-amber-400 px-2 py-0.5 bg-amber-500/10 border border-amber-500/20 rounded">
                        Urgency Signal Detected
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-zinc-400 font-medium">
                      Would this delay have been reasonable?
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleReviewSubmit(record.id, 'AGREE')}
                        disabled={submittingReviewId === record.id}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                          activeVerdict === 'AGREE'
                            ? 'bg-emerald-600 text-white shadow-md'
                            : 'bg-zinc-800 hover:bg-zinc-750 text-zinc-300 border border-zinc-700'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Agree
                      </button>

                      <button
                        onClick={() => handleReviewSubmit(record.id, 'UNSURE')}
                        disabled={submittingReviewId === record.id}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                          activeVerdict === 'UNSURE'
                            ? 'bg-amber-600 text-white shadow-md'
                            : 'bg-zinc-800 hover:bg-zinc-750 text-zinc-300 border border-zinc-700'
                        }`}
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                        Unsure
                      </button>

                      <button
                        onClick={() => handleReviewSubmit(record.id, 'DISAGREE')}
                        disabled={submittingReviewId === record.id}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                          activeVerdict === 'DISAGREE'
                            ? 'bg-rose-600 text-white shadow-md'
                            : 'bg-zinc-800 hover:bg-zinc-750 text-zinc-300 border border-zinc-700'
                        }`}
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Disagree
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-8 text-center bg-zinc-950/40 rounded-xl border border-zinc-850">
            <p className="text-xs text-zinc-500">
              No counterfactual delays sampled in this report period (or 0 total interruptions
              observed).
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
