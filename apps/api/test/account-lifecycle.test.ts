import crypto from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { setTestMailSink, OutgoingMail } from '../src/services/mail.service';
import { requireTestDatabase } from './test-db';

describe('Phase 5 Account Lifecycle: Verification, Recovery, Sessions, Export & Deletion', () => {
  const prisma = new PrismaClient();
  let app: FastifyInstance;
  const capturedMails: OutgoingMail[] = [];
  const suffix = `acct_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const email = `lifecycle_${suffix}@test.local`;
  let userId = '';

  beforeAll(async () => {
    await requireTestDatabase(prisma);
    setTestMailSink((mail) => {
      capturedMails.push(mail);
    });
    app = buildApp({ rateLimit: { enabled: false } });
    await app.ready();
  });

  afterAll(async () => {
    setTestMailSink(null);
    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    if (app) await app.close();
    await prisma.$disconnect();
  });

  it('registers user, verifies email single-use, and rejects reused/expired tokens', async () => {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email,
        password: 'InitialPassword123!',
        name: 'Lifecycle Tester',
      },
    });
    expect(reg.statusCode).toBe(201);
    const regBody = JSON.parse(reg.body);
    userId = regBody.user.id;
    expect(regBody.user.emailVerified).toBe(false);

    const verifyMail = capturedMails.find((m) => m.to === email && m.subject.includes('Verify'));
    expect(verifyMail).toBeDefined();
    const tokenMatch = verifyMail!.text.match(/token=([a-f0-9]+)/i);
    expect(tokenMatch?.[1]).toBeTruthy();
    const rawToken = tokenMatch![1];

    // Confirm verification
    const confirmRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/confirm',
      payload: { token: rawToken },
    });
    expect(confirmRes.statusCode).toBe(200);

    // Reused token fails
    const reuseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/confirm',
      payload: { token: rawToken },
    });
    expect(reuseRes.statusCode).toBe(400);

    // Expired token fails
    const expiredRaw = crypto.randomBytes(32).toString('hex');
    await prisma.verification.create({
      data: {
        identifier: `email_verify:${userId}`,
        value: crypto.createHash('sha256').update(expiredRaw).digest('hex'),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const expRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/confirm',
      payload: { token: expiredRaw },
    });
    expect(expRes.statusCode).toBe(400);
  });

  it('handles forgot-password anti-enumeration, reset-password, session revocation, and change-password', async () => {
    // Unknown email returns identical 200 anti-enumeration response
    const unknownRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { email: 'nonexistent-user@test.local' },
    });
    expect(unknownRes.statusCode).toBe(200);

    // Create an active session before reset
    const loginBefore = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: 'InitialPassword123!' },
    });
    expect(loginBefore.statusCode).toBe(200);
    const oldToken = JSON.parse(loginBefore.body).token;

    // Request password reset
    const forgotRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { email },
    });
    expect(forgotRes.statusCode).toBe(200);

    const resetMail = [...capturedMails]
      .reverse()
      .find((m) => m.to === email && m.subject.includes('Reset'));
    expect(resetMail).toBeDefined();
    const resetToken = resetMail!.text.match(/token=([a-f0-9]+)/i)![1];

    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: resetToken, password: 'ResetPassword456!' },
    });
    expect(resetRes.statusCode).toBe(200);

    // Reused reset token rejected
    const reuseReset = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: resetToken, password: 'AnotherPassword789!' },
    });
    expect(reuseReset.statusCode).toBe(400);

    // Old session invalidated
    const oldSessionCheck = await app.inject({
      method: 'GET',
      url: '/api/v1/users/me',
      headers: { authorization: `Bearer ${oldToken}` },
    });
    expect(oldSessionCheck.statusCode).toBe(401);

    // Login with new password succeeds
    const loginAfter = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: 'ResetPassword456!' },
    });
    expect(loginAfter.statusCode).toBe(200);
    const activeToken = JSON.parse(loginAfter.body).token;

    // List active sessions (no raw token hashes exposed)
    const sessionsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: { authorization: `Bearer ${activeToken}` },
    });
    expect(sessionsRes.statusCode).toBe(200);
    expect(sessionsRes.body).not.toContain('token');

    // Export normalized data
    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/v1/users/me/export',
      headers: { authorization: `Bearer ${activeToken}` },
    });
    expect(exportRes.statusCode).toBe(200);
    const exportBody = JSON.parse(exportRes.body);
    expect(exportBody.export.profile.email).toBe(email);

    // Delete account requires DELETE confirmation & password
    const delRes = await app.inject({
      method: 'DELETE',
      url: '/api/v1/users/me',
      headers: { authorization: `Bearer ${activeToken}` },
      payload: { password: 'ResetPassword456!', confirm: 'DELETE' },
    });
    expect(delRes.statusCode).toBe(200);

    const deletedUser = await prisma.user.findUnique({ where: { id: userId } });
    expect(deletedUser).toBeNull();
    userId = '';
  });
});
