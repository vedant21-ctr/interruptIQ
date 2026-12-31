import { useEffect, useState } from 'react';
import { Settings as SettingsIcon, CheckCircle, AlertTriangle, Shield } from 'lucide-react';
import { apiClient } from '../lib/api';

interface PrivacyPreferences {
  integrationCollectionEnabled: boolean;
  analysisPaused: boolean;
  aiProcessingEnabled: boolean;
  retentionDays: number | null;
  retentionEnforced: boolean;
}

interface SettingsPageProps {
  apiBase: string;
  apiHealthy: boolean | null;
  userEmail?: string | null;
}

export function SettingsPage({ apiBase, apiHealthy, userEmail }: SettingsPageProps) {
  const [prefs, setPrefs] = useState<PrivacyPreferences | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient
      .get('/privacy/preferences')
      .then((res) => {
        if (active && res.data?.preferences) {
          setPrefs(res.data.preferences);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const togglePreference = async (
    key: 'integrationCollectionEnabled' | 'analysisPaused' | 'aiProcessingEnabled'
  ) => {
    if (!prefs || saving) return;
    setSaving(true);
    try {
      const nextVal = !prefs[key];
      const res = await apiClient.patch('/privacy/preferences', { [key]: nextVal });
      if (res.data?.preferences) {
        setPrefs(res.data.preferences);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-zinc-900/40 border border-zinc-800 rounded-3xl p-6 space-y-6">
      <div>
        <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-2 flex items-center gap-2">
          <SettingsIcon className="w-4 h-4 text-zinc-400" />
          System &amp; Security Settings
        </h3>
        <p className="text-[11px] text-zinc-500">
          Inspect API connectivity, session security, and privacy controls.
        </p>
      </div>

      <div className="space-y-4">
        <div className="p-4 bg-zinc-900/80 border border-zinc-850 rounded-2xl flex justify-between items-center text-xs">
          <div>
            <span className="font-bold text-zinc-300">API Endpoint Base</span>
            <p className="text-[10px] text-zinc-500 mt-0.5">
              Configured API route prefix for platform requests
            </p>
          </div>
          <span className="font-mono text-zinc-400">{apiBase}</span>
        </div>

        <div className="p-4 bg-zinc-900/80 border border-zinc-850 rounded-2xl flex justify-between items-center text-xs">
          <div>
            <span className="font-bold text-zinc-300">Fastify Server State</span>
            <p className="text-[10px] text-zinc-500 mt-0.5">Live /health probe status</p>
          </div>
          {apiHealthy === null ? (
            <span className="text-amber-400 font-bold">Checking...</span>
          ) : apiHealthy ? (
            <span className="text-emerald-400 font-bold flex items-center gap-1.5">
              <CheckCircle className="w-4 h-4" />
              Connected
            </span>
          ) : (
            <span className="text-rose-400 font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" />
              Unreachable
            </span>
          )}
        </div>

        <div className="p-4 bg-zinc-900/80 border border-zinc-850 rounded-2xl flex justify-between items-center text-xs">
          <div>
            <span className="font-bold text-zinc-300">Operator Session</span>
            <p className="text-[10px] text-zinc-500 mt-0.5">
              {userEmail ? `Signed in as ${userEmail}` : 'Protected via HttpOnly session cookie'}
            </p>
          </div>
          <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">
            HttpOnly Cookie Active
          </span>
        </div>
      </div>

      {prefs && (
        <div className="pt-4 border-t border-zinc-800/80 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-widest text-zinc-400 flex items-center gap-2">
            <Shield className="w-4 h-4 text-violet-400" />
            Privacy Controls
          </h4>

          <label className="p-3 bg-zinc-900/80 border border-zinc-850 rounded-xl flex justify-between items-center text-xs cursor-pointer">
            <div>
              <span className="font-semibold text-zinc-200">Integration Data Collection</span>
              <p className="text-[10px] text-zinc-500">
                Disabling pauses all connected Slack and Google Calendar syncs
              </p>
            </div>
            <input
              type="checkbox"
              checked={prefs.integrationCollectionEnabled}
              disabled={saving}
              onChange={() => togglePreference('integrationCollectionEnabled')}
              className="accent-violet-500"
            />
          </label>

          <label className="p-3 bg-zinc-900/80 border border-zinc-850 rounded-xl flex justify-between items-center text-xs cursor-pointer">
            <div>
              <span className="font-semibold text-zinc-200">Pause Automated Analysis</span>
              <p className="text-[10px] text-zinc-500">
                Prevents new AI critic evaluations while paused
              </p>
            </div>
            <input
              type="checkbox"
              checked={prefs.analysisPaused}
              disabled={saving}
              onChange={() => togglePreference('analysisPaused')}
              className="accent-violet-500"
            />
          </label>

          <label className="p-3 bg-zinc-900/80 border border-zinc-850 rounded-xl flex justify-between items-center text-xs cursor-pointer">
            <div>
              <span className="font-semibold text-zinc-200">External AI Processing</span>
              <p className="text-[10px] text-zinc-500">
                Allow OpenAI/Ollama critic calls (mock evaluations remain local)
              </p>
            </div>
            <input
              type="checkbox"
              checked={prefs.aiProcessingEnabled}
              disabled={saving}
              onChange={() => togglePreference('aiProcessingEnabled')}
              className="accent-violet-500"
            />
          </label>

          <p className="text-[10px] text-zinc-500">
            Scheduled data retention purge is planned for a future release (not yet enforced).
          </p>
        </div>
      )}
    </div>
  );
}
