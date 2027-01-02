import { InterruptionRecord } from '@interrupt-iq/shared';

export interface RawGmailHeader {
  name?: string;
  value?: string;
}

export interface RawGmailMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  historyId?: string;
  internalDate?: string;
  payload?: {
    headers?: RawGmailHeader[];
  };
}

const IGNORED_LABELS = new Set(['SPAM', 'TRASH', 'DRAFT']);
const URGENT_SUBJECT_PATTERN =
  /\b(urgent|asap|action\s+required|security\s+alert|outage|incident|critical|blocker|immediately|p0|p1)\b/i;

export function sanitizeGmailText(raw: string | undefined, maxLength = 240): string {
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

export function extractGmailSender(fromHeader: string | undefined): string {
  if (!fromHeader) return 'unknown@email';
  const angleMatch = fromHeader.match(/<([^<>\s]+@[^<>\s]+)>/);
  if (angleMatch?.[1]) {
    return sanitizeGmailText(angleMatch[1], 120).toLowerCase();
  }
  const emailMatch = fromHeader.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  if (emailMatch?.[1]) {
    return sanitizeGmailText(emailMatch[1], 120).toLowerCase();
  }
  return sanitizeGmailText(fromHeader, 120) || 'unknown@email';
}

function getHeader(headers: RawGmailHeader[] | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  return headers.find((h) => h.name?.toLowerCase() === target)?.value;
}

export function normalizeGmailMessage(
  raw: RawGmailMessage,
  userId: string,
  accountId?: string,
  vipSenders: string[] = []
): InterruptionRecord | null {
  if (!raw.id) return null;

  const labels = Array.isArray(raw.labelIds) ? raw.labelIds : [];
  if (labels.some((label) => IGNORED_LABELS.has(label))) {
    return null;
  }
  // Skip purely outbound sent messages unless they also landed in INBOX
  if (labels.includes('SENT') && !labels.includes('INBOX')) {
    return null;
  }

  const headers = raw.payload?.headers;
  const fromRaw = getHeader(headers, 'From');
  const subjectRaw = getHeader(headers, 'Subject');
  const dateRaw = getHeader(headers, 'Date');

  const senderId = extractGmailSender(fromRaw);
  const subject = sanitizeGmailText(subjectRaw, 200) || '(No subject)';

  let receivedAt = new Date().toISOString();
  if (raw.internalDate && /^\d+$/.test(raw.internalDate)) {
    const parsedMs = Number(raw.internalDate);
    if (!Number.isNaN(parsedMs) && parsedMs > 0) {
      receivedAt = new Date(parsedMs).toISOString();
    }
  } else if (dateRaw) {
    const parsedDate = Date.parse(dateRaw);
    if (!Number.isNaN(parsedDate)) {
      receivedAt = new Date(parsedDate).toISOString();
    }
  }

  const isImportant = labels.includes('IMPORTANT');
  const isUnread = labels.includes('UNREAD');
  const hasSecondaryCategory = labels.some((l) =>
    ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS'].includes(l)
  );
  const isPrimary = labels.includes('CATEGORY_PERSONAL') || !hasSecondaryCategory;
  const hasUrgencySignal = URGENT_SUBJECT_PATTERN.test(subject);

  const normalizedVips = vipSenders.map((v) => v.trim().toLowerCase()).filter(Boolean);
  const senderTier = normalizedVips.some(
    (vip) => senderId === vip || (vip.startsWith('@') && senderId.endsWith(vip))
  )
    ? 'vip'
    : 'other';

  const safeAccount = accountId ? accountId.toLowerCase() : 'me';
  const threadId = sanitizeGmailText(raw.threadId || raw.id, 128) || raw.id;

  return {
    id: `gmail:${safeAccount}:${raw.id}`,
    userId,
    receivedAt,
    source: 'email',
    channelId: threadId,
    channelType: hasSecondaryCategory ? 'public' : 'dm',
    mentionType: isPrimary && (isImportant || hasUrgencySignal) ? 'direct' : 'none',
    senderId,
    senderTier,
    isIncidentChannel: /\b(security\s+alert|outage|incident|p0|p1)\b/i.test(subject),
    hasUrgencySignal,
    slackPermalink: `https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(raw.id)}`,
    gmailMetadata: {
      messageId: raw.id,
      threadId,
      subject,
      labelIds: labels,
      isImportant,
      isUnread,
      isPrimary,
      internalDate: receivedAt,
    },
  };
}
