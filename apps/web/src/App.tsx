import React, { useState, useEffect, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, Cpu, Send, Sliders, AlertTriangle, Lock, UserPlus } from 'lucide-react';

import { EventLog, DecisionLog, CriticEvaluationLog } from './types';
import { apiClient, API_BASE, checkApiHealth, registerUnauthorizedHandler } from './lib/api';
import { Header } from './components/Header';
import { DashboardPage } from './pages/DashboardPage';
import { ContextSimulatorPage } from './pages/ContextSimulatorPage';
import { InjectorPage } from './pages/InjectorPage';
import { DecisionsPage } from './pages/DecisionsPage';
import { FeedbackPage } from './pages/FeedbackPage';
import { MemoryExplorerPage } from './pages/MemoryExplorerPage';
import { SettingsPage } from './pages/SettingsPage';
import { FocusReportPage } from './pages/FocusReportPage';
import { IntegrationsPage } from './pages/IntegrationsPage';

export default function App() {
  // Navigation & Authentication state variables
  const [authenticated, setAuthenticated] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);
  const [activePage, setActivePage] = useState<
    | 'dashboard'
    | 'report'
    | 'integrations'
    | 'context'
    | 'injector'
    | 'decisions'
    | 'feedback'
    | 'memory'
    | 'settings'
  >('dashboard');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Authentication Forms state variables (never prefill credentials)
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');

  // Backend fetched entities
  const [context, setContext] = useState<any>(null);
  const [events, setEvents] = useState<EventLog[]>([]);
  const [decisions, setDecisions] = useState<DecisionLog[]>([]);
  const [feedbackStats, setFeedbackStats] = useState<any>(null);
  const [memories, setMemories] = useState<any[]>([]);

  // Simulation run metrics
  const [lastEvaluatedDecision, setLastEvaluatedDecision] = useState<DecisionLog | null>(null);
  const [lastCritic, setLastCritic] = useState<CriticEvaluationLog | null>(null);

  // Simulator Context customizers parameters
  const [battery, setBattery] = useState(90);
  const [focusLevel, setFocusLevel] = useState(85);
  const [workingMode, setWorkingMode] = useState('deep-work');
  const [activity, setActivity] = useState('coding');
  const [network, setNetwork] = useState('online');
  const [currentTask, setCurrentTask] = useState('Hotfixing auth middleware');
  const [calendarStatus, setCalendarStatus] = useState('focused');
  const [deviceStatus, setDeviceStatus] = useState('active');
  const [manualNotes, setManualNotes] = useState('Operational validation run');

  // Simulator Event injectors parameters
  const [eventSource, setEventSource] = useState('Slack');
  const [eventSender, setEventSender] = useState('Alice (Product Manager)');
  const [eventTitle, setEventTitle] = useState('Launch blocker issue');
  const [eventBody, setEventBody] = useState(
    'The staging server deployment pipeline has failed. Need immediate inspect.'
  );
  const [eventCategory, setEventCategory] = useState('urgent');
  const [eventPriority, setEventPriority] = useState('high');

  // History search query filters parameters
  const [decisionFilter, setDecisionFilter] = useState<'ALL' | 'IMMEDIATE' | 'BATCH' | 'IGNORE'>(
    'ALL'
  );
  const [memorySearch, setMemorySearch] = useState('');
  const [feedbackComment, setFeedbackComment] = useState('');

  const clearSessionState = useCallback(() => {
    setAuthenticated(false);
    setUserEmail(null);
    setContext(null);
    setEvents([]);
    setDecisions([]);
    setFeedbackStats(null);
    setMemories([]);
    setActivePage('dashboard');
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // Clear local UI state even if session is already expired
    }
    clearSessionState();
  }, [clearSessionState]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      clearSessionState();
      setError('Your session has expired. Please sign in again.');
    });
  }, [clearSessionState]);

  // Poll real API health status
  useEffect(() => {
    let active = true;
    const refreshHealth = async () => {
      const ok = await checkApiHealth();
      if (active) setApiHealthy(ok);
    };
    refreshHealth();
    const timer = setInterval(refreshHealth, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // Sync operator dashboard data models from APIs
  const syncPlatformMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      try {
        const ctxRes = await apiClient.get('/context/current');
        setContext(ctxRes.data.context);
        if (ctxRes.data.context) {
          setBattery(ctxRes.data.context.battery);
          setFocusLevel(ctxRes.data.context.focusLevel || 80);
          setWorkingMode(ctxRes.data.context.workingMode || 'deep-work');
          setActivity(ctxRes.data.context.activity);
          setNetwork(ctxRes.data.context.network);
          setCurrentTask(ctxRes.data.context.currentTask || '');
          setCalendarStatus(ctxRes.data.context.calendarStatus || '');
          setDeviceStatus(ctxRes.data.context.deviceStatus || '');
          setManualNotes(ctxRes.data.context.manualNotes || '');
        }
      } catch (err: any) {
        if (err.response?.status !== 404) throw err;
      }

      const eventsRes = await apiClient.get('/events?limit=10');
      setEvents(eventsRes.data.items);

      const decsRes = await apiClient.get('/decision/history?limit=10');
      setDecisions(decsRes.data.items);

      try {
        const feedStatsRes = await apiClient.get('/feedback');
        setFeedbackStats(feedStatsRes.data.analytics);
      } catch {
        // Safe failover
      }

      const memsRes = await apiClient.post('/memory/retrieve', { limit: 10 });
      setMemories(memsRes.data.items);
    } catch (err: any) {
      if (err.response?.status !== 401) {
        setError(err.response?.data?.message || err.message || 'Failed to sync platform telemetry');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  // Check existing HttpOnly cookie session on mount
  useEffect(() => {
    let active = true;
    apiClient
      .get('/users/me')
      .then((res) => {
        if (!active) return;
        setAuthenticated(true);
        setUserEmail(res.data?.user?.email || null);
        return syncPlatformMetrics();
      })
      .catch(() => {
        if (active) setAuthenticated(false);
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [syncPlatformMetrics]);

  // Handle Logins/Registrations
  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = authEmail.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (authMode === 'register') {
      if (authName.trim().length === 0) {
        setError('Operator name is required.');
        return;
      }
      if (authPassword.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
    } else if (authPassword.length === 0) {
      setError('Password is required.');
      return;
    }

    setLoading(true);
    try {
      if (authMode === 'register') {
        const res = await apiClient.post('/auth/register', {
          email: trimmedEmail,
          password: authPassword,
          name: authName.trim(),
        });
        setAuthenticated(true);
        setUserEmail(res.data?.user?.email || trimmedEmail);
        setAuthPassword('');
        await syncPlatformMetrics();
      } else {
        const res = await apiClient.post('/auth/login', {
          email: trimmedEmail,
          password: authPassword,
        });
        setAuthenticated(true);
        setUserEmail(res.data?.user?.email || trimmedEmail);
        setAuthPassword('');
        await syncPlatformMetrics();
      }
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  // Update context custom variables snapshot
  const handleUpdateContext = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) return;
    setLoading(true);
    try {
      const res = await apiClient.patch('/context/current', {
        battery,
        charging: false,
        activity,
        timeOfDay: 'afternoon',
        visibility: 'visible',
        network,
        currentTask,
        focusLevel,
        calendarStatus,
        workingMode,
        deviceStatus,
        manualNotes,
      });
      setContext(res.data.context);
      setError('Context snapshot updated successfully.');
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Failed to update context');
    } finally {
      setLoading(false);
    }
  };

  // Run full simulation pipelines
  const handleInjectEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) return;
    setLoading(true);
    setError(null);
    try {
      const eventRes = await apiClient.post('/events', {
        source: eventSource,
        sender: eventSender,
        title: eventTitle,
        body: eventBody,
        category: eventCategory,
        priority: eventPriority,
      });
      const event = eventRes.data.event;

      const decisionRes = await apiClient.post('/decision/evaluate', {
        eventId: event.id,
      });
      const decision = decisionRes.data.decision;
      setLastEvaluatedDecision(decision);

      const memRes = await apiClient.post('/memory', {
        decisionId: decision.id,
      });

      const criticRes = await apiClient.post('/critic/evaluate', {
        episodeId: memRes.data.episode.id,
        provider: 'mock',
      });
      setLastCritic(criticRes.data.evaluation);

      await syncPlatformMetrics();
      setActivePage('injector');
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Simulation pipeline failed');
    } finally {
      setLoading(false);
    }
  };

  // Submit User Feedback overrides
  const handleFeedback = async (
    decisionId: string,
    action: 'ACCEPTED' | 'OVERRIDDEN' | 'DISMISSED'
  ) => {
    if (!authenticated) return;
    setLoading(true);
    try {
      await apiClient.post('/feedback', {
        decisionId,
        userAction: action,
        comment: feedbackComment || 'Operator simulation feedback override',
      });
      setFeedbackComment('');
      setError('Feedback override registered successfully.');
      await syncPlatformMetrics();
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Failed to submit feedback');
    } finally {
      setLoading(false);
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center">
        <div className="w-6 h-6 rounded-full border-2 border-violet-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  // Render Login state screen
  if (!authenticated) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center font-sans relative">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-violet-600/10 blur-[120px] pointer-events-none" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-fuchsia-600/10 blur-[120px] pointer-events-none" />

        <div className="w-full max-w-md bg-zinc-900/60 border border-zinc-800 rounded-3xl p-8 backdrop-blur-md relative z-10 shadow-2xl">
          <div className="flex justify-center mb-6">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-violet-600 to-fuchsia-600 flex items-center justify-center shadow-lg shadow-violet-500/20">
              <Cpu className="w-6 h-6 text-white" />
            </div>
          </div>

          <div className="text-center mb-8">
            <h1 className="text-2xl font-black tracking-tight text-white">
              Interrupt
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-violet-400 to-fuchsia-400">
                IQ
              </span>
            </h1>
            <p className="text-xs text-zinc-500 mt-1 uppercase tracking-widest font-bold">
              Operator Sign In
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 bg-red-950/60 border border-red-800 text-red-200 text-xs px-4 py-2.5 rounded-xl flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleAuth} className="space-y-4">
            {authMode === 'register' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="text-[10px] uppercase font-bold tracking-wider text-zinc-500 block mb-1"
                >
                  Operator Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full bg-zinc-800/80 border border-zinc-700/50 rounded-xl px-4 py-2.5 text-xs outline-none text-zinc-100"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="text-[10px] uppercase font-bold tracking-wider text-zinc-500 block mb-1"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
                className="w-full bg-zinc-800/80 border border-zinc-700/50 rounded-xl px-4 py-2.5 text-xs outline-none text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="text-[10px] uppercase font-bold tracking-wider text-zinc-500 block mb-1"
              >
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                className="w-full bg-zinc-800/80 border border-zinc-700/50 rounded-xl px-4 py-2.5 text-xs outline-none text-zinc-100"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-4 py-3 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-xs font-bold text-white transition-all hover:scale-[1.02] shadow-lg shadow-violet-500/10"
            >
              {authMode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          <div className="mt-6 pt-6 border-t border-zinc-800/80 text-center text-xs">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setAuthMode(authMode === 'login' ? 'register' : 'login');
              }}
              className="text-zinc-400 hover:text-violet-400 transition-all font-semibold flex items-center justify-center gap-1.5 mx-auto"
            >
              {authMode === 'login' ? (
                <UserPlus className="w-4 h-4" />
              ) : (
                <Lock className="w-4 h-4" />
              )}
              {authMode === 'login'
                ? 'Create new operator account'
                : 'Access existing operator account'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Active dashboard view layout
  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans overflow-x-hidden">
      <div className="fixed top-0 left-0 w-full h-full pointer-events-none z-0">
        <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-violet-900/10 blur-[130px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-fuchsia-900/10 blur-[130px]" />
      </div>

      <Header
        activePage={activePage}
        setActivePage={setActivePage}
        loading={loading}
        sync={syncPlatformMetrics}
        handleLogout={handleLogout}
        authenticated={authenticated}
        apiHealthy={apiHealthy}
      />

      {error && (
        <div className="relative z-10 bg-violet-950/40 border-b border-violet-800/80 text-violet-200 px-6 py-2.5 text-xs font-semibold flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-violet-400" />
            {error}
          </span>
          <button
            onClick={() => setError(null)}
            className="text-zinc-500 hover:text-zinc-300 font-bold"
          >
            ×
          </button>
        </div>
      )}

      {/* Main Grid Workspace */}
      <main className="relative z-10 flex-1 p-6 max-w-7xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Side: Context customizer and quick telemetry */}
        <section className="lg:col-span-4 flex flex-col gap-6">
          <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-3xl p-5 backdrop-blur-sm">
            <h3 className="text-xs font-bold uppercase text-zinc-400 tracking-widest mb-4 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-violet-400" />
              Aggregated Context
            </h3>

            {context ? (
              <div className="space-y-3">
                <div className="flex justify-between items-center bg-zinc-900/80 border border-zinc-850 p-2.5 rounded-xl">
                  <span className="text-[10px] text-zinc-500 uppercase font-black">
                    Focus Score Gauge
                  </span>
                  <span className="text-xs font-bold text-violet-400">
                    {context.focusLevel || 80}/100
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 bg-zinc-900/80 border border-zinc-850 rounded-xl">
                    <span className="text-[9px] text-zinc-500 uppercase font-bold">
                      Working Mode
                    </span>
                    <p className="text-xs text-zinc-200 mt-1 font-semibold capitalize">
                      {context.workingMode || 'Deep work'}
                    </p>
                  </div>
                  <div className="p-2.5 bg-zinc-900/80 border border-zinc-850 rounded-xl">
                    <span className="text-[9px] text-zinc-500 uppercase font-bold">
                      Current Activity
                    </span>
                    <p className="text-xs text-zinc-200 mt-1 font-semibold capitalize">
                      {context.activity}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 bg-zinc-900/80 border border-zinc-850 rounded-xl">
                    <span className="text-[9px] text-zinc-500 uppercase font-bold">
                      Battery Status
                    </span>
                    <p className="text-xs text-zinc-200 mt-1 font-semibold">{context.battery}%</p>
                  </div>
                  <div className="p-2.5 bg-zinc-900/80 border border-zinc-850 rounded-xl">
                    <span className="text-[9px] text-zinc-500 uppercase font-bold">
                      Network Connection
                    </span>
                    <p className="text-xs text-zinc-200 mt-1 font-semibold capitalize">
                      {context.network}
                    </p>
                  </div>
                </div>

                {context.currentTask && (
                  <div className="p-2.5 bg-zinc-900/80 border border-zinc-850 rounded-xl">
                    <span className="text-[9px] text-zinc-500 uppercase font-bold">
                      Current Task Focus
                    </span>
                    <p className="text-xs text-zinc-400 mt-1 font-medium italic">
                      &quot;{context.currentTask}&quot;
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="h-32 bg-zinc-900/30 animate-pulse rounded-2xl flex items-center justify-center">
                <div className="w-4 h-4 rounded-full border border-violet-500 border-t-transparent animate-spin" />
              </div>
            )}
          </div>

          <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-3xl p-5 backdrop-blur-sm">
            <h3 className="text-xs font-bold uppercase text-zinc-400 tracking-widest mb-4 flex items-center gap-2">
              <Send className="w-4 h-4 text-fuchsia-400" />
              Event Simulator Pipeline
            </h3>

            <form onSubmit={handleInjectEvent} className="space-y-4">
              <div>
                <label className="text-[9px] uppercase font-bold tracking-wider text-zinc-500 block mb-1">
                  Notification Source
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={eventSource}
                    onChange={(e) => setEventSource(e.target.value)}
                    className="bg-zinc-800 border border-zinc-750 rounded-lg px-2.5 py-1.5 text-xs outline-none"
                  >
                    <option value="Slack">Slack</option>
                    <option value="Email">Email</option>
                    <option value="GitHub">GitHub</option>
                  </select>
                  <input
                    type="text"
                    value={eventSender}
                    onChange={(e) => setEventSender(e.target.value)}
                    placeholder="Sender"
                    className="bg-zinc-800 border border-zinc-750 rounded-lg px-2.5 py-1.5 text-xs outline-none font-semibold text-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-[9px] uppercase font-bold tracking-wider text-zinc-500 block mb-1">
                  Priority &amp; Category
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={eventPriority}
                    onChange={(e) => setEventPriority(e.target.value)}
                    className="bg-zinc-800 border border-zinc-750 rounded-lg px-2.5 py-1.5 text-xs outline-none"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                  <select
                    value={eventCategory}
                    onChange={(e) => setEventCategory(e.target.value)}
                    className="bg-zinc-800 border border-zinc-750 rounded-lg px-2.5 py-1.5 text-xs outline-none"
                  >
                    <option value="urgent">Urgent</option>
                    <option value="social">Social</option>
                    <option value="development">Development</option>
                    <option value="system">System</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[9px] uppercase font-bold tracking-wider text-zinc-500 block mb-1">
                  Title
                </label>
                <input
                  type="text"
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  className="w-full bg-zinc-800 border border-zinc-750 rounded-lg px-2.5 py-1.5 text-xs outline-none font-semibold text-white"
                />
              </div>

              <div>
                <label className="text-[9px] uppercase font-bold tracking-wider text-zinc-500 block mb-1">
                  Body Message
                </label>
                <textarea
                  value={eventBody}
                  onChange={(e) => setEventBody(e.target.value)}
                  rows={2}
                  className="w-full bg-zinc-800 border border-zinc-750 rounded-lg px-2.5 py-1.5 text-xs outline-none resize-none font-semibold text-white"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-xs font-bold text-white transition-all shadow-md shadow-fuchsia-500/10 flex items-center justify-center gap-1.5"
              >
                <Cpu className="w-4 h-4" />
                Ingest &amp; Run Simulation
              </button>
            </form>
          </div>
        </section>

        {/* Right Side: View Tabs Layout Container */}
        <section className="lg:col-span-8 flex flex-col gap-6 min-h-[500px]">
          <AnimatePresence mode="wait">
            {activePage === 'dashboard' && (
              <motion.div
                key="dashboard"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.15 }}
              >
                <DashboardPage
                  events={events}
                  decisions={decisions}
                  feedbackStats={feedbackStats}
                  memories={memories}
                />
              </motion.div>
            )}

            {activePage === 'report' && (
              <motion.div
                key="report"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.15 }}
              >
                <FocusReportPage authenticated={authenticated} />
              </motion.div>
            )}

            {activePage === 'context' && (
              <motion.div
                key="context"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.15 }}
              >
                <ContextSimulatorPage
                  battery={battery}
                  setBattery={setBattery}
                  focusLevel={focusLevel}
                  setFocusLevel={setFocusLevel}
                  workingMode={workingMode}
                  setWorkingMode={setWorkingMode}
                  activity={activity}
                  setActivity={setActivity}
                  network={network}
                  setNetwork={setNetwork}
                  currentTask={currentTask}
                  setCurrentTask={setCurrentTask}
                  calendarStatus={calendarStatus}
                  setCalendarStatus={setCalendarStatus}
                  deviceStatus={deviceStatus}
                  setDeviceStatus={setDeviceStatus}
                  manualNotes={manualNotes}
                  setManualNotes={setManualNotes}
                  handleUpdateContext={handleUpdateContext}
                  loading={loading}
                />
              </motion.div>
            )}

            {activePage === 'injector' && (
              <motion.div
                key="injector"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.15 }}
              >
                <InjectorPage
                  lastEvaluatedDecision={lastEvaluatedDecision}
                  lastCritic={lastCritic}
                  handleFeedback={handleFeedback}
                  loading={loading}
                />
              </motion.div>
            )}

            {activePage === 'decisions' && (
              <motion.div
                key="decisions"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.15 }}
              >
                <DecisionsPage
                  decisions={decisions}
                  decisionFilter={decisionFilter}
                  setDecisionFilter={setDecisionFilter}
                />
              </motion.div>
            )}

            {activePage === 'feedback' && (
              <motion.div
                key="feedback"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.15 }}
              >
                <FeedbackPage
                  decisions={decisions}
                  feedbackComment={feedbackComment}
                  setFeedbackComment={setFeedbackComment}
                  handleFeedback={handleFeedback}
                />
              </motion.div>
            )}

            {activePage === 'memory' && (
              <motion.div
                key="memory"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.15 }}
              >
                <MemoryExplorerPage
                  memories={memories}
                  memorySearch={memorySearch}
                  setMemorySearch={setMemorySearch}
                />
              </motion.div>
            )}

            {activePage === 'integrations' && (
              <motion.div
                key="integrations"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.15 }}
              >
                <IntegrationsPage />
              </motion.div>
            )}

            {activePage === 'settings' && (
              <motion.div
                key="settings"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.15 }}
              >
                <SettingsPage apiBase={API_BASE} apiHealthy={apiHealthy} userEmail={userEmail} />
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </main>
    </div>
  );
}
