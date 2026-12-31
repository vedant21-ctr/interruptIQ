import { PrismaClient } from '@prisma/client';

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
