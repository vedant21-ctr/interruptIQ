import React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  GitBranch,
  Inbox,
  Lock,
  MessageSquare,
  Shield,
  Sliders,
  Timer,
} from 'lucide-react';
import { Badge, Button, Card } from '../../components/ui';
import { usePageMeta } from '../../lib/seo';

const STEPS = [
  {
    step: '01',
    title: 'Connect authorized data sources',
    desc: 'Link Slack, Google Calendar, and GitHub Notifications with least-privilege read-only access.',
  },
  {
    step: '02',
    title: 'Understand working context',
    desc: 'Infer focus blocks, meetings, out-of-office intervals, breaks, and working hours in your timezone.',
  },
  {
    step: '03',
    title: 'Evaluate incoming events',
    desc: 'Normalize metadata transiently and evaluate read-only delivery timing with deterministic safeguards.',
  },
  {
    step: '04',
    title: 'Compare attention policies',
    desc: 'Run counterfactual Attention Replay across Balanced, Deep Focus, and Responsive presets on your history.',
  },
  {
    step: '05',
    title: 'Improve through feedback',
    desc: 'Review sampled deferrals, flag harmful delays, and inspect policy calibration metrics.',
  },
];

const FEATURES = [
  {
    icon: Inbox,
    title: 'Unified Event Inbox',
    desc: 'Inspect normalized event metadata, policy recommendations, reason codes, and safe source links.',
  },
  {
    icon: Sliders,
    title: 'Context-Aware Recommendations',
    desc: 'Prioritize direct mentions, priority senders, and incident channels while deferring low-urgency noise.',
  },
  {
    icon: Timer,
    title: 'Focus Sessions',
    desc: 'Start server-persisted deep work timers that contribute directly to your inferred focus state.',
  },
  {
    icon: BarChart3,
    title: 'Historical Focus Insights',
    desc: 'Distinguish observed, derived, simulated, and estimated metrics with zero fabricated numbers.',
  },
  {
    icon: Activity,
    title: 'Attention Replay',
    desc: 'Compare Balanced, Deep Focus, and Responsive policies side by side on your historical events.',
  },
  {
    icon: Shield,
    title: 'Privacy Controls',
    desc: 'Pause collection or analysis anytime, export your normalized data, or permanently delete your account.',
  },
];

export function HomePage() {
  usePageMeta({
    title: 'InterruptIQ — Protect your focus. Never miss what matters.',
    description:
      'Privacy-first attention intelligence for software engineers. Understand interruptions, evaluate notification priorities, and replay policies on real history.',
    canonicalPath: '/',
  });

  return (
    <div className="divide-y divide-[var(--border-subtle)]">
      {/* Hero */}
      <section className="py-16 sm:py-24 px-4 sm:px-6 max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-7 space-y-6">
          <Badge variant="accent">Open-source Attention Intelligence</Badge>
          <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight text-[var(--text-primary)] leading-[1.12]">
            Protect your focus. Never miss what matters.
          </h1>
          <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-xl leading-relaxed">
            Understand your interruptions, evaluate notification priorities, and make informed
            decisions about your attention—without storing raw message bodies or calendar titles.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/register">
              <Button size="lg">
                Get started <ArrowRight className="w-4 h-4" />
              </Button>
            </Link>
            <Link to="/how-it-works">
              <Button variant="secondary" size="lg">
                See how it works
              </Button>
            </Link>
          </div>
        </div>

        {/* Original Information-Flow Diagram */}
        <div className="lg:col-span-5">
          <Card className="p-6 space-y-4 bg-[var(--bg-surface)]">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Information Flow Architecture
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between">
                <span>1. Authorized Providers</span>
                <span className="text-[var(--text-secondary)]">Slack • Google Calendar</span>
              </div>
              <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between">
                <span>2. Ephemeral Normalization</span>
                <Badge variant="teal">Raw text discarded</Badge>
              </div>
              <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between">
                <span>3. Attention Engine v0.2</span>
                <Badge variant="accent">Read-only policy</Badge>
              </div>
              <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between">
                <span>4. Insights &amp; Replay</span>
                <span className="text-[var(--text-secondary)]">Observed vs. Simulated</span>
              </div>
            </div>
          </Card>
        </div>
      </section>

      {/* How It Works */}
      <section className="py-16 px-4 sm:px-6 max-w-6xl mx-auto space-y-8">
        <div className="space-y-2 max-w-xl">
          <h2 className="text-2xl font-semibold tracking-tight">How InterruptIQ works</h2>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Deterministic, timezone-aware evaluation built on half-open intervals and explicit user
            preferences.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {STEPS.map((s) => (
            <Card key={s.step} className="space-y-2">
              <div className="text-xs font-mono text-[var(--accent-primary)]">{s.step}</div>
              <h3 className="text-sm font-semibold">{s.title}</h3>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{s.desc}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* Features */}
      <section className="py-16 px-4 sm:px-6 max-w-6xl mx-auto space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2 max-w-xl">
            <h2 className="text-2xl font-semibold tracking-tight">
              Built for real engineering workflows
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
              Every metric is labeled as observed, derived, simulated, or unavailable.
            </p>
          </div>
          <Link
            to="/features"
            className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            Explore all features →
          </Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <Card key={f.title} className="space-y-2.5">
                <Icon className="w-5 h-5 text-[var(--accent-primary)]" />
                <h3 className="text-sm font-semibold">{f.title}</h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{f.desc}</p>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Integrations */}
      <section className="py-16 px-4 sm:px-6 max-w-6xl mx-auto space-y-8">
        <div className="space-y-2 max-w-xl">
          <h2 className="text-2xl font-semibold tracking-tight">Authorized Integrations</h2>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Slack, Google Calendar, GitHub Notifications, Gmail, Linear, and VS Code are implemented
            with AES-256-GCM encrypted credentials. Additional developer tools are planned.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[var(--accent-primary)]" />
                <h3 className="text-sm font-semibold">Slack</h3>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                OAuth 2.0 + PKCE, Events API webhook ingestion, and conversation history sync with
                raw message text discarded at normalization.
              </p>
            </div>
            <Badge variant="success">Implemented</Badge>
          </Card>

          <Card className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[var(--accent-secondary)]" />
                <h3 className="text-sm font-semibold">Google Calendar</h3>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Read-only calendar scope with incremental sync tokens to derive meeting,
                out-of-office, and focus blocks without storing titles.
              </p>
            </div>
            <Badge variant="success">Implemented</Badge>
          </Card>

          <Card className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-semibold">GitHub Notifications</h3>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Conditional polling via Classic PAT (`notifications` scope) for review requests,
                mentions, assignments, and security alerts without storing source code.
              </p>
            </div>
            <Badge variant="success">Implemented</Badge>
          </Card>
        </div>
        <div className="text-xs text-[var(--text-muted)]">
          All core provider and IDE adapters are implemented; live third-party OAuth remains
          configurable via environment credentials.
        </div>
      </section>

      {/* Privacy */}
      <section className="py-16 px-4 sm:px-6 max-w-6xl mx-auto">
        <Card className="p-8 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-2">
            <Lock className="w-5 h-5 text-[var(--accent-secondary)]" />
            <h3 className="text-sm font-semibold">Default Data Minimization</h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Slack message bodies and Google Calendar summaries/attendees are inspected transiently
              and discarded before database persistence.
            </p>
          </div>
          <div className="space-y-2">
            <Shield className="w-5 h-5 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-semibold">Encrypted Credentials</h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              OAuth access and refresh tokens are encrypted at rest with AES-256-GCM and key
              versioning, separated from JWT secrets.
            </p>
          </div>
          <div className="space-y-2">
            <CheckCircle2 className="w-5 h-5 text-[var(--status-success)]" />
            <h3 className="text-sm font-semibold">User-Controlled Analysis</h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Pause integration collection, export your normalized records as JSON, or delete your
              account permanently at any time.
            </p>
          </div>
        </Card>
      </section>

      {/* Final CTA */}
      <section className="py-16 px-4 sm:px-6 max-w-6xl mx-auto text-center space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">
          Ready to understand your interruption patterns?
        </h2>
        <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-lg mx-auto">
          Create an account to configure your working schedule, policies, and authorized data
          sources.
        </p>
        <div>
          <Link to="/register">
            <Button size="lg">
              Create account <ArrowRight className="w-4 h-4" />
            </Button>
          </Link>
        </div>
      </section>
    </div>
  );
}
