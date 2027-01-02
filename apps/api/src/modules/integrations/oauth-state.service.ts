import crypto from 'crypto';
import { env } from '../../config/env';
import { BadRequestError, UnauthorizedError } from '../../errors/app-error';
import { cacheService } from '../../services/cache.service';

const OAUTH_STATE_TTL_SECONDS = 600; // 10 minutes
export const OAUTH_STATE_COOKIE_NAME = 'iiq_oauth_state';

export interface OAuthStateRecord {
  userId: string;
  sessionId: string;
  provider: 'slack' | 'google' | 'gmail' | 'linear';
  codeVerifier: string;
  redirectUrl: string;
  createdAt: number;
}

export function generateCodeVerifier(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function computeCodeChallenge(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

export function signOAuthBindingCookie(state: string, sessionId: string): string {
  return crypto.createHmac('sha256', env.JWT_SECRET).update(`${state}:${sessionId}`).digest('hex');
}

export function verifyOAuthBindingCookie(
  cookieSig: string | undefined,
  state: string,
  sessionId: string
): boolean {
  if (!cookieSig) return false;
  const expected = signOAuthBindingCookie(state, sessionId);
  const a = Buffer.from(cookieSig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function validateFrontendRedirectUrl(requestedUrl?: string): string {
  const defaultRedirect = `${env.FRONTEND_URL.replace(/\/$/, '')}/settings`;
  if (!requestedUrl) return defaultRedirect;

  let parsed: URL;
  try {
    parsed = new URL(requestedUrl);
  } catch {
    throw new BadRequestError('Invalid redirect URL');
  }

  const allowedOrigins = new Set<string>([new URL(env.FRONTEND_URL).origin]);
  if (env.ALLOWED_ORIGINS) {
    for (const origin of env.ALLOWED_ORIGINS.split(',')) {
      const trimmed = origin.trim();
      if (!trimmed) continue;
      try {
        allowedOrigins.add(new URL(trimmed).origin);
      } catch {
        // Ignore malformed entries
      }
    }
  }

  if (!allowedOrigins.has(parsed.origin)) {
    throw new BadRequestError('Redirect URL origin is not allowed');
  }

  return parsed.toString();
}

const consumptionLocks = new Map<string, Promise<OAuthStateRecord>>();

export async function createOAuthState(params: {
  userId: string;
  sessionId: string;
  provider: 'slack' | 'google' | 'gmail' | 'linear';
  redirectUrl?: string;
}): Promise<{ state: string; codeChallenge: string; bindingCookieValue: string }> {
  const state = crypto.randomBytes(32).toString('base64url');
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = computeCodeChallenge(codeVerifier);
  const redirectUrl = validateFrontendRedirectUrl(params.redirectUrl);

  const record: OAuthStateRecord = {
    userId: params.userId,
    sessionId: params.sessionId,
    provider: params.provider,
    codeVerifier,
    redirectUrl,
    createdAt: Date.now(),
  };

  await cacheService.set(`oauth:state:${state}`, record, OAUTH_STATE_TTL_SECONDS);

  return {
    state,
    codeChallenge,
    bindingCookieValue: signOAuthBindingCookie(state, params.sessionId),
  };
}

export async function consumeOAuthState(params: {
  state: string;
  provider: 'slack' | 'google' | 'gmail' | 'linear';
  bindingCookie?: string;
}): Promise<OAuthStateRecord> {
  const { state, provider, bindingCookie } = params;
  if (!state || state.length < 16) {
    throw new BadRequestError('Invalid OAuth state parameter');
  }

  // Serialize concurrent callback attempts for the same state token
  const existingLock = consumptionLocks.get(state);
  if (existingLock) {
    await existingLock.catch(() => {});
    throw new UnauthorizedError('OAuth state has already been consumed');
  }

  const consumePromise = (async () => {
    const key = `oauth:state:${state}`;
    const redis = cacheService.getRedisClient();
    let record: OAuthStateRecord | null = null;

    if (redis) {
      // Atomic single-use read-and-delete via Lua script
      const raw = (await redis.eval(
        `local v = redis.call('GET', KEYS[1]); if v then redis.call('DEL', KEYS[1]); end; return v;`,
        1,
        key
      )) as string | null;
      if (raw) {
        record = JSON.parse(raw) as OAuthStateRecord;
      }
    } else {
      record = await cacheService.get<OAuthStateRecord>(key);
      if (record) {
        await cacheService.delete(key);
      }
    }

    if (!record) {
      throw new UnauthorizedError('OAuth state is missing, expired, or already used');
    }

    if (record.provider !== provider) {
      throw new UnauthorizedError('OAuth provider mismatch for state token');
    }

    if (!verifyOAuthBindingCookie(bindingCookie, state, record.sessionId)) {
      throw new UnauthorizedError('OAuth state does not match initiating browser session');
    }

    return record;
  })();

  consumptionLocks.set(state, consumePromise);
  try {
    return await consumePromise;
  } finally {
    consumptionLocks.delete(state);
  }
}
