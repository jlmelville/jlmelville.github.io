import { copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const meyer = '/optimizer-atlas/#problem=meyer&color=objective';
const find = async (page, kind, query) => {
  await page.getByRole('button', { name: kind }).click();
  const search = page.getByRole('searchbox');
  await search.fill(query);
  await search.press('Enter');
};

test('the standalone Atlas can find either kind of point and explain a neighbor offline', async ({
  page,
  context
}, testInfo) => {
  // A downloaded page has no neighboring site files, even when file: access is allowed.
  const standalone = pathToFileURL(testInfo.outputPath('atlas.html'));
  await copyFile(new URL('../optimizer-atlas/index.html', import.meta.url), standalone);
  await context.setOffline(true);
  const requests = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url !== standalone.href && /^(https?|file):/.test(url)) requests.push(url);
  });
  await page.goto(standalone.href);
  // Firefox can block a neighboring file before reporting a request.
  await expect(page.locator('script[src], link[rel="stylesheet"]')).toHaveCount(0);
  await find(page, 'Find an optimizer setting', 'BFGS');
  await expect(page.locator('#oi strong')).toHaveText('BFGS');
  await find(page, 'Find a problem', 'Meyer');
  await expect(page.locator('#problem [aria-selected=true]')).toHaveAccessibleName(/^Meyer,/);
  await page.getByRole('button', { name: 'Objective success' }).click();
  await expect(page.locator('#optimizer .hit')).toHaveCount(40);
  const info = page.locator('#comparison');
  await info.locator('summary').click();
  await expect(info).toContainText('CURLY20 · nearest by measurements');
  await expect(info).toContainText('CURLY30 · nearest on PCA');
  await expect(info).toContainText('3 for Meyer and 5,001 for CURLY30');
  await page.getByRole('button', { name: 'UMAP' }).click();
  await expect(info).toContainText('CURLY30 · nearest on UMAP');
  await expect(page.locator('#optimizer .hit')).toHaveCount(40);
  await find(page, 'Find an optimizer setting', 'CG HZ+ MT + L-BFGS');
  await expect(page.locator('.summary')).toContainText('37 of 41 problems');
  await expect(page.locator('#problem .na')).toHaveCount(6);
  await expect(info).toContainText('All five transformed measurements match');
  await page.getByRole('button', { name: 'Details & R' }).click();
  await expect(page.locator('#code')).toContainText('cg_update = "HZ+"');
  await page.keyboard.press('Escape');
  await expect(page.locator('#detail')).toBeHidden();
  await expect(page.locator('.summary')).toContainText('37 of 41 problems');
  await find(page, 'Find a problem', 'BDQRTIC');
  await expect(page.locator('#optimizer .na')).toHaveCount(106);
  await expect(page.locator('.summary')).toContainText('No objective reference');
  await page.getByRole('button', { name: 'Clear ×' }).click();
  await expect(info).toBeHidden();
  expect(requests).toEqual([]);
});

test('skip, history and redraws preserve the active option separately from the selection', async ({
  page
}) => {
  await page.goto(meyer + '&map=umap');
  const link = page.url();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await expect(page).toHaveURL(link);
  const plot = page.getByRole('listbox', { name: 'Optimizers' });
  await plot.press('Home');
  await plot.press('ArrowDown');
  const option = plot.getByRole('option', { name: /^BFGS,/ });
  const active = await option.getAttribute('id');
  await plot.press('Enter');
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await expect(plot).toHaveAttribute('aria-activedescendant', active);
  await plot.press('End');
  const last = await plot.getByRole('option').last().getAttribute('id');
  await page.setViewportSize({ width: 768, height: 820 });
  await expect(plot).toHaveAttribute('aria-activedescendant', last);
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await expect(plot.locator('.cursor[visibility=visible]').first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(link);
  await expect(page.locator('.summary')).toContainText('40 of 106');
  const problems = page.getByRole('listbox', { name: 'Problems' });
  await problems.press('Home');
  await problems.pressSequentially('mey');
  const selected = problems.getByRole('option', { name: /^Meyer,/ });
  await expect(problems).toHaveAttribute(
    'aria-activedescendant',
    await selected.getAttribute('id')
  );
});

test('pan, drag and reset move only one map without changing the selection', async ({ page }) => {
  await page.goto(meyer);
  const optimizer = page.locator('#optimizer');
  const fixed = page.locator('#problem .selectedRing');
  const x = await fixed.getAttribute('cx');
  const first = optimizer.locator('.point').first();
  const initial = await first.getAttribute('transform');
  await page.getByRole('button', { name: 'Zoom in on optimizer map' }).click();
  await expect(first).not.toHaveAttribute('transform', initial);
  await page.getByRole('button', { name: 'Pan left' }).click();
  const panned = await first.getAttribute('transform');
  const box = await optimizer.boundingBox();
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + 100, { steps: 5 });
  await page.mouse.up();
  await expect(first).not.toHaveAttribute('transform', panned);
  await expect(fixed).toHaveAttribute('cx', x);
  await expect(page.locator('.summary')).toContainText('40 of 106');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /Reset optimizer map/ }).click();
  await expect(first).toHaveAttribute('transform', initial);
  await expect(page.getByRole('button', { name: 'Pan left' })).toHaveCount(0);
});

test('a hover card stays readable and Escape keeps the selected point', async ({ page }) => {
  await page.goto(meyer);
  await page.clock.install();
  const dot = await page.locator('#problem .selectedRing').boundingBox();
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  const tip = page.locator('#tip');
  await expect(tip).toContainText('Meyer');
  await tip.hover();
  await page.clock.fastForward(1000);
  await expect(tip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
  await expect(page.locator('.summary')).toContainText('40 of 106');
});

test.describe('overlapping settings on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('a tap can select either setting at the same PCA location', async ({ page }) => {
    await page.goto('/optimizer-atlas/#optimizer=CG+HZ+MT+%2B+L-BFGS');
    const ring = page.locator('#optimizer .selectedRing');
    await ring.scrollIntoViewIfNeeded();
    const dot = await ring.boundingBox();
    await page.touchscreen.tap(dot.x + dot.width / 2, dot.y + dot.height / 2);
    const dialog = page.getByRole('dialog', { name: /nearby settings/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('searchbox').fill('HZ MT L-BFGS');
    await expect(dialog.getByRole('button', { name: /^CG HZ\+? MT \+ L-BFGS/ })).toHaveCount(2);
    await dialog.getByRole('button', { name: /^CG HZ\+ MT \+ L-BFGS/ }).tap();
    await expect(page.locator('#oi strong')).toHaveText('CG HZ+ MT + L-BFGS');
    await expect(page.locator('.summary')).toContainText('38 of 47');
    await expect(page.locator('#problem .hit')).toHaveCount(38);
  });
});
