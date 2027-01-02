import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../auth/auth.middleware';
import { BadRequestError } from '../../errors/app-error';

export interface PrivacyPreferences {
  integrationCollectionEnabled: boolean;
  vscodeContextSharingEnabled: boolean;
  analysisPaused: boolean;
  aiProcessingEnabled: boolean;
  retentionDays: number | null;
  retentionEnforced: false; // Retention purge is planned for a future phase
}

export const DEFAULT_PRIVACY_PREFERENCES: PrivacyPreferences = {
  integrationCollectionEnabled: true,
  vscodeContextSharingEnabled: true,
  analysisPaused: false,
  aiProcessingEnabled: true,
  retentionDays: null,
  retentionEnforced: false,
};

const UpdatePrivacySchema = z.object({
  integrationCollectionEnabled: z.boolean().optional(),
  vscodeContextSharingEnabled: z.boolean().optional(),
  analysisPaused: z.boolean().optional(),
  aiProcessingEnabled: z.boolean().optional(),
  retentionDays: z.number().int().min(1).max(3650).nullable().optional(),
});

export function normalizePrivacyPreferences(raw: unknown): PrivacyPreferences {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    integrationCollectionEnabled:
      typeof obj.integrationCollectionEnabled === 'boolean'
        ? obj.integrationCollectionEnabled
        : DEFAULT_PRIVACY_PREFERENCES.integrationCollectionEnabled,
    vscodeContextSharingEnabled:
      typeof obj.vscodeContextSharingEnabled === 'boolean'
        ? obj.vscodeContextSharingEnabled
        : DEFAULT_PRIVACY_PREFERENCES.vscodeContextSharingEnabled,
    analysisPaused:
      typeof obj.analysisPaused === 'boolean'
        ? obj.analysisPaused
        : DEFAULT_PRIVACY_PREFERENCES.analysisPaused,
    aiProcessingEnabled:
      typeof obj.aiProcessingEnabled === 'boolean'
        ? obj.aiProcessingEnabled
        : DEFAULT_PRIVACY_PREFERENCES.aiProcessingEnabled,
    retentionDays: typeof obj.retentionDays === 'number' ? obj.retentionDays : null,
    retentionEnforced: false,
  };
}

export async function privacyRoutes(fastify: FastifyInstance) {
  fastify.addHook('preValidation', authenticate);

  // GET /api/v1/privacy/preferences
  fastify.get('/preferences', async (request, reply) => {
    const user = await fastify.prisma.user.findUnique({
      where: { id: request.user.id },
      select: { privacyPreferences: true },
    });

    return reply.send({
      success: true,
      preferences: normalizePrivacyPreferences(user?.privacyPreferences),
    });
  });

  // PATCH /api/v1/privacy/preferences
  fastify.patch('/preferences', async (request, reply) => {
    const parsed = UpdatePrivacySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new BadRequestError('Invalid privacy preferences payload', parsed.error.format());
    }

    const existing = await fastify.prisma.user.findUnique({
      where: { id: request.user.id },
      select: { privacyPreferences: true },
    });

    const current = normalizePrivacyPreferences(existing?.privacyPreferences);
    const updated: PrivacyPreferences = {
      ...current,
      ...parsed.data,
      retentionEnforced: false,
    };

    await fastify.prisma.user.update({
      where: { id: request.user.id },
      data: { privacyPreferences: updated as any },
    });

    // When integration collection or VS Code sharing is disabled, pause active VS Code devices
    if (
      parsed.data.integrationCollectionEnabled === false ||
      parsed.data.vscodeContextSharingEnabled === false
    ) {
      await fastify.prisma.deviceConnection.updateMany({
        where: { userId: request.user.id, status: 'ACTIVE' },
        data: { status: 'PAUSED', pausedAt: new Date() },
      });
    }

    // When integration collection is disabled, pause active integrations immediately
    if (parsed.data.integrationCollectionEnabled === false) {
      await fastify.prisma.integrationConnection.updateMany({
        where: { userId: request.user.id, status: { in: ['connected', 'syncing'] } },
        data: { status: 'paused', pausedAt: new Date() },
      });
    }

    return reply.send({
      success: true,
      preferences: updated,
    });
  });
}
