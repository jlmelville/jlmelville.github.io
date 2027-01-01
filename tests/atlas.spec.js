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

async function showMatches(page, kind, query) {
  await page.getByRole('button', { name: kind }).click();
  await page.getByRole('searchbox').fill(query);
  await page.getByRole('button', { name: 'Show on map' }).click();
}

async function openOffline(page, testInfo) {
  // A downloaded page has no neighboring site files, even when file: access is allowed.
  const standalone = pathToFileURL(testInfo.outputPath('atlas.html'));
  await copyFile(new URL('../optimizer-atlas/index.html', import.meta.url), standalone);
  await page.context().setOffline(true);
  const requests = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url !== standalone.href && /^(https?|file):/.test(url)) requests.push(url);
  });
  await page.goto(standalone.href);
  // Firefox can block a neighboring file before reporting a request.
  await expect(page.locator('script[src], link[rel="stylesheet"]')).toHaveCount(0);
  return requests;
}

test('the standalone Atlas can find either kind of point and explain a neighbor offline', async ({
  page
}, testInfo) => {
  const requests = await openOffline(page, testInfo);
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

test('offline search keeps both sets of matches through picks, scores and projections', async ({
  page
}, testInfo) => {
  const requests = await openOffline(page, testInfo);
  const settings = page.getByRole('region', { name: 'Optimizers' });
  const problems = page.getByRole('region', { name: 'Problems' });
  await find(page, 'Find a problem', 'Meyer');
  await page.getByRole('button', { name: 'Objective success' }).click();
  await expect(page.locator('#optimizer .hit')).toHaveCount(40);
  const selected = page.url();
  const family = settings.getByRole('button', { name: 'CG', exact: true });
  await family.click();
  await showMatches(page, 'Find an optimizer setting', 'memory 5');
  await expect(family).toBeDisabled();
  await expect(family).toHaveAttribute('aria-pressed', 'false');
  await expect(settings.locator('.point.search-match')).toHaveCount(5);
  await expect(settings.locator('.point.search-match.hit')).toHaveCount(3);
  await expect(settings.locator('.match-score')).toHaveText('3 of 5 met the target');
  await expect(settings.locator('.point.dim')).toHaveCount(101);
  await expect(settings.locator('.label.search-match').first()).toBeVisible();
  await showMatches(page, 'Find a problem', 'curly');
  await expect(problems.locator('.point.search-match')).toHaveCount(3);
  await expect(page).toHaveURL(selected);
  await page.getByRole('button', { name: 'Gradient success' }).click();
  await expect(settings.locator('.point.search-match.miss')).toHaveCount(5);
  await expect(settings.locator('.match-score')).toHaveText('0 of 5 met the target');
  await page.getByRole('button', { name: 'UMAP' }).click();
  await expect(page.locator('#pi strong')).toHaveText('Meyer');
  for (const dot of await page.locator('.point.search-match').all()) {
    await expect(dot).toBeInViewport({ ratio: 0.99 });
  }
  await problems.locator('.label.search-match').filter({ hasText: 'CURLY20' }).click();
  await expect(page.locator('#pi strong')).toHaveText('CURLY20');
  await settings.getByRole('button', { name: /Results for/ }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('memory 5');
  await page.getByRole('searchbox').fill('BFGS');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('#pi strong')).toHaveText('Meyer');
  await expect(settings.locator('.point.search-match')).toHaveCount(5);
  await settings.getByRole('button', { name: 'Clear search' }).click();
  await expect(family).toBeEnabled();
  await expect(settings.locator('.point.dim')).toHaveCount(0);
  await expect(settings.getByRole('button', { name: 'Find an optimizer setting' })).toBeFocused();
  await expect(problems.locator('.point.search-match')).toHaveCount(3);
  expect(requests).toEqual([]);
});

test('tabbing into a refitted group stays on a match even with a distant selection', async ({
  page
}) => {
  await page.goto('/optimizer-atlas/#problem=gauss');
  await showMatches(page, 'Find a problem', 'curly');
  const plot = page.getByRole('listbox', { name: 'Problems' });
  const active = await plot.getByRole('option', { name: /^CURLY10,/ }).getAttribute('id');
  await page.getByRole('button', { name: 'UMAP' }).click();
  await page.getByRole('button', { name: /Results for/ }).press('Shift+Tab');
  await expect(plot).toBeFocused();
  await expect(plot).toHaveAttribute('aria-activedescendant', active);
  await expect(page.locator('#pi strong')).toHaveText('Gaussian');
  await plot.press('Home');
  await page.getByRole('button', { name: 'Fit results' }).click();
  await expect(plot).toHaveAttribute('aria-activedescendant', active);
});

test('the overview gains names at a fixed text size when zoomed', async ({ page }) => {
  await page.goto(meyer);
  for (const id of ['optimizer', 'problem']) {
    const labels = page.locator('#' + id + ' .label');
    await expect(labels.first()).toBeVisible();
    const before = await labels.count();
    const size = await labels.first().evaluate((label) => getComputedStyle(label).fontSize);
    await page.getByRole('button', { name: 'Zoom in on ' + id + ' map' }).click();
    expect(await labels.count()).toBeGreaterThan(before);
    await expect(labels.first()).toHaveCSS('font-size', size);
  }
  await expect(page.locator('#problem .label').filter({ hasText: 'Meyer' })).toBeVisible();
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

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('fit results returns to the matched problems and keeps missing scores separate', async ({
    page
  }) => {
    await page.goto('/optimizer-atlas/#optimizer=SR1&color=objective');
    await showMatches(page, 'Find a problem', 'variables');
    const problems = page.getByRole('region', { name: 'Problems' });
    await expect(problems.locator('.match-score')).toHaveText(
      '37 of 41 met the target · 6 unscored'
    );
    await problems.getByRole('button', { name: 'Zoom in on problem map' }).tap();
    await problems.getByRole('button', { name: 'Pan left' }).tap();
    await problems.getByRole('button', { name: 'Fit results' }).tap();
    await expect(problems.getByRole('button', { name: /Reset problem map/ })).toHaveText('100%');
    await expect(page.locator('#oi strong')).toHaveText('SR1');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
  });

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
