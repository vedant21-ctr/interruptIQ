import crypto from 'crypto';
import { env } from '../config/env';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const FORMAT_VERSION = 'v1';

export interface KeyRing {
  primaryKeyId: string;
  keys: Map<string, Buffer>;
}

function parseHexKey(hex: string, label: string): Buffer {
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(`${label} must be a 64-character hex string (32 bytes).`);
  }
  return Buffer.from(hex, 'hex');
}

export function buildKeyRing(
  primaryKeyId: string = env.TOKEN_ENCRYPTION_KEY_ID,
  primaryKeyHex: string = env.TOKEN_ENCRYPTION_KEY,
  previousKeysRaw: string | undefined = env.TOKEN_ENCRYPTION_PREVIOUS_KEYS
): KeyRing {
  const keys = new Map<string, Buffer>();
  keys.set(primaryKeyId, parseHexKey(primaryKeyHex, 'TOKEN_ENCRYPTION_KEY'));

  if (previousKeysRaw && previousKeysRaw.trim().length > 0) {
    for (const entry of previousKeysRaw.split(',')) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      const [id, hex] = trimmed.split(':');
      if (!id || !hex) {
        throw new Error('TOKEN_ENCRYPTION_PREVIOUS_KEYS entries must have format "keyId:hex".');
      }
      keys.set(id.trim(), parseHexKey(hex.trim(), `TOKEN_ENCRYPTION_PREVIOUS_KEYS[${id}]`));
    }
  }

  return { primaryKeyId, keys };
}

export function isEncryptedToken(value: string | null | undefined): boolean {
  if (!value) return false;
  const parts = value.split(':');
  return parts.length === 5 && parts[0] === FORMAT_VERSION;
}

export function encryptToken(plaintext: string, keyRing: KeyRing = buildKeyRing()): string {
  const key = keyRing.keys.get(keyRing.primaryKeyId);
  if (!key) {
    throw new Error(`Primary encryption key "${keyRing.primaryKeyId}" not found in key ring.`);
  }

  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    FORMAT_VERSION,
    keyRing.primaryKeyId,
    iv.toString('hex'),
    authTag.toString('hex'),
    encrypted.toString('hex'),
  ].join(':');
}

export function decryptToken(encryptedValue: string, keyRing: KeyRing = buildKeyRing()): string {
  const parts = encryptedValue.split(':');
  if (parts.length !== 5 || parts[0] !== FORMAT_VERSION) {
    throw new Error('Invalid encrypted token format; plaintext tokens are not permitted.');
  }

  const [, keyId, ivHex, authTagHex, ciphertextHex] = parts;
  const key = keyRing.keys.get(keyId);
  if (!key) {
    throw new Error(`Unknown encryption key ID "${keyId}".`);
  }

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const ciphertext = Buffer.from(ciphertextHex, 'hex');

  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error('Corrupted encrypted token metadata.');
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}
