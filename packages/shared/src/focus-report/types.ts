import type { FocusReportDataAvailability } from '../integrations/types';

export type FocusState =
  | 'ooo'
  | 'meeting'
  | 'focus_block'
  | 'quiet_window'
  | 'available'
  | 'non_working_hours'
  | 'unknown';

export type PolicyOutcome = 'DELIVER' | 'DELAY_TO_MEETING_END' | 'DELAY_TO_BOUNDARY' | 'BATCH';

export type PolicyVersion = 'shadow-v0.1' | 'shadow-v0.2';

export type PolicyPresetName = 'BALANCED' | 'DEEP_FOCUS' | 'RESPONSIVE';

export interface PolicyConfig {
  preset: PolicyPresetName;
  batchWindowMinutes: number;
  maximumDelayMinutes: number;
  allowUrgentDirectBypass: boolean;
  protectQuietWindows: boolean;
}

export type ReasonCode =
  | 'NEVER_SUPPRESS_VIP'
  | 'NEVER_SUPPRESS_INCIDENT'
  | 'NEVER_SUPPRESS_PRIORITY_CHANNEL'
  | 'STATE_AVAILABLE'
  | 'STATE_OOO_BOUNDARY'
  | 'STATE_NON_WORKING_HOURS'
  | 'STATE_UNKNOWN_CONSERVATIVE_DELIVER'
  | 'DIRECT_MENTION_URGENT'
  | 'MEETING_DELAY_TO_END'
  | 'FOCUS_BLOCK_BATCH_CHANNEL'
  | 'FOCUS_BLOCK_DELAY_BOUNDARY'
  | 'QUIET_WINDOW_DELAY_BOUNDARY'
  | 'MAX_DELAY_DEADLINE_CAPPED'
  | 'NEVER_SUPPRESS_SECURITY_ALERT'
  | 'NEVER_SUPPRESS_PRIORITY_REPO'
  | 'GITHUB_REVIEW_REQUEST_PRIORITY'
  | 'GITHUB_ASSIGNMENT_PRIORITY'
  | 'GITHUB_TEAM_MENTION'
  | 'GITHUB_CI_ACTIVITY_CONSERVATIVE'
  | 'GITHUB_SUBSCRIBED_BATCH'
  | 'VSCODE_DEBUGGING_PROTECTED'
  | 'VSCODE_EDITING_PROTECTED'
  | 'AI_URGENCY_ADVISORY_DELIVER';

export type GitHubNotificationReason =
  | 'review_requested'
  | 'assign'
  | 'mention'
  | 'team_mention'
  | 'author'
  | 'comment'
  | 'state_change'
  | 'subscribed'
  | 'security_alert'
  | 'ci_activity'
  | 'UNKNOWN';

export interface BreakPeriod {
  start: string; // HH:mm
  end: string; // HH:mm
}

export interface UserAttentionPreferences {
  timezone: string; // IANA timezone, e.g. 'Asia/Kolkata'
  workingDays: number[]; // 0 (Sun) - 6 (Sat)
  workingHours: {
    start: string; // HH:mm
    end: string; // HH:mm
  };
  breakPeriods: BreakPeriod[];
  preferredFocusMinutes: number;
  maximumDelayMinutes: number;
  prioritySenders: string[];
  priorityChannels: string[];
  incidentChannelKeywords: string[];
  recoveryMinutesAssumption: number;
  defaultPolicyPreset: PolicyPresetName;
  priorityRepositories?: string[];
  includedRepositories?: string[];
  excludedRepositories?: string[];
  prioritizeReviewRequests?: boolean;
  prioritizeMentions?: boolean;
  prioritizeAssignments?: boolean;
  batchGeneralGithubActivity?: boolean;
}

export interface UserSettings {
  userId: string;
  workingHours: {
    start: string; // e.g. "09:00"
    end: string; // e.g. "18:00"
    tz: string; // e.g. "America/New_York"
  };
  workingDays?: number[];
  breakPeriods?: BreakPeriod[];
  preferredFocusMinutes?: number;
  maximumDelayMinutes?: number;
  recoveryMinutesAssumption: number; // default 23
  quietWindowThresholdMinutes: number; // default 45
  urgencyKeywords: string[];
  vipUserIds: string[];
  vipSenders: string[];
  priorityChannels?: string[];
  incidentChannelKeywords: string[];
  batchWindows: string[]; // e.g. ["11:30", "16:30"]
  policyPreset?: PolicyPresetName;
  priorityRepositories?: string[];
  includedRepositories?: string[];
  excludedRepositories?: string[];
  prioritizeReviewRequests?: boolean;
  prioritizeMentions?: boolean;
  prioritizeAssignments?: boolean;
  batchGeneralGithubActivity?: boolean;
}

export interface DerivedCalendarBlock {
  id: string;
  start: string; // ISO 8601
  end: string; // ISO 8601
  kind: 'ooo' | 'meeting' | 'focus_block' | 'other';
  isBusy: boolean;
  attendeeCount: number;
}

// ==========================================
// Future AI / NLP Extension Interfaces
// ==========================================
export type SignalProvenance =
  | 'provider_metadata'
  | 'deterministic_heuristic'
  | 'user_preference'
  | 'ml_model'
  | 'llm_evaluation';

export interface DerivedSignal<T = unknown> {
  name: string;
  value: T;
  confidence: number; // 0-1
  provenance: SignalProvenance;
  modelVersion?: string;
}

export interface DerivedInterruptionSignals {
  intent?: DerivedSignal<'question' | 'request' | 'fyi' | 'incident' | 'social' | 'unknown'>;
  urgency?: DerivedSignal<'low' | 'medium' | 'high' | 'critical'>;
  directTargeting?: DerivedSignal<boolean>;
  blockingStatus?: DerivedSignal<boolean>;
  deadlineProximityMinutes?: DerivedSignal<number | null>;
  incidentStatus?: DerivedSignal<boolean>;
  semanticGroupId?: DerivedSignal<string | null>;
}

export interface InterruptionRecord {
  id: string;
  userId: string;
  receivedAt: string; // ISO 8601
  source: 'slack' | 'github' | 'email' | 'other' | string;
  channelId?: string;
  channelType: 'dm' | 'group_dm' | 'private' | 'public';
  mentionType: 'direct' | 'channel' | 'here' | 'thread_reply' | 'none';
  senderId: string;
  senderTier: 'vip' | 'frequent' | 'other';
  isIncidentChannel?: boolean;
  hasUrgencySignal: boolean;
  slackPermalink: string; // Slack deep link or safe GitHub link for user review
  stateAtArrival?: FocusState;
  userRepliedWithinSec?: number;
  derivedSignals?: DerivedInterruptionSignals;
  developerContext?: {
    state: 'EDITING' | 'DEBUGGING' | 'TASK_RUNNING' | 'ACTIVE' | 'IDLE' | 'UNFOCUSED' | 'UNKNOWN';
    isFresh: boolean;
    sourceDeviceName?: string | null;
  };
  githubMetadata?: {
    threadId: string;
    repositoryFullName: string;
    subjectType: string;
    reason: GitHubNotificationReason;
    unread?: boolean;
    lastReadAt?: string | null;
    updatedAt: string;
  };
  gmailMetadata?: {
    messageId: string;
    threadId: string;
    subject: string;
    labelIds: string[];
    isImportant: boolean;
    isUnread: boolean;
    isPrimary: boolean;
    internalDate: string;
  };
  linearMetadata?: {
    workspaceId?: string;
    workspaceName?: string;
    issueId: string;
    issueIdentifier: string;
    title: string;
    notificationType?: string;
    priority: number;
    priorityLabel: string;
    stateName?: string;
    stateType?: string;
    dueDate?: string | null;
    isAssignedToUser: boolean;
    isMention: boolean;
    projectName?: string;
    teamKey?: string;
    updatedAt: string;
  };
}

export interface ShadowDecision {
  interruptionId: string;
  userId: string;
  outcome: PolicyOutcome;
  reasonCode: ReasonCode;
  policyVersion: PolicyVersion;
  policyPreset?: PolicyPresetName;
  evaluatedAt: string; // ISO 8601
  originalArrivalAt?: string; // ISO 8601
  wouldDeliverAt: string; // ISO 8601
  maxDelayDeadline?: string; // ISO 8601
  explanation?: string;
  inferredContext?: {
    focusState: FocusState;
    stateReason: string;
  };
  prioritySignals?: string[];
}

export interface SimulatedDeliveryInstance {
  interruptionId: string;
  originalArrivalAt: string;
  simulatedDeliveryAt: string;
  outcome: PolicyOutcome;
  delayMinutes: number;
  deliveredWithinPeriod: boolean;
  batchId?: string;
}

export type LegacyReviewVerdict = 'hurt' | 'fine' | 'unsure';
export type ExtendedReviewVerdict =
  | 'CORRECT'
  | 'INCORRECT_HARMLESS'
  | 'HARMFUL_DELAY'
  | 'SHOULD_HAVE_DELIVERED_IMMEDIATELY'
  | 'COULD_HAVE_DELAYED_LONGER'
  | 'UNSURE';

export type ReviewVerdict = LegacyReviewVerdict | ExtendedReviewVerdict;

export type HarmCategory =
  'FALSE_POSITIVE_URGENCY' | 'VIP_SENDER_MISSED' | 'NEEDED_IMMEDIATE_REPLY' | 'OTHER';

export interface DecisionReview {
  id: string;
  interruptionId: string;
  userId: string;
  policyVersion: PolicyVersion;
  verdict: ReviewVerdict;
  comment?: string;
  reasonCode?: ReasonCode;
  focusState?: FocusState;
  outcome?: PolicyOutcome;
  channelType?: 'dm' | 'group_dm' | 'private' | 'public';
  mentionType?: 'direct' | 'channel' | 'here' | 'thread_reply' | 'none';
  hasUrgencySignal?: boolean;
  harmCategory?: HarmCategory;
  createdAt: string; // ISO 8601
}

export type MetricClassification =
  'MEASURED' | 'OBSERVED' | 'DERIVED' | 'SIMULATED' | 'ESTIMATED' | 'UNAVAILABLE';

export interface FocusReportMetricItem<T> {
  value: T;
  type: MetricClassification;
  description: string;
  assumptionNote?: string;
  reason?: string;
}

export interface FocusReportMetrics {
  totalInterruptions: FocusReportMetricItem<number>;
  eligibleWorkingMinutes: FocusReportMetricItem<number>;
  interruptionsByState: FocusReportMetricItem<Record<FocusState, number>>;
  interruptionsBySource: FocusReportMetricItem<Record<string, number>>;
  outcomeBreakdown: FocusReportMetricItem<Record<PolicyOutcome, number>>;
  estimatedAvoidableShare: FocusReportMetricItem<number | null>;
  adjustedAvoidableShare: FocusReportMetricItem<number | null>;
  averageDelayMinutes: FocusReportMetricItem<number | null>;
  maxDelayMinutes: FocusReportMetricItem<number | null>;
  fragmentationScoreMinutes: FocusReportMetricItem<number | null>;
  longestProtectedBlockMinutes: FocusReportMetricItem<number | null>;
  longestObservedGapMinutes: FocusReportMetricItem<number | null>;
  longestSimulatedGapMinutes: FocusReportMetricItem<number | null>;
  estimatedRecoveryCostMinutes: FocusReportMetricItem<number>;
  criticalDelayRate: FocusReportMetricItem<number | null>;
  reviewAgreementRate: FocusReportMetricItem<number | null>;
  reviewCoverage: FocusReportMetricItem<number | null>;
  teamChannelCostEngineerHours: FocusReportMetricItem<number>;
}

export interface FocusReport {
  id: string;
  userId: string;
  periodStart: string; // ISO 8601
  periodEnd: string; // ISO 8601
  generatedAt: string; // ISO 8601
  policyVersion: PolicyVersion;
  policyPreset?: PolicyPresetName;
  metricVersion?: string;
  assumptions: UserSettings;
  metrics: FocusReportMetrics;
  dataAvailability?: FocusReportDataAvailability;
  simulatedDeliveries?: SimulatedDeliveryInstance[];
  sampledReviewQueue: Array<{
    interruption: InterruptionRecord;
    decision: ShadowDecision;
    existingReview?: DecisionReview;
  }>;
  immediateSampleQueue?: Array<{
    interruption: InterruptionRecord;
    decision: ShadowDecision;
    existingReview?: DecisionReview;
  }>;
}

export interface PolicyComparisonItem {
  preset: PolicyPresetName;
  immediateDeliveries: number;
  delayedEvents: number;
  batchedEvents: number;
  averageDelayMinutes: number | null;
  maxDelayMinutes: number | null;
  longestSimulatedGapMinutes: number | null;
  reviewedHarmfulDelays: number;
  dataLimitations: string[];
}

export interface PolicyComparisonResult {
  userId: string;
  periodStart: string;
  periodEnd: string;
  totalUniqueInterruptions: number;
  eligibleWorkingMinutes: number;
  comparisons: PolicyComparisonItem[];
}

export interface EvaluationDimensionAggregationItem {
  [key: string]: any;
  totalReviews: number;
  agreeCount: number;
  unsureCount: number;
  disagreeCount: number;
  disagreementRate: number; // 0-1
}

export interface HarmCategoryAggregationItem {
  harmCategory: HarmCategory;
  count: number;
}

export interface EvaluationSummary {
  userId: string;
  policyVersion: PolicyVersion;
  periodStart: string; // ISO 8601
  periodEnd: string; // ISO 8601
  totalReviews: number;
  agreeCount: number;
  unsureCount: number;
  disagreeCount: number;
  disagreementRate: number; // 0-1
  disagreementByReasonCode: EvaluationDimensionAggregationItem[];
  disagreementByFocusState: EvaluationDimensionAggregationItem[];
  disagreementByOutcome: EvaluationDimensionAggregationItem[];
  disagreementByHarmCategory: HarmCategoryAggregationItem[];
  disagreementByChannelType: EvaluationDimensionAggregationItem[];
  disagreementByMentionType: EvaluationDimensionAggregationItem[];
  disagreementByUrgencySignal: EvaluationDimensionAggregationItem[];
}

export type SampleSufficiency = 'INSUFFICIENT_SAMPLE' | 'SUFFICIENT_SAMPLE';

export type CalibrationSignal =
  'INSUFFICIENT_SAMPLE' | 'LOW_DISAGREEMENT' | 'ELEVATED_DISAGREEMENT' | 'HIGH_DISAGREEMENT';

export interface CalibrationThresholds {
  minCalibrationSamples: number;
  lowDisagreementMax: number;
  elevatedDisagreementMax: number;
}

export interface CalibrationReasonCodeItem {
  reasonCode: ReasonCode;
  totalReviews: number;
  agreeCount: number;
  unsureCount: number;
  disagreeCount: number;
  disagreementRate: number;
  sampleSufficiency: SampleSufficiency;
  calibrationSignal: CalibrationSignal;
  harmCategories: HarmCategoryAggregationItem[];
}

export interface CalibrationFocusStateItem {
  focusState: FocusState;
  totalReviews: number;
  agreeCount: number;
  unsureCount: number;
  disagreeCount: number;
  disagreementRate: number;
  sampleSufficiency: SampleSufficiency;
  calibrationSignal: CalibrationSignal;
}

export interface CalibrationOutcomeItem {
  outcome: PolicyOutcome;
  totalReviews: number;
  agreeCount: number;
  unsureCount: number;
  disagreeCount: number;
  disagreementRate: number;
  sampleSufficiency: SampleSufficiency;
  calibrationSignal: CalibrationSignal;
}

export interface CalibrationObservation {
  dimension: 'reasonCode' | 'focusState' | 'outcome' | 'overall';
  key: string;
  message: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
}

export interface CalibrationAnalysis {
  userId: string;
  policyVersion: PolicyVersion;
  periodStart: string;
  periodEnd: string;
  totalReviews: number;
  thresholds: CalibrationThresholds;
  byReasonCode: CalibrationReasonCodeItem[];
  byFocusState: CalibrationFocusStateItem[];
  byOutcome: CalibrationOutcomeItem[];
  harmCategories: HarmCategoryAggregationItem[];
  observations: CalibrationObservation[];
}
