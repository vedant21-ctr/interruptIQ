import crypto from 'crypto';
import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { aggregateDeviceContexts, ALLOWED_DEVICE_SCOPES, DeviceScope } from '@interrupt-iq/shared';
import { authenticate } from '../auth/auth.middleware';
import { authenticateDevice, hashDeviceCredential } from './device-auth.middleware';
import { normalizePrivacyPreferences } from '../privacy/privacy.routes';
import { decryptToken, encryptToken } from '../../services/crypto.service';
import { AppError, BadRequestError, ForbiddenError, NotFoundError } from '../../errors/app-error';
import { env } from '../../config/env';

const PAIRING_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DEVICE_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
const HEARTBEAT_INTERVAL_MERGE_MS = 90 * 1000; // merge consecutive identical context intervals within 90s

const PairChallengeSchema = z.object({
  deviceName: z.string().trim().min(1).max(80),
  extensionVersion: z.string().trim().min(1).max(32),
  requestedScopes: z
    .array(z.enum(['context:write', 'focus:read', 'focus:write']))
    .min(1)
    .default(['context:write', 'focus:read']),
});

const PairApproveSchema = z.object({
  challengeCode: z.string().trim().min(16).max(128),
});

const PairCompleteSchema = z.object({
  challengeCode: z.string().trim().min(16).max(128),
  pollingSecret: z.string().trim().min(16).max(128),
});

const HeartbeatSchema = z
  .object({
    contextState: z.enum([
      'EDITING',
      'DEBUGGING',
      'TASK_RUNNING',
      'ACTIVE',
      'IDLE',
      'UNFOCUSED',
      'UNKNOWN',
    ]),
    windowFocused: z.boolean(),
    isDebugging: z.boolean(),
    isTaskRunning: z.boolean(),
    recentEditCount: z.number().int().min(0).max(10000),
    lastInteractionAt: z.string().datetime().nullable(),
    sequence: z.number().int().positive(),
    clientTimestamp: z.string().datetime(),
    extensionVersion: z.string().trim().min(1).max(32),
  })
  .strict();

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export async function devicesRoutes(fastify: FastifyInstance) {
  // 1. Create pairing challenge (called by VS Code extension)
  fastify.post(
    '/pair/challenge',
    {
      config: {
        rateLimit: {
          max: 15,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const parsed = PairChallengeSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new BadRequestError('Invalid pairing challenge payload', parsed.error.format());
      }

      const challengeCode = crypto.randomBytes(24).toString('base64url');
      const pollingSecret = crypto.randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);

      const scopes = Array.from(new Set(parsed.data.requestedScopes)).filter(
        (s): s is DeviceScope => (ALLOWED_DEVICE_SCOPES as readonly string[]).includes(s)
      );

      await fastify.prisma.devicePairingChallenge.create({
        data: {
          challengeCode,
          pollingSecretHash: sha256Hex(pollingSecret),
          deviceName: parsed.data.deviceName,
          extensionVersion: parsed.data.extensionVersion,
          requestedScopes: scopes,
          status: 'PENDING',
          expiresAt,
        },
      });

      const baseFrontend = env.FRONTEND_URL.replace(/\/$/, '');
      const verificationUrl = `${baseFrontend}/app/integrations?pair=${encodeURIComponent(challengeCode)}`;

      return reply.status(201).send({
        success: true,
        challengeCode,
        pollingSecret,
        verificationUrl,
        expiresAt: expiresAt.toISOString(),
      });
    }
  );

  // 2. Inspect pairing challenge metadata (authenticated user in browser)
  fastify.get(
    '/pair/challenge/:challengeCode',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const { challengeCode } = request.params as { challengeCode: string };
      const challenge = await fastify.prisma.devicePairingChallenge.findUnique({
        where: { challengeCode },
        select: {
          challengeCode: true,
          deviceName: true,
          extensionVersion: true,
          requestedScopes: true,
          status: true,
          expiresAt: true,
          createdAt: true,
        },
      });

      if (!challenge) {
        throw new NotFoundError('Pairing challenge not found');
      }

      const isExpired = challenge.expiresAt.getTime() <= Date.now();
      return reply.send({
        success: true,
        challenge: {
          ...challenge,
          status: isExpired && challenge.status === 'PENDING' ? 'EXPIRED' : challenge.status,
          expiresAt: challenge.expiresAt.toISOString(),
          createdAt: challenge.createdAt.toISOString(),
        },
      });
    }
  );

  // 3. Approve pairing challenge (authenticated user in browser)
  fastify.post('/pair/approve', { preHandler: [authenticate] }, async (request, reply) => {
    const parsed = PairApproveSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new BadRequestError('Invalid pairing approval payload');
    }

    const userId = request.user.id;
    const now = new Date();
    const deviceToken = `iiq_dev_${crypto.randomBytes(32).toString('base64url')}`;
    const credentialHash = hashDeviceCredential(deviceToken);
    const credentialPrefix = deviceToken.slice(0, 12);
    const deviceExpiresAt = new Date(now.getTime() + DEVICE_TOKEN_TTL_MS);
    const encryptedPendingToken = encryptToken(deviceToken);

    const result = await fastify.prisma.$transaction(async (tx) => {
      const claimed = await tx.devicePairingChallenge.updateMany({
        where: {
          challengeCode: parsed.data.challengeCode,
          status: 'PENDING',
          expiresAt: { gt: now },
        },
        data: {
          status: 'APPROVED',
          userId,
          approvedAt: now,
          pendingToken: encryptedPendingToken,
        },
      });

      if (claimed.count === 0) {
        const existing = await tx.devicePairingChallenge.findUnique({
          where: { challengeCode: parsed.data.challengeCode },
        });
        if (!existing) {
          throw new NotFoundError('Pairing challenge not found');
        }
        if (existing.expiresAt.getTime() <= now.getTime()) {
          await tx.devicePairingChallenge.update({
            where: { id: existing.id },
            data: { status: 'EXPIRED' },
          });
          throw new BadRequestError('Pairing challenge has expired');
        }
        throw new AppError('Pairing challenge has already been processed', 409);
      }

      const challenge = await tx.devicePairingChallenge.findUniqueOrThrow({
        where: { challengeCode: parsed.data.challengeCode },
      });

      const device = await tx.deviceConnection.create({
        data: {
          userId,
          provider: 'vscode',
          deviceName: challenge.deviceName,
          extensionVersion: challenge.extensionVersion,
          credentialHash,
          credentialPrefix,
          scopes: challenge.requestedScopes,
          status: 'ACTIVE',
          expiresAt: deviceExpiresAt,
          lastConnectedAt: now,
        },
      });

      await tx.devicePairingChallenge.update({
        where: { id: challenge.id },
        data: { deviceId: device.id },
      });

      return device;
    });

    return reply.send({
      success: true,
      device: {
        id: result.id,
        deviceName: result.deviceName,
        extensionVersion: result.extensionVersion,
        scopes: result.scopes,
        status: result.status,
        expiresAt: result.expiresAt.toISOString(),
      },
    });
  });

  // 4. Complete pairing challenge (polled by VS Code extension using pollingSecret)
  fastify.post(
    '/pair/complete',
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const parsed = PairCompleteSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new BadRequestError('Invalid pairing completion payload');
      }

      const challenge = await fastify.prisma.devicePairingChallenge.findUnique({
        where: { challengeCode: parsed.data.challengeCode },
      });
      if (!challenge) {
        throw new NotFoundError('Pairing challenge not found');
      }

      const candidateHash = sha256Hex(parsed.data.pollingSecret);
      const a = Buffer.from(candidateHash, 'utf8');
      const b = Buffer.from(challenge.pollingSecretHash, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        throw new ForbiddenError('Invalid polling secret');
      }

      const now = new Date();
      if (challenge.expiresAt.getTime() <= now.getTime() && challenge.status !== 'COMPLETED') {
        await fastify.prisma.devicePairingChallenge.update({
          where: { id: challenge.id },
          data: { status: 'EXPIRED', pendingToken: null },
        });
        throw new BadRequestError('Pairing challenge has expired');
      }

      if (challenge.status === 'PENDING') {
        return reply.send({ success: true, status: 'PENDING' });
      }

      if (challenge.status !== 'APPROVED' || !challenge.pendingToken || !challenge.deviceId) {
        throw new AppError('Pairing challenge already completed or invalid', 409);
      }

      // Single-use atomic consumption
      const consumed = await fastify.prisma.devicePairingChallenge.updateMany({
        where: {
          id: challenge.id,
          status: 'APPROVED',
        },
        data: {
          status: 'COMPLETED',
          pendingToken: null,
          completedAt: now,
        },
      });

      if (consumed.count === 0) {
        throw new AppError('Pairing credential has already been consumed', 409);
      }

      const deviceToken = decryptToken(challenge.pendingToken);
      const device = await fastify.prisma.deviceConnection.findUniqueOrThrow({
        where: { id: challenge.deviceId },
      });

      return reply.send({
        success: true,
        status: 'COMPLETED',
        deviceId: device.id,
        deviceName: device.deviceName,
        deviceToken,
        scopes: device.scopes,
        expiresAt: device.expiresAt.toISOString(),
      });
    }
  );

  // 5. Submit VS Code developer context heartbeat (device-authenticated)
  fastify.post(
    '/heartbeat',
    {
      preHandler: [authenticateDevice('context:write')],
      config: {
        rateLimit: {
          max: 60,
          timeWindow: '1 minute',
        },
      } as any,
    },
    async (request, reply) => {
      const parsed = HeartbeatSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new BadRequestError('Invalid heartbeat payload', parsed.error.format());
      }

      const device = request.device!;
      const payload = parsed.data;

      if (device.status.toUpperCase() === 'PAUSED') {
        throw new ForbiddenError('VS Code context sharing is paused for this device');
      }

      if (payload.sequence <= device.lastSequence) {
        throw new AppError('Stale or replayed heartbeat sequence number', 409);
      }

      const user = await fastify.prisma.user.findUnique({
        where: { id: device.userId },
        select: { privacyPreferences: true, deletedAt: true },
      });
      if (!user || user.deletedAt) {
        throw new ForbiddenError('Account not active');
      }

      const privacy = normalizePrivacyPreferences(user.privacyPreferences);
      if (!privacy.integrationCollectionEnabled || !privacy.vscodeContextSharingEnabled) {
        throw new ForbiddenError(
          'VS Code developer context sharing is disabled in Privacy Settings'
        );
      }

      const serverNow = new Date();
      const reason = `VS Code ${payload.contextState} (windowFocused=${payload.windowFocused})`;

      await fastify.prisma.$transaction(async (tx) => {
        await tx.deviceConnection.update({
          where: { id: device.id },
          data: {
            extensionVersion: payload.extensionVersion,
            lastHeartbeatAt: serverNow,
            lastSequence: payload.sequence,
            currentContext: payload.contextState,
            currentContextReason: reason,
          },
        });

        const latestInterval = await tx.deviceContextInterval.findFirst({
          where: { deviceId: device.id },
          orderBy: { endedAt: 'desc' },
        });

        if (
          latestInterval &&
          latestInterval.contextState === payload.contextState &&
          serverNow.getTime() - latestInterval.endedAt.getTime() <= HEARTBEAT_INTERVAL_MERGE_MS
        ) {
          await tx.deviceContextInterval.update({
            where: { id: latestInterval.id },
            data: {
              endedAt: serverNow,
              windowFocused: payload.windowFocused,
              isDebugging: payload.isDebugging,
              isTaskRunning: payload.isTaskRunning,
              recentEditCount: latestInterval.recentEditCount + payload.recentEditCount,
            },
          });
        } else {
          await tx.deviceContextInterval.create({
            data: {
              userId: device.userId,
              deviceId: device.id,
              contextState: payload.contextState,
              startedAt: serverNow,
              endedAt: serverNow,
              windowFocused: payload.windowFocused,
              isDebugging: payload.isDebugging,
              isTaskRunning: payload.isTaskRunning,
              recentEditCount: payload.recentEditCount,
            },
          });
        }
      });

      return reply.send({
        success: true,
        accepted: true,
        serverTimestamp: serverNow.toISOString(),
        contextState: payload.contextState,
        sequence: payload.sequence,
      });
    }
  );

  // 6. Fetch permitted device state (device-authenticated)
  fastify.get(
    '/state',
    { preHandler: [authenticateDevice('focus:read')] },
    async (request, reply) => {
      const device = request.device!;
      const [record, activeSession, user] = await Promise.all([
        fastify.prisma.deviceConnection.findUnique({
          where: { id: device.id },
          select: {
            id: true,
            deviceName: true,
            extensionVersion: true,
            status: true,
            scopes: true,
            currentContext: true,
            lastHeartbeatAt: true,
            expiresAt: true,
          },
        }),
        fastify.prisma.focusSession.findFirst({
          where: { userId: device.userId, status: 'ACTIVE' },
          orderBy: { startedAt: 'desc' },
          select: {
            id: true,
            label: true,
            plannedMinutes: true,
            startedAt: true,
            plannedEndAt: true,
          },
        }),
        fastify.prisma.user.findUnique({
          where: { id: device.userId },
          select: { privacyPreferences: true },
        }),
      ]);

      const privacy = normalizePrivacyPreferences(user?.privacyPreferences);

      return reply.send({
        success: true,
        device: record,
        activeFocusSession: activeSession,
        privacy: {
          integrationCollectionEnabled: privacy.integrationCollectionEnabled,
          vscodeContextSharingEnabled: privacy.vscodeContextSharingEnabled,
        },
      });
    }
  );

  // 7. Device-initiated disconnect (revokes calling device immediately)
  fastify.post('/disconnect', { preHandler: [authenticateDevice()] }, async (request, reply) => {
    const device = request.device!;
    const now = new Date();
    await fastify.prisma.deviceConnection.update({
      where: { id: device.id },
      data: { status: 'REVOKED', revokedAt: now },
    });
    return reply.send({ success: true, revokedAt: now.toISOString() });
  });

  // 8. List user devices & aggregated developer context (user-authenticated)
  fastify.get('/', { preHandler: [authenticate] }, async (request, reply) => {
    const devices = await fastify.prisma.deviceConnection.findMany({
      where: { userId: request.user.id },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        provider: true,
        deviceName: true,
        extensionVersion: true,
        credentialPrefix: true,
        scopes: true,
        status: true,
        expiresAt: true,
        lastConnectedAt: true,
        lastHeartbeatAt: true,
        currentContext: true,
        currentContextReason: true,
        pausedAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });

    const aggregated = aggregateDeviceContexts(
      devices.map((d) => ({
        deviceId: d.id,
        deviceName: d.deviceName,
        status: d.status,
        contextState: d.currentContext,
        lastHeartbeatAt: d.lastHeartbeatAt,
      }))
    );

    return reply.send({
      success: true,
      devices,
      aggregatedContext: aggregated,
    });
  });

  // 9. Pause / Resume / Revoke / Delete Context for a user-owned device
  fastify.post('/:id/pause', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const updated = await fastify.prisma.deviceConnection.updateMany({
      where: { id, userId: request.user.id, status: { not: 'REVOKED' } },
      data: { status: 'PAUSED', pausedAt: new Date() },
    });
    if (updated.count === 0) throw new NotFoundError('Device not found');
    return reply.send({ success: true });
  });

  fastify.post('/:id/resume', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const updated = await fastify.prisma.deviceConnection.updateMany({
      where: { id, userId: request.user.id, status: 'PAUSED' },
      data: { status: 'ACTIVE', pausedAt: null },
    });
    if (updated.count === 0) throw new NotFoundError('Paused device not found');
    return reply.send({ success: true });
  });

  fastify.delete('/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const updated = await fastify.prisma.deviceConnection.updateMany({
      where: { id, userId: request.user.id },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
    if (updated.count === 0) throw new NotFoundError('Device not found');
    return reply.send({ success: true });
  });

  fastify.delete('/:id/context', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const device = await fastify.prisma.deviceConnection.findFirst({
      where: { id, userId: request.user.id },
    });
    if (!device) throw new NotFoundError('Device not found');

    const deleted = await fastify.prisma.deviceContextInterval.deleteMany({
      where: { deviceId: device.id, userId: request.user.id },
    });
    await fastify.prisma.deviceConnection.update({
      where: { id: device.id },
      data: { currentContext: null, currentContextReason: null },
    });
    return reply.send({ success: true, deletedIntervals: deleted.count });
  });
}
