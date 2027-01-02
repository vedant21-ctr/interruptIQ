import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'path';

// Load environment variables from apps/api/.env or root .env if present
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const DEV_FALLBACK_JWT_SECRET = 'dev-only-jwt-secret-must-be-at-least-32-chars';
const DEV_FALLBACK_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const KNOWN_WEAK_SECRETS = new Set([
  DEV_FALLBACK_JWT_SECRET,
  'supersecret-interrupt-iq-key-change-in-prod',
  'generate-a-secure-random-token-key-for-production',
  'secret',
  'changeme',
]);

const boolFromEnv = (defaultVal: boolean) =>
  z
    .preprocess((val) => {
      if (typeof val === 'string') return val.toLowerCase() === 'true' || val === '1';
      if (typeof val === 'boolean') return val;
      return defaultVal;
    }, z.boolean())
    .default(defaultVal);

const intFromEnv = (defaultVal: number) =>
  z.preprocess((val) => {
    if (val === undefined || val === '') return defaultVal;
    return parseInt(String(val), 10);
  }, z.number().int().positive());

const baseEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: intFromEnv(3001),
  DATABASE_URL: z
    .string()
    .url()
    .default('postgresql://postgres:postgres@localhost:5432/interrupt_iq?schema=public'),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  JWT_SECRET: z.string().default(DEV_FALLBACK_JWT_SECRET),

  // Token encryption (AES-256-GCM: 64 hex chars = 32 bytes)
  TOKEN_ENCRYPTION_KEY_ID: z.string().min(1).default('k1'),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'TOKEN_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)')
    .default(DEV_FALLBACK_ENCRYPTION_KEY),
  TOKEN_ENCRYPTION_PREVIOUS_KEYS: z.string().optional(),

  // Application URLs & CORS
  APP_BASE_URL: z.string().url().default('http://localhost:3001'),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  ALLOWED_ORIGINS: z.string().optional(),

  // Transactional Email (SMTP / Mailpit in dev)
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: intFromEnv(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('InterruptIQ <no-reply@interruptiq.local>'),
  SMTP_SECURE: boolFromEnv(false),

  // Integrations OAuth credentials
  SLACK_CLIENT_ID: z.string().optional(),
  SLACK_CLIENT_SECRET: z.string().optional(),
  SLACK_SIGNING_SECRET: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  LINEAR_CLIENT_ID: z.string().optional(),
  LINEAR_CLIENT_SECRET: z.string().optional(),
  ALLOW_MOCK_INTEGRATIONS: boolFromEnv(false),

  // Rate Limiting Configuration
  RATE_LIMIT_ENABLED: boolFromEnv(true),
  RATE_LIMIT_GLOBAL_MAX: intFromEnv(100),
  RATE_LIMIT_GLOBAL_WINDOW_MS: intFromEnv(60000),
  RATE_LIMIT_AUTH_MAX: intFromEnv(10),
  RATE_LIMIT_EVENTS_MAX: intFromEnv(120),
  RATE_LIMIT_DECISION_MAX: intFromEnv(60),
  RATE_LIMIT_RETRIEVAL_MAX: intFromEnv(20),
  RATE_LIMIT_CRITIC_MAX: intFromEnv(10),

  // Reverse proxy trust
  TRUST_PROXY: z
    .preprocess(
      (val) => {
        if (val === 'true' || val === true) return true;
        if (val === 'false' || val === false || val === undefined) return false;
        return val;
      },
      z.union([z.boolean(), z.string()])
    )
    .default(false),
});

export type AppEnv = z.infer<typeof baseEnvSchema>;

export function validateEnv(rawEnv: Record<string, string | undefined>): AppEnv {
  const isProd = rawEnv.NODE_ENV === 'production';

  if (isProd) {
    const missing: string[] = [];
    if (!rawEnv.JWT_SECRET) missing.push('JWT_SECRET');
    if (!rawEnv.TOKEN_ENCRYPTION_KEY) missing.push('TOKEN_ENCRYPTION_KEY');
    if (!rawEnv.DATABASE_URL) missing.push('DATABASE_URL');
    if (!rawEnv.REDIS_URL) missing.push('REDIS_URL');
    if (!rawEnv.ALLOWED_ORIGINS) missing.push('ALLOWED_ORIGINS');

    if (missing.length > 0) {
      throw new Error(`Missing mandatory production environment variables: ${missing.join(', ')}`);
    }

    if (rawEnv.JWT_SECRET!.length < 32 || KNOWN_WEAK_SECRETS.has(rawEnv.JWT_SECRET!)) {
      throw new Error(
        'JWT_SECRET must be at least 32 characters and must not use a default/placeholder value in production.'
      );
    }

    if (rawEnv.TOKEN_ENCRYPTION_KEY === DEV_FALLBACK_ENCRYPTION_KEY) {
      throw new Error(
        'TOKEN_ENCRYPTION_KEY must not use the development fallback key in production.'
      );
    }

    if (rawEnv.ALLOW_MOCK_INTEGRATIONS === 'true') {
      throw new Error('ALLOW_MOCK_INTEGRATIONS cannot be enabled in production.');
    }

    if (rawEnv.SLACK_CLIENT_ID && !rawEnv.SLACK_SIGNING_SECRET) {
      throw new Error(
        'SLACK_SIGNING_SECRET is required in production when SLACK_CLIENT_ID is set.'
      );
    }
  }

  const parsed = baseEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    throw new Error(`Invalid environment variables: ${JSON.stringify(parsed.error.format())}`);
  }

  return parsed.data;
}

let cachedEnv: AppEnv;
try {
  cachedEnv = validateEnv(process.env);
} catch (err: any) {
  console.error('❌ Invalid environment variables:', err.message);
  process.exit(1);
}

export const env = cachedEnv;
