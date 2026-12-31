import { FastifyReply, FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { UnauthorizedError } from '../../errors/app-error';
import { cacheService } from '../../services/cache.service';

export const JWT_ALGORITHM = 'HS256' as const;
export const JWT_ISSUER = 'interrupt-iq-api';
export const JWT_AUDIENCE = 'interrupt-iq-web';
export const SESSION_COOKIE_NAME = 'iiq_token';

export interface JwtPayload {
  userId: string;
  email: string;
  sid: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: {
      id: string;
      email: string;
      name: string;
      sessionId: string;
    };
  }
}

export function extractCookieToken(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

export function extractAuthToken(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    if (token.length > 0) return token;
  }
  return extractCookieToken(request.headers.cookie, SESSION_COOKIE_NAME);
}

export async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
  const token = extractAuthToken(request);
  if (!token) {
    throw new UnauthorizedError('Authentication token missing or invalid');
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: [JWT_ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    }) as JwtPayload;

    if (!decoded.userId || !decoded.sid) {
      throw new UnauthorizedError('Invalid or expired authentication token');
    }

    const isRevoked = await cacheService.get<boolean>(`session:revoked:${decoded.sid}`);
    if (isRevoked) {
      throw new UnauthorizedError('Session has been revoked');
    }

    const session = await request.server.prisma.session.findUnique({
      where: { id: decoded.sid },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            deletedAt: true,
          },
        },
      },
    });

    if (
      !session ||
      session.userId !== decoded.userId ||
      session.expiresAt <= new Date() ||
      !session.user ||
      session.user.deletedAt
    ) {
      throw new UnauthorizedError('Session expired or invalid');
    }

    request.user = {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      sessionId: session.id,
    };
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw error;
    }
    throw new UnauthorizedError('Invalid or expired authentication token');
  }
}
