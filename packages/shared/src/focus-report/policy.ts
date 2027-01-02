import {
  FocusState,
  InterruptionRecord,
  PolicyConfig,
  PolicyPresetName,
  ShadowDecision,
  UserSettings,
} from './types';

export interface ContextBoundaryInfo {
  meetingEndAt?: string;
  nextFocusBoundaryAt?: string;
  nextBatchWindowAt?: string;
  stateReason?: string;
  developerContext?: {
    state: 'EDITING' | 'DEBUGGING' | 'TASK_RUNNING' | 'ACTIVE' | 'IDLE' | 'UNFOCUSED' | 'UNKNOWN';
    isFresh: boolean;
    sourceDeviceName?: string | null;
  } | null;
}

export const POLICY_PRESETS: Record<PolicyPresetName, PolicyConfig> = {
  BALANCED: {
    preset: 'BALANCED',
    batchWindowMinutes: 90,
    maximumDelayMinutes: 60,
    allowUrgentDirectBypass: true,
    protectQuietWindows: true,
  },
  DEEP_FOCUS: {
    preset: 'DEEP_FOCUS',
    batchWindowMinutes: 120,
    maximumDelayMinutes: 90,
    allowUrgentDirectBypass: true,
    protectQuietWindows: true,
  },
  RESPONSIVE: {
    preset: 'RESPONSIVE',
    batchWindowMinutes: 30,
    maximumDelayMinutes: 20,
    allowUrgentDirectBypass: true,
    protectQuietWindows: false,
  },
};

export function resolvePolicyConfig(
  config: UserSettings,
  override?: Partial<PolicyConfig>
): PolicyConfig {
  const presetName: PolicyPresetName = override?.preset || config.policyPreset || 'BALANCED';
  const base = POLICY_PRESETS[presetName] || POLICY_PRESETS.BALANCED;
  const maxDelay =
    override?.maximumDelayMinutes ?? config.maximumDelayMinutes ?? base.maximumDelayMinutes;

  return {
    ...base,
    ...override,
    preset: presetName,
    maximumDelayMinutes: Math.max(1, maxDelay),
  };
}

/**
 * Pure deterministic function evaluating the counterfactual Shadow Policy (v0.2).
 * Zero database, network, Redis, LLM, or global state side effects.
 * Enforces bounded maximum delay deadlines and conservative safety fallbacks.
 */
export function evaluateShadowPolicy(
  interruption: InterruptionRecord,
  focusState: FocusState,
  config: UserSettings,
  boundaryInfo: ContextBoundaryInfo = {},
  policyOverride?: Partial<PolicyConfig>
): ShadowDecision {
  const evaluatedAt = interruption.receivedAt;
  const arrivalMs = new Date(evaluatedAt).getTime();
  const policyVersion = 'shadow-v0.2';
  const policyCfg = resolvePolicyConfig(config, policyOverride);
  const maxDelayDeadline = addMinutesIso(evaluatedAt, policyCfg.maximumDelayMinutes);
  const stateReason = boundaryInfo.stateReason || `Inferred focus state: ${focusState}`;

  const prioritySignals: string[] = [];
  if (interruption.hasUrgencySignal) prioritySignals.push('urgency_keyword');
  if (interruption.mentionType === 'direct') prioritySignals.push('direct_mention');
  if (interruption.channelType === 'dm') prioritySignals.push('direct_message');
  if (interruption.githubMetadata) {
    prioritySignals.push(`github_reason:${interruption.githubMetadata.reason}`);
    prioritySignals.push(`github_repo:${interruption.githubMetadata.repositoryFullName}`);
  }
  if (interruption.derivedSignals?.urgency?.provenance === 'ml_model') {
    prioritySignals.push(`ai_urgency:${interruption.derivedSignals.urgency.value}`);
  }
  if (interruption.derivedSignals?.intent?.provenance === 'ml_model') {
    prioritySignals.push(`ai_intent:${interruption.derivedSignals.intent.value}`);
  }
  const devCtx = boundaryInfo.developerContext || interruption.developerContext;
  if (devCtx?.isFresh && devCtx.state !== 'UNKNOWN') {
    prioritySignals.push(`vscode_context:${devCtx.state}`);
  }

  const makeDecision = (
    outcome: ShadowDecision['outcome'],
    reasonCode: ShadowDecision['reasonCode'],
    rawWouldDeliverAt: string,
    explanation: string
  ): ShadowDecision => {
    const boundedDeliverAt = clampDeliveryIso(evaluatedAt, rawWouldDeliverAt, maxDelayDeadline);
    return {
      interruptionId: interruption.id,
      userId: interruption.userId,
      outcome,
      reasonCode,
      policyVersion,
      policyPreset: policyCfg.preset,
      evaluatedAt,
      originalArrivalAt: evaluatedAt,
      wouldDeliverAt: boundedDeliverAt,
      maxDelayDeadline,
      explanation,
      inferredContext: {
        focusState,
        stateReason,
      },
      prioritySignals,
    };
  };

  // Safety Rule 1: Never-suppress VIP / Priority Sender
  const isVip =
    interruption.senderTier === 'vip' ||
    config.vipUserIds.includes(interruption.senderId) ||
    config.vipSenders.includes(interruption.senderId);

  if (isVip) {
    prioritySignals.push('vip_sender');
    return makeDecision(
      'DELIVER',
      'NEVER_SUPPRESS_VIP',
      evaluatedAt,
      'Delivered immediately because sender is marked as a priority/VIP contact.'
    );
  }

  // Safety Rule 2a: Never-suppress GitHub Security Alert
  if (interruption.githubMetadata?.reason === 'security_alert') {
    prioritySignals.push('github_security_alert');
    return makeDecision(
      'DELIVER',
      'NEVER_SUPPRESS_SECURITY_ALERT',
      evaluatedAt,
      'Delivered immediately because GitHub reported a security_alert notification.'
    );
  }

  // Safety Rule 2b: Never-suppress Incident Channel
  if (interruption.isIncidentChannel) {
    prioritySignals.push('incident_channel');
    return makeDecision(
      'DELIVER',
      'NEVER_SUPPRESS_INCIDENT',
      evaluatedAt,
      'Delivered immediately because event originated in an incident/on-call channel.'
    );
  }

  // Safety Rule 3: Priority Channel or Priority Repository
  if (interruption.channelId && config.priorityChannels?.includes(interruption.channelId)) {
    prioritySignals.push('priority_channel');
    return makeDecision(
      'DELIVER',
      'NEVER_SUPPRESS_PRIORITY_CHANNEL',
      evaluatedAt,
      'Delivered immediately because channel is configured as a priority channel.'
    );
  }

  if (
    interruption.githubMetadata?.repositoryFullName &&
    config.priorityRepositories?.includes(interruption.githubMetadata.repositoryFullName)
  ) {
    prioritySignals.push('priority_repository');
    return makeDecision(
      'DELIVER',
      'NEVER_SUPPRESS_PRIORITY_REPO',
      evaluatedAt,
      `Delivered immediately because ${interruption.githubMetadata.repositoryFullName} is a priority repository.`
    );
  }

  // Rule 4: Unknown / Insufficient Context -> Conservative Immediate Delivery
  if (focusState === 'unknown') {
    return makeDecision(
      'DELIVER',
      'STATE_UNKNOWN_CONSERVATIVE_DELIVER',
      evaluatedAt,
      'Delivered immediately because context is unknown or unavailable.'
    );
  }

  // Rule 5: State is Available
  if (focusState === 'available') {
    return makeDecision(
      'DELIVER',
      'STATE_AVAILABLE',
      evaluatedAt,
      'Delivered immediately because user is available.'
    );
  }

  // Rule 6: Out of Office / Non-Working Hours
  if (focusState === 'ooo') {
    return makeDecision(
      'DELIVER',
      'STATE_OOO_BOUNDARY',
      evaluatedAt,
      'Delivered at arrival because user is Out of Office (shadow mode does not suppress).'
    );
  }
  if (focusState === 'non_working_hours') {
    return makeDecision(
      'DELIVER',
      'STATE_NON_WORKING_HOURS',
      evaluatedAt,
      'Delivered at arrival because event arrived outside configured working hours.'
    );
  }

  // Rule 6b: GitHub Developer Intelligence rules during focus_block / quiet_window
  if (
    interruption.githubMetadata &&
    (focusState === 'focus_block' || focusState === 'quiet_window')
  ) {
    const ghReason = interruption.githubMetadata.reason;
    const defaultDelay = policyCfg.preset === 'RESPONSIVE' ? 15 : 30;
    const focusBoundary =
      boundaryInfo.nextFocusBoundaryAt || addMinutesIso(evaluatedAt, defaultDelay);
    const batchWindow =
      boundaryInfo.nextBatchWindowAt || addMinutesIso(evaluatedAt, policyCfg.batchWindowMinutes);

    if (ghReason === 'review_requested' && config.prioritizeReviewRequests !== false) {
      if (policyCfg.allowUrgentDirectBypass) {
        return makeDecision(
          'DELIVER',
          'GITHUB_REVIEW_REQUEST_PRIORITY',
          evaluatedAt,
          'Delivered immediately because a direct PR review_requested notification is prioritized.'
        );
      }
      return makeDecision(
        'DELAY_TO_BOUNDARY',
        'GITHUB_REVIEW_REQUEST_PRIORITY',
        focusBoundary,
        `Deferred review request to next focus boundary (capped at ${policyCfg.maximumDelayMinutes} minutes).`
      );
    }

    if (ghReason === 'assign' && config.prioritizeAssignments !== false) {
      if (policyCfg.allowUrgentDirectBypass) {
        return makeDecision(
          'DELIVER',
          'GITHUB_ASSIGNMENT_PRIORITY',
          evaluatedAt,
          'Delivered immediately because an issue/PR assignment notification is prioritized.'
        );
      }
      return makeDecision(
        'DELAY_TO_BOUNDARY',
        'GITHUB_ASSIGNMENT_PRIORITY',
        focusBoundary,
        `Deferred assignment to next focus boundary (capped at ${policyCfg.maximumDelayMinutes} minutes).`
      );
    }

    if (
      ghReason === 'mention' &&
      config.prioritizeMentions !== false &&
      policyCfg.allowUrgentDirectBypass
    ) {
      return makeDecision(
        'DELIVER',
        'DIRECT_MENTION_URGENT',
        evaluatedAt,
        'Delivered immediately due to direct GitHub @mention.'
      );
    }

    if (ghReason === 'team_mention') {
      return makeDecision(
        'BATCH',
        'GITHUB_TEAM_MENTION',
        batchWindow,
        `Batched GitHub team_mention into next batch window (capped at ${policyCfg.maximumDelayMinutes} minutes).`
      );
    }

    if (ghReason === 'ci_activity') {
      return makeDecision(
        'BATCH',
        'GITHUB_CI_ACTIVITY_CONSERVATIVE',
        batchWindow,
        `Batched GitHub ci_activity conservatively during focus (status not assumed failed; capped at ${policyCfg.maximumDelayMinutes} minutes).`
      );
    }

    if (
      (ghReason === 'subscribed' || ghReason === 'state_change' || ghReason === 'UNKNOWN') &&
      config.batchGeneralGithubActivity !== false
    ) {
      return makeDecision(
        'BATCH',
        'GITHUB_SUBSCRIBED_BATCH',
        batchWindow,
        `Batched general GitHub ${ghReason} activity into next batch window (capped at ${policyCfg.maximumDelayMinutes} minutes).`
      );
    }
  }

  // Safety Rule 7: Direct mention or DM with urgency signal
  const isDirectTarget = interruption.channelType === 'dm' || interruption.mentionType === 'direct';

  if (policyCfg.allowUrgentDirectBypass && isDirectTarget && interruption.hasUrgencySignal) {
    return makeDecision(
      'DELIVER',
      'DIRECT_MENTION_URGENT',
      evaluatedAt,
      'Delivered immediately due to urgent direct message or direct mention.'
    );
  }

  // Rule 8: State is Meeting -> Delay to Meeting End (bounded by maximumDelayMinutes)
  if (focusState === 'meeting') {
    const meetingEnd = boundaryInfo.meetingEndAt || addMinutesIso(evaluatedAt, 30);
    return makeDecision(
      'DELAY_TO_MEETING_END',
      'MEETING_DELAY_TO_END',
      meetingEnd,
      `Deferred until meeting end (capped at ${policyCfg.maximumDelayMinutes} minutes).`
    );
  }

  // Rule 9: Quiet Window under RESPONSIVE preset -> Deliver immediately
  if (focusState === 'quiet_window' && !policyCfg.protectQuietWindows) {
    return makeDecision(
      'DELIVER',
      'STATE_AVAILABLE',
      evaluatedAt,
      'Delivered immediately under RESPONSIVE preset during quiet window.'
    );
  }

  // Rule 10: Focus Block / Quiet Window with @channel or @here -> Batch
  const isBroadcast = interruption.mentionType === 'channel' || interruption.mentionType === 'here';

  if ((focusState === 'focus_block' || focusState === 'quiet_window') && isBroadcast) {
    const batchWindow =
      boundaryInfo.nextBatchWindowAt || addMinutesIso(evaluatedAt, policyCfg.batchWindowMinutes);
    return makeDecision(
      'BATCH',
      'FOCUS_BLOCK_BATCH_CHANNEL',
      batchWindow,
      `Batched broadcast notification into next batch window (capped at ${policyCfg.maximumDelayMinutes} minutes).`
    );
  }

  // Rule 10b: Advisory ML urgency signal (never overrides hard safety/user rules above)
  if (
    (focusState === 'focus_block' || focusState === 'quiet_window') &&
    policyCfg.allowUrgentDirectBypass &&
    interruption.derivedSignals?.urgency?.provenance === 'ml_model' &&
    (interruption.derivedSignals.urgency.value === 'high' ||
      interruption.derivedSignals.urgency.value === 'critical')
  ) {
    return makeDecision(
      'DELIVER',
      'AI_URGENCY_ADVISORY_DELIVER',
      evaluatedAt,
      `Advisory ONNX model detected ${interruption.derivedSignals.urgency.value} urgency during ${focusState.replace('_', ' ')}.`
    );
  }

  // Rule 11: Focus Block or Quiet Window -> Delay to Next Focus Boundary (bounded)
  const defaultDelay = policyCfg.preset === 'RESPONSIVE' ? 15 : 30;
  const focusBoundary =
    boundaryInfo.nextFocusBoundaryAt || addMinutesIso(evaluatedAt, defaultDelay);
  const devContext = boundaryInfo.developerContext || interruption.developerContext;
  const hasFreshDevContext =
    focusState === 'quiet_window' &&
    Boolean(devContext?.isFresh) &&
    (devContext?.state === 'DEBUGGING' ||
      devContext?.state === 'EDITING' ||
      devContext?.state === 'TASK_RUNNING');
  const reasonCode =
    focusState === 'focus_block'
      ? 'FOCUS_BLOCK_DELAY_BOUNDARY'
      : hasFreshDevContext
        ? devContext?.state === 'DEBUGGING'
          ? 'VSCODE_DEBUGGING_PROTECTED'
          : 'VSCODE_EDITING_PROTECTED'
        : 'QUIET_WINDOW_DELAY_BOUNDARY';

  return makeDecision(
    'DELAY_TO_BOUNDARY',
    reasonCode,
    focusBoundary,
    hasFreshDevContext
      ? `Deferred during active VS Code ${devContext!.state} context (capped at ${policyCfg.maximumDelayMinutes} minutes).`
      : `Deferred during ${focusState.replace('_', ' ')} (capped at ${policyCfg.maximumDelayMinutes} minutes).`
  );

  void arrivalMs;
}

function addMinutesIso(isoString: string, minutes: number): string {
  const ms = new Date(isoString).getTime();
  if (!Number.isFinite(ms)) return new Date().toISOString();
  return new Date(ms + minutes * 60_000).toISOString();
}

function clampDeliveryIso(arrivalIso: string, targetIso: string, maxDeadlineIso: string): string {
  const arrivalMs = new Date(arrivalIso).getTime();
  const targetMs = new Date(targetIso).getTime();
  const maxMs = new Date(maxDeadlineIso).getTime();
  if (!Number.isFinite(arrivalMs)) return arrivalIso;
  if (!Number.isFinite(targetMs)) return maxDeadlineIso;
  const clamped = Math.min(Math.max(targetMs, arrivalMs), maxMs);
  return new Date(clamped).toISOString();
}
