import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, Lock, Shield } from 'lucide-react';
import { Badge, Button, Card } from '../../components/ui';
import { usePageMeta } from '../../lib/seo';

export function FeaturesPage() {
  usePageMeta({
    title: 'Features — InterruptIQ',
    description:
      'Explore InterruptIQ capabilities: Unified Inbox, Focus Sessions, Attention Replay, Focus Insights, and Privacy Controls.',
    canonicalPath: '/features',
  });

  const items = [
    {
      title: 'Unified Event Inbox',
      status: 'Implemented',
      desc: 'Browse normalized incoming events with server-side filtering, metadata search, decision explanations, and feedback controls.',
    },
    {
      title: 'Focus Workspace & Manual Sessions',
      status: 'Implemented',
      desc: 'Start server-persisted focus timers that feed directly into Attention Engine focus-state inference across tabs and reloads.',
    },
    {
      title: 'Focus Insights & Calibration',
      status: 'Implemented',
      desc: 'Timezone-aware eligible working intervals, observed vs. simulated focus opportunities, and stratified review sampling.',
    },
    {
      title: 'Attention Replay (Policy Comparison)',
      status: 'Implemented',
      desc: 'Compare BALANCED, DEEP_FOCUS, and RESPONSIVE presets over the exact same historical dataset without altering live notifications.',
    },
    {
      title: 'Personalized Policies',
      status: 'Implemented',
      desc: 'Customize IANA timezone, working days/hours, break periods, max delay bounds, priority senders, and incident keywords.',
    },
    {
      title: 'Privacy & Account Lifecycle',
      status: 'Implemented',
      desc: 'Pause collection, export normalized JSON records, revoke individual sessions, or delete your account permanently.',
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-14 space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Product Features</h1>
        <p className="text-sm text-[var(--text-secondary)] max-w-2xl">
          Every feature listed below is backed by real backend endpoints and PostgreSQL persistence.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {items.map((item) => (
          <Card key={item.title} className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{item.title}</h2>
              <Badge variant="success">{item.status}</Badge>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{item.desc}</p>
          </Card>
        ))}
      </div>
      <div>
        <Link to="/register">
          <Button>Create an account</Button>
        </Link>
      </div>
    </div>
  );
}

export function HowItWorksPage() {
  usePageMeta({
    title: 'How It Works — InterruptIQ',
    description:
      'Learn how InterruptIQ collects, normalizes, evaluates context, and simulates attention policies read-only.',
    canonicalPath: '/how-it-works',
  });

  const stages = [
    {
      title: '1. Data Collection',
      body: 'OAuth 2.0 + PKCE connects Slack and Google Calendar using read-only scopes. Credentials are encrypted with AES-256-GCM.',
    },
    {
      title: '2. Ephemeral Normalization',
      body: 'Incoming Slack payloads and Google Calendar events are inspected in memory to derive structural signals (mention type, urgency keywords, calendar block kind). Raw message bodies and calendar titles are discarded before persistence.',
    },
    {
      title: '3. Context Evaluation',
      body: 'The attention engine evaluates user-local working hours, breaks, out-of-office blocks, meetings, and manual focus sessions using deterministic half-open [start, end) intervals.',
    },
    {
      title: '4. Read-Only Policy Evaluation',
      body: 'Events are evaluated against BALANCED, DEEP_FOCUS, or RESPONSIVE rules with bounded maximum delay and critical escalation safeguards. InterruptIQ does not suppress or mute native provider notifications.',
    },
    {
      title: '5. Reporting & Counterfactual Replay',
      body: 'Metrics clearly distinguish OBSERVED, DERIVED, SIMULATED, ESTIMATED, and UNAVAILABLE values so insufficient data never produces misleading numbers.',
    },
  ];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">How InterruptIQ Works</h1>
      <div className="space-y-4">
        {stages.map((s) => (
          <Card key={s.title} className="space-y-1.5">
            <h2 className="text-sm font-semibold">{s.title}</h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{s.body}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function PublicIntegrationsPage() {
  usePageMeta({
    title: 'Integrations — InterruptIQ',
    description:
      'Authorized Slack and Google Calendar integrations with least-privilege scopes and transparent limitations.',
    canonicalPath: '/integrations',
  });

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-14 space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Integrations</h1>
        <p className="text-sm text-[var(--text-secondary)] max-w-2xl">
          Connect authorized providers after signing in. Providers without configured server OAuth
          credentials clearly display setup requirements.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Slack</h2>
            <Badge variant="success">Implemented</Badge>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Uses OAuth 2.0 + PKCE (`channels:read`, `groups:read`, `im:read`, `mpim:read`,
            `*_history`, `users:read`) and raw-body HMAC-SHA256 verified Events API webhooks.
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            Limitation: InterruptIQ reads normalized metadata only; it does not mute or modify
            native Slack notifications.
          </p>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Google Calendar</h2>
            <Badge variant="success">Implemented</Badge>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Uses read-only `calendar.events.readonly` and `userinfo.email` scopes with incremental
            `syncToken` synchronization and `410 Gone` automatic recovery.
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            Limitation: Only start/end bounds, block kind (`meeting`, `ooo`, `focus_block`), and
            attendee counts are retained.
          </p>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">GitHub Notifications</h2>
            <Badge variant="success">Implemented</Badge>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Uses a Classic Personal Access Token (`notifications` scope) with conditional
            `If-Modified-Since` polling and `X-Poll-Interval` rate-limit compliance.
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            Limitation: Read-only thread metadata only; repository source code and private PR/issue
            bodies are not fetched, and repository-wide GitHub App webhooks are planned for a future
            milestone.
          </p>
        </Card>
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Gmail (Metadata)</h2>
            <Badge variant="success">Implemented</Badge>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Uses OAuth 2.0 + PKCE with the read-only `gmail.metadata` scope and History API
            incremental synchronization.
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            Limitation: Only sender, subject, timestamp, labels, and thread ID are inspected;
            message bodies and attachments are never accessed.
          </p>
        </Card>
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Linear (Project Intelligence)</h2>
            <Badge variant="success">Implemented</Badge>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Uses OAuth 2.0 + PKCE with the read-only `read` scope for inbox notifications and
            assigned issue updates via Linear’s GraphQL API.
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            Limitation: Read-only activity metadata only; issues, priorities, and assignments are
            never modified.
          </p>
        </Card>
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">VS Code Extension</h2>
            <Badge variant="success">Implemented</Badge>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Uses browser-based device pairing with VS Code SecretStorage and privacy-minimized
            context heartbeats (`EDITING`, `DEBUGGING`, `TASK_RUNNING`, `IDLE`, `UNFOCUSED`).
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            Privacy guarantee: Never inspects or transmits source code, keystrokes, file paths,
            workspace names, clipboard contents, or terminal commands.
          </p>
        </Card>
      </div>
    </div>
  );
}

export function PrivacyPage() {
  usePageMeta({
    title: 'Privacy — InterruptIQ',
    description:
      'Data minimization, ephemeral normalization, export, and account deletion practices in InterruptIQ.',
    canonicalPath: '/privacy',
  });

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-6">
      <div className="flex items-center gap-2">
        <Shield className="w-6 h-6 text-[var(--accent-secondary)]" />
        <h1 className="text-3xl font-semibold tracking-tight">Privacy &amp; Data Handling</h1>
      </div>
      <Card className="space-y-3 text-xs text-[var(--text-secondary)] leading-relaxed">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          What is collected and discarded
        </h2>
        <p>
          InterruptIQ stores normalized event metadata (timestamp, source, sender identifier,
          channel type, mention type, urgency boolean) and derived calendar bounds (start, end, busy
          flag, kind, attendee count). Raw Slack message bodies and Google Calendar
          titles/descriptions/attendee lists are discarded in memory during normalization.
        </p>
        <h2 className="text-sm font-semibold text-[var(--text-primary)] pt-2">
          User Controls &amp; Limitations
        </h2>
        <p>
          You can pause integration collection, pause analysis, export your normalized JSON data, or
          permanently delete your account and all owned records in Settings. Automated retention
          window purging is planned and not yet enforced automatically. Owner legal review is
          required prior to public commercial launch.
        </p>
      </Card>
    </div>
  );
}

export function SecurityPage() {
  usePageMeta({
    title: 'Security — InterruptIQ',
    description:
      'Implemented security controls: HttpOnly sessions, AES-256-GCM token encryption, CSRF checks, and OAuth PKCE.',
    canonicalPath: '/security',
  });

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-6">
      <div className="flex items-center gap-2">
        <Lock className="w-6 h-6 text-[var(--accent-primary)]" />
        <h1 className="text-3xl font-semibold tracking-tight">Security Architecture</h1>
      </div>
      <Card className="space-y-3 text-xs text-[var(--text-secondary)] leading-relaxed">
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Authentication &amp; Sessions:</strong> Bcrypt password hashing (enforced
            72-byte limit), database-backed sessions with Redis revocation, and `HttpOnly`
            `SameSite=Lax` cookies.
          </li>
          <li>
            <strong>CSRF &amp; OAuth Protection:</strong> Origin/Referer/X-Requested-With checks on
            cookie-authenticated mutations; single-use Redis OAuth state with PKCE `S256` and
            session binding cookies.
          </li>
          <li>
            <strong>Credential Encryption:</strong> Third-party OAuth tokens are encrypted at rest
            using versioned AES-256-GCM (`v1:keyId:iv:tag:ct`) with keys isolated from `JWT_SECRET`.
          </li>
          <li>
            <strong>Webhook Verification:</strong> Slack Events API webhooks require raw-body
            HMAC-SHA256 signatures within a 5-minute timestamp window.
          </li>
          <li>
            <strong>Reporting Issues:</strong> Report security vulnerabilities via our GitHub
            repository issue tracker or `SECURITY.md` disclosure policy.
          </li>
        </ul>
      </Card>
    </div>
  );
}

const FAQS = [
  {
    q: 'Does InterruptIQ read my messages?',
    a: 'InterruptIQ inspects Slack message payloads transiently in memory only to extract structural signals (mention type, urgency keywords, channel type) and immediately discards the raw message body before persistence.',
  },
  {
    q: 'Can InterruptIQ mute Slack notifications?',
    a: 'No. InterruptIQ currently evaluates read-only shadow policies and generates counterfactual recommendations and Attention Replay comparisons. It does not suppress or modify native Slack or Google notifications.',
  },
  {
    q: 'What happens without connected integrations?',
    a: 'You can still register, configure preferences, run manual Focus Sessions, and explore the application. Focus Insights and Attention Replay will clearly display NO_INTEGRATIONS / UNAVAILABLE metrics until real events are synchronized.',
  },
  {
    q: 'How are focus opportunities calculated?',
    a: 'The engine computes half-open [start, end) eligible working intervals in your IANA timezone (excluding non-working days, overnight gaps, and configured breaks) and measures interruption-free intervals within those eligible windows.',
  },
  {
    q: 'How are policies evaluated?',
    a: 'Events are evaluated deterministically against your chosen preset (BALANCED, DEEP_FOCUS, or RESPONSIVE), bounded by maximum acceptable delay and escalation safeguards for direct mentions, priority senders, and incident channels.',
  },
  {
    q: 'Can I pause collection?',
    a: 'Yes. You can pause individual Slack or Google Calendar connections on the Integrations page, or toggle Integration Data Collection and Analysis Pause in Settings.',
  },
  {
    q: 'What are the current provider limitations?',
    a: 'Only Slack and Google Calendar are implemented; GitHub, Gmail, Linear, and VS Code are planned. Live OAuth requires configured server credentials, and InterruptIQ does not directly observe whether a native client notification was actually shown on your device.',
  },
];

export function FaqPage() {
  usePageMeta({
    title: 'FAQ — InterruptIQ',
    description:
      'Frequently asked questions about InterruptIQ privacy, read-only policy evaluation, focus metrics, and integrations.',
    canonicalPath: '/faq',
  });

  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14 space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">Frequently Asked Questions</h1>
      <div className="space-y-3">
        {FAQS.map((item, idx) => {
          const isOpen = openIdx === idx;
          return (
            <Card key={item.q} className="p-0 overflow-hidden">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenIdx(isOpen ? null : idx)}
                className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/50 cursor-pointer"
              >
                <span>{item.q}</span>
                {isOpen ? (
                  <ChevronUp className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
                )}
              </button>
              {isOpen && (
                <div className="px-5 pb-4 text-xs text-[var(--text-secondary)] leading-relaxed border-t border-[var(--border-subtle)] pt-3">
                  {item.a}
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
