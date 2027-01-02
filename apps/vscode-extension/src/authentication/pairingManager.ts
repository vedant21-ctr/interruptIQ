import os from 'os';
import { InterruptIqApiClient } from '../api/client';
import { DeviceSecretStorage } from '../storage/secretStorage';
import { ConnectionUiState, DeviceCredentials } from '../types';

export interface PairingCallbacks {
  openExternalUrl: (url: string) => Thenable<boolean>;
  onStatusChange?: (status: ConnectionUiState, detail?: string) => void;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
}

export class PairingManager {
  constructor(
    private readonly client: InterruptIqApiClient,
    private readonly storage: DeviceSecretStorage,
    private readonly extensionVersion: string
  ) {}

  async startPairing(callbacks: PairingCallbacks): Promise<DeviceCredentials> {
    callbacks.onStatusChange?.('CONNECTING', 'Requesting pairing challenge...');

    const deviceName = `VS Code (${os.hostname()})`;
    const challenge = await this.client.createPairingChallenge({
      deviceName,
      extensionVersion: this.extensionVersion,
      requestedScopes: ['context:write', 'focus:read'],
    });

    await callbacks.openExternalUrl(challenge.verificationUrl);

    const pollIntervalMs = callbacks.pollIntervalMs ?? 2000;
    const maxAttempts = callbacks.maxPollAttempts ?? 150; // 5 minutes at 2s

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      const res = await this.client.completePairing(
        challenge.challengeCode,
        challenge.pollingSecret
      );

      if (res.status === 'COMPLETED' && res.deviceToken && res.deviceId && res.expiresAt) {
        const creds: DeviceCredentials = {
          deviceId: res.deviceId,
          deviceToken: res.deviceToken,
          deviceName: res.deviceName || deviceName,
          expiresAt: res.expiresAt,
        };
        await this.storage.saveCredentials(creds);
        callbacks.onStatusChange?.('CONNECTED', `Connected as ${creds.deviceName}`);
        return creds;
      }
    }

    callbacks.onStatusChange?.('DISCONNECTED', 'Pairing timed out');
    throw new Error('Device pairing timed out before approval was completed in browser.');
  }

  async disconnect(): Promise<void> {
    const creds = await this.storage.getCredentials();
    if (creds) {
      await this.client.disconnectDevice(creds.deviceToken).catch(() => {});
    }
    await this.storage.clearCredentials();
  }
}
