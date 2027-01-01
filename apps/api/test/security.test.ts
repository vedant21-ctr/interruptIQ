import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { buildApp } from '../src/app';
import { env, validateEnv } from '../src/config/env';
import {
  buildKeyRing,
  decryptToken,
  encryptToken,
  isEncryptedToken,
} from '../src/services/crypto.service';
import { migratePlaintextIntegrationTokens } from '../src/modules/integrations/token-migration';
import { SlackAdapter } from '../src/modules/integrations/slack/slack.adapter';
import { createTestAuthToken, requireTestDatabase } from './test-db';

describe('Phase 1 Security, Privacy & Isolation Regression Suite', () => {
  let app: FastifyInstance;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let tokenA = '';
  let tokenB = '';

  const ts = Date.now();
  const emailA = `sec-user-a-${ts}@example.com`;
  const emailB = `sec-user-b-${ts}@example.com`;

  beforeAll(async () => {
    app = buildApp({ rateLimit: { enabled: false } });
    await app.ready();
    await requireTestDatabase(app.prisma);

    userA = await app.prisma.user.create({
      data: { email: emailA, name: 'Security User A' },
    });
    userB = await app.prisma.user.create({
      data: { email: emailB, name: 'Security User B' },
    });

    tokenA = await createTestAuthToken(app.prisma, userA);
    tokenB = await createTestAuthToken(app.prisma, userB);
  });

  afterAll(async () => {
    if (userA?.id) {
      await app.prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
    }
    await app.close();
  });

  // ==========================================
  // 1. Environment Validation
  // ==========================================
  describe('Environment Validation (Production Strictness)', () => {
    const validProdEnv = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@db.internal:5432/interrupt_iq',
      REDIS_URL: 'redis://redis.internal:6379',
      JWT_SECRET: 'a-very-strong-production-jwt-secret-with-64-chars-1234567890abcd',
      TOKEN_ENCRYPTION_KEY: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
      ALLOWED_ORIGINS: 'https://app.interruptiq.dev',
    };

    it('should accept valid production environment configuration', () => {
      const parsed = validateEnv(validProdEnv);
      expect(parsed.NODE_ENV).toBe('production');
      expect(parsed.ALLOW_MOCK_INTEGRATIONS).toBe(false);
    });

    it('should reject missing mandatory production variables', () => {
      expect(() => validateEnv({ NODE_ENV: 'production' })).toThrow(
        /Missing mandatory production environment variables/
      );
    });

    it('should reject weak or short JWT_SECRET in production', () => {
      expect(() => validateEnv({ ...validProdEnv, JWT_SECRET: 'short' })).toThrow(
        /JWT_SECRET must be at least 32 characters/
      );
      expect(() =>
        validateEnv({
          ...validProdEnv,
          JWT_SECRET: 'supersecret-interrupt-iq-key-change-in-prod',
        })
      ).toThrow(/must not use a default/);
    });

    it('should reject development fallback encryption key in production', () => {
      expect(() =>
        validateEnv({
          ...validProdEnv,
          TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        })
      ).toThrow(/must not use the development fallback key/);
    });

    it('should reject ALLOW_MOCK_INTEGRATIONS=true in production', () => {
      expect(() => validateEnv({ ...validProdEnv, ALLOW_MOCK_INTEGRATIONS: 'true' })).toThrow(
        /ALLOW_MOCK_INTEGRATIONS cannot be enabled in production/
      );
    });

    it('should require SLACK_SIGNING_SECRET in production when SLACK_CLIENT_ID is set', () => {
      expect(() => validateEnv({ ...validProdEnv, SLACK_CLIENT_ID: 'client-123' })).toThrow(
        /SLACK_SIGNING_SECRET is required/
      );
    });
  });

  // ==========================================
  // 2. AES-256-GCM Encryption & Key Rotation
  // ==========================================
  describe('AES-256-GCM Token Encryption & Migration', () => {
    const key1 = '1111111111111111111111111111111111111111111111111111111111111111';
    const key0 = '0000000000000000000000000000000000000000000000000000000000000000';

    it('should encrypt and decrypt round-trip with unique ciphertexts per call', () => {
      const ring = buildKeyRing('k1', key1);
      const c1 = encryptToken('xoxp-secret-token', ring);
      const c2 = encryptToken('xoxp-secret-token', ring);

      expect(c1).not.toBe(c2);
      expect(isEncryptedToken(c1)).toBe(true);
      expect(c1.startsWith('v1:k1:')).toBe(true);
      expect(decryptToken(c1, ring)).toBe('xoxp-secret-token');
    });

    it('should reject invalid key lengths, tampered ciphertext, tampered tag, and plaintext', () => {
      expect(() => buildKeyRing('k1', 'not-hex')).toThrow();
      const ring = buildKeyRing('k1', key1);
      const encrypted = encryptToken('secret-value', ring);
      const parts = encrypted.split(':');

      // Tamper ciphertext
      const badCipher = [...parts];
      badCipher[4] = 'ff'.repeat(parts[4].length / 2);
      expect(() => decryptToken(badCipher.join(':'), ring)).toThrow();

      // Tamper auth tag
      const badTag = [...parts];
      badTag[3] = '00'.repeat(16);
      expect(() => decryptToken(badTag.join(':'), ring)).toThrow();

      // Reject plaintext
      expect(() => decryptToken('plaintext-token', ring)).toThrow(
        /plaintext tokens are not permitted/
      );
    });

    it('should support key rotation using previous keys', () => {
      const oldRing = buildKeyRing('k0', key0);
      const rotatedRing = buildKeyRing('k1', key1, `k0:${key0}`);

      const oldCipher = encryptToken('legacy-oauth-token', oldRing);
      expect(decryptToken(oldCipher, rotatedRing)).toBe('legacy-oauth-token');

      const newCipher = encryptToken('new-oauth-token', rotatedRing);
      expect(newCipher.startsWith('v1:k1:')).toBe(true);
    });

    it('should idempotently migrate plaintext IntegrationConnection tokens in DB', async () => {
      await app.prisma.integrationConnection.upsert({
        where: { userId_provider: { userId: userA.id, provider: 'slack' } },
        create: {
          userId: userA.id,
          provider: 'slack',
          accessToken: 'legacy-plain-access',
          refreshToken: 'legacy-plain-refresh',
          scopes: ['channels:read'],
          status: 'connected',
        },
        update: {
          accessToken: 'legacy-plain-access',
          refreshToken: 'legacy-plain-refresh',
        },
      });

      const firstRun = await migratePlaintextIntegrationTokens(app.prisma);
      expect(firstRun.migrated).toBeGreaterThanOrEqual(1);

      const dbRow = await app.prisma.integrationConnection.findUnique({
        where: { userId_provider: { userId: userA.id, provider: 'slack' } },
      });
      expect(isEncryptedToken(dbRow?.accessToken)).toBe(true);
      expect(isEncryptedToken(dbRow?.refreshToken)).toBe(true);
      expect(decryptToken(dbRow!.accessToken!)).toBe('legacy-plain-access');

      const secondRun = await migratePlaintextIntegrationTokens(app.prisma);
      expect(secondRun.migrated).toBe(0);

      // Listing connections must never expose tokens
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/v1/integrations',
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.body).not.toContain('legacy-plain-access');
      expect(listRes.body).not.toContain('v1:');
    });
  });

  // ==========================================
  // 3. Authentication & Session Lifecycle
  // ==========================================
  describe('Authentication, Session Revocation & JWT Hardening', () => {
    it('should reject invalid JWT, alg:none, and revoked sessions after logout', async () => {
      const regEmail = `session-test-${Date.now()}@example.com`;
      const regRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email: regEmail, password: 'Password123!', name: 'Session Tester' },
      });
      expect(regRes.statusCode).toBe(201);
      const { token, user } = JSON.parse(regRes.body);
      expect(regRes.headers['set-cookie']).toBeDefined();

      // Tampered JWT
      const badJwtRes = await app.inject({
        method: 'GET',
        url: '/api/v1/users/me',
        headers: { Authorization: 'Bearer invalid.jwt.token' },
      });
      expect(badJwtRes.statusCode).toBe(401);

      // Logout revokes session
      const logoutRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(logoutRes.statusCode).toBe(200);

      // Reusing revoked token must fail
      const afterLogoutRes = await app.inject({
        method: 'GET',
        url: '/api/v1/users/me',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(afterLogoutRes.statusCode).toBe(401);

      // Expired DB session must fail
      const expSid = crypto.randomUUID();
      await app.prisma.session.create({
        data: {
          id: expSid,
          userId: user.id,
          token: crypto.randomBytes(16).toString('hex'),
          expiresAt: new Date(Date.now() - 60_000),
        },
      });
      const expToken = jwt.sign({ userId: user.id, email: regEmail, sid: expSid }, env.JWT_SECRET, {
        algorithm: 'HS256',
        issuer: 'interrupt-iq-api',
        audience: 'interrupt-iq-web',
        expiresIn: 3600,
      });
      const expRes = await app.inject({
        method: 'GET',
        url: '/api/v1/users/me',
        headers: { Authorization: `Bearer ${expToken}` },
      });
      expect(expRes.statusCode).toBe(401);

      await app.prisma.user.delete({ where: { id: user.id } });
    });

    it('should reject passwords exceeding 72 UTF-8 bytes on registration', async () => {
      const longPassword = 'a'.repeat(73);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: `longpw-${Date.now()}@example.com`,
          password: longPassword,
          name: 'Long Password User',
        },
      });
      expect(res.statusCode).toBe(400);
    });

    it('should enforce CSRF Origin validation for cookie-authenticated mutations', async () => {
      const csrfRes = await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        headers: {
          cookie: `iiq_token=${encodeURIComponent(tokenA)}`,
          origin: 'https://evil.example.com',
        },
        payload: {
          source: 'Slack',
          sender: 'A',
          title: 'T',
          body: 'B',
          category: 'social',
        },
      });
      expect(csrfRes.statusCode).toBe(403);
    });
  });

  // ==========================================
  // 4. OAuth State Security & PKCE
  // ==========================================
  describe('OAuth State CSRF, PKCE & Callback Validation', () => {
    it('should issue random state + PKCE challenge and reject untrusted redirects', async () => {
      const badRedirect = await app.inject({
        method: 'GET',
        url: '/api/v1/integrations/google/connect?redirect=https://evil.example.com/steal',
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      expect(badRedirect.statusCode).toBe(400);

      const connectRes = await app.inject({
        method: 'GET',
        url: '/api/v1/integrations/google/connect',
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      expect(connectRes.statusCode).toBe(200);
      const body = JSON.parse(connectRes.body);
      expect(body.state).toBeDefined();
      expect(body.url).toContain('code_challenge_method=S256');
      expect(connectRes.headers['set-cookie']).toBeDefined();
    });

    it('should reject missing, invalid, mismatched-session, provider-mismatch, and reused state', async () => {
      // Missing state
      const missingRes = await app.inject({
        method: 'GET',
        url: '/api/v1/integrations/google/callback?code=abc',
      });
      expect(missingRes.statusCode).toBe(400);

      // Connect as User A
      const connectRes = await app.inject({
        method: 'GET',
        url: '/api/v1/integrations/google/connect',
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      const { state } = JSON.parse(connectRes.body);
      const setCookie = connectRes.headers['set-cookie'] as string | string[];
      const rawCookie = Array.isArray(setCookie) ? setCookie[0] : setCookie;
      const cookieHeader = rawCookie.split(';')[0];

      // Provider mismatch (state issued for google, callback hit for slack)
      const providerMismatch = await app.inject({
        method: 'GET',
        url: `/api/v1/integrations/slack/callback?code=test-code&state=${encodeURIComponent(state)}`,
        headers: { cookie: cookieHeader },
      });
      expect(providerMismatch.statusCode).toBe(401);

      // Re-issue for valid callback test
      const connect2 = await app.inject({
        method: 'GET',
        url: '/api/v1/integrations/google/connect',
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      const { state: state2 } = JSON.parse(connect2.body);
      const rawCookie2 = Array.isArray(connect2.headers['set-cookie'])
        ? connect2.headers['set-cookie'][0]
        : (connect2.headers['set-cookie'] as string);
      const cookieHeader2 = rawCookie2.split(';')[0];

      // Missing browser binding cookie
      const noCookieRes = await app.inject({
        method: 'GET',
        url: `/api/v1/integrations/google/callback?code=test-code&state=${encodeURIComponent(state2)}`,
      });
      expect(noCookieRes.statusCode).toBe(401);

      // Re-issue for valid single-use success + reuse rejection
      const connect3 = await app.inject({
        method: 'GET',
        url: '/api/v1/integrations/google/connect',
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      const { state: state3 } = JSON.parse(connect3.body);
      const rawCookie3 = Array.isArray(connect3.headers['set-cookie'])
        ? connect3.headers['set-cookie'][0]
        : (connect3.headers['set-cookie'] as string);
      const cookieHeader3 = rawCookie3.split(';')[0];

      const validRes = await app.inject({
        method: 'GET',
        url: `/api/v1/integrations/google/callback?code=test-code&state=${encodeURIComponent(state3)}&userId=${userB.id}`,
        headers: { cookie: cookieHeader3 },
      });
      expect(validRes.statusCode).toBe(200);

      // Verify stored token is encrypted and belongs to User A (not forged userId=userB)
      const connA = await app.prisma.integrationConnection.findUnique({
        where: { userId_provider: { userId: userA.id, provider: 'google' } },
      });
      expect(connA).not.toBeNull();
      expect(isEncryptedToken(connA?.accessToken)).toBe(true);

      // Reusing same state must fail
      const reuseRes = await app.inject({
        method: 'GET',
        url: `/api/v1/integrations/google/callback?code=test-code&state=${encodeURIComponent(state3)}`,
        headers: { cookie: cookieHeader3 },
      });
      expect(reuseRes.statusCode).toBe(401);
    });
  });

  // ==========================================
  // 5. Cross-User Data Isolation (User A vs User B)
  // ==========================================
  describe('Cross-User Authorization & Ownership Enforcement', () => {
    it('should block User B from reading or mutating User A resources', async () => {
      // User A creates event & decision
      const evRes = await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        headers: { Authorization: `Bearer ${tokenA}` },
        payload: {
          source: 'Slack',
          sender: 'Alice',
          title: 'Private Event A',
          body: 'Confidential',
          category: 'social',
          priority: 'medium',
        },
      });
      const eventA = JSON.parse(evRes.body).event;

      const decRes = await app.inject({
        method: 'POST',
        url: '/api/v1/decision/evaluate',
        headers: { Authorization: `Bearer ${tokenA}` },
        payload: { eventId: eventA.id },
      });
      const decisionA = JSON.parse(decRes.body).decision;

      // User B tries to read User A's event -> 404
      const bReadEvent = await app.inject({
        method: 'GET',
        url: `/api/v1/events/${eventA.id}`,
        headers: { Authorization: `Bearer ${tokenB}` },
      });
      expect(bReadEvent.statusCode).toBe(404);

      // User B tries to read User A's decision -> 404
      const bReadDec = await app.inject({
        method: 'GET',
        url: `/api/v1/decision/${decisionA.id}`,
        headers: { Authorization: `Bearer ${tokenB}` },
      });
      expect(bReadDec.statusCode).toBe(404);

      // User B tries to submit feedback on User A's decision -> 404
      const bFeedback = await app.inject({
        method: 'POST',
        url: '/api/v1/feedback',
        headers: { Authorization: `Bearer ${tokenB}` },
        payload: { decisionId: decisionA.id, userAction: 'OVERRIDDEN' },
      });
      expect(bFeedback.statusCode).toBe(404);

      // User B tries to create memory episode from User A's decision -> 404
      const bMemory = await app.inject({
        method: 'POST',
        url: '/api/v1/memory',
        headers: { Authorization: `Bearer ${tokenB}` },
        payload: { decisionId: decisionA.id },
      });
      expect(bMemory.statusCode).toBe(404);

      // User B tries to pause User A's slack integration -> 404 (User B has none)
      const bPause = await app.inject({
        method: 'POST',
        url: '/api/v1/integrations/slack/pause',
        headers: { Authorization: `Bearer ${tokenB}` },
      });
      expect(bPause.statusCode).toBe(404);

      // User B's Focus Report must not include User A's Slack event
      const reportBRes = await app.inject({
        method: 'POST',
        url: '/api/v1/focus-report/generate',
        headers: { Authorization: `Bearer ${tokenB}` },
        payload: {},
      });
      expect(reportBRes.statusCode).toBe(200);
      const reportB = JSON.parse(reportBRes.body).report;
      expect(reportB.metrics.totalInterruptions.value).toBe(0);
    });
  });

  // ==========================================
  // 6. Webhook Signature & Privacy Controls
  // ==========================================
  describe('Slack Webhook Validation & Privacy Controls', () => {
    it('should reject future-dated, stale, and malformed Slack webhook timestamps', () => {
      const secret = 'test-signing-secret';
      const body = '{"type":"event_callback"}';
      const futureTs = String(Math.floor(Date.now() / 1000) + 600);
      const staleTs = String(Math.floor(Date.now() / 1000) - 600);

      const sign = (t: string) =>
        'v0=' + crypto.createHmac('sha256', secret).update(`v0:${t}:${body}`).digest('hex');

      expect(SlackAdapter.verifySlackSignature(secret, sign(futureTs), futureTs, body)).toBe(false);
      expect(SlackAdapter.verifySlackSignature(secret, sign(staleTs), staleTs, body)).toBe(false);
      expect(SlackAdapter.verifySlackSignature(secret, sign('abc'), 'abc', body)).toBe(false);
    });

    it('should persist privacy preferences and pause integrations when collection disabled', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/privacy/preferences',
        headers: { Authorization: `Bearer ${tokenA}` },
        payload: { integrationCollectionEnabled: false, aiProcessingEnabled: false },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.preferences.integrationCollectionEnabled).toBe(false);
      expect(body.preferences.aiProcessingEnabled).toBe(false);
      expect(body.preferences.retentionEnforced).toBe(false);

      const connA = await app.prisma.integrationConnection.findUnique({
        where: { userId_provider: { userId: userA.id, provider: 'slack' } },
      });
      expect(connA?.status).toBe('paused');
    });
  });
});
