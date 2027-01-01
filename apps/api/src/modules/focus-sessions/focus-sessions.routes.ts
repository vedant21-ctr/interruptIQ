import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  DerivedCalendarBlock,
  inferFocusStateWithReason,
  UserSettings,
} from '@interrupt-iq/shared';
import { authenticate } from '../auth/auth.middleware';
import { BadRequestError, NotFoundError } from '../../errors/app-error';
import { normalizeAttentionPreferences } from '../focus-report/focus-report.service';

const StartFocusSessionSchema = z.object({
  plannedMinutes: z.number().int().min(15).max(240),
  label: z.string().trim().min(1).max(80).default('Deep Focus'),
});

export async function focusSessionsRoutes(fastify: FastifyInstance) {
  fastify.addHook('preValidation', authenticate);

  async function expireOverdueSessions(userId: string) {
    const now = new Date();
    const overdue = await fastify.prisma.focusSession.findMany({
      where: { userId, status: 'ACTIVE', plannedEndAt: { lte: now } },
    });
    for (const s of overdue) {
      await fastify.prisma.focusSession.update({
        where: { id: s.id },
        data: { status: 'COMPLETED', endedAt: s.plannedEndAt },
      });
    }
  }

  // GET /api/v1/focus-sessions - Active focus session, history, and live inferred context
  fastify.get('/', async (request, reply) => {
    const userId = request.user.id;
    await expireOverdueSessions(userId);

    const [activeSession, history, user, calendarBlocks] = await Promise.all([
      fastify.prisma.focusSession.findFirst({
        where: { userId, status: 'ACTIVE' },
        orderBy: { startedAt: 'desc' },
      }),
      fastify.prisma.focusSession.findMany({
        where: { userId },
        orderBy: { startedAt: 'desc' },
        take: 20,
      }),
      fastify.prisma.user.findUnique({
        where: { id: userId },
        select: { attentionPreferences: true },
      }),
      fastify.prisma.calendarBlock.findMany({
        where: {
          userId,
          startAt: { lte: new Date(Date.now() + 2 * 3600 * 1000) },
          endAt: { gte: new Date(Date.now() - 2 * 3600 * 1000) },
        },
      }),
    ]);

    const prefs = normalizeAttentionPreferences(user?.attentionPreferences);
    const settings: UserSettings = {
      userId,
      workingHours: {
        start: prefs.workingHours.start,
        end: prefs.workingHours.end,
        tz: prefs.timezone,
      },
      workingDays: prefs.workingDays,
      breakPeriods: prefs.breakPeriods,
      preferredFocusMinutes: prefs.preferredFocusMinutes,
      maximumDelayMinutes: prefs.maximumDelayMinutes,
      recoveryMinutesAssumption: prefs.recoveryMinutesAssumption,
      quietWindowThresholdMinutes: 45,
      urgencyKeywords: ['URGENT', 'ASAP', 'BLOCKER', 'CRITICAL'],
      vipUserIds: prefs.prioritySenders,
      vipSenders: prefs.prioritySenders,
      priorityChannels: prefs.priorityChannels,
      incidentChannelKeywords: prefs.incidentChannelKeywords,
      batchWindows: ['11:30', '16:30'],
      policyPreset: prefs.defaultPolicyPreset,
    };

    const blocks: DerivedCalendarBlock[] = calendarBlocks.map((b) => ({
      id: b.providerEventId,
      start: b.startAt.toISOString(),
      end: b.endAt.toISOString(),
      kind: b.kind as any,
      isBusy: b.isBusy,
      attendeeCount: b.attendeeCount,
    }));

    if (activeSession) {
      blocks.push({
        id: `focus-session:${activeSession.id}`,
        start: activeSession.startedAt.toISOString(),
        end: activeSession.plannedEndAt.toISOString(),
        kind: 'focus_block',
        isBusy: true,
        attendeeCount: 1,
      });
    }

    const inferredContext = inferFocusStateWithReason(
      blocks,
      null,
      new Date().toISOString(),
      settings
    );

    return reply.send({
      success: true,
      activeSession,
      history,
      inferredContext,
      preferences: prefs,
    });
  });

  // POST /api/v1/focus-sessions - Start a persisted manual focus session
  fastify.post('/', async (request, reply) => {
    const parsed = StartFocusSessionSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new BadRequestError('Invalid focus session parameters', parsed.error.format());
    }

    const userId = request.user.id;
    await expireOverdueSessions(userId);

    // End any existing active session cleanly before starting a new one
    const now = new Date();
    await fastify.prisma.focusSession.updateMany({
      where: { userId, status: 'ACTIVE' },
      data: { status: 'CANCELLED', endedAt: now },
    });

    const plannedEndAt = new Date(now.getTime() + parsed.data.plannedMinutes * 60 * 1000);
    const session = await fastify.prisma.focusSession.create({
      data: {
        userId,
        label: parsed.data.label,
        plannedMinutes: parsed.data.plannedMinutes,
        startedAt: now,
        plannedEndAt,
        status: 'ACTIVE',
      },
    });

    return reply.status(201).send({ success: true, session });
  });

  // POST /api/v1/focus-sessions/:id/end - End an active focus session
  fastify.post('/:id/end', async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.user.id;

    const existing = await fastify.prisma.focusSession.findFirst({
      where: { id, userId },
    });
    if (!existing) {
      throw new NotFoundError('Focus session not found');
    }

    const now = new Date();
    const status = now >= existing.plannedEndAt ? 'COMPLETED' : 'CANCELLED';
    const updated = await fastify.prisma.focusSession.update({
      where: { id: existing.id },
      data: {
        status,
        endedAt: now,
      },
    });

    return reply.send({ success: true, session: updated });
  });
}
