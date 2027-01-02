import { InterruptionRecord } from '@interrupt-iq/shared';

export interface RawLinearUser {
  id?: string;
  name?: string;
  email?: string;
}

export interface RawLinearIssue {
  id: string;
  identifier: string;
  title: string;
  priority?: number; // 0=None, 1=Urgent, 2=High, 3=Medium, 4=Low
  priorityLabel?: string;
  dueDate?: string | null;
  url?: string;
  updatedAt: string;
  assignee?: { id?: string } | null;
  state?: { name?: string; type?: string } | null;
  project?: { id?: string; name?: string } | null;
  team?: { id?: string; key?: string; name?: string } | null;
}

export interface RawLinearNotification {
  id: string;
  type: string;
  createdAt: string;
  readAt?: string | null;
  actor?: RawLinearUser | null;
  issue?: RawLinearIssue | null;
}

export interface LinearWorkspaceContext {
  viewerId?: string;
  workspaceId?: string;
  workspaceName?: string;
}

const URGENT_TITLE_PATTERN =
  /\b(urgent|asap|p0|p1|outage|incident|blocker|security|critical|hotfix)\b/i;

export function sanitizeLinearText(raw: string | undefined, maxLength = 240): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]*>/g, ' ')
    .split('')
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 32 || code === 127 ? ' ' : ch;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function buildSafeLinearUrl(rawUrl?: string): string {
  if (!rawUrl) return 'https://linear.app';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('linear.app')) {
      return parsed.toString();
    }
  } catch {
    // Fallback below
  }
  return 'https://linear.app';
}

function isDueSoon(dueDate?: string | null, stateType?: string): boolean {
  if (!dueDate || stateType === 'completed' || stateType === 'canceled') {
    return false;
  }
  const dueMs = Date.parse(dueDate);
  if (Number.isNaN(dueMs)) return false;
  const diffMs = dueMs - Date.now();
  return diffMs <= 24 * 60 * 60 * 1000 && diffMs >= -7 * 24 * 60 * 60 * 1000;
}

export function normalizeLinearNotification(
  raw: RawLinearNotification,
  userId: string,
  ctx: LinearWorkspaceContext = {}
): InterruptionRecord | null {
  if (!raw.id || !raw.issue?.id) return null;

  const issue = raw.issue;
  const workspaceKey = ctx.workspaceId || 'workspace';
  const title = sanitizeLinearText(issue.title, 200) || issue.identifier;
  const identifier = sanitizeLinearText(issue.identifier, 40) || issue.id;
  const priority = typeof issue.priority === 'number' ? issue.priority : 0;
  const priorityLabel = sanitizeLinearText(issue.priorityLabel, 32) || 'No priority';
  const notificationType = sanitizeLinearText(raw.type, 64) || 'issueUpdate';

  const isMention =
    notificationType === 'issueMention' ||
    notificationType === 'issueCommentMention' ||
    notificationType === 'projectUpdateMention';
  const isAssignedToUser =
    notificationType === 'issueAssignedToYou' ||
    Boolean(ctx.viewerId && issue.assignee?.id === ctx.viewerId);

  const hasUrgencySignal =
    priority === 1 ||
    isDueSoon(issue.dueDate, issue.state?.type) ||
    (isMention && URGENT_TITLE_PATTERN.test(title));

  const senderId =
    sanitizeLinearText(raw.actor?.email || raw.actor?.name, 120) || 'linear@workspace';

  return {
    id: `linear:${workspaceKey}:${raw.id}`,
    userId,
    receivedAt: new Date(raw.createdAt || issue.updatedAt).toISOString(),
    source: 'linear',
    channelId: issue.team?.key || issue.project?.id || issue.id,
    channelType: isMention || isAssignedToUser ? 'dm' : 'public',
    mentionType: isMention ? 'direct' : 'none',
    senderId,
    senderTier: priority === 1 ? 'frequent' : 'other',
    isIncidentChannel: priority === 1 || /\b(outage|incident|security|p0)\b/i.test(title),
    hasUrgencySignal,
    slackPermalink: buildSafeLinearUrl(issue.url),
    linearMetadata: {
      workspaceId: ctx.workspaceId,
      workspaceName: ctx.workspaceName ? sanitizeLinearText(ctx.workspaceName, 120) : undefined,
      issueId: issue.id,
      issueIdentifier: identifier,
      title,
      notificationType,
      priority,
      priorityLabel,
      stateName: issue.state?.name ? sanitizeLinearText(issue.state.name, 64) : undefined,
      stateType: issue.state?.type ? sanitizeLinearText(issue.state.type, 32) : undefined,
      dueDate: issue.dueDate || null,
      isAssignedToUser,
      isMention,
      projectName: issue.project?.name ? sanitizeLinearText(issue.project.name, 120) : undefined,
      teamKey: issue.team?.key ? sanitizeLinearText(issue.team.key, 32) : undefined,
      updatedAt: new Date(issue.updatedAt).toISOString(),
    },
  };
}

export function normalizeLinearAssignedIssue(
  issue: RawLinearIssue,
  userId: string,
  ctx: LinearWorkspaceContext = {}
): InterruptionRecord | null {
  if (!issue.id) return null;

  const workspaceKey = ctx.workspaceId || 'workspace';
  const title = sanitizeLinearText(issue.title, 200) || issue.identifier;
  const identifier = sanitizeLinearText(issue.identifier, 40) || issue.id;
  const priority = typeof issue.priority === 'number' ? issue.priority : 0;
  const priorityLabel = sanitizeLinearText(issue.priorityLabel, 32) || 'No priority';
  const hasUrgencySignal = priority === 1 || isDueSoon(issue.dueDate, issue.state?.type);

  return {
    id: `linear:${workspaceKey}:issue:${issue.id}:${issue.updatedAt}`,
    userId,
    receivedAt: new Date(issue.updatedAt).toISOString(),
    source: 'linear',
    channelId: issue.team?.key || issue.project?.id || issue.id,
    channelType: 'dm',
    mentionType: 'none',
    senderId: issue.team?.key ? `linear:${issue.team.key}` : 'linear:assigned',
    senderTier: priority === 1 ? 'frequent' : 'other',
    isIncidentChannel: priority === 1 || /\b(outage|incident|security|p0)\b/i.test(title),
    hasUrgencySignal,
    slackPermalink: buildSafeLinearUrl(issue.url),
    linearMetadata: {
      workspaceId: ctx.workspaceId,
      workspaceName: ctx.workspaceName ? sanitizeLinearText(ctx.workspaceName, 120) : undefined,
      issueId: issue.id,
      issueIdentifier: identifier,
      title,
      notificationType: 'assignedIssueUpdate',
      priority,
      priorityLabel,
      stateName: issue.state?.name ? sanitizeLinearText(issue.state.name, 64) : undefined,
      stateType: issue.state?.type ? sanitizeLinearText(issue.state.type, 32) : undefined,
      dueDate: issue.dueDate || null,
      isAssignedToUser: true,
      isMention: false,
      projectName: issue.project?.name ? sanitizeLinearText(issue.project.name, 120) : undefined,
      teamKey: issue.team?.key ? sanitizeLinearText(issue.team.key, 32) : undefined,
      updatedAt: new Date(issue.updatedAt).toISOString(),
    },
  };
}
