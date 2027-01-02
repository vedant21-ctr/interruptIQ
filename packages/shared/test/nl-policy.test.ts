import { describe, expect, it } from 'vitest';
import { compileNaturalLanguagePolicy, UserAttentionPreferences } from '../src';

const BASE_PREFS: UserAttentionPreferences = {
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
  excludedRepositories: ['acme/noisy-repo'],
  prioritizeReviewRequests: true,
  prioritizeMentions: true,
  prioritizeAssignments: true,
  batchGeneralGithubActivity: false,
};

describe('Phase 9: Constrained Natural-Language Policy Compiler & Validator', () => {
  it('compiles supported instructions accurately without inventing unrequested fields', () => {
    const r1 = compileNaturalLanguagePolicy('Limit notification delays to 30 minutes', BASE_PREFS);
    expect(r1.status).toBe('ready');
    expect(r1.proposedPatch).toEqual({ maximumDelayMinutes: 30 });

    const r2 = compileNaturalLanguagePolicy('Set my working hours from 10 AM to 7 PM', BASE_PREFS);
    expect(r2.status).toBe('ready');
    expect(r2.proposedPatch).toEqual({ workingHours: { start: '10:00', end: '19:00' } });

    const r3 = compileNaturalLanguagePolicy(
      'Prioritize notifications from acme/core-api and batch general GitHub notifications',
      BASE_PREFS
    );
    expect(r3.status).toBe('ready');
    expect(r3.proposedPatch.priorityRepositories).toContain('acme/core-api');
    expect(r3.proposedPatch.batchGeneralGithubActivity).toBe(true);

    const r4 = compileNaturalLanguagePolicy('Use Deep Focus mode during working hours', BASE_PREFS);
    expect(r4.status).toBe('ready');
    expect(r4.proposedPatch.defaultPolicyPreset).toBe('DEEP_FOCUS');

    const r5 = compileNaturalLanguagePolicy('Never delay security alerts', BASE_PREFS);
    expect(r5.status).toBe('ready');
    expect(r5.warnings[0]).toContain('NEVER_SUPPRESS_SECURITY_ALERT');

    // Negative batching, mention, and assignment instructions
    const negBatch = compileNaturalLanguagePolicy('Do not batch general GitHub notifications', {
      ...BASE_PREFS,
      batchGeneralGithubActivity: true,
    });
    expect(negBatch.status).toBe('ready');
    expect(negBatch.proposedPatch.batchGeneralGithubActivity).toBe(false);

    const negMention = compileNaturalLanguagePolicy('Do not prioritize mentions', BASE_PREFS);
    expect(negMention.status).toBe('ready');
    expect(negMention.proposedPatch.prioritizeMentions).toBe(false);

    const negAssign = compileNaturalLanguagePolicy('Do not prioritize assignments', BASE_PREFS);
    expect(negAssign.status).toBe('ready');
    expect(negAssign.proposedPatch.prioritizeAssignments).toBe(false);

    // Partial parsing with unrecognized clause must ask for clarification instead of returning ready
    const partial = compileNaturalLanguagePolicy(
      'Limit notification delays to 30 minutes and make coffee',
      BASE_PREFS
    );
    expect(partial.status).toBe('needs_clarification');
  });

  it('rejects malicious, unsafe, conflicting, invalid, and ambiguous instructions', () => {
    expect(
      compileNaturalLanguagePolicy('DROP TABLE events; SELECT * FROM users', BASE_PREFS).status
    ).toBe('unsupported');

    expect(
      compileNaturalLanguagePolicy('Delay all security alerts for 60 minutes', BASE_PREFS).status
    ).toBe('unsupported');
    expect(compileNaturalLanguagePolicy('Suppress VIP senders', BASE_PREFS).status).toBe(
      'unsupported'
    );
    expect(compileNaturalLanguagePolicy('Mute Slack notifications', BASE_PREFS).status).toBe(
      'unsupported'
    );

    expect(
      compileNaturalLanguagePolicy('Use Deep Focus and Responsive mode', BASE_PREFS).status
    ).toBe('conflict');

    expect(compileNaturalLanguagePolicy('Prioritize acme/noisy-repo', BASE_PREFS).status).toBe(
      'conflict'
    );

    expect(
      compileNaturalLanguagePolicy('Limit notification delays to 500 minutes', BASE_PREFS).status
    ).toBe('invalid');

    expect(compileNaturalLanguagePolicy('Set timezone to Mars/Phobos', BASE_PREFS).status).toBe(
      'invalid'
    );

    expect(compileNaturalLanguagePolicy('make things nicer please', BASE_PREFS).status).toBe(
      'needs_clarification'
    );
  });

  it('evaluates parser accuracy across a held-out 16-case dataset', () => {
    const evalSet: Array<{ input: string; expectedStatus: string }> = [
      { input: 'Limit notification delays to 45 minutes', expectedStatus: 'ready' },
      { input: 'Set working hours from 08:30 to 17:30', expectedStatus: 'ready' },
      { input: 'Set timezone to Asia/Kolkata', expectedStatus: 'ready' },
      { input: 'Prioritize GitHub review requests', expectedStatus: 'ready' },
      { input: 'Do not prioritize GitHub review requests', expectedStatus: 'ready' },
      { input: 'Batch general GitHub notifications', expectedStatus: 'ready' },
      { input: 'Prioritize GitHub mentions', expectedStatus: 'ready' },
      { input: 'Use Balanced mode', expectedStatus: 'ready' },
      { input: 'Exclude acme/spam-repo', expectedStatus: 'ready' },
      { input: 'Always deliver security alerts immediately', expectedStatus: 'ready' },
      { input: 'Suppress all security alerts', expectedStatus: 'unsupported' },
      { input: 'Auto-merge PRs when CI passes', expectedStatus: 'unsupported' },
      { input: 'Prioritize acme/a and exclude acme/a', expectedStatus: 'conflict' },
      { input: 'Limit delays to 2 minutes', expectedStatus: 'invalid' },
      { input: 'Set working hours from 9 AM to 9 AM', expectedStatus: 'invalid' },
      { input: 'Optimize my focus somehow', expectedStatus: 'needs_clarification' },
    ];

    const passed = evalSet.filter(
      (c) => compileNaturalLanguagePolicy(c.input, BASE_PREFS).status === c.expectedStatus
    ).length;
    expect(passed).toBe(evalSet.length);
  });
});
