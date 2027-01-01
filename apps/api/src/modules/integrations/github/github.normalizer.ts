import {
  DerivedInterruptionSignals,
  GitHubNotificationReason,
  InterruptionRecord,
} from '@interrupt-iq/shared';

export interface GitHubNotificationThread {
  id: string;
  unread: boolean;
  reason: string;
  updated_at: string;
  last_read_at: string | null;
  subject: {
    title?: string;
    url?: string | null;
    latest_comment_url?: string | null;
    type: string;
  };
  repository: {
    id?: number;
    full_name: string;
    private?: boolean;
    html_url?: string;
  };
  url?: string;
}

const VALID_REASONS = new Set<GitHubNotificationReason>([
  'review_requested',
  'assign',
  'mention',
  'team_mention',
  'author',
  'comment',
  'state_change',
  'subscribed',
  'security_alert',
  'ci_activity',
]);

export function normalizeGitHubReason(reason: string): GitHubNotificationReason {
  if (VALID_REASONS.has(reason as GitHubNotificationReason)) {
    return reason as GitHubNotificationReason;
  }
  return 'UNKNOWN';
}

const SAFE_REPO_NAME_REGEX = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;

/**
 * Constructs a safe github.com web URL from validated repository and subject API URL
 * without blindly trusting arbitrary hostnames from provider payloads.
 */
export function buildSafeGitHubUrl(thread: GitHubNotificationThread): string {
  const repoFullName = thread.repository?.full_name;
  if (!repoFullName || !SAFE_REPO_NAME_REGEX.test(repoFullName)) {
    return 'https://github.com/notifications';
  }

  const subjectUrl = thread.subject?.url;
  if (typeof subjectUrl === 'string') {
    try {
      const parsed = new URL(subjectUrl);
      if (parsed.hostname === 'api.github.com') {
        const pullMatch = parsed.pathname.match(/\/repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/);
        if (pullMatch) {
          return `https://github.com/${repoFullName}/pull/${pullMatch[1]}`;
        }
        const issueMatch = parsed.pathname.match(/\/repos\/[^/]+\/[^/]+\/issues\/(\d+)$/);
        if (issueMatch) {
          return `https://github.com/${repoFullName}/issues/${issueMatch[1]}`;
        }
        const commitMatch = parsed.pathname.match(/\/repos\/[^/]+\/[^/]+\/commits\/([a-f0-9]+)$/i);
        if (commitMatch) {
          return `https://github.com/${repoFullName}/commit/${commitMatch[1]}`;
        }
      }
    } catch {
      // Fall back to repository URL below
    }
  }

  return `https://github.com/${repoFullName}`;
}

export function normalizeGitHubNotification(params: {
  userId: string;
  accountId: string;
  thread: GitHubNotificationThread;
}): InterruptionRecord {
  const { userId, accountId, thread } = params;
  const reason = normalizeGitHubReason(thread.reason);
  const repoFullName = thread.repository?.full_name || 'unknown/repository';
  const subjectType = thread.subject?.type || 'Unknown';
  const safeUrl = buildSafeGitHubUrl(thread);

  // Thread-oriented deduplication key: thread ID + meaningful update timestamp
  const id = `github:${accountId}:${thread.id}:${thread.updated_at}`;

  let mentionType: InterruptionRecord['mentionType'] = 'none';
  if (reason === 'review_requested' || reason === 'assign' || reason === 'mention') {
    mentionType = 'direct';
  } else if (reason === 'team_mention') {
    mentionType = 'channel';
  } else if (reason === 'author' || reason === 'comment') {
    mentionType = 'thread_reply';
  }

  const isSecurityAlert = reason === 'security_alert';
  const hasUrgencySignal = isSecurityAlert || reason === 'review_requested' || reason === 'mention';

  let urgencyLevel: 'low' | 'medium' | 'high' | 'critical' = 'low';
  if (isSecurityAlert) {
    urgencyLevel = 'critical';
  } else if (reason === 'review_requested' || reason === 'mention' || reason === 'assign') {
    urgencyLevel = 'high';
  } else if (reason === 'team_mention' || reason === 'author' || reason === 'comment') {
    urgencyLevel = 'medium';
  }

  const derivedSignals: DerivedInterruptionSignals = {
    urgency: {
      name: 'github_reason_urgency',
      value: urgencyLevel,
      confidence: reason === 'UNKNOWN' ? 0.3 : 0.85,
      provenance: 'provider_metadata',
    },
    directTargeting: {
      name: 'github_direct_targeting',
      value: reason === 'review_requested' || reason === 'assign' || reason === 'mention',
      confidence: 0.9,
      provenance: 'provider_metadata',
    },
    incidentStatus: {
      name: 'github_security_alert',
      value: isSecurityAlert,
      confidence: 0.95,
      provenance: 'provider_metadata',
    },
  };

  return {
    id,
    userId,
    receivedAt: new Date(thread.updated_at).toISOString(),
    source: 'github',
    channelId: repoFullName,
    channelType: thread.repository?.private ? 'private' : 'public',
    mentionType,
    senderId: repoFullName,
    senderTier: 'other',
    isIncidentChannel: isSecurityAlert,
    hasUrgencySignal,
    slackPermalink: safeUrl,
    derivedSignals,
    githubMetadata: {
      threadId: thread.id,
      repositoryFullName: repoFullName,
      subjectType,
      reason,
      unread: thread.unread,
      lastReadAt: thread.last_read_at,
      updatedAt: thread.updated_at,
    },
  };
}
