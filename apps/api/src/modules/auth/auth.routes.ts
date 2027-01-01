import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../../config/env';
import { BadRequestError, UnauthorizedError } from '../../errors/app-error';
import { cacheService } from '../../services/cache.service';
import { mailService } from '../../services/mail.service';
import {
  authenticate,
  extractAuthToken,
  JWT_ALGORITHM,
  JWT_AUDIENCE,
  JWT_ISSUER,
  JwtPayload,
  SESSION_COOKIE_NAME,
} from './auth.middleware';

const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

const RegisterSchema = z.object({
  email: z.string().email().max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(128, 'Password must be at most 128 characters long')
    .refine((val) => Buffer.byteLength(val, 'utf8') <= 72, {
      message: 'Password must not exceed 72 UTF-8 bytes',
    }),
  name: z.string().trim().min(1, 'Name is required').max(120),
});

const LoginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
});

const PasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .refine((val) => Buffer.byteLength(val, 'utf8') <= 72, {
    message: 'Password must not exceed 72 UTF-8 bytes',
  });

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function buildSessionCookie(token: string, maxAgeSeconds: number): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (env.NODE_ENV === 'production') {
    parts.push('Secure');
  }
  return parts.join('; ');
}

async function createUserSession(
  fastify: FastifyInstance,
  request: FastifyRequest,
  user: { id: string; email: string }
): Promise<string> {
  const sessionId = crypto.randomUUID();
  const sessionTokenHash = crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex');

  await fastify.prisma.session.create({
    data: {
      id: sessionId,
      userId: user.id,
      token: sessionTokenHash,
      expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
      ipAddress: request.ip,
      userAgent:
        typeof request.headers['user-agent'] === 'string'
          ? request.headers['user-agent'].slice(0, 512)
          : null,
    },
  });

  return jwt.sign({ userId: user.id, email: user.email, sid: sessionId }, env.JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: SESSION_TTL_SECONDS,
    jwtid: sessionId,
  });
}

function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.header('Set-Cookie', buildSessionCookie(token, SESSION_TTL_SECONDS));
}

export async function authRoutes(fastify: FastifyInstance) {
  // POST /api/v1/auth/register
  fastify.post(
    '/register',
    {
      schema: {
        description: 'Register a new user account',
        tags: ['Authentication'],
        body: {
          type: 'object',
          required: ['email', 'password', 'name'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string', minLength: 8 },
            name: { type: 'string' },
          },
        },
        response: {
          201: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              token: { type: 'string' },
              user: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  email: { type: 'string' },
                  name: { type: 'string' },
                  emailVerified: { type: 'boolean' },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const bodyParsed = RegisterSchema.safeParse(request.body);
      if (!bodyParsed.success) {
        throw new BadRequestError('Validation failed', bodyParsed.error.format());
      }

      const email = bodyParsed.data.email.trim().toLowerCase();
      const { password, name } = bodyParsed.data;

      const existingUser = await fastify.prisma.user.findUnique({
        where: { email },
      });

      if (existingUser) {
        throw new BadRequestError('Email already registered');
      }

      const salt = await bcrypt.genSalt(12);
      const hashedPassword = await bcrypt.hash(password, salt);

      const user = await fastify.prisma.$transaction(async (tx: any) => {
        const newUser = await tx.user.create({
          data: { email, name },
        });

        await tx.account.create({
          data: {
            userId: newUser.id,
            accountId: email,
            providerId: 'credential',
            password: hashedPassword,
          },
        });

        return newUser;
      });

      const token = await createUserSession(fastify, request, user);
      setSessionCookie(reply, token);

      // Dispatch email verification if mail delivery is configured (or test sink in test mode)
      if (mailService.isConfigured() || env.NODE_ENV === 'test') {
        const rawVerifyToken = crypto.randomBytes(32).toString('hex');
        await fastify.prisma.verification.create({
          data: {
            identifier: `email_verify:${user.id}`,
            value: hashToken(rawVerifyToken),
            expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
          },
        });
        await mailService.sendVerificationEmail(user.email, rawVerifyToken).catch(() => {});
      }

      return reply.status(201).send({
        success: true,
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          emailVerified: user.emailVerified,
        },
      });
    }
  );

  // POST /api/v1/auth/login
  fastify.post(
    '/login',
    {
      schema: {
        description: 'Authenticate user credentials and return JWT access token',
        tags: ['Authentication'],
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string' },
          },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              token: { type: 'string' },
              user: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  email: { type: 'string' },
                  name: { type: 'string' },
                  emailVerified: { type: 'boolean' },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const bodyParsed = LoginSchema.safeParse(request.body);
      if (!bodyParsed.success) {
        throw new BadRequestError('Validation failed', bodyParsed.error.format());
      }

      const email = bodyParsed.data.email.trim().toLowerCase();
      const { password } = bodyParsed.data;

      const user = await fastify.prisma.user.findUnique({
        where: { email },
      });

      if (!user || user.deletedAt) {
        throw new UnauthorizedError('Invalid email or password');
      }

      const account = await fastify.prisma.account.findFirst({
        where: {
          userId: user.id,
          providerId: 'credential',
        },
      });

      if (!account || !account.password) {
        throw new UnauthorizedError('Invalid email or password');
      }

      const passwordMatch = await bcrypt.compare(password, account.password);
      if (!passwordMatch) {
        throw new UnauthorizedError('Invalid email or password');
      }

      const token = await createUserSession(fastify, request, user);
      setSessionCookie(reply, token);

      return reply.status(200).send({
        success: true,
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          emailVerified: user.emailVerified,
        },
      });
    }
  );

  // POST /api/v1/auth/logout
  fastify.post(
    '/logout',
    {
      schema: {
        description: 'Logout and revoke current session',
        tags: ['Authentication'],
        response: {
          200: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              message: { type: 'string' },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const token = extractAuthToken(request);
      if (token) {
        try {
          const decoded = jwt.verify(token, env.JWT_SECRET, {
            algorithms: [JWT_ALGORITHM],
            issuer: JWT_ISSUER,
            audience: JWT_AUDIENCE,
          }) as JwtPayload;

          if (decoded.sid) {
            await fastify.prisma.session.deleteMany({
              where: { id: decoded.sid },
            });
            await cacheService.set(`session:revoked:${decoded.sid}`, true, SESSION_TTL_SECONDS);
          }
        } catch {
          // Proceed to clear cookie even if token is already expired/invalid
        }
      }

      reply.header('Set-Cookie', buildSessionCookie('', 0));
      return reply.status(200).send({
        success: true,
        message: 'Logged out successfully',
      });
    }
  );

  // POST /api/v1/auth/verify-email/request - Request/resend verification email
  fastify.post('/verify-email/request', { preHandler: [authenticate] }, async (request, reply) => {
    const user = await fastify.prisma.user.findUnique({
      where: { id: request.user.id },
      select: { id: true, email: true, emailVerified: true },
    });
    if (!user) throw new UnauthorizedError('User not found');
    if (user.emailVerified) {
      return reply.send({ success: true, message: 'Email address is already verified.' });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);

    await fastify.prisma.$transaction(async (tx: any) => {
      await tx.verification.deleteMany({ where: { identifier: `email_verify:${user.id}` } });
      await tx.verification.create({
        data: {
          identifier: `email_verify:${user.id}`,
          value: tokenHash,
          expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
        },
      });
    });

    await mailService.sendVerificationEmail(user.email, rawToken);
    return reply.send({
      success: true,
      message: 'Verification email sent. Please check your inbox.',
    });
  });

  // POST /api/v1/auth/verify-email/confirm - Consume single-use verification token
  fastify.post('/verify-email/confirm', async (request, reply) => {
    const parsed = z.object({ token: z.string().min(16) }).safeParse(request.body);
    if (!parsed.success) {
      throw new BadRequestError('Invalid verification token');
    }

    const tokenHash = hashToken(parsed.data.token);
    const record = await fastify.prisma.verification.findFirst({
      where: {
        identifier: { startsWith: 'email_verify:' },
        value: tokenHash,
      },
    });

    if (!record || record.expiresAt <= new Date()) {
      throw new BadRequestError('Verification token is invalid or has expired');
    }

    const userId = record.identifier.replace('email_verify:', '');
    await fastify.prisma.$transaction(async (tx: any) => {
      await tx.user.update({
        where: { id: userId },
        data: { emailVerified: true },
      });
      await tx.verification.deleteMany({
        where: { identifier: record.identifier },
      });
    });

    return reply.send({ success: true, message: 'Email address verified successfully.' });
  });

  // POST /api/v1/auth/forgot-password - Request password recovery link (anti-enumeration)
  fastify.post('/forgot-password', async (request, reply) => {
    const parsed = z.object({ email: z.string().email().max(254) }).safeParse(request.body);
    if (!parsed.success) {
      throw new BadRequestError('Valid email address is required');
    }

    if (!mailService.isConfigured() && env.NODE_ENV === 'production') {
      await mailService.sendMail({ to: '', subject: '', text: '', html: '' }); // Throws 503 EmailServiceUnavailable
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = await fastify.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, deletedAt: true },
    });

    if (user && !user.deletedAt) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = hashToken(rawToken);
      await fastify.prisma.$transaction(async (tx: any) => {
        await tx.verification.deleteMany({ where: { identifier: `pwreset:${user.id}` } });
        await tx.verification.create({
          data: {
            identifier: `pwreset:${user.id}`,
            value: tokenHash,
            expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes
          },
        });
      });
      await mailService.sendPasswordResetEmail(user.email, rawToken);
    }

    return reply.send({
      success: true,
      message: 'If an account with that email exists, a password reset link has been sent.',
    });
  });

  // POST /api/v1/auth/reset-password - Consume single-use reset token and revoke all sessions
  fastify.post('/reset-password', async (request, reply) => {
    const parsed = z
      .object({
        token: z.string().min(16),
        password: PasswordSchema,
      })
      .safeParse(request.body);
    if (!parsed.success) {
      throw new BadRequestError('Invalid password reset request', parsed.error.format());
    }

    const tokenHash = hashToken(parsed.data.token);
    const record = await fastify.prisma.verification.findFirst({
      where: {
        identifier: { startsWith: 'pwreset:' },
        value: tokenHash,
      },
    });

    if (!record || record.expiresAt <= new Date()) {
      throw new BadRequestError('Password reset token is invalid or has expired');
    }

    const userId = record.identifier.replace('pwreset:', '');
    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(parsed.data.password, salt);

    const existingSessions = await fastify.prisma.session.findMany({
      where: { userId },
      select: { id: true },
    });

    await fastify.prisma.$transaction(async (tx: any) => {
      await tx.account.updateMany({
        where: { userId, providerId: 'credential' },
        data: { password: hashedPassword },
      });
      await tx.verification.deleteMany({ where: { identifier: `pwreset:${userId}` } });
      await tx.session.deleteMany({ where: { userId } });
    });

    for (const s of existingSessions) {
      await cacheService.set(`session:revoked:${s.id}`, true, SESSION_TTL_SECONDS).catch(() => {});
    }

    reply.header('Set-Cookie', buildSessionCookie('', 0));
    return reply.send({
      success: true,
      message: 'Password has been reset. Please sign in with your new password.',
    });
  });

  // POST /api/v1/auth/change-password - Change password while authenticated
  fastify.post('/change-password', { preHandler: [authenticate] }, async (request, reply) => {
    const parsed = z
      .object({
        currentPassword: z.string().min(1),
        newPassword: PasswordSchema,
      })
      .safeParse(request.body);
    if (!parsed.success) {
      throw new BadRequestError('Invalid password change parameters', parsed.error.format());
    }

    const userId = request.user.id;
    const account = await fastify.prisma.account.findFirst({
      where: { userId, providerId: 'credential' },
    });
    if (!account || !account.password) {
      throw new UnauthorizedError('Credential account not found');
    }

    const valid = await bcrypt.compare(parsed.data.currentPassword, account.password);
    if (!valid) {
      throw new UnauthorizedError('Current password is incorrect');
    }

    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(parsed.data.newPassword, salt);

    const otherSessions = await fastify.prisma.session.findMany({
      where: { userId, id: { not: request.user.sessionId } },
      select: { id: true },
    });

    await fastify.prisma.$transaction(async (tx: any) => {
      await tx.account.update({
        where: { id: account.id },
        data: { password: hashedPassword },
      });
      await tx.session.deleteMany({
        where: { userId, id: { not: request.user.sessionId } },
      });
    });

    for (const s of otherSessions) {
      await cacheService.set(`session:revoked:${s.id}`, true, SESSION_TTL_SECONDS).catch(() => {});
    }

    return reply.send({
      success: true,
      message: 'Password updated and other active sessions revoked.',
    });
  });

  // GET /api/v1/auth/sessions - List active sessions for current user (no secrets exposed)
  fastify.get('/sessions', { preHandler: [authenticate] }, async (request, reply) => {
    const sessions = await fastify.prisma.session.findMany({
      where: {
        userId: request.user.id,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return reply.send({
      success: true,
      sessions: sessions.map((s) => ({
        ...s,
        current: s.id === request.user.sessionId,
      })),
    });
  });

  // DELETE /api/v1/auth/sessions/:id - Revoke a specific session owned by user
  fastify.delete('/sessions/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const deleted = await fastify.prisma.session.deleteMany({
      where: { id, userId: request.user.id },
    });
    if (deleted.count > 0) {
      await cacheService.set(`session:revoked:${id}`, true, SESSION_TTL_SECONDS).catch(() => {});
    }
    return reply.send({ success: true, revoked: deleted.count > 0 });
  });

  // POST /api/v1/auth/sessions/revoke-others - Revoke all other active sessions
  fastify.post(
    '/sessions/revoke-others',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const otherSessions = await fastify.prisma.session.findMany({
        where: { userId: request.user.id, id: { not: request.user.sessionId } },
        select: { id: true },
      });

      await fastify.prisma.session.deleteMany({
        where: { userId: request.user.id, id: { not: request.user.sessionId } },
      });

      for (const s of otherSessions) {
        await cacheService
          .set(`session:revoked:${s.id}`, true, SESSION_TTL_SECONDS)
          .catch(() => {});
      }

      return reply.send({ success: true, revokedCount: otherSessions.length });
    }
  );
}
