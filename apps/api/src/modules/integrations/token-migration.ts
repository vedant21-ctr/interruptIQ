import { PrismaClient } from '@prisma/client';
import {
  buildKeyRing,
  encryptToken,
  isEncryptedToken,
  KeyRing,
} from '../../services/crypto.service';

export interface TokenMigrationResult {
  scanned: number;
  migrated: number;
  skipped: number;
}

/**
 * Idempotently encrypts any legacy plaintext OAuth tokens in IntegrationConnection.
 */
export async function migratePlaintextIntegrationTokens(
  prisma: PrismaClient,
  keyRing: KeyRing = buildKeyRing()
): Promise<TokenMigrationResult> {
  const connections = await prisma.integrationConnection.findMany({
    select: {
      id: true,
      accessToken: true,
      refreshToken: true,
    },
  });

  let migrated = 0;
  let skipped = 0;

  for (const conn of connections) {
    const needsAccess = Boolean(conn.accessToken && !isEncryptedToken(conn.accessToken));
    const needsRefresh = Boolean(conn.refreshToken && !isEncryptedToken(conn.refreshToken));

    if (!needsAccess && !needsRefresh) {
      skipped++;
      continue;
    }

    await prisma.integrationConnection.update({
      where: { id: conn.id },
      data: {
        ...(needsAccess && conn.accessToken
          ? { accessToken: encryptToken(conn.accessToken, keyRing) }
          : {}),
        ...(needsRefresh && conn.refreshToken
          ? { refreshToken: encryptToken(conn.refreshToken, keyRing) }
          : {}),
      },
    });
    migrated++;
  }

  return {
    scanned: connections.length,
    migrated,
    skipped,
  };
}

if (require.main === module) {
  const prisma = new PrismaClient();
  migratePlaintextIntegrationTokens(prisma)
    .then((res) => {
      console.log('Integration token migration complete:', res);
    })
    .catch((err) => {
      console.error('Integration token migration failed:', err.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
