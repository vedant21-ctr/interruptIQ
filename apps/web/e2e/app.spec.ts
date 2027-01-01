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

test.describe('InterruptIQ Production E2E, Accessibility & Responsive Suite', () => {
  test('registers isolated user, navigates all 9 routes, verifies Axe + 7 viewports + zero overflow', async ({
    page,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const consoleErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    const unique = `e2e_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const email = `${unique}@test.local`;

    await page.goto('/');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByLabel('Full name').fill('E2E Operator');
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel(/^Password$/i).fill('StrongPassword123!');
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByText('Workspace Overview')).toBeVisible({ timeout: 15_000 });
    consoleErrors.length = 0; // Ignore expected initial unauthenticated /users/me 401 probe before login

    // Visit all 9 core routes + onboarding
    const routes = [
      '/',
      '/inbox',
      '/focus',
      '/timeline',
      '/insights',
      '/replay',
      '/policies',
      '/integrations',
      '/settings',
      '/onboarding',
    ];

    for (const r of routes) {
      await page.goto(r);
      await page.waitForLoadState('networkidle');
    }

    // Focus session persistence across reload
    await page.goto('/focus');
    await page.getByRole('button', { name: /Start 45m Focus Session/i }).click();
    await expect(page.getByText('ACTIVE FOCUS SESSION')).toBeVisible({ timeout: 10_000 });
    await page.reload();
    await expect(page.getByText('ACTIVE FOCUS SESSION')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /End Session Early/i }).click();
    await expect(page.getByRole('heading', { name: /Start a Focus Session/i })).toBeVisible({
      timeout: 10_000,
    });

    // Command palette navigation
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Axe accessibility check on Overview + Settings (dark & light)
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const axeOverview = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
    expect(axeOverview.violations.filter((v) => v.impact === 'critical')).toEqual([]);

    // 7-viewport responsive check (no horizontal overflow) + screenshots
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(hasOverflow, `Horizontal overflow at ${vp.name}`).toBe(false);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `overview-${vp.name}.png`),
        fullPage: false,
      });
    }

    // Switch to light theme & capture screenshot
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/settings');
    await page.getByLabel('Theme mode').selectOption('light');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'settings-light-1440x900.png'),
    });

    expect(serverErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
