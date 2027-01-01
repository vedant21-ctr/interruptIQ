import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { requireTestDatabase } from './test-db';

describe('FocusSession Lifecycle & Isolation', () => {
  const prisma = new PrismaClient();
  let app: FastifyInstance;
  let userAId = '';
  let userBId = '';
  let cookieA = '';
  let cookieB = '';
  const suffix = `fs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  beforeAll(async () => {
    await requireTestDatabase(prisma);
    app = buildApp({ rateLimit: { enabled: false } });
    await app.ready();

    const rA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `fs_a_${suffix}@test.local`,
        password: 'StrongPassword123!',
        name: 'Focus User A',
      },
    });
    userAId = JSON.parse(rA.body).user.id;
    cookieA = String(rA.headers['set-cookie'] || '').split(';')[0];

    await prisma.user.update({
      where: { id: userAId },
      data: {
        attentionPreferences: {
          timezone: 'UTC',
          workingDays: [0, 1, 2, 3, 4, 5, 6],
          workingHours: { start: '00:00', end: '23:59' },
        },
      },
    });

    const rB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `fs_b_${suffix}@test.local`,
        password: 'StrongPassword123!',
        name: 'Focus User B',
      },
    });
    userBId = JSON.parse(rB.body).user.id;
    cookieB = String(rB.headers['set-cookie'] || '').split(';')[0];
  });

  afterAll(async () => {
    const ids = [userAId, userBId].filter(Boolean);
    if (ids.length > 0) await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (app) await app.close();
    await prisma.$disconnect();
  });

  it('starts, prevents concurrent active sessions, enforces ownership, and ends focus sessions', async () => {
    const start1 = await app.inject({
      method: 'POST',
      url: '/api/v1/focus-sessions',
      headers: { cookie: cookieA, 'x-requested-with': 'XMLHttpRequest' },
      payload: { plannedMinutes: 45, label: 'Deep Work 1' },
    });
    expect(start1.statusCode).toBe(201);
    const s1 = JSON.parse(start1.body).session;

    // Starting a second session cancels the first so only one ACTIVE session exists
    const start2 = await app.inject({
      method: 'POST',
      url: '/api/v1/focus-sessions',
      headers: { cookie: cookieA, 'x-requested-with': 'XMLHttpRequest' },
      payload: { plannedMinutes: 60, label: 'Deep Work 2' },
    });
    expect(start2.statusCode).toBe(201);
    const s2 = JSON.parse(start2.body).session;

    const firstRow = await prisma.focusSession.findUnique({ where: { id: s1.id } });
    expect(firstRow?.status).toBe('CANCELLED');

    // User B cannot end User A's session
    const crossEnd = await app.inject({
      method: 'POST',
      url: `/api/v1/focus-sessions/${s2.id}/end`,
      headers: { cookie: cookieB, 'x-requested-with': 'XMLHttpRequest' },
    });
    expect(crossEnd.statusCode).toBe(404);

    // GET reflects active session & focus_block inferred state
    const getRes = await app.inject({
      method: 'GET',
      url: '/api/v1/focus-sessions',
      headers: { cookie: cookieA },
    });
    expect(getRes.statusCode).toBe(200);
    const getBody = JSON.parse(getRes.body);
    expect(getBody.activeSession.id).toBe(s2.id);
    expect(getBody.inferredContext.state).toBe('focus_block');

    // Ending session early marks CANCELLED
    const endRes = await app.inject({
      method: 'POST',
      url: `/api/v1/focus-sessions/${s2.id}/end`,
      headers: { cookie: cookieA, 'x-requested-with': 'XMLHttpRequest' },
    });
    expect(endRes.statusCode).toBe(200);
    expect(JSON.parse(endRes.body).session.status).toBe('CANCELLED');
  });

  it('automatically expires overdue ACTIVE sessions on GET', async () => {
    const overdue = await prisma.focusSession.create({
      data: {
        userId: userBId,
        label: 'Overdue Block',
        plannedMinutes: 30,
        startedAt: new Date(Date.now() - 3600_000),
        plannedEndAt: new Date(Date.now() - 1800_000),
        status: 'ACTIVE',
      },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/focus-sessions',
      headers: { cookie: cookieB },
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).activeSession).toBeNull();

    const updated = await prisma.focusSession.findUnique({ where: { id: overdue.id } });
    expect(updated?.status).toBe('COMPLETED');
  });
});
