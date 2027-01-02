import { DeviceCredentials } from '../types';

export interface SecretStorageLike {
  get(key: string): Thenable<string | undefined>;
  store(key: string, value: string): Thenable<void>;
  delete(key: string): Thenable<void>;
}

const CREDENTIALS_SECRET_KEY = 'interruptiq.deviceCredentials';

export class DeviceSecretStorage {
  constructor(private readonly storage: SecretStorageLike) {}

  async getCredentials(): Promise<DeviceCredentials | null> {
    const raw = await this.storage.get(CREDENTIALS_SECRET_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as DeviceCredentials;
      if (parsed && typeof parsed.deviceToken === 'string' && typeof parsed.deviceId === 'string') {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  async saveCredentials(creds: DeviceCredentials): Promise<void> {
    await this.storage.store(CREDENTIALS_SECRET_KEY, JSON.stringify(creds));
  }

  async clearCredentials(): Promise<void> {
    await this.storage.delete(CREDENTIALS_SECRET_KEY);
  }
}
