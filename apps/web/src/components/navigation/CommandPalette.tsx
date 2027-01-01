import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Clock,
  Inbox,
  LayoutDashboard,
  Link2,
  Moon,
  Search,
  Settings,
  Sliders,
  Sun,
  Timer,
} from 'lucide-react';
import { useTheme } from '../../app/providers/ThemeProvider';
import { apiClient } from '../../lib/api';

const NAV_COMMANDS = [
  { label: 'Overview', path: '/app', icon: LayoutDashboard },
  { label: 'Inbox', path: '/app/inbox', icon: Inbox },
  { label: 'Focus Workspace', path: '/app/focus', icon: Timer },
  { label: 'Timeline', path: '/app/timeline', icon: Clock },
  { label: 'Insights', path: '/app/insights', icon: BarChart3 },
  { label: 'Attention Replay', path: '/app/replay', icon: Activity },
  { label: 'Policies', path: '/app/policies', icon: Sliders },
  { label: 'Integrations', path: '/app/integrations', icon: Link2 },
  { label: 'Settings', path: '/app/settings', icon: Settings },
];

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { setMode } = useTheme();
  const [query, setQuery] = useState('');
  const [eventResults, setEventResults] = useState<any[]>([]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setEventResults([]);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setEventResults([]);
      return;
    }
    let cancelled = false;
    apiClient
      .get('/events', { params: { search: query.trim(), limit: 5 } })
      .then((res) => {
        if (!cancelled) setEventResults(res.data?.events || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, query]);

  if (!open) return null;

  const q = query.toLowerCase();
  const filteredNav = NAV_COMMANDS.filter((c) => c.label.toLowerCase().includes(q));

  const go = (path: string) => {
    navigate(path);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-20 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-[var(--border-subtle)]">
          <Search className="w-4 h-4 text-[var(--text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page, switch theme, or search event metadata..."
            aria-label="Command search"
            className="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-3 text-xs">
          {filteredNav.length > 0 && (
            <div>
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Navigation
              </div>
              {filteredNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.path}
                    onClick={() => go(item.path)}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                  >
                    <Icon className="w-4 h-4 text-[var(--accent-primary)]" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {eventResults.length > 0 && (
            <div>
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Matching Events
              </div>
              {eventResults.map((evt) => (
                <button
                  key={evt.id}
                  onClick={() => go('/app/inbox')}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <span className="truncate text-[var(--text-primary)]">{evt.title}</span>
                  <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                    {evt.source}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div>
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Appearance
            </div>
            <div className="flex gap-1.5 px-2 py-1">
              <button
                onClick={() => {
                  setMode('dark');
                  onClose();
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:opacity-80 cursor-pointer"
              >
                <Moon className="w-3.5 h-3.5" /> Dark
              </button>
              <button
                onClick={() => {
                  setMode('light');
                  onClose();
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:opacity-80 cursor-pointer"
              >
                <Sun className="w-3.5 h-3.5" /> Light
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
