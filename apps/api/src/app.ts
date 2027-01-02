import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';

import prismaPlugin from './plugins/prisma';
import observabilityPlugin from './plugins/observability';
import rateLimitPlugin, { RateLimitPluginOptions } from './plugins/rate-limit';
import { errorHandler } from './errors/global-handler';
import { env } from './config/env';
import { REDACT_PATHS } from './config/logger';

// Route imports
import { authRoutes } from './modules/auth/auth.routes';
import { usersRoutes } from './modules/users/users.routes';
import { workspaceRoutes } from './modules/workspace/workspace.routes';
import { contextRoutes } from './modules/context/context.routes';
import { eventsRoutes } from './modules/events/events.routes';
import { decisionRoutes } from './modules/decision/decision.routes';
import { feedbackRoutes } from './modules/feedback/feedback.routes';
import { memoryRoutes } from './modules/memory/memory.routes';
import { analyticsRoutes } from './modules/analytics/analytics.routes';
import { criticRoutes } from './modules/critic/critic.routes';
import { integrationsRoutes } from './modules/integrations/integrations.routes';
import { focusReportRoutes } from './modules/focus-report/focus-report.routes';
import { focusSessionsRoutes } from './modules/focus-sessions/focus-sessions.routes';
import { privacyRoutes } from './modules/privacy/privacy.routes';
import { devicesRoutes } from './modules/devices/devices.routes';
import { closeIntegrationQueue } from './modules/integrations/queue.service';

export interface AppOptions {
  rateLimit?: RateLimitPluginOptions;
}

export function buildApp(options?: AppOptions): FastifyInstance {
  const loggerConfig = {
    development: {
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
      transport: {
        target: 'pino-pretty',
        options: {
          translateTime: 'HH:MM:ss Z',
          ignore: 'pid,hostname',
          colorize: true,
        },
      },
      level: 'debug',
    },
    production: {
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    },
    test: false,
  };

  const currentEnv =
    env.NODE_ENV === 'test' ? 'test' : env.NODE_ENV === 'production' ? 'production' : 'development';

  const app = Fastify({
    logger: loggerConfig[currentEnv],
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 1048576,
  });

  // Global Error Handler
  app.setErrorHandler(errorHandler);

  // Observability & Request Tracing
  app.register(observabilityPlugin);

  // Rate Limiting
  app.register(rateLimitPlugin, options?.rateLimit ?? {});

  // Security & Utility Plugins
  const allowedOrigins = env.ALLOWED_ORIGINS
    ? env.ALLOWED_ORIGINS.split(',')
        .map((o) => o.trim())
        .filter(Boolean)
    : [env.FRONTEND_URL, 'http://localhost:5173', 'http://localhost'];

  app.register(cors, {
    origin: env.NODE_ENV === 'production' ? allowedOrigins : true,
    credentials: true,
  });
  app.register(helmet, {
    contentSecurityPolicy: env.NODE_ENV === 'production',
  });

  // Explicit Origin/Referer CSRF protection for cookie-authenticated state-changing requests
  const csrfAllowedOrigins = new Set(
    allowedOrigins.map((o) => {
      try {
        return new URL(o).origin;
      } catch {
        return o;
      }
    })
  );
  csrfAllowedOrigins.add(new URL(env.APP_BASE_URL).origin);

  app.addHook('onRequest', async (request, reply) => {
    const method = request.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
    if (request.url.startsWith('/api/v1/integrations/slack/events')) return;

    const hasBearer =
      typeof request.headers.authorization === 'string' &&
      request.headers.authorization.startsWith('Bearer ');
    const hasCookie =
      typeof request.headers.cookie === 'string' && request.headers.cookie.includes('iiq_token=');

    if (hasCookie && !hasBearer) {
      const originHeader = request.headers.origin || request.headers.referer;
      if (originHeader) {
        let reqOrigin = '';
        try {
          reqOrigin = new URL(originHeader).origin;
        } catch {
          return reply.status(403).send({
            success: false,
            error: 'ForbiddenError',
            message: 'CSRF validation failed: invalid request origin',
          });
        }
        if (!csrfAllowedOrigins.has(reqOrigin)) {
          return reply.status(403).send({
            success: false,
            error: 'ForbiddenError',
            message: 'CSRF validation failed: untrusted origin',
          });
        }
      } else if (!request.headers['x-requested-with']) {
        return reply.status(403).send({
          success: false,
          error: 'ForbiddenError',
          message: 'CSRF validation failed: missing Origin or X-Requested-With header',
        });
      }
    }
  });

  // Database Connection
  app.register(prismaPlugin);

  // Swagger Documentation Setup
  app.register(swagger, {
    swagger: {
      info: {
        title: 'InterruptIQ API',
        description: 'Context Intelligence Platform API Specification',
        version: '1.0.0',
      },
      host: `localhost:${env.PORT}`,
      schemes: ['http'],
      consumes: ['application/json'],
      produces: ['application/json'],
      securityDefinitions: {
        BearerAuth: {
          type: 'apiKey',
          name: 'Authorization',
          in: 'header',
          description: 'Type Bearer followed by a space and the JWT token',
        },
      },
    },
  });

  app.register(swaggerUi, {
    routePrefix: '/documentation',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: false,
    },
  });

  // Health and Readiness Checks
  app.get('/health', async (request, reply) => {
    try {
      await app.prisma.$executeRaw`SELECT 1`;
      return { status: 'healthy', db: 'connected', timestamp: new Date().toISOString() };
    } catch (err: any) {
      request.log.error(err, 'Database health check failed');
      return reply
        .status(500)
        .send({ status: 'unhealthy', db: 'disconnected', error: err.message });
    }
  });

  app.get('/ready', async (request, reply) => {
    try {
      await app.prisma.$executeRaw`SELECT 1`;
      return reply.status(200).send({ status: 'ready' });
    } catch (err) {
      return reply.status(503).send({ status: 'not-ready' });
    }
  });

  app.get('/live', async () => {
    return { status: 'live' };
  });

  // Register API Module Routes
  app.register(
    async (api) => {
      api.register(authRoutes, { prefix: '/auth' });
      api.register(usersRoutes, { prefix: '/users' });
      api.register(workspaceRoutes, { prefix: '/workspaces' });
      api.register(contextRoutes, { prefix: '/context' });
      api.register(eventsRoutes, { prefix: '/events' });
      api.register(decisionRoutes, { prefix: '/decision' });
      api.register(feedbackRoutes, { prefix: '/feedback' });
      api.register(memoryRoutes, { prefix: '/memory' });
      api.register(analyticsRoutes, { prefix: '/analytics' });
      api.register(criticRoutes, { prefix: '/critic' });
      api.register(integrationsRoutes, { prefix: '/integrations' });
      api.register(focusReportRoutes, { prefix: '/focus-report' });
      api.register(focusSessionsRoutes, { prefix: '/focus-sessions' });
      api.register(privacyRoutes, { prefix: '/privacy' });
      api.register(devicesRoutes, { prefix: '/devices' });
    },
    { prefix: '/api/v1' }
  );

  app.addHook('onClose', async () => {
    await closeIntegrationQueue();
  });

  return app;
}
