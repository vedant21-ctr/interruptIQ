import { useState, useEffect, useCallback } from 'react';
import { apiClient, API_BASE } from '../lib/api';

export interface LogEntry {
  id: string;
  type: string;
  decision: string;
  time: Date;
}

export interface GraphDataPoint {
  time: string;
  ignored: number;
  delayed: number;
  notified: number;
}

export interface EventLog {
  id: string;
  source: string;
  sender: string;
  title: string;
  body: string;
  category: string;
  priority: string;
  createdAt: string;
}

export interface DecisionLog {
  id: string;
  eventId: string;
  decision: string;
  reason: string;
  confidence: number;
  signalsUsed: string[];
  explanation: {
    narrative: string;
  } | null;
  createdAt: string;
}

export interface MemoryEpisodeLog {
  id: string;
  decisionType: string;
  explanation: string;
  confidence: number;
  outcome: string;
  createdAt: string;
}

export interface CriticEvaluationLog {
  id: string;
  episodeId: string;
  verdict: string;
  confidence: number;
  explanation: string;
  strengths: string[];
  weaknesses: string[];
  suggestedRuleChanges: any[];
  createdAt: string;
}

export function useRealtimeData() {
  const [authenticated, setAuthenticated] = useState<boolean>(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Core entities state
  const [context, setContext] = useState<any>(null);
  const [events, setEvents] = useState<EventLog[]>([]);
  const [decisions, setDecisions] = useState<DecisionLog[]>([]);
  const [memories, setMemories] = useState<any[]>([]);
  const [critics, setCritics] = useState<CriticEvaluationLog[]>([]);

  // Simulation pipeline state
  const [simEvent, setSimEvent] = useState<EventLog | null>(null);
  const [simDecision, setSimDecision] = useState<DecisionLog | null>(null);
  const [simMemory, setSimMemory] = useState<any | null>(null);
  const [simCritic, setSimCritic] = useState<CriticEvaluationLog | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await apiClient.get('/users/me');
      setAuthenticated(true);

      const ctxRes = await apiClient.get('/context/current');
      setContext(ctxRes.data.context);

      const eventsRes = await apiClient.get('/events?limit=5');
      setEvents(eventsRes.data.items);

      const decsRes = await apiClient.get('/decision/history?limit=5');
      setDecisions(decsRes.data.items);

      const memsRes = await apiClient.post('/memory/retrieve', { limit: 5 });
      setMemories(memsRes.data.items);

      const criticsRes = await apiClient.get('/critic/history?limit=5');
      setCritics(criticsRes.data.items);
    } catch (err: any) {
      setAuthenticated(false);
      setError(err.response?.data?.message || err.message || 'Failed to sync platform metrics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Update context snapshot signals
  const updateContext = async (signals: {
    battery: number;
    activity: string;
    workingMode: string;
    focusLevel: number;
    network: string;
  }) => {
    if (!authenticated) return;
    setError(null);
    try {
      const res = await apiClient.patch('/context/current', {
        battery: signals.battery,
        charging: false,
        activity: signals.activity,
        timeOfDay: 'afternoon',
        visibility: 'visible',
        network: signals.network,
        focusLevel: signals.focusLevel,
        workingMode: signals.workingMode,
      });
      setContext(res.data.context);
      return res.data.context;
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Failed to update context');
    }
  };

  // Run full simulated pipeline (Ingest → Evaluate → Embed → Criticize)
  const triggerSimulation = async (eventParams: {
    source: string;
    sender: string;
    title: string;
    body: string;
    category: string;
    priority: string;
  }) => {
    if (!authenticated) return;
    setLoading(true);
    setError(null);
    try {
      const eventRes = await apiClient.post('/events', eventParams);
      const ingestedEvent = eventRes.data.event;
      setSimEvent(ingestedEvent);

      const decisionRes = await apiClient.post('/decision/evaluate', {
        eventId: ingestedEvent.id,
      });
      const evaluatedDecision = decisionRes.data.decision;
      setSimDecision(evaluatedDecision);

      const memoryRes = await apiClient.post('/memory', {
        decisionId: evaluatedDecision.id,
      });
      const memoryEpisode = memoryRes.data.episode;

      const retrievalRes = await apiClient.post('/memory/retrieve', {
        category: ingestedEvent.category,
        eventSource: ingestedEvent.source,
        decisionType: evaluatedDecision.decision,
        targetConfidence: evaluatedDecision.confidence,
        limit: 3,
      });
      setSimMemory({
        episode: memoryEpisode,
        similar: retrievalRes.data.items,
      });

      const criticRes = await apiClient.post('/critic/evaluate', {
        episodeId: memoryEpisode.id,
        provider: 'mock',
      });
      setSimCritic(criticRes.data.evaluation);

      await fetchData();
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Simulation pipeline failed');
    } finally {
      setLoading(false);
    }
  };

  return {
    apiBase: API_BASE,
    authenticated,
    loading,
    error,
    context,
    events,
    decisions,
    memories,
    critics,
    simEvent,
    simDecision,
    simMemory,
    simCritic,
    updateContext,
    triggerSimulation,
    sync: () => authenticated && fetchData(),
  };
}
