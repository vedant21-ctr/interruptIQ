import { PolicyPresetName, UserAttentionPreferences } from './types';
import { isValidIanaTimeZone, parseHm } from './time-model';

export type NaturalLanguagePolicyStatus =
  'ready' | 'needs_clarification' | 'conflict' | 'invalid' | 'unsupported';

export interface PolicyFieldChange {
  field: keyof UserAttentionPreferences;
  label: string;
  previousValue: unknown;
  proposedValue: unknown;
}

export interface NaturalLanguagePolicyCompileResult {
  status: NaturalLanguagePolicyStatus;
  normalizedInstruction: string;
  proposedPatch: Partial<UserAttentionPreferences>;
  changes: PolicyFieldChange[];
  matchedRules: string[];
  warnings: string[];
  errors: string[];
  clarificationPrompt?: string;
  supportedExamples: string[];
}

export const SUPPORTED_NL_POLICY_EXAMPLES: string[] = [
  'Prioritize GitHub review requests',
  'Batch general GitHub notifications',
  'Never delay security alerts',
  'Limit notification delays to 30 minutes',
  'Set my working hours from 9 AM to 6 PM',
  'Prioritize notifications from acme/core-api',
  'Use Deep Focus mode during working hours',
];

const REPO_PATTERN = /\b([a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+)\b/g;

const UNSAFE_OR_UNSUPPORTED_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /\b(?:drop\s+table|select\s+\*\s+from|delete\s+from|rm\s+-rf|<script|eval\(|exec\()\b/i,
    reason: 'Input contains disallowed code or query syntax.',
  },
  {
    pattern:
      /(?<!\bnever\s)(?<!\bdo\snot\s)(?<!\bdon't\s)\b(?:delay|suppress|mute|ignore|batch)\s+(?:all\s+)?security\s+alerts?\b/i,
    reason:
      'Security alerts cannot be delayed or suppressed because deterministic safety rules always deliver them immediately.',
  },
  {
    pattern: /\b(?:suppress|ignore|block)\s+(?:all\s+)?(?:vip|priority\s+senders?)\b/i,
    reason: 'Configured VIP/priority sender protections cannot be suppressed.',
  },
  {
    pattern:
      /\b(?:mute\s+slack|auto[-\s]?merge|approve\s+pr|delete\s+my\s+account|send\s+email)\b/i,
    reason:
      'InterruptIQ operates in read-only shadow mode and does not perform native provider write actions or account mutations via policy instructions.',
  },
];

function to24Hour(
  hourStr: string,
  minStr: string | undefined,
  amPm: string | undefined
): string | null {
  let hour = Number(hourStr);
  const minute = minStr ? Number(minStr) : 0;
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return null;
  }
  if (amPm) {
    const marker = amPm.toLowerCase();
    if (hour < 1 || hour > 12) return null;
    if (marker === 'pm' && hour < 12) hour += 12;
    if (marker === 'am' && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return null;
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function sanitizeInstruction(raw: string): string {
  return Array.from(raw.normalize('NFC'))
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 32 || code === 127 ? ' ' : ch;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

/**
 * Constrained, deterministic natural-language policy compiler.
 * Never executes arbitrary code/SQL/commands and never invents unrequested preferences.
 */
export function compileNaturalLanguagePolicy(
  rawInstruction: string,
  current: UserAttentionPreferences
): NaturalLanguagePolicyCompileResult {
  const normalized = sanitizeInstruction(rawInstruction);
  if (!normalized || normalized.length < 4) {
    return {
      status: 'needs_clarification',
      normalizedInstruction: normalized,
      proposedPatch: {},
      changes: [],
      matchedRules: [],
      warnings: [],
      errors: [],
      clarificationPrompt:
        'Please enter a specific attention policy instruction (for example, working hours, max delay, repository priority, or policy mode).',
      supportedExamples: SUPPORTED_NL_POLICY_EXAMPLES,
    };
  }

  for (const rule of UNSAFE_OR_UNSUPPORTED_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      return {
        status: 'unsupported',
        normalizedInstruction: normalized,
        proposedPatch: {},
        changes: [],
        matchedRules: [],
        warnings: [],
        errors: [rule.reason],
        supportedExamples: SUPPORTED_NL_POLICY_EXAMPLES,
      };
    }
  }

  const proposedPatch: Partial<UserAttentionPreferences> = {};
  const matchedRules: string[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  // 1. Policy preset detection
  const wantsDeep = /\bdeep\s*focus\b/i.test(normalized);
  const wantsBalanced = /\bbalanced\s*(?:mode|preset|policy)?\b/i.test(normalized);
  const wantsResponsive = /\bresponsive\s*(?:mode|preset|policy)?\b/i.test(normalized);
  const presetMatches: PolicyPresetName[] = [];
  if (wantsDeep) presetMatches.push('DEEP_FOCUS');
  if (wantsBalanced) presetMatches.push('BALANCED');
  if (wantsResponsive) presetMatches.push('RESPONSIVE');

  if (presetMatches.length > 1) {
    errors.push(
      `Conflicting policy presets detected (${presetMatches.join(', ')}). Specify only one preset.`
    );
  } else if (presetMatches.length === 1) {
    proposedPatch.defaultPolicyPreset = presetMatches[0];
    matchedRules.push(`Set defaultPolicyPreset = ${presetMatches[0]}`);
  }

  // 2. Maximum delay minutes
  const delayMatch = normalized.match(
    /(?:limit|cap|set|max(?:imum)?)\s+(?:notification\s+)?delays?\s+(?:to|at|=)?\s*(-?\d+)\s*(?:min(?:ute)?s?|m)?/i
  );
  if (delayMatch) {
    const mins = Number(delayMatch[1]);
    if (!Number.isInteger(mins) || mins < 5 || mins > 240) {
      errors.push('Maximum delay must be an integer between 5 and 240 minutes.');
    } else {
      proposedPatch.maximumDelayMinutes = mins;
      matchedRules.push(`Set maximumDelayMinutes = ${mins}`);
    }
  }

  // 3. Working hours ("from 9 AM to 6 PM" or "09:00 to 18:00")
  const whMatch = normalized.match(
    /(?:working\s+hours?|work\s+hours?)\s+(?:from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:to|-|–)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i
  );
  if (whMatch) {
    const start = to24Hour(whMatch[1], whMatch[2], whMatch[3]);
    const end = to24Hour(whMatch[4], whMatch[5], whMatch[6]);
    if (!start || !end) {
      errors.push(
        'Invalid working hours time format. Use e.g. "9 AM to 6 PM" or "09:00 to 18:00".'
      );
    } else if (start === end) {
      errors.push('Working hours start and end times cannot be identical.');
    } else {
      try {
        parseHm(start);
        parseHm(end);
        proposedPatch.workingHours = { start, end };
        matchedRules.push(`Set workingHours = ${start}–${end}`);
      } catch (err: any) {
        errors.push(err?.message || 'Invalid working hours.');
      }
    }
  }

  // 4. Timezone ("timezone to Asia/Kolkata")
  const tzMatch = normalized.match(
    /(?:timezone|time\s+zone)\s+(?:to|is|=)?\s*([A-Za-z_]+\/[A-Za-z0-9_+-]+)/i
  );
  if (tzMatch) {
    const tz = tzMatch[1];
    if (!isValidIanaTimeZone(tz)) {
      errors.push(`Invalid IANA timezone "${tz}". Example: Asia/Kolkata or America/New_York.`);
    } else {
      proposedPatch.timezone = tz;
      matchedRules.push(`Set timezone = ${tz}`);
    }
  }

  // 5. GitHub review requests / mentions / assignments / batching
  const wantsPrioritizeReviews =
    /(?<!\bdo\snot\s)(?<!\bdon't\s)(?<!\bstop\s)\bprioritize\b[^.;]*\breview\s*requests?\b/i.test(
      normalized
    );
  const wantsDeprioritizeReviews =
    /\b(?:do\s+not|don't|stop)\s+prioritize\b[^.;]*\breview\s*requests?\b/i.test(normalized);
  if (wantsPrioritizeReviews && wantsDeprioritizeReviews) {
    errors.push('Conflicting instructions for GitHub review request prioritization.');
  } else if (wantsDeprioritizeReviews) {
    proposedPatch.prioritizeReviewRequests = false;
    matchedRules.push('Set prioritizeReviewRequests = false');
  } else if (wantsPrioritizeReviews) {
    proposedPatch.prioritizeReviewRequests = true;
    matchedRules.push('Set prioritizeReviewRequests = true');
  }

  const wantsBatchGithub =
    /(?<!\bdo\snot\s)(?<!\bdon't\s)(?<!\bstop\s)\bbatch\b[^.;]*\b(?:general\s+)?github\b/i.test(
      normalized
    );
  const wantsNoBatchGithub = /\b(?:do\s+not|don't|stop)\s+batch\b[^.;]*\bgithub\b/i.test(
    normalized
  );
  if (wantsBatchGithub && wantsNoBatchGithub) {
    errors.push('Conflicting instructions for GitHub batching.');
  } else if (wantsNoBatchGithub) {
    proposedPatch.batchGeneralGithubActivity = false;
    matchedRules.push('Set batchGeneralGithubActivity = false');
  } else if (wantsBatchGithub) {
    proposedPatch.batchGeneralGithubActivity = true;
    matchedRules.push('Set batchGeneralGithubActivity = true');
  }

  const wantsPrioritizeMentions =
    /(?<!\bdo\snot\s)(?<!\bdon't\s)(?<!\bstop\s)\bprioritize\b[^.;]*\bmentions?\b/i.test(
      normalized
    );
  const wantsDeprioritizeMentions =
    /\b(?:do\s+not|don't|stop)\s+prioritize\b[^.;]*\bmentions?\b/i.test(normalized);
  if (wantsPrioritizeMentions && wantsDeprioritizeMentions) {
    errors.push('Conflicting instructions for mention prioritization.');
  } else if (wantsDeprioritizeMentions) {
    proposedPatch.prioritizeMentions = false;
    matchedRules.push('Set prioritizeMentions = false');
  } else if (wantsPrioritizeMentions) {
    proposedPatch.prioritizeMentions = true;
    matchedRules.push('Set prioritizeMentions = true');
  }

  const wantsPrioritizeAssignments =
    /(?<!\bdo\snot\s)(?<!\bdon't\s)(?<!\bstop\s)\bprioritize\b[^.;]*\bassignments?\b/i.test(
      normalized
    );
  const wantsDeprioritizeAssignments =
    /\b(?:do\s+not|don't|stop)\s+prioritize\b[^.;]*\bassignments?\b/i.test(normalized);
  if (wantsPrioritizeAssignments && wantsDeprioritizeAssignments) {
    errors.push('Conflicting instructions for assignment prioritization.');
  } else if (wantsDeprioritizeAssignments) {
    proposedPatch.prioritizeAssignments = false;
    matchedRules.push('Set prioritizeAssignments = false');
  } else if (wantsPrioritizeAssignments) {
    proposedPatch.prioritizeAssignments = true;
    matchedRules.push('Set prioritizeAssignments = true');
  }

  // 6. Priority or excluded repositories
  const mentionedRepos = Array.from(normalized.matchAll(REPO_PATTERN)).map((m) => m[1]);
  const validRepos = mentionedRepos.filter((r) => !r.includes('/') || !isValidIanaTimeZone(r));
  if (validRepos.length > 0) {
    const isExclude = /\b(?:exclude|ignore)\b/i.test(normalized);
    const isPrioritize = /\b(?:prioritize|priority|important)\b/i.test(normalized);

    if (isExclude && isPrioritize) {
      errors.push(
        `Conflicting repository actions for ${validRepos.join(', ')}: cannot both prioritize and exclude in the same instruction.`
      );
    } else if (isExclude) {
      const nextExcluded = Array.from(
        new Set([...(current.excludedRepositories || []), ...validRepos])
      );
      const priorityConflicts = validRepos.filter((r) =>
        (current.priorityRepositories || []).includes(r)
      );
      if (priorityConflicts.length > 0) {
        warnings.push(
          `${priorityConflicts.join(', ')} was previously in priorityRepositories; excluding it prevents ingestion during sync.`
        );
      }
      proposedPatch.excludedRepositories = nextExcluded;
      matchedRules.push(`Exclude repositories: ${validRepos.join(', ')}`);
    } else if (isPrioritize) {
      const nextPriority = Array.from(
        new Set([...(current.priorityRepositories || []), ...validRepos])
      );
      const excludedConflicts = validRepos.filter((r) =>
        (current.excludedRepositories || []).includes(r)
      );
      if (excludedConflicts.length > 0) {
        errors.push(
          `${excludedConflicts.join(', ')} is currently in excludedRepositories. Remove it from excludedRepositories before prioritizing.`
        );
      } else {
        proposedPatch.priorityRepositories = nextPriority;
        matchedRules.push(`Prioritize repositories: ${validRepos.join(', ')}`);
      }
    }
  }

  // 7. Explicit security alert confirmation (always enforced by safety rules)
  if (/\b(?:never\s+delay|always\s+deliver)\s+security\s+alerts?\b/i.test(normalized)) {
    matchedRules.push('Confirmed safety invariant: NEVER_SUPPRESS_SECURITY_ALERT');
    warnings.push(
      'Security alerts are already protected by a non-overridable deterministic safety rule (NEVER_SUPPRESS_SECURITY_ALERT).'
    );
  }

  if (errors.length > 0) {
    return {
      status: errors.some((e) => /Conflicting|currently in excludedRepositories/i.test(e))
        ? 'conflict'
        : 'invalid',
      normalizedInstruction: normalized,
      proposedPatch: {},
      changes: [],
      matchedRules,
      warnings,
      errors,
      supportedExamples: SUPPORTED_NL_POLICY_EXAMPLES,
    };
  }

  if (matchedRules.length === 0) {
    return {
      status: 'needs_clarification',
      normalizedInstruction: normalized,
      proposedPatch: {},
      changes: [],
      matchedRules: [],
      warnings: [],
      errors: [],
      clarificationPrompt:
        'I could not map that instruction unambiguously to a supported InterruptIQ policy field. Try one of the supported examples below.',
      supportedExamples: SUPPORTED_NL_POLICY_EXAMPLES,
    };
  }

  // Reject partial parsing when a multi-clause instruction contains an unrecognized standalone clause
  const clauses = normalized
    .split(/\s*(?:;|\band\b)\s*/i)
    .map((c) => c.trim())
    .filter(
      (c) => c.length > 0 && !/^(?:during\s+working\s+hours?|in\s+working\s+hours?)$/i.test(c)
    );
  if (clauses.length > 1) {
    const clausePattern =
      /(?:\b(?:deep\s*focus|balanced|responsive)\b|\bdelays?\b|\bworking\s+hours?\b|\btimezone\b|\breview\s*requests?\b|\bbatch\b|\bmentions?\b|\bassignments?\b|\bsecurity\s+alerts?\b|[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+)/i;
    const unrecognized = clauses.filter((c) => !clausePattern.test(c));
    if (unrecognized.length > 0) {
      return {
        status: 'needs_clarification',
        normalizedInstruction: normalized,
        proposedPatch: {},
        changes: [],
        matchedRules: [],
        warnings: [],
        errors: [],
        clarificationPrompt: `Unsupported or ambiguous clause detected ("${unrecognized[0]}"). Please revise your instruction so every clause maps to a supported policy.`,
        supportedExamples: SUPPORTED_NL_POLICY_EXAMPLES,
      };
    }
  }

  const FIELD_LABELS: Partial<Record<keyof UserAttentionPreferences, string>> = {
    timezone: 'Timezone',
    workingHours: 'Working Hours',
    maximumDelayMinutes: 'Maximum Delay (minutes)',
    defaultPolicyPreset: 'Policy Preset',
    priorityRepositories: 'Priority Repositories',
    excludedRepositories: 'Excluded Repositories',
    prioritizeReviewRequests: 'Prioritize GitHub Review Requests',
    prioritizeMentions: 'Prioritize Direct Mentions',
    prioritizeAssignments: 'Prioritize Assignments',
    batchGeneralGithubActivity: 'Batch General GitHub Activity',
  };

  const changes: PolicyFieldChange[] = (
    Object.keys(proposedPatch) as Array<keyof UserAttentionPreferences>
  )
    .filter((key) => JSON.stringify(current[key]) !== JSON.stringify(proposedPatch[key]))
    .map((key) => ({
      field: key,
      label: FIELD_LABELS[key] || String(key),
      previousValue: current[key],
      proposedValue: proposedPatch[key],
    }));

  return {
    status: 'ready',
    normalizedInstruction: normalized,
    proposedPatch,
    changes,
    matchedRules,
    warnings,
    errors: [],
    supportedExamples: SUPPORTED_NL_POLICY_EXAMPLES,
  };
}
