import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { createTestAuthToken, requireTestDatabase } from './test-db';

describe('Focus Report v2 API & Preferences Integration', () => {
  let app: FastifyInstance;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let tokenA = '';
  let tokenB = '';
  let eventIdA = '';

  const ts = Date.now();

  beforeAll(async () => {
    app = buildApp({ rateLimit: { enabled: false } });
    await app.ready();
    await requireTestDatabase(app.prisma);

    userA = await app.prisma.user.create({
      data: { email: `fr2-a-${ts}@example.com`, name: 'FR2 User A' },
    });
    userB = await app.prisma.user.create({
      data: { email: `fr2-b-${ts}@example.com`, name: 'FR2 User B' },
    });

    tokenA = await createTestAuthToken(app.prisma, userA);
    tokenB = await createTestAuthToken(app.prisma, userB);

    const ev = await app.prisma.event.create({
      data: {
        userId: userA.id,
        source: 'Slack',
        sender: 'colleague',
        title: 'Slack ping',
        body: 'Normalized',
        category: 'social',
        priority: 'medium',
        timestamp: new Date('2026-09-22T10:15:00.000Z'),
        metadata: { channelType: 'dm', mentionType: 'direct', hasUrgencySignal: false },
      },
    });
    eventIdA = ev.id;

    await app.prisma.calendarBlock.create({
      data: {
        userId: userA.id,
        provider: 'google',
        providerEventId: `google:primary:m-${ts}`,
        startAt: new Date('2026-09-22T10:00:00.000Z'),
        endAt: new Date('2026-09-22T11:00:00.000Z'),
        kind: 'meeting',
        isBusy: true,
        attendeeCount: 3,
      },
    });
  });

  afterAll(async () => {
    if (userA?.id) {
      await app.prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
    }
    await app.close();
  });

  it('rejects unauthenticated access to preferences and compare-policies', async () => {
    const r1 = await app.inject({ method: 'GET', url: '/api/v1/focus-report/preferences' });
    expect(r1.statusCode).toBe(401);

    const r2 = await app.inject({ method: 'POST', url: '/api/v1/focus-report/compare-policies' });
    expect(r2.statusCode).toBe(401);
  });

  it('persists and validates user attention preferences (timezone, workingHours, preset)', async () => {
    const badTz = await app.inject({
      method: 'PATCH',
      url: '/api/v1/focus-report/preferences',
      headers: { Authorization: `Bearer ${tokenA}` },
      payload: { timezone: 'Mars/Olympus' },
    });
    expect(badTz.statusCode).toBe(400);

    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/focus-report/preferences',
      headers: { Authorization: `Bearer ${tokenA}` },
      payload: {
        timezone: 'Asia/Kolkata',
        workingDays: [1, 2, 3, 4, 5],
        workingHours: { start: '09:00', end: '18:00' },
        preferredFocusMinutes: 90,
        maximumDelayMinutes: 45,
        recoveryMinutesAssumption: 10,
        defaultPolicyPreset: 'DEEP_FOCUS',
      },
    });
    expect(patchRes.statusCode).toBe(200);

    const getRes = await app.inject({
      method: 'GET',
      url: '/api/v1/focus-report/preferences',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const body = JSON.parse(getRes.body);
    expect(body.isCustomized).toBe(true);
    expect(body.preferences.timezone).toBe('Asia/Kolkata');
    expect(body.preferences.defaultPolicyPreset).toBe('DEEP_FOCUS');
  });

  it('rejects invalid date ranges and generates deterministic reports + policy comparisons', async () => {
    const badRange = await app.inject({
      method: 'POST',
      url: '/api/v1/focus-report/generate',
      headers: { Authorization: `Bearer ${tokenA}` },
      payload: {
        startAt: '2026-09-25T00:00:00.000Z',
        endAt: '2026-09-20T00:00:00.000Z',
      },
    });
    expect(badRange.statusCode).toBe(400);

    const genRes = await app.inject({
      method: 'POST',
      url: '/api/v1/focus-report/generate',
      headers: { Authorization: `Bearer ${tokenA}` },
      payload: {
        startAt: '2026-09-22T00:00:00.000Z',
        endAt: '2026-09-23T00:00:00.000Z',
        preset: 'BALANCED',
      },
    });
    expect(genRes.statusCode).toBe(200);
    const report = JSON.parse(genRes.body).report;
    expect(report.policyVersion).toBe('shadow-v0.2');
    expect(report.metrics.totalInterruptions.value).toBe(1);

    // Cross-user isolation: User B gets 0 interruptions
    const genB = await app.inject({
      method: 'POST',
      url: '/api/v1/focus-report/generate',
      headers: { Authorization: `Bearer ${tokenB}` },
      payload: {
        startAt: '2026-09-22T00:00:00.000Z',
        endAt: '2026-09-23T00:00:00.000Z',
      },
    });
    expect(JSON.parse(genB.body).report.metrics.totalInterruptions.value).toBe(0);

    // Policy comparison
    const cmpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/focus-report/compare-policies',
      headers: { Authorization: `Bearer ${tokenA}` },
      payload: {
        startAt: '2026-09-22T00:00:00.000Z',
        endAt: '2026-09-23T00:00:00.000Z',
      },
    });
    expect(cmpRes.statusCode).toBe(200);
    expect(JSON.parse(cmpRes.body).comparison.comparisons).toHaveLength(3);

    // Extended review verdict
    const revRes = await app.inject({
      method: 'POST',
      url: '/api/v1/focus-report/reviews',
      headers: { Authorization: `Bearer ${tokenA}` },
      payload: {
        reportId: report.id,
        interruptionId: eventIdA,
        verdict: 'HARMFUL_DELAY',
        harmCategory: 'NEEDED_IMMEDIATE_REPLY',
      },
    });
    expect(revRes.statusCode).toBe(201);
  });
});
