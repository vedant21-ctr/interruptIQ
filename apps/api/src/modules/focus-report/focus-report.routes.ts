import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../auth/auth.middleware';
import { BadRequestError } from '../../errors/app-error';
import { FocusReportRepository } from './focus-report.repository';
import { FocusReportService } from './focus-report.service';
import { IntegrationsRepository } from '../integrations/integrations.repository';
import { IntegrationsService } from '../integrations/integrations.service';

const PolicyPresetSchema = z.enum(['BALANCED', 'DEEP_FOCUS', 'RESPONSIVE']);

const GenerateReportSchema = z.object({
  startAt: z.string().optional(),
  endAt: z.string().optional(),
  preset: PolicyPresetSchema.optional(),
});

const HarmCategorySchema = z.enum([
  'FALSE_POSITIVE_URGENCY',
  'VIP_SENDER_MISSED',
  'NEEDED_IMMEDIATE_REPLY',
  'OTHER',
]);

const SubmitReviewSchema = z.object({
  reportId: z.string(),
  interruptionId: z.string(),
  verdict: z.enum([
    'AGREE',
    'UNSURE',
    'DISAGREE',
    'CORRECT',
    'INCORRECT_HARMLESS',
    'HARMFUL_DELAY',
    'SHOULD_HAVE_DELIVERED_IMMEDIATELY',
    'COULD_HAVE_DELAYED_LONGER',
  ]),
  comment: z.string().optional(),
  harmCategory: HarmCategorySchema.optional(),
});

const CalibrationQuerySchema = z.object({
  startAt: z.string().optional(),
  endAt: z.string().optional(),
  policyVersion: z.string().optional(),
  minSamples: z.coerce.number().optional(),
});

const NlPolicyPreviewSchema = z.object({
  instruction: z.string().min(1).max(600),
  startAt: z.string().optional(),
  endAt: z.string().optional(),
});

const BreakPeriodSchema = z.object({
  start: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
  end: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
});

const UpdateAttentionPreferencesSchema = z.object({
  timezone: z.string().min(1).optional(),
  workingDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
  workingHours: z
    .object({
      start: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
      end: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
    })
    .optional(),
  breakPeriods: z.array(BreakPeriodSchema).max(5).optional(),
  preferredFocusMinutes: z.number().int().min(15).max(480).optional(),
  maximumDelayMinutes: z.number().int().min(5).max(240).optional(),
  prioritySenders: z.array(z.string().min(1)).max(100).optional(),
  priorityChannels: z.array(z.string().min(1)).max(100).optional(),
  incidentChannelKeywords: z.array(z.string().min(1)).max(50).optional(),
  recoveryMinutesAssumption: z.number().int().min(1).max(120).optional(),
  defaultPolicyPreset: PolicyPresetSchema.optional(),
  onboardingCompleted: z.boolean().optional(),
  priorityRepositories: z.array(z.string().min(1)).max(100).optional(),
  includedRepositories: z.array(z.string().min(1)).max(100).optional(),
  excludedRepositories: z.array(z.string().min(1)).max(100).optional(),
  prioritizeReviewRequests: z.boolean().optional(),
  prioritizeMentions: z.boolean().optional(),
  prioritizeAssignments: z.boolean().optional(),
  batchGeneralGithubActivity: z.boolean().optional(),
});

export async function focusReportRoutes(fastify: FastifyInstance) {
  const repository = new FocusReportRepository(fastify.prisma);
  const integrationsService = new IntegrationsService(new IntegrationsRepository(fastify.prisma));
  const service = new FocusReportService(repository, (uid, total) =>
    integrationsService.getDataAvailability(uid, total)
  );

  // GET /api/v1/focus-report/preferences - Get user's attention preferences
  fastify.get('/preferences', { preHandler: [authenticate] }, async (request, reply) => {
    const result = await service.getAttentionPreferences(request.user.id);
    return reply.status(200).send({
      success: true,
      ...result,
    });
  });

  // PATCH /api/v1/focus-report/preferences - Update user's attention preferences
  fastify.patch('/preferences', { preHandler: [authenticate] }, async (request, reply) => {
    const parsed = UpdateAttentionPreferencesSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new BadRequestError('Invalid attention preferences payload', parsed.error.format());
    }

    const preferences = await service.updateAttentionPreferences(request.user.id, parsed.data);
    return reply.status(200).send({
      success: true,
      preferences,
    });
  });

  // POST /api/v1/focus-report/generate - Generate Focus Report from persisted integration data
  fastify.post('/generate', { preHandler: [authenticate] }, async (request, reply) => {
    const parsed = GenerateReportSchema.safeParse(request.body || {});
    if (!parsed.success) {
      throw new BadRequestError('Invalid report generation parameters', parsed.error.format());
    }

    const report = await service.generateFocusReport(request.user.id, parsed.data);

    return reply.status(200).send({
      success: true,
      report,
    });
  });

  // POST /api/v1/focus-report/compare-policies - Compare BALANCED, DEEP_FOCUS, RESPONSIVE
  fastify.post('/compare-policies', { preHandler: [authenticate] }, async (request, reply) => {
    const parsed = GenerateReportSchema.safeParse(request.body || {});
    if (!parsed.success) {
      throw new BadRequestError('Invalid policy comparison parameters', parsed.error.format());
    }

    const comparison = await service.comparePoliciesForUser(request.user.id, parsed.data);

    return reply.status(200).send({
      success: true,
      comparison,
    });
  });

  // POST /api/v1/focus-report/reviews - Submit a verdict on a sampled decision
  fastify.post('/reviews', { preHandler: [authenticate] }, async (request, reply) => {
    const data = SubmitReviewSchema.parse(request.body);
    const review = await service.submitReview(request.user.id, data);

    return reply.status(201).send({
      success: true,
      review,
    });
  });

  fastify.post('/review', { preHandler: [authenticate] }, async (request, reply) => {
    const data = SubmitReviewSchema.parse(request.body);
    const review = await service.submitReview(request.user.id, data);

    return reply.status(201).send({
      success: true,
      review,
    });
  });

  // GET /api/v1/focus-report/evaluation-summary - Retrieve aggregated evaluation metrics
  fastify.get('/evaluation-summary', { preHandler: [authenticate] }, async (request, reply) => {
    const { startAt, endAt } = GenerateReportSchema.parse(request.query || {});
    const summary = await service.getEvaluationSummary(request.user.id, { startAt, endAt });

    return reply.status(200).send({
      success: true,
      summary,
    });
  });

  // GET /api/v1/focus-report/calibration-analysis - Retrieve evidence-based calibration report
  fastify.get('/calibration-analysis', { preHandler: [authenticate] }, async (request, reply) => {
    const { startAt, endAt, policyVersion, minSamples } = CalibrationQuerySchema.parse(
      request.query || {}
    );
    const analysis = await service.getCalibrationAnalysis(request.user.id, {
      startAt,
      endAt,
      policyVersion,
      minCalibrationSamples: minSamples,
    });

    return reply.status(200).send({
      success: true,
      analysis,
    });
  });

  // POST /api/v1/focus-report/nl-policy/preview - Parse, validate, and simulate NL policy (read-only)
  fastify.post('/nl-policy/preview', { preHandler: [authenticate] }, async (request, reply) => {
    const parsed = NlPolicyPreviewSchema.safeParse(request.body || {});
    if (!parsed.success) {
      throw new BadRequestError('Invalid natural-language policy payload', parsed.error.format());
    }

    const preview = await service.previewNaturalLanguagePolicy(
      request.user.id,
      parsed.data.instruction,
      {
        startAt: parsed.data.startAt,
        endAt: parsed.data.endAt,
      }
    );

    return reply.status(200).send({
      success: true,
      ...preview,
    });
  });

  // GET /api/v1/focus-report/recommendations - Generate data-backed policy recommendations
  fastify.get('/recommendations', { preHandler: [authenticate] }, async (request, reply) => {
    const result = await service.generateRecommendations(request.user.id);
    return reply.status(200).send({
      success: true,
      ...result,
    });
  });
}
