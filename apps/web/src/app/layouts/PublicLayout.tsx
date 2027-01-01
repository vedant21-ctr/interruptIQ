import React, { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { Logo } from '../../components/navigation/Logo';
import { Button } from '../../components/ui';
import { useTheme } from '../providers/ThemeProvider';
import { useAuth } from '../providers/AuthProvider';

const PUBLIC_LINKS = [
  { label: 'Features', to: '/features' },
  { label: 'How it works', to: '/how-it-works' },
  { label: 'Integrations', to: '/integrations' },
  { label: 'Privacy', to: '/privacy' },
];

export function PublicLayout() {
  const { resolvedTheme, setMode } = useTheme();
  const { authenticated } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-x-hidden">
      <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/" aria-label="InterruptIQ Home">
            <Logo />
          </Link>

          <nav aria-label="Public navigation" className="hidden md:flex items-center gap-6 text-xs">
            {PUBLIC_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `font-medium transition-colors ${
                    isActive
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <a
              href="https://github.com/vedant21-ctr/interruptIQ"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              GitHub
            </a>
          </nav>

          <div className="hidden md:flex items-center gap-2.5">
            <button
              onClick={() => setMode(resolvedTheme === 'dark' ? 'light' : 'dark')}
              aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
              className="p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            {authenticated ? (
              <Link to="/app">
                <Button size="sm">Open App</Button>
              </Link>
            ) : (
              <>
                <Link to="/login">
                  <Button variant="ghost" size="sm">
                    Sign in
                  </Button>
                </Link>
                <Link to="/register">
                  <Button size="sm">Get started</Button>
                </Link>
              </>
            )}
          </div>

          <button
            onClick={() => setMobileOpen((o) => !o)}
            aria-label={mobileOpen ? 'Close public menu' : 'Open public menu'}
            className="md:hidden p-2 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)]"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>

        {mobileOpen && (
          <div className="md:hidden border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-4 space-y-3 text-xs">
            <nav className="flex flex-col gap-2.5">
              {PUBLIC_LINKS.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className="py-1 font-medium text-[var(--text-primary)]"
                >
                  {item.label}
                </Link>
              ))}
              <Link to="/faq" onClick={() => setMobileOpen(false)} className="py-1 font-medium">
                FAQ
              </Link>
              <Link
                to="/security"
                onClick={() => setMobileOpen(false)}
                className="py-1 font-medium"
              >
                Security
              </Link>
            </nav>
            <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <Link to="/login" className="flex-1" onClick={() => setMobileOpen(false)}>
                <Button variant="secondary" className="w-full">
                  Sign in
                </Button>
              </Link>
              <Link to="/register" className="flex-1" onClick={() => setMobileOpen(false)}>
                <Button className="w-full">Get started</Button>
              </Link>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] py-12 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-8 text-xs">
          <div className="col-span-2 sm:col-span-1 space-y-3">
            <Logo />
            <p className="text-[var(--text-secondary)] leading-relaxed">
              Privacy-first attention intelligence and counterfactual notification policy evaluation
              for software engineers.
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="font-semibold text-[var(--text-primary)]">Product</div>
            <ul className="space-y-1.5 text-[var(--text-secondary)]">
              <li>
                <Link to="/features" className="hover:text-[var(--text-primary)]">
                  Features
                </Link>
              </li>
              <li>
                <Link to="/how-it-works" className="hover:text-[var(--text-primary)]">
                  How it works
                </Link>
              </li>
              <li>
                <Link to="/integrations" className="hover:text-[var(--text-primary)]">
                  Integrations
                </Link>
              </li>
              <li>
                <Link to="/faq" className="hover:text-[var(--text-primary)]">
                  FAQ
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <div className="font-semibold text-[var(--text-primary)]">Trust &amp; Legal</div>
            <ul className="space-y-1.5 text-[var(--text-secondary)]">
              <li>
                <Link to="/privacy" className="hover:text-[var(--text-primary)]">
                  Privacy
                </Link>
              </li>
              <li>
                <Link to="/security" className="hover:text-[var(--text-primary)]">
                  Security
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <div className="font-semibold text-[var(--text-primary)]">Project</div>
            <ul className="space-y-1.5 text-[var(--text-secondary)]">
              <li>
                <a
                  href="https://github.com/vedant21-ctr/interruptIQ"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[var(--text-primary)]"
                >
                  GitHub Repository
                </a>
              </li>
              <li>
                <a
                  href="https://github.com/vedant21-ctr/interruptIQ/issues"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[var(--text-primary)]"
                >
                  Issue Tracker
                </a>
              </li>
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
}
