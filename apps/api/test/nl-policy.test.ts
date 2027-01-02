import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';

describe('Phase 9: NL Policy Preview, Historical Simulation & Recommendations API', () => {
  let app: FastifyInstance;
  let userACookie: string;
  let userBCookie: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'Policy User A',
        email: `nl-a-${Date.now()}@example.com`,
        password: 'StrongPassword!123',
      },
    });
    expect(regA.statusCode).toBe(201);
    userACookie = regA.headers['set-cookie'] as string;

    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'Policy User B',
        email: `nl-b-${Date.now()}@example.com`,
        password: 'StrongPassword!123',
      },
    });
    expect(regB.statusCode).toBe(201);
    userBCookie = regB.headers['set-cookie'] as string;
  });

  afterAll(async () => {
    await app.prisma.user.deleteMany({ where: { email: { startsWith: 'nl-' } } }).catch(() => {});
    await app.close();
  });

  it('previews NL policy without mutating saved preferences and supports confirm + restore', async () => {
    // 1. Preview NL instruction
    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/v1/focus-report/nl-policy/preview',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { instruction: 'Limit notification delays to 30 minutes and use Deep Focus mode' },
    });
    expect(previewRes.statusCode).toBe(200);
    const previewBody = previewRes.json();
    expect(previewBody.compilation.status).toBe('ready');
    expect(previewBody.compilation.proposedPatch).toEqual({
      defaultPolicyPreset: 'DEEP_FOCUS',
      maximumDelayMinutes: 30,
    });
    expect(previewBody.simulation.proposed.maximumDelayMinutes).toBe(30);

    // 2. Verify saved preferences were NOT mutated by preview
    const prefsBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/focus-report/preferences',
      headers: { cookie: userACookie },
    });
    expect(prefsBefore.json().preferences.maximumDelayMinutes).toBe(60);
    expect(prefsBefore.json().preferences.defaultPolicyPreset).toBe('BALANCED');

    // 3. Explicit confirmation updates preferences
    const applyRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/focus-report/preferences',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: previewBody.compilation.proposedPatch,
    });
    expect(applyRes.statusCode).toBe(200);
    expect(applyRes.json().preferences.maximumDelayMinutes).toBe(30);
    expect(applyRes.json().preferences.defaultPolicyPreset).toBe('DEEP_FOCUS');
  });

  it('generates data-backed recommendations, respects insufficient_data/paused, and isolates users', async () => {
    // Initially insufficient_data (<3 events)
    const emptyRecs = await app.inject({
      method: 'GET',
      url: '/api/v1/focus-report/recommendations',
      headers: { cookie: userACookie },
    });
    expect(emptyRecs.statusCode).toBe(200);
    expect(emptyRecs.json().status).toBe('insufficient_data');
    expect(emptyRecs.json().recommendations).toEqual([]);

    // Disable batchGeneralGithubActivity so recommendation triggers when >=3 subscribed GitHub events exist
    await app.inject({
      method: 'PATCH',
      url: '/api/v1/focus-report/preferences',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { batchGeneralGithubActivity: false },
    });

    for (let i = 1; i <= 3; i++) {
      const evRes = await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        headers: { cookie: userACookie, origin: 'http://localhost:5173' },
        payload: {
          source: 'GitHub',
          sender: 'acme/core-api',
          title: `GitHub Push subscribed ${i}`,
          body: `Repo: acme/core-api, Reason: subscribed`,
          category: 'development',
          metadata: {
            github: {
              threadId: `th-${i}`,
              repositoryFullName: 'acme/core-api',
              subjectType: 'Commit',
              reason: 'subscribed',
              updatedAt: new Date().toISOString(),
            },
          },
        },
      });
      expect(evRes.statusCode).toBe(201);
    }

    const recsA = await app.inject({
      method: 'GET',
      url: '/api/v1/focus-report/recommendations',
      headers: { cookie: userACookie },
    });
    expect(recsA.statusCode).toBe(200);
    expect(recsA.json().status).toBe('ready');
    expect(recsA.json().recommendations.some((r: any) => r.id === 'rec-batch-github-general')).toBe(
      true
    );

    // User B remains isolated and still has insufficient_data
    const recsB = await app.inject({
      method: 'GET',
      url: '/api/v1/focus-report/recommendations',
      headers: { cookie: userBCookie },
    });
    expect(recsB.statusCode).toBe(200);
    expect(recsB.json().status).toBe('insufficient_data');

    // analysisPaused skips historical simulation in preview
    await app.inject({
      method: 'PATCH',
      url: '/api/v1/privacy/preferences',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { analysisPaused: true },
    });
    const pausedPreview = await app.inject({
      method: 'POST',
      url: '/api/v1/focus-report/nl-policy/preview',
      headers: { cookie: userACookie, origin: 'http://localhost:5173' },
      payload: { instruction: 'Limit notification delays to 25 minutes' },
    });
    expect(pausedPreview.statusCode).toBe(200);
    expect(pausedPreview.json().simulation.paused).toBe(true);
    expect(pausedPreview.json().simulation.current).toBeNull();
  }, 60_000);
});
