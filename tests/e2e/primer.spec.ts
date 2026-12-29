import { expect, test } from '@playwright/test';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

test('primer redirects, paginates one unit at a time, and keeps history', async ({ page }) => {
  await page.goto('/');
  const topic = page.getByRole('link', { name: /Reading C\+\+/ });
  await topic.click();
  await expect(page).toHaveURL(/\/t\/reading-primer\/l1#l1-/);
  // Ten-unit navigator plus five-page nav, all freely accessible.
  await expect(page.getByRole('navigation', { name: 'Units on this page' }).getByRole('button')).toHaveCount(10);
  await expect(page.getByRole('navigation', { name: 'Primer pages' }).getByRole('link')).toHaveCount(5);
  await expect(page.getByRole('heading', { name: /Unit 1:/ })).toBeVisible();
  // Navigate to unit 6 and back/forward through browser history.
  await page.getByRole('navigation', { name: 'Units on this page' }).getByRole('button', { name: /Unit 6/ }).click();
  await expect(page).toHaveURL(/#l1-l1-functions-are-jobs$/);
  await expect(page.getByRole('heading', { name: /Unit 6:/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: /Unit 1:/ })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: /Unit 6:/ })).toBeVisible();
  // Previous/Next controls move one unit at a time.
  await page.getByRole('navigation', { name: 'Previous and next units' }).getByRole('button', { name: /Using a job/ }).click();
  await expect(page.getByRole('heading', { name: /Unit 7:/ })).toBeVisible();
});

test('legacy primer anchors land on their new pages', async ({ page }) => {
  await page.goto('/t/reading-primer');
  await expect(page).toHaveURL(/\/t\/reading-primer\/l1/);
  await page.goto('/t/reading-primer#reading-primer-L3');
  await expect(page).toHaveURL(/\/t\/reading-primer\/l3/);
  await page.goto('/t/reading-primer#reading-primer-practice');
  await expect(page).toHaveURL(/\/t\/reading-primer\/practice/);
});

test('correct-only credit: wrong earns nothing, retry earns exactly 2%, reload keeps it', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('oop-progress-v1') === null) {
      localStorage.setItem('oop-progress-v1', JSON.stringify({ version: 1, done: { 'reading-primer#L1': true }, quizzes: { 'reading-primer#L1#0': true } }));
    }
  });
  // Historical flags count for nothing on the new pages.
  await page.goto('/t/reading-primer/l1#l1-l1-main-entry');
  await expect(page.getByText('0% complete across Primer', { exact: false })).toBeVisible();
  const quiz = page.getByRole('region', { name: 'Multiple choice', exact: true });
  await quiz.getByRole('button', { name: 'At the first line of the file, whatever it is', exact: true }).click();
  await expect(quiz.getByText('Not quite — read the note below, then try again.')).toBeVisible();
  await expect(page.getByText('0% complete across Primer', { exact: false })).toBeVisible();
  await quiz.getByRole('button', { name: 'Try again' }).click();
  await quiz.getByRole('button', { name: 'At the function named `main`, following each line down', exact: true }).click();
  await expect(quiz.getByText('Correct.', { exact: true })).toBeVisible();
  await expect(page.getByText('Unit completed', { exact: true })).toBeVisible();
  await expect(page.getByText('2% complete across Primer', { exact: false })).toBeVisible();
  await expect(page.getByText('L1: 1/10 units complete', { exact: false })).toBeVisible();
  // Duplicate correct submissions cannot inflate progress; reload preserves it.
  await page.reload();
  await expect(page.getByText('2% complete across Primer', { exact: false })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('oop-progress-v1') ?? '{}'));
  await page.goto('/');
  const primer = page.getByRole('link', { name: /Reading C\+\+/ });
  await expect(primer).toHaveAccessibleDescription('2% complete. L1 10%, L2 0%, L3 0%, L4 0%.');
  await expect(primer.locator('.topic-ring small')).toHaveText('2%');
  await expect(primer.locator('.topic-step')).toHaveText(['L1', 'L2', 'L3', 'L4']);
  expect(saved.version).toBe(1);
  expect(saved.done['reading-primer#L1']).toBe(true);
  expect(saved.done['reading-primer@curriculum-v1#l1#l1-main-entry']).toBe(true);
  expect(Object.keys(saved.done).filter((k: string) => (k as string).startsWith('reading-primer@curriculum-v1'))).toHaveLength(1);
});

test('solution reveals earn nothing; practice credit is self-reported and can be unchecked', async ({ page }) => {
  await page.goto('/t/reading-primer/practice');
  await expect(page.getByRole('heading', { name: /Unit 1:/ })).toBeVisible();
  await expect(page.getByText('0% complete across Primer', { exact: false })).toBeVisible();
  // Opening the reference solution grants no credit.
  await page.getByText('Solution and self-check: trace a call and return', { exact: true }).click();
  await expect(page.getByText('0% complete across Primer', { exact: false })).toBeVisible();
  const check = page.getByRole('checkbox', { name: 'My tests pass.' });
  await expect(page.getByText('Self-reported local verification', { exact: false })).toBeVisible();
  await check.check();
  await expect(page.getByText('2% complete across Primer', { exact: false })).toBeVisible();
  await check.uncheck();
  await expect(page.getByText('0% complete across Primer', { exact: false })).toBeVisible();
});

test('practice archive contains runnable source', async ({ page }) => {
  await page.goto('/t/reading-primer/practice');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download all practice files (.tar)' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('primer-practice.tar');
  const folder = mkdtempSync(join(tmpdir(), 'primer-browser-download-'));
  try {
    await download.saveAs(join(folder, 'practice.tar'));
    execFileSync('tar', ['-xf', 'practice.tar'], { cwd: folder });
    const starter = readFileSync(join(folder, 'practice/primer/trace-calls/starter.cpp'), 'utf8');
    expect(starter).toContain('#include');
    expect(starter).toContain('void require(bool condition');
    expect(readFileSync(join(folder, 'practice/primer/trace-calls/solution.cpp'), 'utf8')).toContain('PASS: trace-calls');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('primer pages stay readable on mobile in both themes with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/t/reading-primer/l1');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  // Keyboard-only path: tab to a unit button, open with Enter, answer with keys.
  const unitButton = page.getByRole('navigation', { name: 'Units on this page' }).getByRole('button', { name: /^Unit 1:/ });
  await unitButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /^Unit 1:/ })).toBeVisible();
  const answer = page.getByRole('region', { name: 'Multiple choice', exact: true })
    .getByRole('button', { name: 'At the function named `main`, following each line down', exact: true });
  await answer.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Correct.', { exact: true })).toBeVisible();
  await expect(page.getByText('2% complete across Primer', { exact: false })).toBeVisible();
  await page.getByRole('navigation', { name: 'Primer pages' }).getByRole('link', { name: /Practice/ }).click();
  await expect(page.getByRole('heading', { name: /C\+\+ Practice/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
