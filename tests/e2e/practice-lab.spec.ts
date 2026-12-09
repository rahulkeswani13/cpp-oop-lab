import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

function labFor(page: Page) {
  return page.locator('details', {
    has: page.locator('summary', { hasText: 'Practice lab — run' }),
  });
}

test.describe('dev server practice lab', () => {
  // The practice lab needs the dev-only runner, so these tests are skipped in
  // build/preview mode (`PLAYWRIGHT_USE_BUILD=1`), where /api/lab/* is absent.
  test.skip(process.env.PLAYWRIGHT_USE_BUILD === '1', 'practice lab needs the dev server');

  test('the lab compiles and runs the starter in the page', async ({ page }) => {
    await page.goto('/t/raii/practice');
    await expect(page.getByRole('heading', { name: /Unit 1:/ })).toBeVisible();
    const lab = labFor(page);
    await lab.locator('summary').click();
    await lab.getByRole('button', { name: 'Run', exact: true }).click();
    // The starter intentionally fails its own checks; the page must show the
    // compiler's real run output, not a compilation error.
    await expect(lab.locator('figure', { hasText: 'Program output' })).toContainText(
      'FAIL: guard-basics',
      { timeout: 30_000 },
    );
    await expect(lab.getByRole('status')).toHaveText('Program exited 1');
    await expect(lab).not.toContainText('Compilation failed');
  });

  test('drafts survive a reload and Reset restores the starter', async ({ page }) => {
    await page.goto('/t/raii/practice');
    const lab = labFor(page);
    await lab.locator('summary').click();
    const editor = lab.locator('.cm-content');
    await expect(editor).toBeVisible({ timeout: 15_000 });
    await editor.click();
    await page.keyboard.type('// draft-note');
    await page.waitForTimeout(700); // let the debounced save land
    await page.reload();
    await lab.locator('summary').click();
    await expect(lab.locator('.cm-content')).toContainText('// draft-note', { timeout: 15_000 });
    await lab.getByRole('button', { name: 'Reset to starter' }).click();
    await expect(lab.getByRole('button', { name: 'Starters restored' })).toBeVisible();
    await expect(lab.locator('.cm-content')).not.toContainText('// draft-note', { timeout: 5_000 });
  });

  test('cmake-build keeps its local-only note and multi-file labs expose file tabs', async ({ page }) => {
    await page.goto('/t/project-engineering/practice#practice-cmake-build');
    await expect(
      page.getByText('This exercise needs new files and cmake; run it locally with the commands below.'),
    ).toBeVisible();
    await expect(page.locator('summary', { hasText: 'Practice lab — run' })).toHaveCount(0);

    await page.goto('/t/headers/practice#practice-split-project');
    const lab = labFor(page);
    await lab.locator('summary').click();
    await expect(lab.getByRole('button', { name: 'calc.hpp' })).toBeVisible({ timeout: 15_000 });
    await expect(lab.getByRole('button', { name: 'calc.cpp' })).toBeVisible();
    await expect(lab.getByRole('button', { name: 'starter.cpp' })).toBeVisible();
  });
});

test.describe('hosted static build practice lab', () => {
  test.skip(process.env.PLAYWRIGHT_USE_BUILD !== '1', 'hosted static behavior runs against the production build');

  test('shows immediate local setup message without probing /api/lab and keeps downloads and terminal commands', async ({ page }) => {
    const labRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/lab/')) {
        labRequests.push(request.url());
      }
    });

    await page.goto('/t/raii/practice');
    await expect(
      page.getByText('In-browser Compile & Run is available only when running the local dev server'),
    ).toBeVisible();
    await expect(page.locator('summary', { hasText: 'Practice lab — run' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Download all practice files (.tar)' })).toBeVisible();
    await expect(page.getByText('Set up and run locally')).toBeVisible();
    await expect(page.locator('figure', { hasText: 'Terminal · Implement a guard' })).toBeVisible();

    await page.goto('/t/headers/practice#practice-split-project');
    await expect(
      page.getByText('In-browser Compile & Run is available only when running the local dev server'),
    ).toBeVisible();
    await expect(page.locator('summary', { hasText: 'Practice lab — run' })).toHaveCount(0);

    expect(labRequests).toEqual([]);
  });
});

test('practice cards show repository paths without a stray dollar sign', async ({ page }) => {
  await page.goto('/t/reading-primer/practice#practice-const-lock');
  const exercise = page.locator('section', { has: page.locator('#practice-const-lock') });
  await expect(
    exercise.getByText('practice/primer/const-lock/README.md', { exact: true }),
  ).toBeVisible();
  await expect(exercise).not.toContainText('practice/$primer/');
});
