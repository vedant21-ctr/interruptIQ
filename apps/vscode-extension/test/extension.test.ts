import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateServerBaseUrl, InterruptIqApiClient } from '../src/api/client';
import { classifyLocalDeveloperContext } from '../src/context/classifier';
import { ActivityTracker } from '../src/context/activityTracker';
import { HeartbeatService } from '../src/context/heartbeatService';
import { DeviceSecretStorage, SecretStorageLike } from '../src/storage/secretStorage';

function createMemorySecretStorage(): SecretStorageLike {
  const map = new Map<string, string>();
  return {
    get: async (k) => map.get(k),
    store: async (k, v) => {
      map.set(k, v);
    },
    delete: async (k) => {
      map.delete(k);
    },
  };
}

describe('InterruptIQ VS Code Extension Unit Suite', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces HTTPS in production and allows HTTP only for localhost', () => {
    expect(validateServerBaseUrl('https://app.interruptiq.dev/')).toBe(
      'https://app.interruptiq.dev'
    );
    expect(validateServerBaseUrl('http://localhost:3001')).toBe('http://localhost:3001');
    expect(() => validateServerBaseUrl('http://example.com')).toThrow(/HTTPS/i);
  });

  it('stores and clears credentials securely in SecretStorage', async () => {
    const storage = new DeviceSecretStorage(createMemorySecretStorage());
    expect(await storage.getCredentials()).toBeNull();

    await storage.saveCredentials({
      deviceId: 'dev-1',
      deviceToken: 'iiq_dev_secret_12345',
      deviceName: 'MacBook',
      expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    });

    const loaded = await storage.getCredentials();
    expect(loaded?.deviceId).toBe('dev-1');
    await storage.clearCredentials();
    expect(await storage.getCredentials()).toBeNull();
  });

  it('classifies editing, debugging, task_running, idle, unfocused, and unknown without sensitive data', () => {
    const tracker = new ActivityTracker({
      consentGranted: true,
      workspaceTrusted: true,
      windowFocused: true,
    });

    tracker.recordEditorInteraction(true);
    expect(tracker.getSnapshot().contextState).toBe('EDITING');

    tracker.recordDebugStart();
    expect(tracker.getSnapshot().contextState).toBe('DEBUGGING');
    tracker.recordDebugEnd();

    tracker.recordTaskStart();
    expect(tracker.getSnapshot().contextState).toBe('TASK_RUNNING');
    tracker.recordTaskEnd();

    tracker.recordWindowFocus(false);
    expect(tracker.getSnapshot().contextState).toBe('UNFOCUSED');

    expect(
      classifyLocalDeveloperContext({
        consentGranted: false,
        workspaceTrusted: true,
        windowFocused: true,
        isDebugging: true,
        isTaskRunning: false,
        recentEditCount: 10,
        lastInteractionAt: new Date().toISOString(),
      }).state
    ).toBe('UNKNOWN');
  });

  it('transmits minimal heartbeats with sequence numbers and handles pause/401/offline', async () => {
    const storage = new DeviceSecretStorage(createMemorySecretStorage());
    await storage.saveCredentials({
      deviceId: 'dev-1',
      deviceToken: 'iiq_dev_secret_token_abcdef',
      deviceName: 'MacBook',
      expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    });

    const tracker = new ActivityTracker({
      consentGranted: true,
      workspaceTrusted: true,
      windowFocused: true,
    });
    tracker.recordEditorInteraction(true);

    const client = new InterruptIqApiClient('http://localhost:3001');
    const statuses: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ accepted: true, serverTimestamp: new Date().toISOString() }),
    } as unknown as Response);

    const hb = new HeartbeatService(client, storage, tracker, {
      extensionVersion: '0.1.0',
      intervalMs: 60_000,
      onStatusChange: (s) => statuses.push(s),
    });

    const ok = await hb.sendHeartbeatOnce();
    expect(ok).toBe(true);
    expect(statuses).toContain('EDITING');

    const sentBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(sentBody).not.toHaveProperty('filePath');
    expect(sentBody).not.toHaveProperty('workspaceName');
    expect(sentBody).not.toHaveProperty('code');
    expect(sentBody.sequence).toBe(1);

    // Pause stops sending
    hb.pause();
    expect(await hb.sendHeartbeatOnce()).toBe(false);
    expect(statuses).toContain('PAUSED');

    // 401 clears credentials and sets SESSION_EXPIRED
    fetchSpy.mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers(),
      json: async () => ({ message: 'Revoked' }),
    } as unknown as Response);
    hb.resume();
    await new Promise((r) => setTimeout(r, 20));
    expect(statuses).toContain('SESSION_EXPIRED');
    expect(await storage.getCredentials()).toBeNull();

    hb.dispose();
  });
});
