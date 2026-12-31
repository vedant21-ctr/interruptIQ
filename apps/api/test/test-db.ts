import { PrismaClient } from '@prisma/client';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../src/config/env';
import { JWT_ALGORITHM, JWT_AUDIENCE, JWT_ISSUER } from '../src/modules/auth/auth.middleware';

export function assertSafeTestDatabase(
  databaseUrl: string | undefined = process.env.DATABASE_URL
): void {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not configured for test execution.');
  }

  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL.');
  }

  const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();
  const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  const isTestDbName =
    dbName.includes('test') || (Boolean(process.env.CI) && dbName === 'interruptiq');

  if (!isLocalHost || !isTestDbName) {
    throw new Error(
      `Refusing to run integration tests against non-test database "${dbName}" on host "${parsed.hostname}".`
    );
  }
}

export async function isDatabaseAvailable(prisma: PrismaClient): Promise<boolean> {
  try {
    assertSafeTestDatabase();
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

export async function requireTestDatabase(prisma: PrismaClient): Promise<void> {
  assertSafeTestDatabase();
  await prisma.$queryRaw`SELECT 1`;
}

export async function createTestAuthToken(
  prisma: PrismaClient,
  user: { id: string; email: string }
): Promise<string> {
  const sessionId = crypto.randomUUID();
  const tokenHash = crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex');

  await prisma.session.create({
    data: {
      id: sessionId,
      userId: user.id,
      token: tokenHash,
      expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
    },
  });

  return jwt.sign({ userId: user.id, email: user.email, sid: sessionId }, env.JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: 12 * 60 * 60,
    jwtid: sessionId,
  });
}
