import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';

describe('Phase 10C: VS Code Device Pairing, Scoped Auth, Heartbeats & Privacy', () => {
  let app: FastifyInstance;
  let userAId: string;
  let userACookie: string;
  let userBCookie: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'VS Code User A',
        email: `vscode-a-${Date.now()}@example.com`,
        password: 'StrongPassword!123',
      },
    });
    expect(regA.statusCode).toBe(201);
    userAId = regA.json().user.id;
    userACookie = regA.headers['set-cookie'] as string;

    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'VS Code User B',
        email: `vscode-b-${Date.now()}@example.com`,
        password: 'StrongPassword!123',
      },
    });
    expect(regB.statusCode).toBe(201);
    userBCookie = regB.headers['set-cookie'] as string;
  });

  afterAll(async () => {
    await app.close();
  });

  it('completes secure device pairing, enforces polling secret, single-use, and scoped device auth', async () => {
    // 1. Create pairing challenge
    const chRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair/challenge',
      payload: {
        deviceName: 'Test MacBook',
        extensionVersion: '0.1.0',
        requestedScopes: ['context:write', 'focus:read'],
      },
    });
    expect(chRes.statusCode).toBe(201);
    const { challengeCode, pollingSecret, verificationUrl } = chRes.json();
    expect(verificationUrl).toContain(`/app/integrations?pair=${challengeCode}`);

    // Polling while PENDING returns PENDING
    const pendingRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair/complete',
      payload: { challengeCode, pollingSecret },
    });
    expect(pendingRes.statusCode).toBe(200);
    expect(pendingRes.json().status).toBe('PENDING');

    // Wrong polling secret rejected
    const badSecretRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair/complete',
      payload: { challengeCode, pollingSecret: 'wrong-secret-0123456789abcdef' },
    });
    expect(badSecretRes.statusCode).toBe(403);

    // Unauthenticated approval rejected
    const unauthApprove = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair/approve',
      payload: { challengeCode },
    });
    expect(unauthApprove.statusCode).toBe(401);

    // Authenticated approval by User A succeeds
    const approveRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair/approve',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { challengeCode },
    });
    expect(approveRes.statusCode).toBe(200);

    // Duplicate/concurrent approval rejected
    const dupApprove = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair/approve',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { challengeCode },
    });
    expect(dupApprove.statusCode).toBe(409);

    // Complete pairing once
    const completeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair/complete',
      payload: { challengeCode, pollingSecret },
    });
    expect(completeRes.statusCode).toBe(200);
    const { deviceId, deviceToken } = completeRes.json();
    expect(deviceToken).toMatch(/^iiq_dev_/);

    // Reused completion rejected
    const reuseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair/complete',
      payload: { challengeCode, pollingSecret },
    });
    expect(reuseRes.statusCode).toBe(409);

    // Device token CANNOT access user account endpoints (strict separation!)
    const userMeWithDevice = await app.inject({
      method: 'GET',
      url: '/api/v1/users/me/export',
      headers: { authorization: `Bearer ${deviceToken}` },
    });
    expect(userMeWithDevice.statusCode).toBe(401);

    // Device heartbeat accepted & replay/invalid sequence rejected
    const hb1 = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/heartbeat',
      headers: { authorization: `Bearer ${deviceToken}` },
      payload: {
        contextState: 'DEBUGGING',
        windowFocused: true,
        isDebugging: true,
        isTaskRunning: false,
        recentEditCount: 2,
        lastInteractionAt: new Date().toISOString(),
        sequence: 1,
        clientTimestamp: new Date().toISOString(),
        extensionVersion: '0.1.0',
      },
    });
    expect(hb1.statusCode).toBe(200);

    // Replay sequence 1 -> 409
    const hbReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/heartbeat',
      headers: { authorization: `Bearer ${deviceToken}` },
      payload: {
        contextState: 'DEBUGGING',
        windowFocused: true,
        isDebugging: true,
        isTaskRunning: false,
        recentEditCount: 0,
        lastInteractionAt: new Date().toISOString(),
        sequence: 1,
        clientTimestamp: new Date().toISOString(),
        extensionVersion: '0.1.0',
      },
    });
    expect(hbReplay.statusCode).toBe(409);

    // Extra/sensitive fields rejected by strict schema
    const hbSensitive = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/heartbeat',
      headers: { authorization: `Bearer ${deviceToken}` },
      payload: {
        contextState: 'EDITING',
        windowFocused: true,
        isDebugging: false,
        isTaskRunning: false,
        recentEditCount: 1,
        lastInteractionAt: new Date().toISOString(),
        sequence: 2,
        clientTimestamp: new Date().toISOString(),
        extensionVersion: '0.1.0',
        filePath: '/secret/path.ts',
      },
    });
    expect(hbSensitive.statusCode).toBe(400);

    // Cross-user isolation: User B cannot see or revoke User A's device
    const userBList = await app.inject({
      method: 'GET',
      url: '/api/v1/devices',
      headers: { cookie: userBCookie },
    });
    expect(userBList.statusCode).toBe(200);
    expect(userBList.json().devices).toHaveLength(0);

    const userBRevoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/devices/${deviceId}`,
      headers: { cookie: userBCookie, origin: 'http://localhost:5173' },
    });
    expect(userBRevoke.statusCode).toBe(404);

    // Privacy disable pauses device and blocks heartbeats
    const privOff = await app.inject({
      method: 'PATCH',
      url: '/api/v1/privacy/preferences',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { vscodeContextSharingEnabled: false },
    });
    expect(privOff.statusCode).toBe(200);

    const hbWhilePaused = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/heartbeat',
      headers: { authorization: `Bearer ${deviceToken}` },
      payload: {
        contextState: 'EDITING',
        windowFocused: true,
        isDebugging: false,
        isTaskRunning: false,
        recentEditCount: 1,
        lastInteractionAt: new Date().toISOString(),
        sequence: 2,
        clientTimestamp: new Date().toISOString(),
        extensionVersion: '0.1.0',
      },
    });
    expect(hbWhilePaused.statusCode).toBe(403);

    // Export includes device metadata without credentialHash
    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/v1/users/me/export',
      headers: { cookie: userACookie },
    });
    expect(exportRes.statusCode).toBe(200);
    expect(exportRes.json().export.devices).toHaveLength(1);
    expect(exportRes.json().export.devices[0].credentialHash).toBeUndefined();

    // Revoking device takes effect immediately
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/devices/${deviceId}`,
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
    });
    expect(revokeRes.statusCode).toBe(200);

    const stateAfterRevoke = await app.inject({
      method: 'GET',
      url: '/api/v1/devices/state',
      headers: { authorization: `Bearer ${deviceToken}` },
    });
    expect(stateAfterRevoke.statusCode).toBe(401);
  });

  it('rejects expired pairing challenges', async () => {
    const expired = await app.prisma.devicePairingChallenge.create({
      data: {
        challengeCode: `exp-${Date.now()}`,
        pollingSecretHash: '0'.repeat(64),
        deviceName: 'Expired Box',
        extensionVersion: '0.1.0',
        requestedScopes: ['context:write'],
        status: 'PENDING',
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const approveExpired = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair/approve',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { challengeCode: expired.challengeCode },
    });
    expect(approveExpired.statusCode).toBe(400);
  });
});
