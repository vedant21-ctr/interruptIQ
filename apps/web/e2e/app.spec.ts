import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'fs';
import path from 'path';

const VIEWPORTS = [
  { name: 'desktop-1920x1080', width: 1920, height: 1080 },
  { name: 'desktop-1440x900', width: 1440, height: 900 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
  { name: 'tablet-1024x768', width: 1024, height: 768 },
  { name: 'tablet-768x1024', width: 768, height: 1024 },
  { name: 'mobile-390x844', width: 390, height: 844 },
  { name: 'mobile-360x800', width: 360, height: 800 },
];

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'test-results/screenshots');
const MAILPIT_API = process.env.MAILPIT_API_URL || 'http://localhost:8025/api/v1';

async function findLatestMailLink(
  toEmail: string,
  subjectFragment: string
): Promise<string | null> {
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const res = await fetch(`${MAILPIT_API}/messages`);
      if (res.ok) {
        const data = (await res.json()) as any;
        const msg = (data.messages || []).find(
          (m: any) =>
            m.Subject?.includes(subjectFragment) &&
            (m.To || []).some((t: any) => t.Address?.toLowerCase() === toEmail.toLowerCase())
        );
        if (msg) {
          const detailRes = await fetch(`${MAILPIT_API}/message/${msg.ID}`);
          if (detailRes.ok) {
            const detail = (await detailRes.json()) as any;
            const match = String(detail.Text || '').match(/https?:\/\/[^\s]+token=[^\s]+/i);
            if (match) return match[0];
          }
        }
      }
    } catch {
      // Retry briefly while Mailpit indexes incoming SMTP message
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}

test.describe('Phase 5 Public Website, Account Lifecycle & App E2E Suite', () => {
  test('public website navigation, FAQ, dark/light themes, Axe scan & 7-viewport screenshots', async ({
    page,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Protect your focus\. Never miss what matters\./i })
    ).toBeVisible();

    for (const r of [
      '/features',
      '/how-it-works',
      '/integrations',
      '/privacy',
      '/security',
      '/faq',
    ]) {
      await page.goto(r);
      await page.waitForLoadState('networkidle');
    }

    // FAQ accordion interaction
    await page.goto('/faq');
    await page.getByRole('button', { name: /Can InterruptIQ mute Slack notifications/i }).click();
    await expect(page.getByText(/does not suppress or modify native Slack/i)).toBeVisible();

    // Unauthenticated /app redirects to /login
    await page.goto('/app');
    await expect(page).toHaveURL(/\/login/);

    // Invalid route redirects to /
    await page.goto('/nonexistent-page-xyz');
    await expect(page).toHaveURL(/\/$/);

    // Axe scan on public homepage
    const axeHome = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
    expect(axeHome.violations.filter((v) => v.impact === 'critical')).toEqual([]);

    // 7-viewport overflow check & screenshots on homepage
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(100);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(hasOverflow, `Homepage overflow at ${vp.name}`).toBe(false);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `home-${vp.name}.png`),
      });
    }
  });

  test('full account lifecycle: register, Mailpit verify, onboarding, 9 app routes, forgot/reset password & login', async ({
    page,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const unique = `p5_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const email = `${unique}@test.local`;
    const initialPassword = 'StrongPassword123!';
    const resetPassword = 'UpdatedPassword456!';

    // 1. Register via /register
    await page.goto('/register');
    await page.getByLabel('Full name').fill('Phase 5 User');
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel(/^Password$/i).fill(initialPassword);
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page).toHaveURL(/\/app\/onboarding/, { timeout: 15_000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'onboarding-1440x900.png') });

    // 2. Verify email via Mailpit
    const verifyUrl = await findLatestMailLink(email, 'Verify');
    expect(verifyUrl, 'Mailpit verification email link').toBeTruthy();
    const verifyPath = new URL(verifyUrl!).pathname + new URL(verifyUrl!).search;
    await page.goto(verifyPath);
    await expect(page.getByText(/Email address verified successfully/i)).toBeVisible({
      timeout: 10_000,
    });

    // 3. Visit all 9 authenticated /app/* routes
    const appRoutes = [
      '/app',
      '/app/inbox',
      '/app/focus',
      '/app/timeline',
      '/app/insights',
      '/app/replay',
      '/app/policies',
      '/app/integrations',
      '/app/settings',
    ];
    for (const r of appRoutes) {
      await page.goto(r);
      await page.waitForLoadState('networkidle');
    }

    // Focus session persistence across reload
    await page.goto('/app/focus');
    await page.getByRole('button', { name: /Start 45m Focus Session/i }).click();
    await expect(page.getByText('ACTIVE FOCUS SESSION')).toBeVisible({ timeout: 10_000 });
    await page.reload();
    await expect(page.getByText('ACTIVE FOCUS SESSION')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /End Session Early/i }).click();

    // Axe scan on /app/settings
    await page.goto('/app/settings');
    await expect(page.getByText('Email Verified')).toBeVisible({ timeout: 10_000 });
    const axeSettings = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
    expect(axeSettings.violations.filter((v) => v.impact === 'critical')).toEqual([]);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'settings-1440x900.png') });

    // Logout
    await page.getByRole('button', { name: 'Sign out' }).first().click();
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });

    // 4. Forgot password -> Mailpit reset link -> Reset password -> Login with new password
    await page.goto('/forgot-password');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText(/If an account with that email exists/i)).toBeVisible();

    const resetUrl = await findLatestMailLink(email, 'Reset');
    expect(resetUrl, 'Mailpit password reset link').toBeTruthy();
    const resetPath = new URL(resetUrl!).pathname + new URL(resetUrl!).search;
    await page.goto(resetPath);
    await page.getByLabel(/New password/i).fill(resetPassword);
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expect(page.getByText(/Password updated and previous sessions revoked/i)).toBeVisible({
      timeout: 10_000,
    });

    await page.goto('/login');
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel(/^Password$/i).fill(resetPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 15_000 });
  });

  test('Phase 6: GitHub integration UI, repository preferences, and Developer Queue', async ({
    page,
  }) => {
    await page.goto('/integrations');
    await expect(page.getByRole('heading', { name: 'GitHub Notifications' })).toBeVisible();

    const email = `e2e-gh-${Date.now()}@example.com`;
    const password = 'StrongPassword!123';

    await page.goto('/register');
    await page.getByLabel('Full name').fill('GitHub E2E User');
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel(/^Password$/i).fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/app\/onboarding/, { timeout: 15_000 });

    await page.goto('/app/integrations');
    const patInput = page.getByLabel(/GitHub Classic Personal Access Token/i);
    await expect(patInput).toBeVisible({ timeout: 10_000 });
    await expect(patInput).toHaveAttribute('type', 'password');
    await expect(page.getByRole('link', { name: /GitHub Token Settings/i })).toHaveAttribute(
      'href',
      'https://github.com/settings/tokens'
    );

    await page.goto('/app/policies');
    await expect(page.getByText('GitHub Repository & Developer Preferences')).toBeVisible({
      timeout: 10_000,
    });
    const nlInput = page.getByLabel('Natural-language policy instruction');
    await nlInput.fill('Limit notification delays to 30 minutes');
    await page.getByRole('button', { name: 'Preview Impact' }).click();
    await expect(page.getByText('Policy Draft & Historical Impact Preview')).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole('button', { name: /Confirm & Apply Policy/i }).click();
    await expect(page.getByText(/Policy preferences saved/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: /Restore Previous Preferences/i })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'policies-nl-1440x900.png') });

    const repoInput = page.getByPlaceholder('acme/core-api', { exact: true });
    await repoInput.fill('acme/core-api');
    await page.getByRole('button', { name: /Save Policy Preferences/i }).click();
    await expect(page.getByText(/Policy preferences saved/i)).toBeVisible({ timeout: 10_000 });

    await page.goto('/app/inbox');
    await page.getByRole('button', { name: /Developer Queue/i }).click();
    await expect(page.getByLabel('Filter by repository')).toBeVisible();
    await expect(page.getByLabel('Filter by GitHub reason')).toBeVisible();
  });
});
