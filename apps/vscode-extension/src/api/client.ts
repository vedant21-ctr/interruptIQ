import {
  DeviceHeartbeatPayload,
  DeviceStateResponse,
  PairingChallengeResponse,
  PairingCompleteResponse,
} from '../types';

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: 'UNAUTHORIZED' | 'FORBIDDEN' | 'RATE_LIMITED' | 'NETWORK' | 'API_ERROR',
    message: string,
    readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export function validateServerBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid InterruptIQ server URL: "${rawUrl}"`);
  }

  const isLocal =
    parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';

  if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
    throw new Error(
      'InterruptIQ server URL must use HTTPS (HTTP is allowed only for localhost development).'
    );
  }

  return parsed.toString().replace(/\/$/, '');
}

export class InterruptIqApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(baseUrl: string, timeoutMs = 10_000) {
    this.baseUrl = validateServerBaseUrl(baseUrl);
    this.timeoutMs = timeoutMs;
  }

  private async request<T>(
    path: string,
    init: RequestInit & { deviceToken?: string } = {}
  ): Promise<T> {
    const { deviceToken, headers, ...rest } = init;
    const reqHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(headers as Record<string, string>),
    };
    if (deviceToken) {
      reqHeaders.Authorization = `Bearer ${deviceToken}`;
    }

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        ...rest,
        headers: reqHeaders,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err: any) {
      throw new ApiClientError(0, 'NETWORK', err?.message || 'Network request failed');
    }

    if (res.status === 401) {
      throw new ApiClientError(401, 'UNAUTHORIZED', 'Device credential expired or revoked.');
    }
    if (res.status === 403) {
      const body = (await res.json().catch(() => ({}))) as any;
      throw new ApiClientError(403, 'FORBIDDEN', body?.message || 'Device request forbidden.');
    }
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get('retry-after')) || 30;
      throw new ApiClientError(429, 'RATE_LIMITED', 'Rate limit exceeded.', retryAfter);
    }

    const body = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      throw new ApiClientError(
        res.status,
        'API_ERROR',
        body?.message || `API request failed (${res.status})`
      );
    }

    return body as T;
  }

  async createPairingChallenge(params: {
    deviceName: string;
    extensionVersion: string;
    requestedScopes: string[];
  }): Promise<PairingChallengeResponse> {
    return this.request<PairingChallengeResponse>('/api/v1/devices/pair/challenge', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async completePairing(
    challengeCode: string,
    pollingSecret: string
  ): Promise<PairingCompleteResponse> {
    return this.request<PairingCompleteResponse>('/api/v1/devices/pair/complete', {
      method: 'POST',
      body: JSON.stringify({ challengeCode, pollingSecret }),
    });
  }

  async sendHeartbeat(
    deviceToken: string,
    payload: DeviceHeartbeatPayload
  ): Promise<{ accepted: boolean; serverTimestamp: string }> {
    return this.request<{ accepted: boolean; serverTimestamp: string }>(
      '/api/v1/devices/heartbeat',
      {
        method: 'POST',
        deviceToken,
        body: JSON.stringify(payload),
      }
    );
  }

  async getDeviceState(deviceToken: string): Promise<DeviceStateResponse> {
    return this.request<DeviceStateResponse>('/api/v1/devices/state', {
      method: 'GET',
      deviceToken,
    });
  }

  async disconnectDevice(deviceToken: string): Promise<void> {
    await this.request('/api/v1/devices/disconnect', {
      method: 'POST',
      deviceToken,
      body: JSON.stringify({}),
    });
  }
}
