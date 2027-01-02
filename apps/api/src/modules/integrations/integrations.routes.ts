import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, extractCookieToken } from '../auth/auth.middleware';
import { IntegrationsRepository } from './integrations.repository';
import { IntegrationsService } from './integrations.service';
import { SlackAdapter } from './slack/slack.adapter';
import { FUTURE_INTEGRATION_EXTENSION_POINTS } from './integration.interface';
import { BadRequestError, UnauthorizedError } from '../../errors/app-error';
import { env } from '../../config/env';
import {
  consumeOAuthState,
  createOAuthState,
  OAUTH_STATE_COOKIE_NAME,
} from './oauth-state.service';

const ConnectParamSchema = z.object({
  provider: z.enum(['slack', 'google', 'github', 'gmail', 'linear']),
});

const GitHubConnectBodySchema = z.object({
  accessToken: z.string().min(10, 'GitHub Personal Access Token is required').max(512),
});

const ConnectQuerySchema = z.object({
  redirect: z.string().optional(),
});

const SyncBodySchema = z
  .object({
    mode: z.enum(['historical', 'incremental']).optional(),
  })
  .optional();

const CallbackQuerySchema = z.object({
  code: z.string().min(1).optional(),
  state: z.string().min(1).optional(),
  error: z.string().optional(),
});

function buildOAuthCookie(value: string, maxAgeSeconds: number): string {
  const parts = [
    `${OAUTH_STATE_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'Path=/api/v1/integrations',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (env.NODE_ENV === 'production') {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export async function integrationsRoutes(fastify: FastifyInstance) {
  const repository = new IntegrationsRepository(fastify.prisma);
  const service = new IntegrationsService(repository);

  // GET /api/v1/integrations - List user connections and provider configuration status
  fastify.get('/', { preHandler: [authenticate] }, async (request, reply) => {
    const userId = request.user.id;
    const connections = await service.getUserConnections(userId);
    return reply.send({
      success: true,
      connections,
      futureProviders: FUTURE_INTEGRATION_EXTENSION_POINTS,
    });
  });

  // GET /api/v1/integrations/:provider/connect - Get OAuth Authorization URL
  fastify.get('/:provider/connect', { preHandler: [authenticate] }, async (request, reply) => {
    const { provider } = ConnectParamSchema.parse(request.params);
    if (provider === 'github') {
      throw new BadRequestError(
        'GitHub uses Classic Personal Access Token connection via POST /api/v1/integrations/github/connect'
      );
    }
    const { redirect } = ConnectQuerySchema.parse(request.query || {});
    const userId = request.user.id;

    const { state, codeChallenge, bindingCookieValue } = await createOAuthState({
      userId,
      sessionId: request.user.sessionId,
      provider,
      redirectUrl: redirect,
    });

    const url = await service.getAuthorizationUrl(userId, provider, state, codeChallenge);
    reply.header('Set-Cookie', buildOAuthCookie(bindingCookieValue, 600));
    return reply.send({ success: true, url, state });
  });

  // GET /api/v1/integrations/:provider/callback - OAuth Callback Handler
  fastify.get('/:provider/callback', async (request, reply) => {
    const { provider } = ConnectParamSchema.parse(request.params);
    if (provider === 'github') {
      throw new BadRequestError(
        'GitHub uses Classic Personal Access Token connection via POST /api/v1/integrations/github/connect'
      );
    }
    const parsedQuery = CallbackQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      throw new BadRequestError('Invalid OAuth callback parameters');
    }

    const { code, state, error } = parsedQuery.data;
    if (error) {
      reply.header('Set-Cookie', buildOAuthCookie('', 0));
      throw new BadRequestError('OAuth authorization was denied or failed');
    }

    if (!code || !state) {
      throw new BadRequestError('Missing OAuth code or state parameter');
    }

    const bindingCookie = extractCookieToken(request.headers.cookie, OAUTH_STATE_COOKIE_NAME);
    const stateRecord = await consumeOAuthState({
      state,
      provider,
      bindingCookie: bindingCookie || undefined,
    });

    reply.header('Set-Cookie', buildOAuthCookie('', 0));

    const connection = await service.handleOAuthCallback(
      stateRecord.userId,
      provider,
      code,
      undefined,
      stateRecord.codeVerifier
    );

    return reply.send({
      success: true,
      message: `Successfully connected ${provider} integration`,
      redirectUrl: stateRecord.redirectUrl,
      connection,
    });
  });

  // POST /api/v1/integrations/github/connect - Connect or replace GitHub Classic PAT
  fastify.post('/github/connect', { preHandler: [authenticate] }, async (request, reply) => {
    const body = GitHubConnectBodySchema.parse(request.body);
    const connection = await service.connectGitHubWithToken(request.user.id, body.accessToken);
    return reply.send({
      success: true,
      connection,
    });
  });

  // POST /api/v1/integrations/:provider/sync - Trigger on-demand synchronization
  fastify.post('/:provider/sync', { preHandler: [authenticate] }, async (request, reply) => {
    const { provider } = ConnectParamSchema.parse(request.params);
    const body = SyncBodySchema.parse(request.body);
    const userId = request.user.id;
    const result = await service.triggerSync(userId, provider, body?.mode ?? 'incremental');
    return reply.send({
      success: true,
      queued: result.queued,
      jobId: result.jobId,
      summary: result.summary,
    });
  });

  // POST /api/v1/integrations/:provider/pause - Pause Sync
  fastify.post('/:provider/pause', { preHandler: [authenticate] }, async (request, reply) => {
    const { provider } = ConnectParamSchema.parse(request.params);
    const userId = request.user.id;
    await service.pauseIntegration(userId, provider);
    return reply.send({ success: true, message: `Paused ${provider} integration` });
  });

  // POST /api/v1/integrations/:provider/resume - Resume Sync
  fastify.post('/:provider/resume', { preHandler: [authenticate] }, async (request, reply) => {
    const { provider } = ConnectParamSchema.parse(request.params);
    const userId = request.user.id;
    await service.resumeIntegration(userId, provider);
    return reply.send({ success: true, message: `Resumed ${provider} integration` });
  });

  // DELETE /api/v1/integrations/:provider - Disconnect Integration
  fastify.delete('/:provider', { preHandler: [authenticate] }, async (request, reply) => {
    const { provider } = ConnectParamSchema.parse(request.params);
    const userId = request.user.id;
    await service.disconnectIntegration(userId, provider);
    return reply.send({ success: true, message: `Disconnected ${provider} integration` });
  });

  // POST /api/v1/integrations/slack/events - Slack Events API Webhook Receiver
  fastify.register(async (slackScope) => {
    slackScope.addContentTypeParser(
      'application/json',
      { parseAs: 'string' },
      (req, body, done) => {
        (req as any).rawBody = body;
        try {
          const json = JSON.parse(body as string);
          done(null, json);
        } catch (err: any) {
          done(err, undefined);
        }
      }
    );

    slackScope.post('/slack/events', async (request, reply) => {
      const rawBody = (request as any).rawBody ?? JSON.stringify(request.body);
      const signature = request.headers['x-slack-signature'] as string | undefined;
      const timestamp = request.headers['x-slack-request-timestamp'] as string | undefined;

      const mustVerify =
        env.NODE_ENV === 'production' ||
        Boolean(env.SLACK_SIGNING_SECRET) ||
        Boolean(env.SLACK_CLIENT_ID);

      if (mustVerify) {
        if (!env.SLACK_SIGNING_SECRET || !signature || !timestamp) {
          throw new UnauthorizedError('Missing Slack webhook signature headers');
        }
        const isValid = SlackAdapter.verifySlackSignature(
          env.SLACK_SIGNING_SECRET,
          signature,
          timestamp,
          rawBody
        );
        if (!isValid) {
          throw new UnauthorizedError('Slack webhook signature verification failed');
        }
      }

      const payload = request.body as any;
      if (!payload || typeof payload !== 'object') {
        throw new BadRequestError('Malformed Slack webhook payload');
      }

      if (payload.type === 'url_verification') {
        if (typeof payload.challenge !== 'string') {
          throw new BadRequestError('Missing Slack URL verification challenge');
        }
        return reply.status(200).send({ challenge: payload.challenge });
      }

      if (
        payload.type === 'event_callback' &&
        payload.event &&
        (payload.event.type === 'message' || payload.event.type === 'app_mention')
      ) {
        const result = await service.ingestSlackWebhookEvent(payload, { enqueueToWorker: true });
        request.log.info(
          {
            matchedUsers: result.matchedUsers,
            persisted: result.persisted,
            duplicate: result.duplicate,
          },
          'Slack event accepted into durable pipeline'
        );
        return reply.status(200).send({ ok: true, ...result });
      }

      return reply.status(200).send({ ok: true });
    });
  });
}
