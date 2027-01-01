import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../../config/env';
import { BadRequestError, UnauthorizedError } from '../../errors/app-error';
import { cacheService } from '../../services/cache.service';
import {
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

      return reply.status(201).send({
        success: true,
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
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
}
