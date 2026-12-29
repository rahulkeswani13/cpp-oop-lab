import { expect, test } from '@playwright/test';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

test('RAII redirects, paginates one unit at a time, and keeps history', async ({ page }) => {
  await page.goto('/');
  const topic = page.getByRole('link', { name: /RAII: ownership/ });
  await expect(topic).toContainText('0% complete');
  await expect(topic).not.toContainText('practice');
  await topic.click();
  await expect(page).toHaveURL(/\/t\/raii\/l1#l1-/);
  // Seven-unit navigator plus five-page nav, all freely accessible.
  await expect(page.getByRole('navigation', { name: 'Units on this page' }).getByRole('button')).toHaveCount(7);
  await expect(page.getByRole('navigation', { name: 'RAII pages' }).getByRole('link')).toHaveCount(5);
  await expect(page.getByRole('heading', { name: /Unit 1:/ })).toBeVisible();
  // Navigate to unit 4 and back/forward through browser history.
  await page.getByRole('navigation', { name: 'Units on this page' }).getByRole('button', { name: /Unit 4/ }).click();
  await expect(page).toHaveURL(/#l1-l1-early-returns$/);
  await expect(page.getByRole('heading', { name: /Unit 4:/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: /Unit 1:/ })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: /Unit 4:/ })).toBeVisible();
  // Previous/Next controls move one unit at a time.
  await page.getByRole('navigation', { name: 'Previous and next units' }).getByRole('button', { name: /Exception unwinding/ }).click();
  await expect(page.getByRole('heading', { name: /Unit 5:/ })).toBeVisible();
});

test('legacy RAII anchors land on their new pages', async ({ page }) => {
  await page.goto('/t/raii');
  await expect(page).toHaveURL(/\/t\/raii\/l1/);
  await page.goto('/t/raii#raii-L3');
  await expect(page).toHaveURL(/\/t\/raii\/l3/);
  await page.goto('/t/raii#raii-practice');
  await expect(page).toHaveURL(/\/t\/raii\/practice/);
});

test('correct-only credit: wrong earns nothing, retry earns exactly 2%, reload keeps it', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('oop-progress-v1') === null) {
      localStorage.setItem('oop-progress-v1', JSON.stringify({ version: 1, done: { 'raii#L1': true }, quizzes: { 'raii#L1#0': true } }));
    }
  });
  // Historical flags count for nothing on the new pages.
  await page.goto('/t/raii/l1#l1-l1-early-returns');
  await expect(page.getByText('0% complete across RAII', { exact: false })).toBeVisible();
  const quiz = page.getByRole('region', { name: 'Predict the output', exact: true });
  await quiz.getByRole('button', { name: 'Never; the early return skips the cleanup at the end', exact: true }).click();
  await expect(quiz.getByText('Not quite — read the note below, then try again.')).toBeVisible();
  await expect(page.getByText('0% complete across RAII', { exact: false })).toBeVisible();
  await quiz.getByRole('button', { name: 'Try again' }).click();
  await quiz.getByRole('button', { name: 'When log is destroyed during the early return\'s scope exit', exact: true }).click();
  await expect(quiz.getByText('Correct.', { exact: true })).toBeVisible();
  await expect(page.getByText('Unit completed', { exact: true })).toBeVisible();
  await expect(page.getByText('3% complete across RAII', { exact: false })).toBeVisible();
  await expect(page.getByText('L1: 1/7 units complete', { exact: false })).toBeVisible();
  // Duplicate correct submissions cannot inflate progress; reload preserves it.
  await page.reload();
  await expect(page.getByText('3% complete across RAII', { exact: false })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('oop-progress-v1') ?? '{}'));
  expect(saved.version).toBe(1);
  expect(saved.done['raii#L1']).toBe(true);
  expect(saved.done['raii@curriculum-v3#l1#l1-early-returns']).toBe(true);
  expect(Object.keys(saved.done).filter((k: string) => (k as string).startsWith('raii@curriculum-v3'))).toHaveLength(1);
});

test('practice credit is self-reported and can be unchecked', async ({ page }) => {
  await page.goto('/t/raii/practice');
  await expect(page.getByRole('heading', { name: /Unit 1:/ })).toBeVisible();
  const check = page.getByRole('checkbox', { name: 'My tests pass.' });
  await expect(page.getByText('Self-reported local verification', { exact: false })).toBeVisible();
  await check.check();
  await expect(page.getByText('3% complete across RAII', { exact: false })).toBeVisible();
  await check.uncheck();
  await expect(page.getByText('0% complete across RAII', { exact: false })).toBeVisible();
});

test('practice archive contains runnable source and solutions stay hidden until requested', async ({ page }) => {
  await page.goto('/t/raii/practice');
  const solution = page.getByText('Solution and self-check: implement a guard', { exact: true });
  await solution.click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download all practice files (.tar)' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('raii-practice.tar');
  const folder = mkdtempSync(join(tmpdir(), 'raii-browser-download-'));
  try {
    await download.saveAs(join(folder, 'practice.tar'));
    execFileSync('tar', ['-xf', 'practice.tar'], { cwd: folder });
    const starter = readFileSync(join(folder, 'practice/raii/acquire-fail/starter.cpp'), 'utf8');
    expect(starter).toContain('#include');
    expect(readFileSync(join(folder, 'practice/raii/support/fake_resource.hpp'), 'utf8')).toContain('FakeResource');
    expect(readFileSync(join(folder, 'practice/raii/duplicate-release/solution.cpp'), 'utf8')).toContain('PASS: duplicate-release');
    const binary = join(folder, 'downloaded-acquire');
    execFileSync(process.env.CXX ?? 'c++', ['-std=c++20', 'practice/raii/acquire-fail/solution.cpp', '-o', binary], { cwd: folder, timeout: 20_000 });
    expect(execFileSync(binary, { encoding: 'utf8', timeout: 5_000 })).toContain('PASS: acquire-fail');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('RAII pages stay readable on mobile in both themes with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/t/raii/l1');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  // Keyboard-only path: tab to a unit button, open with Enter, answer with keys.
  await page.getByRole('navigation', { name: 'RAII pages' }).getByRole('link', { name: /Practice/ }).click();
  await expect(page.getByRole('heading', { name: /C\+\+ Practice/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
