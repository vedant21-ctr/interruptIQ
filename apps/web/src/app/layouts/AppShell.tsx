import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Clock,
  Command,
  Inbox,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sliders,
  Sun,
  Timer,
  X,
} from 'lucide-react';
import { Logo } from '../../components/navigation/Logo';
import { CommandPalette } from '../../components/navigation/CommandPalette';
import { useAuth } from '../providers/AuthProvider';
import { useTheme } from '../providers/ThemeProvider';
import { apiClient } from '../../lib/api';
import { cn } from '../../lib/cn';
import { usePageMeta } from '../../lib/seo';

export const PRIMARY_NAV = [
  { label: 'Overview', path: '/app', icon: LayoutDashboard },
  { label: 'Inbox', path: '/app/inbox', icon: Inbox },
  { label: 'Focus', path: '/app/focus', icon: Timer },
  { label: 'Timeline', path: '/app/timeline', icon: Clock },
  { label: 'Insights', path: '/app/insights', icon: BarChart3 },
  { label: 'Attention Replay', path: '/app/replay', icon: Activity },
  { label: 'Policies', path: '/app/policies', icon: Sliders },
  { label: 'Integrations', path: '/app/integrations', icon: Link2 },
  { label: 'Settings', path: '/app/settings', icon: Settings },
];

export function AppShell() {
  const { user, logout } = useAuth();
  const { resolvedTheme, setMode } = useTheme();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  const { data: integrationsData } = useQuery({
    queryKey: ['integrations-summary'],
    queryFn: async () => {
      const res = await apiClient.get('/integrations');
      return res.data?.connections || [];
    },
    staleTime: 30_000,
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const currentNav = PRIMARY_NAV.find((n) => n.path === location.pathname) || PRIMARY_NAV[0];
  usePageMeta({
    title: `${currentNav.label} — InterruptIQ`,
    description: 'InterruptIQ authenticated attention intelligence workspace.',
    noIndex: true,
  });
  const connectedCount = Array.isArray(integrationsData)
    ? integrationsData.filter((c: any) =>
        ['CONNECTED', 'SYNCING', 'PARTIALLY_SYNCED'].includes(c.status)
      ).length
    : 0;

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-x-hidden">
      {/* Desktop Collapsible Sidebar */}
      <aside
        aria-label="Primary sidebar"
        className={cn(
          'hidden lg:flex flex-col shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] transition-all duration-150',
          collapsed ? 'w-[68px]' : 'w-[240px]'
        )}
      >
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-[var(--border-subtle)]">
          <Logo collapsed={collapsed} />
          <button
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav aria-label="Main navigation" className="flex-1 p-2.5 space-y-1 overflow-y-auto">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === '/app'}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors',
                    isActive
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/60'
                  )
                }
              >
                <Icon className="w-4 h-4 shrink-0 text-[var(--accent-primary)]" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--border-subtle)] space-y-2.5">
          {!collapsed && (
            <NavLink
              to="/app/integrations"
              className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px]"
            >
              <span className="text-[var(--text-secondary)]">Integrations</span>
              <span className="font-medium text-[var(--accent-secondary)]">
                {connectedCount}/2 active
              </span>
            </NavLink>
          )}
          <div className="flex items-center justify-between gap-2 px-1">
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">{user?.name || 'Operator'}</div>
                <div className="text-[10px] text-[var(--text-muted)] truncate">{user?.email}</div>
              </div>
            )}
            <button
              onClick={logout}
              aria-label="Sign out"
              title="Sign out"
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--bg-elevated)] cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-black/60"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            aria-label="Mobile navigation"
            className="w-64 h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] p-4 flex flex-col justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <Logo />
                <button
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-1 rounded text-[var(--text-muted)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="space-y-1">
                {PRIMARY_NAV.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      end={item.path === '/app'}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium',
                          isActive
                            ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)]'
                        )
                      }
                    >
                      <Icon className="w-4 h-4 text-[var(--accent-primary)]" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>
            </div>
            <button
              onClick={logout}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-[var(--status-danger)] hover:bg-[var(--bg-elevated)]"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign out</span>
            </button>
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 backdrop-blur-sm px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1.5 text-xs truncate">
              <span className="text-[var(--text-muted)] hidden sm:inline">InterruptIQ</span>
              <span className="text-[var(--text-muted)] hidden sm:inline">/</span>
              <h1 className="font-semibold text-[var(--text-primary)] truncate">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setCmdOpen(true)}
              aria-label="Open command palette"
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Command className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search or jump...</span>
              <kbd className="hidden sm:inline text-[10px] px-1 rounded bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                ⌘K
              </kbd>
            </button>

            <button
              onClick={() => setMode(resolvedTheme === 'dark' ? 'light' : 'dark')}
              aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
              className="p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 pb-20 lg:pb-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-14 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/95 backdrop-blur flex items-center justify-around px-2"
        >
          {[
            { label: 'Overview', path: '/app', icon: LayoutDashboard },
            { label: 'Inbox', path: '/app/inbox', icon: Inbox },
            { label: 'Focus', path: '/app/focus', icon: Timer },
            { label: 'Insights', path: '/app/insights', icon: BarChart3 },
            { label: 'Settings', path: '/app/settings', icon: Settings },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === '/app'}
                className={({ isActive }) =>
                  cn(
                    'flex flex-col items-center gap-0.5 px-2 py-1 rounded-md text-[10px] font-medium',
                    isActive ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                  )
                }
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}
