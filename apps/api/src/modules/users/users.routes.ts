import { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { authenticate, SESSION_COOKIE_NAME } from '../auth/auth.middleware';
import { BadRequestError, UnauthorizedError } from '../../errors/app-error';
import { cacheService } from '../../services/cache.service';
import { getIntegrationQueue } from '../integrations/queue.service';

const UpdateProfileSchema = z.object({
  name: z.string().min(1, 'Name cannot be empty').optional(),
  image: z.string().url('Image must be a valid URL').optional().nullable(),
});

const DeleteAccountSchema = z.object({
  password: z.string().min(1),
  confirm: z.literal('DELETE'),
});

export async function usersRoutes(fastify: FastifyInstance) {
  // Protect all routes in this plugin before schema validation
  fastify.addHook('preValidation', authenticate);

  // GET /api/v1/users/me
  fastify.get(
    '/me',
    {
      schema: {
        description: 'Get details of the currently authenticated user profile',
        tags: ['Users'],
        security: [{ BearerAuth: [] }],
        response: {
          200: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              user: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  email: { type: 'string' },
                  name: { type: 'string' },
                  image: { type: 'string', nullable: true },
                  emailVerified: { type: 'boolean' },
                  onboardingCompleted: { type: 'boolean' },
                  createdAt: { type: 'string' },
                  updatedAt: { type: 'string' },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const user = await fastify.prisma.user.findUnique({
        where: { id: request.user.id },
        select: {
          id: true,
          email: true,
          name: true,
          image: true,
          emailVerified: true,
          attentionPreferences: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      const prefs = (user?.attentionPreferences as Record<string, unknown> | null) || {};
      return reply.status(200).send({
        success: true,
        user: user
          ? {
              id: user.id,
              email: user.email,
              name: user.name,
              image: user.image,
              emailVerified: user.emailVerified,
              onboardingCompleted: prefs.onboardingCompleted === true,
              createdAt: user.createdAt,
              updatedAt: user.updatedAt,
            }
          : null,
      });
    }
  );

  // PATCH /api/v1/users/me
  fastify.patch(
    '/me',
    {
      schema: {
        description: 'Update the profile of the currently authenticated user',
        tags: ['Users'],
        security: [{ BearerAuth: [] }],
        body: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            image: { type: 'string', format: 'uri', nullable: true },
          },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              user: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  email: { type: 'string' },
                  name: { type: 'string' },
                  image: { type: 'string', nullable: true },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const bodyParsed = UpdateProfileSchema.safeParse(request.body);
      if (!bodyParsed.success) {
        throw new BadRequestError('Validation failed', bodyParsed.error.format());
      }

      const updateData = bodyParsed.data;

      const updatedUser = await fastify.prisma.user.update({
        where: { id: request.user.id },
        data: updateData,
        select: {
          id: true,
          email: true,
          name: true,
          image: true,
        },
      });

      return reply.status(200).send({
        success: true,
        user: updatedUser,
      });
    }
  );

  // GET /api/v1/users/me/export - Export user settings and normalized non-secret data
  fastify.get('/me/export', async (request, reply) => {
    const userId = request.user.id;
    const [
      user,
      integrations,
      calendarBlocks,
      focusSessions,
      devices,
      deviceContextIntervals,
      events,
      notificationClusters,
    ] = await Promise.all([
      fastify.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          name: true,
          emailVerified: true,
          attentionPreferences: true,
          privacyPreferences: true,
          createdAt: true,
        },
      }),
      fastify.prisma.integrationConnection.findMany({
        where: { userId },
        select: {
          provider: true,
          status: true,
          accountLabel: true,
          scopes: true,
          lastSyncedAt: true,
          createdAt: true,
        },
      }),
      fastify.prisma.calendarBlock.findMany({
        where: { userId },
        select: {
          provider: true,
          providerEventId: true,
          startAt: true,
          endAt: true,
          kind: true,
          isBusy: true,
          attendeeCount: true,
        },
        orderBy: { startAt: 'desc' },
        take: 1000,
      }),
      fastify.prisma.focusSession.findMany({
        where: { userId },
        orderBy: { startedAt: 'desc' },
        take: 500,
      }),
      fastify.prisma.deviceConnection.findMany({
        where: { userId },
        select: {
          id: true,
          provider: true,
          deviceName: true,
          extensionVersion: true,
          scopes: true,
          status: true,
          lastConnectedAt: true,
          lastHeartbeatAt: true,
          currentContext: true,
          createdAt: true,
        },
      }),
      fastify.prisma.deviceContextInterval.findMany({
        where: { userId },
        select: {
          deviceId: true,
          contextState: true,
          startedAt: true,
          endedAt: true,
          windowFocused: true,
          isDebugging: true,
          isTaskRunning: true,
          recentEditCount: true,
        },
        orderBy: { startedAt: 'desc' },
        take: 1000,
      }),
      fastify.prisma.event.findMany({
        where: { userId },
        select: {
          id: true,
          source: true,
          sender: true,
          title: true,
          body: true,
          category: true,
          priority: true,
          status: true,
          ingestionMode: true,
          embeddingVersion: true,
          aiClassification: true,
          clusterId: true,
          timestamp: true,
          decision: {
            select: {
              decision: true,
              reason: true,
              confidence: true,
              signalsUsed: true,
            },
          },
        },
        orderBy: { timestamp: 'desc' },
        take: 1000,
      }),
      fastify.prisma.notificationCluster.findMany({
        where: { userId },
        select: {
          id: true,
          title: true,
          category: true,
          source: true,
          providerGroupKey: true,
          modelVersion: true,
          memberCount: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { updatedAt: 'desc' },
        take: 200,
      }),
    ]);

    return reply.send({
      success: true,
      export: {
        exportedAt: new Date().toISOString(),
        profile: user,
        integrationsSummary: integrations,
        calendarBlocks,
        focusSessions,
        devices,
        deviceContextIntervals,
        events,
        notificationClusters,
      },
    });
  });

  // DELETE /api/v1/users/me - Permanently delete account and all owned records
  fastify.delete('/me', async (request, reply) => {
    const parsed = DeleteAccountSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new BadRequestError('Confirmation ("DELETE") and password are required');
    }

    const userId = request.user.id;
    const account = await fastify.prisma.account.findFirst({
      where: { userId, providerId: 'credential' },
    });
    if (!account || !account.password) {
      throw new UnauthorizedError('Invalid credentials');
    }

    const valid = await bcrypt.compare(parsed.data.password, account.password);
    if (!valid) {
      throw new UnauthorizedError('Current password is incorrect');
    }

    const sessions = await fastify.prisma.session.findMany({
      where: { userId },
      select: { id: true },
    });

    await fastify.prisma.$transaction(async (tx: any) => {
      await tx.verification.deleteMany({
        where: {
          OR: [{ identifier: `email_verify:${userId}` }, { identifier: `pwreset:${userId}` }],
        },
      });
      await tx.devicePairingChallenge.deleteMany({ where: { userId } });
      await tx.user.delete({ where: { id: userId } });
    });

    for (const s of sessions) {
      await cacheService.set(`session:revoked:${s.id}`, true, 12 * 3600).catch(() => {});
    }

    const redis = cacheService.getRedisClient();
    if (redis) {
      const queue = getIntegrationQueue();
      for (const provider of ['slack', 'google', 'github', 'gmail', 'linear']) {
        await queue.removeJobScheduler(`periodic_${provider}_${userId}`).catch(() => {});
      }
      // Purge private user-scoped embedding cache entries
      let cursor = '0';
      do {
        const [nextCursor, keys] = await redis
          .scan(cursor, 'MATCH', `embedding:v3:*:user:${userId}:*`, 'COUNT', 100)
          .catch(() => ['0', []] as [string, string[]]);
        cursor = nextCursor;
        if (keys.length > 0) {
          await redis.del(...keys).catch(() => {});
        }
      } while (cursor !== '0');
    }

    reply.header(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`
    );
    return reply.send({ success: true, message: 'Account and all associated data deleted.' });
  });
}
