import { defineConfig } from 'vitest/config';
import path from 'path';

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ||
  (process.env.CI && process.env.DATABASE_URL) ||
  'postgresql://postgres:postgres@localhost:5432/interrupt_iq_test?schema=public';

process.env.DATABASE_URL = testDatabaseUrl;
process.env.NODE_ENV = 'test';
process.env.ALLOW_MOCK_INTEGRATIONS = process.env.ALLOW_MOCK_INTEGRATIONS || 'true';

export default defineConfig({
  test: {
    environment: 'node',
    hookTimeout: 30000,
    testTimeout: 30000,
    setupFiles: ['./test/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts', 'src/**/*.d.ts'],
    },
  },
  resolve: {
    alias: {
      '@interrupt-iq/embedding-engine': path.resolve(
        __dirname,
        '../../packages/embedding-engine/src/index.ts'
      ),
      '@interrupt-iq/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
      '@interrupt-iq/ai-core': path.resolve(__dirname, '../../packages/ai-core/src/index.ts'),
    },
  },
});
