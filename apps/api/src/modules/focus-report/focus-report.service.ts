import {
  CalibrationAnalysis,
  comparePolicies,
  DecisionReview,
  DerivedCalendarBlock,
  evaluateShadowPolicy,
  EvaluationDimensionAggregationItem,
  EvaluationSummary,
  FocusReport,
  FocusReportDataAvailability,
  HarmCategory,
  HarmCategoryAggregationItem,
  inferFocusState,
  InterruptionRecord,
  isAgreementVerdict,
  isHarmfulVerdict,
  isUncertainVerdict,
  isValidIanaTimeZone,
  parseHm,
  PolicyComparisonResult,
  PolicyPresetName,
  ReviewVerdict,
  runCalibrationAnalysis,
  runReplaySimulator,
  UserAttentionPreferences,
  UserSettings,
} from '@interrupt-iq/shared';
import { BadRequestError } from '../../errors/app-error';
import { FocusReportRepository } from './focus-report.repository';

export const DEFAULT_ATTENTION_PREFERENCES: UserAttentionPreferences = {
  timezone: 'UTC',
  workingDays: [1, 2, 3, 4, 5],
  workingHours: { start: '09:00', end: '18:00' },
  breakPeriods: [],
  preferredFocusMinutes: 90,
  maximumDelayMinutes: 60,
  prioritySenders: [],
  priorityChannels: [],
  incidentChannelKeywords: ['incident', 'oncall'],
  recoveryMinutesAssumption: 23,
  defaultPolicyPreset: 'BALANCED',
  priorityRepositories: [],
  includedRepositories: [],
  excludedRepositories: [],
  prioritizeReviewRequests: true,
  prioritizeMentions: true,
  prioritizeAssignments: true,
  batchGeneralGithubActivity: true,
};

export interface GenerateFocusReportOptions {
  startAt?: string;
  endAt?: string;
  preset?: PolicyPresetName;
  userSettings?: Partial<UserSettings>;
}

export interface EvaluationSummaryOptions {
  startAt?: string;
  endAt?: string;
}

export interface CalibrationAnalysisOptions {
  startAt?: string;
  endAt?: string;
  policyVersion?: string;
  minCalibrationSamples?: number;
}

export type AcceptedApiReviewVerdict =
  | 'AGREE'
  | 'UNSURE'
  | 'DISAGREE'
  | 'CORRECT'
  | 'INCORRECT_HARMLESS'
  | 'HARMFUL_DELAY'
  | 'SHOULD_HAVE_DELIVERED_IMMEDIATELY'
  | 'COULD_HAVE_DELAYED_LONGER';

export interface SubmitReviewDto {
  reportId: string;
  interruptionId: string;
  verdict: AcceptedApiReviewVerdict;
  comment?: string;
  harmCategory?: HarmCategory;
}

export function normalizeAttentionPreferences(raw: unknown): UserAttentionPreferences {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const wh = obj.workingHours && typeof obj.workingHours === 'object' ? obj.workingHours : {};

  return {
    timezone:
      typeof obj.timezone === 'string' && isValidIanaTimeZone(obj.timezone)
        ? obj.timezone
        : DEFAULT_ATTENTION_PREFERENCES.timezone,
    workingDays: Array.isArray(obj.workingDays)
      ? obj.workingDays
      : DEFAULT_ATTENTION_PREFERENCES.workingDays,
    workingHours: {
      start:
        typeof wh.start === 'string' ? wh.start : DEFAULT_ATTENTION_PREFERENCES.workingHours.start,
      end: typeof wh.end === 'string' ? wh.end : DEFAULT_ATTENTION_PREFERENCES.workingHours.end,
    },
    breakPeriods: Array.isArray(obj.breakPeriods)
      ? obj.breakPeriods
      : DEFAULT_ATTENTION_PREFERENCES.breakPeriods,
    preferredFocusMinutes:
      typeof obj.preferredFocusMinutes === 'number'
        ? obj.preferredFocusMinutes
        : DEFAULT_ATTENTION_PREFERENCES.preferredFocusMinutes,
    maximumDelayMinutes:
      typeof obj.maximumDelayMinutes === 'number'
        ? obj.maximumDelayMinutes
        : DEFAULT_ATTENTION_PREFERENCES.maximumDelayMinutes,
    prioritySenders: Array.isArray(obj.prioritySenders)
      ? obj.prioritySenders
      : DEFAULT_ATTENTION_PREFERENCES.prioritySenders,
    priorityChannels: Array.isArray(obj.priorityChannels)
      ? obj.priorityChannels
      : DEFAULT_ATTENTION_PREFERENCES.priorityChannels,
    incidentChannelKeywords: Array.isArray(obj.incidentChannelKeywords)
      ? obj.incidentChannelKeywords
      : DEFAULT_ATTENTION_PREFERENCES.incidentChannelKeywords,
    recoveryMinutesAssumption:
      typeof obj.recoveryMinutesAssumption === 'number'
        ? obj.recoveryMinutesAssumption
        : DEFAULT_ATTENTION_PREFERENCES.recoveryMinutesAssumption,
    defaultPolicyPreset: ['BALANCED', 'DEEP_FOCUS', 'RESPONSIVE'].includes(obj.defaultPolicyPreset)
      ? obj.defaultPolicyPreset
      : DEFAULT_ATTENTION_PREFERENCES.defaultPolicyPreset,
    priorityRepositories: Array.isArray(obj.priorityRepositories) ? obj.priorityRepositories : [],
    includedRepositories: Array.isArray(obj.includedRepositories) ? obj.includedRepositories : [],
    excludedRepositories: Array.isArray(obj.excludedRepositories) ? obj.excludedRepositories : [],
    prioritizeReviewRequests:
      typeof obj.prioritizeReviewRequests === 'boolean' ? obj.prioritizeReviewRequests : true,
    prioritizeMentions: typeof obj.prioritizeMentions === 'boolean' ? obj.prioritizeMentions : true,
    prioritizeAssignments:
      typeof obj.prioritizeAssignments === 'boolean' ? obj.prioritizeAssignments : true,
    batchGeneralGithubActivity:
      typeof obj.batchGeneralGithubActivity === 'boolean' ? obj.batchGeneralGithubActivity : true,
  };
}

function buildUserSettings(
  userId: string,
  prefs: UserAttentionPreferences,
  override?: Partial<UserSettings>
): UserSettings {
  return {
    userId,
    workingHours: {
      start: prefs.workingHours.start,
      end: prefs.workingHours.end,
      tz: prefs.timezone,
    },
    workingDays: prefs.workingDays,
    breakPeriods: prefs.breakPeriods,
    preferredFocusMinutes: prefs.preferredFocusMinutes,
    maximumDelayMinutes: prefs.maximumDelayMinutes,
    recoveryMinutesAssumption: prefs.recoveryMinutesAssumption,
    quietWindowThresholdMinutes: 45,
    urgencyKeywords: ['URGENT', 'ASAP', 'BLOCKER', 'CRITICAL'],
    vipUserIds: prefs.prioritySenders,
    vipSenders: prefs.prioritySenders,
    priorityChannels: prefs.priorityChannels,
    incidentChannelKeywords: prefs.incidentChannelKeywords,
    batchWindows: ['11:30', '16:30'],
    policyPreset: prefs.defaultPolicyPreset,
    priorityRepositories: prefs.priorityRepositories,
    includedRepositories: prefs.includedRepositories,
    excludedRepositories: prefs.excludedRepositories,
    prioritizeReviewRequests: prefs.prioritizeReviewRequests,
    prioritizeMentions: prefs.prioritizeMentions,
    prioritizeAssignments: prefs.prioritizeAssignments,
    batchGeneralGithubActivity: prefs.batchGeneralGithubActivity,
    ...override,
  };
}

const MAX_REPORT_WINDOW_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

function validateDateRange(
  startAt?: string,
  endAt?: string
): { startAtIso: string; endAtIso: string; startAtDate: Date; endAtDate: Date } {
  const endAtIso = endAt || new Date().toISOString();
  const startAtIso =
    startAt || new Date(new Date(endAtIso).getTime() - 14 * 24 * 60 * 60 * 1000).toISOString();

  const startAtDate = new Date(startAtIso);
  const endAtDate = new Date(endAtIso);

  if (isNaN(startAtDate.getTime()) || isNaN(endAtDate.getTime()) || startAtDate > endAtDate) {
    throw new BadRequestError('Invalid date range');
  }
  if (endAtDate.getTime() - startAtDate.getTime() > MAX_REPORT_WINDOW_MS) {
    throw new BadRequestError('Report date range cannot exceed 90 days');
  }
  return { startAtIso, endAtIso, startAtDate, endAtDate };
}

function mapDbReviewToDomain(r: any, fallbackUserId: string): DecisionReview {
  const verdictMap: Record<string, ReviewVerdict> = {
    DISAGREE: 'hurt',
    AGREE: 'fine',
    UNSURE: 'unsure',
  };
  const mappedVerdict: ReviewVerdict = verdictMap[r.verdict] || (r.verdict as ReviewVerdict);
  return {
    id: r.id || `rev-${r.interruptionId}`,
    interruptionId: r.interruptionId,
    userId: r.userId || fallbackUserId,
    policyVersion: (r.policyVersion || 'shadow-v0.1') as any,
    verdict: mappedVerdict,
    comment: r.comment || undefined,
    reasonCode: r.reasonCode || undefined,
    focusState: r.focusState || undefined,
    outcome: r.outcome || undefined,
    channelType: r.channelType || undefined,
    mentionType: r.mentionType || undefined,
    hasUrgencySignal: r.hasUrgencySignal ?? undefined,
    harmCategory: r.harmCategory || undefined,
    createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
  };
}

export class FocusReportService {
  private repository: FocusReportRepository;
  private dataAvailabilityProvider?: (
    userId: string,
    totalEvents: number
  ) => Promise<FocusReportDataAvailability>;

  constructor(
    repository: FocusReportRepository,
    dataAvailabilityProvider?: (
      userId: string,
      totalEvents: number
    ) => Promise<FocusReportDataAvailability>
  ) {
    this.repository = repository;
    this.dataAvailabilityProvider = dataAvailabilityProvider;
  }

  async getAttentionPreferences(userId: string): Promise<{
    preferences: UserAttentionPreferences;
    isCustomized: boolean;
  }> {
    const raw = await this.repository.getAttentionPreferences?.(userId);
    return {
      preferences: normalizeAttentionPreferences(raw),
      isCustomized: raw !== null && raw !== undefined,
    };
  }

  async updateAttentionPreferences(
    userId: string,
    patch: Partial<UserAttentionPreferences>
  ): Promise<UserAttentionPreferences> {
    if (patch.timezone !== undefined && !isValidIanaTimeZone(patch.timezone)) {
      throw new BadRequestError(`Invalid IANA timezone: ${patch.timezone}`);
    }
    if (patch.workingHours) {
      try {
        parseHm(patch.workingHours.start);
        parseHm(patch.workingHours.end);
      } catch (err: any) {
        throw new BadRequestError(err.message);
      }
    }
    if (patch.breakPeriods) {
      for (const b of patch.breakPeriods) {
        try {
          parseHm(b.start);
          parseHm(b.end);
        } catch (err: any) {
          throw new BadRequestError(err.message);
        }
      }
    }

    const { preferences: current } = await this.getAttentionPreferences(userId);
    const merged: UserAttentionPreferences = {
      ...current,
      ...patch,
      workingHours: patch.workingHours ? patch.workingHours : current.workingHours,
    };

    await this.repository.updateAttentionPreferences?.(userId, merged);
    return merged;
  }

  private async loadInputsForPeriod(
    userId: string,
    startAtDate: Date,
    endAtDate: Date,
    userSettingsOverride?: Partial<UserSettings>
  ) {
    const dbBlocks = await this.repository.getCalendarBlocks(userId, startAtDate, endAtDate);
    const dbFocusSessions =
      (await this.repository.getFocusSessions?.(userId, startAtDate, endAtDate)) || [];
    const calendarBlocks: DerivedCalendarBlock[] = [
      ...dbBlocks.map((b) => ({
        id: b.providerEventId || b.id,
        start: b.startAt.toISOString(),
        end: b.endAt.toISOString(),
        kind: (['ooo', 'meeting', 'focus_block', 'other'].includes(b.kind) ? b.kind : 'other') as
          'ooo' | 'meeting' | 'focus_block' | 'other',
        isBusy: b.isBusy,
        attendeeCount: b.attendeeCount,
      })),
      ...dbFocusSessions.map((fs: any) => ({
        id: `focus-session:${fs.id}`,
        start: fs.startedAt.toISOString(),
        end: (fs.endedAt || fs.plannedEndAt).toISOString(),
        kind: 'focus_block' as const,
        isBusy: true,
        attendeeCount: 1,
      })),
    ];

    const dbEvents = await this.repository.getEvents(userId, startAtDate, endAtDate);
    const interruptions: InterruptionRecord[] = dbEvents.map((e) => {
      const metadata = (e.metadata as any) || {};
      const channelType = metadata.channelType || 'public';
      const mentionType = metadata.mentionType || 'none';
      const slackPermalink =
        metadata.slackPermalink || `https://slack.com/archives/C00000000/p${e.timestamp.getTime()}`;
      const hasUrgencySignal =
        metadata.hasUrgencySignal ??
        (e.category === 'urgent' || e.priority === 'urgent' || e.priority === 'high');

      return {
        id: metadata.providerEventId || e.id,
        userId: e.userId,
        receivedAt: e.timestamp.toISOString(),
        source: (e.source || 'slack').toLowerCase(),
        channelId: metadata.github?.repositoryFullName || metadata.channelId,
        channelType: ['dm', 'group_dm', 'private', 'public'].includes(channelType)
          ? channelType
          : 'public',
        mentionType: ['direct', 'channel', 'here', 'thread_reply', 'none'].includes(mentionType)
          ? mentionType
          : 'none',
        senderId: e.sender || 'unknown_sender',
        senderTier: metadata.senderTier || 'other',
        hasUrgencySignal,
        slackPermalink,
        isIncidentChannel: metadata.isIncidentChannel ?? false,
        ...(metadata.github ? { githubMetadata: metadata.github } : {}),
      };
    });

    const dbReviews = (await this.repository.findUserReviews?.(userId, 'shadow-v0.1')) || [];
    const reviews = dbReviews.map((r: any) => mapDbReviewToDomain(r, userId));

    const { preferences } = await this.getAttentionPreferences(userId);
    const config = buildUserSettings(userId, preferences, userSettingsOverride);

    return { calendarBlocks, interruptions, reviews, config };
  }

  async generateFocusReport(
    userId: string,
    options?: GenerateFocusReportOptions
  ): Promise<FocusReport> {
    const { startAtIso, endAtIso, startAtDate, endAtDate } = validateDateRange(
      options?.startAt,
      options?.endAt
    );

    const { calendarBlocks, interruptions, reviews, config } = await this.loadInputsForPeriod(
      userId,
      startAtDate,
      endAtDate,
      options?.userSettings
    );

    const report = runReplaySimulator(calendarBlocks, interruptions, reviews, config, {
      periodStart: startAtIso,
      periodEnd: endAtIso,
      policyConfig: options?.preset ? { preset: options.preset } : undefined,
    });

    if (this.dataAvailabilityProvider) {
      report.dataAvailability = await this.dataAvailabilityProvider(
        userId,
        report.metrics.totalInterruptions.value ?? 0
      );
    }

    return report;
  }

  async comparePoliciesForUser(
    userId: string,
    options?: { startAt?: string; endAt?: string }
  ): Promise<PolicyComparisonResult> {
    const { startAtIso, endAtIso, startAtDate, endAtDate } = validateDateRange(
      options?.startAt,
      options?.endAt
    );

    const { calendarBlocks, interruptions, reviews, config } = await this.loadInputsForPeriod(
      userId,
      startAtDate,
      endAtDate
    );

    return comparePolicies(calendarBlocks, interruptions, reviews, config, {
      periodStart: startAtIso,
      periodEnd: endAtIso,
    });
  }

  async submitReview(
    userId: string,
    reportIdOrDto: string | SubmitReviewDto,
    eventId?: string,
    verdict?: AcceptedApiReviewVerdict,
    comment?: string
  ) {
    let reportId: string;
    let interruptionId: string;
    let reviewVerdict: AcceptedApiReviewVerdict;
    let reviewComment: string | undefined;
    let harmCategory: HarmCategory | undefined;

    if (typeof reportIdOrDto === 'object') {
      reportId = reportIdOrDto.reportId;
      interruptionId = reportIdOrDto.interruptionId;
      reviewVerdict = reportIdOrDto.verdict;
      reviewComment = reportIdOrDto.comment;
      harmCategory = reportIdOrDto.harmCategory;
    } else {
      reportId = reportIdOrDto;
      interruptionId = eventId!;
      reviewVerdict = verdict!;
      reviewComment = comment;
    }

    const validVerdicts: AcceptedApiReviewVerdict[] = [
      'AGREE',
      'UNSURE',
      'DISAGREE',
      'CORRECT',
      'INCORRECT_HARMLESS',
      'HARMFUL_DELAY',
      'SHOULD_HAVE_DELIVERED_IMMEDIATELY',
      'COULD_HAVE_DELAYED_LONGER',
    ];

    if (!validVerdicts.includes(reviewVerdict)) {
      throw new BadRequestError('Invalid review label');
    }

    const validHarmCategories: HarmCategory[] = [
      'FALSE_POSITIVE_URGENCY',
      'VIP_SENDER_MISSED',
      'NEEDED_IMMEDIATE_REPLY',
      'OTHER',
    ];

    const isHarmful = isHarmfulVerdict(reviewVerdict);
    if (harmCategory) {
      if (!validHarmCategories.includes(harmCategory)) {
        throw new BadRequestError('Invalid harmCategory value');
      }
      if (!isHarmful) {
        throw new BadRequestError(
          'harmCategory is only allowed when verdict is DISAGREE or a harmful delay'
        );
      }
    }

    const event = await this.repository.findEventById(interruptionId);
    if (!event || event.userId !== userId) {
      throw new BadRequestError('Event not found or unauthorized');
    }

    const metadata = (event.metadata as any) || {};
    const channelType = ['dm', 'group_dm', 'private', 'public'].includes(metadata.channelType)
      ? metadata.channelType
      : 'public';
    const mentionType = ['direct', 'channel', 'here', 'thread_reply', 'none'].includes(
      metadata.mentionType
    )
      ? metadata.mentionType
      : 'none';
    const hasUrgencySignal =
      metadata.hasUrgencySignal ??
      (event.category === 'urgent' || event.priority === 'urgent' || event.priority === 'high');

    const timestampDate = event.timestamp ? new Date(event.timestamp) : new Date();
    const timestampIso = timestampDate.toISOString();

    const interruption: InterruptionRecord = {
      id: metadata.providerEventId || event.id,
      userId: event.userId,
      receivedAt: timestampIso,
      source: 'slack',
      channelId: metadata.channelId,
      channelType,
      mentionType,
      senderId: event.sender || 'unknown_sender',
      senderTier: metadata.senderTier || 'other',
      hasUrgencySignal,
      slackPermalink:
        metadata.slackPermalink ||
        `https://slack.com/archives/C00000000/p${timestampDate.getTime()}`,
      isIncidentChannel: metadata.isIncidentChannel ?? false,
    };

    const startAtDate = new Date(timestampDate.getTime() - 24 * 60 * 60 * 1000);
    const endAtDate = new Date(timestampDate.getTime() + 24 * 60 * 60 * 1000);
    const dbBlocks = await this.repository.getCalendarBlocks(userId, startAtDate, endAtDate);
    const calendarBlocks: DerivedCalendarBlock[] = dbBlocks.map((b) => ({
      id: b.providerEventId || b.id,
      start: b.startAt.toISOString(),
      end: b.endAt.toISOString(),
      kind: (['ooo', 'meeting', 'focus_block', 'other'].includes(b.kind) ? b.kind : 'other') as any,
      isBusy: b.isBusy,
      attendeeCount: b.attendeeCount,
    }));

    const { preferences } = await this.getAttentionPreferences(userId);
    const config = buildUserSettings(userId, preferences);

    const focusState = inferFocusState(calendarBlocks, null, timestampIso, config);
    const shadowDecision = evaluateShadowPolicy(interruption, focusState, config);

    return this.repository.upsertReview({
      userId,
      reportId,
      interruptionId,
      policyVersion: 'shadow-v0.1',
      verdict: reviewVerdict,
      comment: reviewComment,
      reasonCode: shadowDecision.reasonCode,
      focusState,
      outcome: shadowDecision.outcome,
      channelType,
      mentionType,
      hasUrgencySignal,
      harmCategory,
    });
  }

  async getEvaluationSummary(
    userId: string,
    options?: EvaluationSummaryOptions
  ): Promise<EvaluationSummary> {
    const { startAtIso, endAtIso, startAtDate, endAtDate } = validateDateRange(
      options?.startAt,
      options?.endAt
    );

    const dbReviews =
      (await this.repository.findReviewsForPeriod?.(
        userId,
        startAtDate,
        endAtDate,
        'shadow-v0.1'
      )) ||
      (await this.repository.findUserReviews?.(userId, 'shadow-v0.1')) ||
      [];

    const reviews = dbReviews.filter((r: any) => {
      if (!r.createdAt) return true;
      const created = new Date(r.createdAt).getTime();
      return created >= startAtDate.getTime() && created <= endAtDate.getTime();
    });

    let agreeCount = 0;
    let unsureCount = 0;
    let disagreeCount = 0;

    const reasonCodeMap = new Map<
      string,
      { total: number; agree: number; unsure: number; disagree: number }
    >();
    const focusStateMap = new Map<
      string,
      { total: number; agree: number; unsure: number; disagree: number }
    >();
    const outcomeMap = new Map<
      string,
      { total: number; agree: number; unsure: number; disagree: number }
    >();
    const harmCategoryMap = new Map<string, number>();
    const channelTypeMap = new Map<
      string,
      { total: number; agree: number; unsure: number; disagree: number }
    >();
    const mentionTypeMap = new Map<
      string,
      { total: number; agree: number; unsure: number; disagree: number }
    >();
    const urgencySignalMap = new Map<
      boolean,
      { total: number; agree: number; unsure: number; disagree: number }
    >();

    for (const r of reviews) {
      const isAgree =
        isAgreementVerdict(r.verdict) ||
        r.verdict === 'INCORRECT_HARMLESS' ||
        r.verdict === 'COULD_HAVE_DELAYED_LONGER';
      const isUnsure = isUncertainVerdict(r.verdict);
      const isDisagree = isHarmfulVerdict(r.verdict);

      if (isAgree) agreeCount++;
      else if (isUnsure) unsureCount++;
      else if (isDisagree) disagreeCount++;

      const addDimension = (
        map: Map<string, { total: number; agree: number; unsure: number; disagree: number }>,
        key: string | null | undefined
      ) => {
        if (!key) return;
        if (!map.has(key)) {
          map.set(key, { total: 0, agree: 0, unsure: 0, disagree: 0 });
        }
        const entry = map.get(key)!;
        entry.total++;
        if (isAgree) entry.agree++;
        else if (isUnsure) entry.unsure++;
        else if (isDisagree) entry.disagree++;
      };

      addDimension(reasonCodeMap, r.reasonCode);
      addDimension(focusStateMap, r.focusState);
      addDimension(outcomeMap, r.outcome);
      addDimension(channelTypeMap, r.channelType);
      addDimension(mentionTypeMap, r.mentionType);

      if (r.hasUrgencySignal !== null && r.hasUrgencySignal !== undefined) {
        const key = Boolean(r.hasUrgencySignal);
        if (!urgencySignalMap.has(key)) {
          urgencySignalMap.set(key, { total: 0, agree: 0, unsure: 0, disagree: 0 });
        }
        const entry = urgencySignalMap.get(key)!;
        entry.total++;
        if (isAgree) entry.agree++;
        else if (isUnsure) entry.unsure++;
        else if (isDisagree) entry.disagree++;
      }

      if (r.harmCategory) {
        harmCategoryMap.set(r.harmCategory, (harmCategoryMap.get(r.harmCategory) || 0) + 1);
      }
    }

    const totalReviews = reviews.length;
    const disagreementRate =
      totalReviews > 0 ? Number((disagreeCount / totalReviews).toFixed(3)) : 0;

    const formatDimensionList = (
      map: Map<string, { total: number; agree: number; unsure: number; disagree: number }>,
      keyName: string
    ): EvaluationDimensionAggregationItem[] => {
      const list: EvaluationDimensionAggregationItem[] = [];
      for (const [key, counts] of map.entries()) {
        const rate = counts.total > 0 ? Number((counts.disagree / counts.total).toFixed(3)) : 0;
        list.push({
          [keyName]: key,
          totalReviews: counts.total,
          agreeCount: counts.agree,
          unsureCount: counts.unsure,
          disagreeCount: counts.disagree,
          disagreementRate: rate,
        });
      }
      list.sort((a, b) =>
        b.totalReviews !== a.totalReviews
          ? b.totalReviews - a.totalReviews
          : String(a[keyName]).localeCompare(String(b[keyName]))
      );
      return list;
    };

    const formatUrgencyList = (): EvaluationDimensionAggregationItem[] => {
      const list: EvaluationDimensionAggregationItem[] = [];
      for (const [key, counts] of urgencySignalMap.entries()) {
        const rate = counts.total > 0 ? Number((counts.disagree / counts.total).toFixed(3)) : 0;
        list.push({
          hasUrgencySignal: key,
          totalReviews: counts.total,
          agreeCount: counts.agree,
          unsureCount: counts.unsure,
          disagreeCount: counts.disagree,
          disagreementRate: rate,
        });
      }
      list.sort((a, b) =>
        b.totalReviews !== a.totalReviews
          ? b.totalReviews - a.totalReviews
          : String(a.hasUrgencySignal).localeCompare(String(b.hasUrgencySignal))
      );
      return list;
    };

    const harmCategoryList: HarmCategoryAggregationItem[] = Array.from(harmCategoryMap.entries())
      .map(([harmCategory, count]) => ({ harmCategory: harmCategory as HarmCategory, count }))
      .sort((a, b) =>
        b.count !== a.count
          ? b.count - a.count
          : String(a.harmCategory).localeCompare(String(b.harmCategory))
      );

    return {
      userId,
      policyVersion: 'shadow-v0.1',
      periodStart: startAtIso,
      periodEnd: endAtIso,
      totalReviews,
      agreeCount,
      unsureCount,
      disagreeCount,
      disagreementRate,
      disagreementByReasonCode: formatDimensionList(reasonCodeMap, 'reasonCode'),
      disagreementByFocusState: formatDimensionList(focusStateMap, 'focusState'),
      disagreementByOutcome: formatDimensionList(outcomeMap, 'outcome'),
      disagreementByHarmCategory: harmCategoryList,
      disagreementByChannelType: formatDimensionList(channelTypeMap, 'channelType'),
      disagreementByMentionType: formatDimensionList(mentionTypeMap, 'mentionType'),
      disagreementByUrgencySignal: formatUrgencyList(),
    };
  }

  async getCalibrationAnalysis(
    userId: string,
    options?: CalibrationAnalysisOptions
  ): Promise<CalibrationAnalysis> {
    const { startAtIso, endAtIso, startAtDate, endAtDate } = validateDateRange(
      options?.startAt,
      options?.endAt
    );

    const policyVersion = (options?.policyVersion || 'shadow-v0.1') as any;

    const dbReviews =
      (await this.repository.findReviewsForPeriod?.(
        userId,
        startAtDate,
        endAtDate,
        policyVersion
      )) ||
      (await this.repository.findUserReviews?.(userId, policyVersion)) ||
      [];

    const reviews: DecisionReview[] = dbReviews
      .filter((r: any) => {
        if (!r.createdAt) return true;
        const created = new Date(r.createdAt).getTime();
        return created >= startAtDate.getTime() && created <= endAtDate.getTime();
      })
      .map((r: any) => mapDbReviewToDomain(r, userId));

    return runCalibrationAnalysis(reviews, userId, {
      policyVersion,
      periodStart: startAtIso,
      periodEnd: endAtIso,
      thresholds: options?.minCalibrationSamples
        ? { minCalibrationSamples: options.minCalibrationSamples }
        : undefined,
    });
  }
}
