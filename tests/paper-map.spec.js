import { expect, test } from '@playwright/test';

test('a zoomed paper comparison follows the pair and leaves browser shortcuts alone', async ({
  page
}) => {
  await page.goto('/bibliography/');
  const map = page.getByRole('group', { name: /Paper map\./ });
  const fit = page.getByRole('button', { name: 'Fit pair' });
  await fit.click();
  await expect(page.locator('#reset-map')).toHaveText('4×');
  const original = await map.getAttribute('viewBox');
  await page.getByRole('button', { name: 'Pan right' }).click();
  await expect(map).not.toHaveAttribute('viewBox', original);
  await fit.click();
  await expect(map).toHaveAttribute('viewBox', original);
  await map.press('Control+ArrowRight');
  await expect(page.locator('#neighbor-position')).toHaveText('1 / 8');
  await map.press('ArrowRight');
  await map.press('ArrowRight');
  await expect(page.locator('#neighbor-title')).toContainText('DREAMS');
  await expect(page.locator('#reset-map')).toHaveText('4×');
  await expect(page.locator('.neighbor-marker')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.pin-selected')).toBeVisible();
  await expect(map).toBeFocused();
  await map.press('ArrowRight');
  await map.press('ArrowRight');
  await expect(page.locator('#reset-map')).toHaveText('2×');
  await expect(page.locator('.pin-start')).toBeVisible();
  await expect(page.locator('.pin-selected')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#neighbor-title')).toContainText('Modern Multidimensional Scaling');
});

test('a fitted pair follows rotation until the reader pans', async ({ page }) => {
  const landscape = { width: 844, height: 390 };
  await page.setViewportSize(landscape);
  await page.goto('/bibliography/?paper=amir2013&by=references&neighbor=dzwinel2019');
  await page.getByRole('button', { name: 'Fit pair' }).click();
  await expect(page.locator('#reset-map')).toHaveText('4×');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#reset-map')).toHaveText('2×');
  const map = page.getByRole('group', { name: /Paper map\./ });
  const frame = await map.boundingBox();
  for (const selector of ['.seed-marker', '.neighbor-marker', '.pin-start', '.pin-selected']) {
    const mark = page.locator(selector);
    await expect(mark).toBeVisible();
    const { x, y, width, height } = await mark.boundingBox();
    expect(x).toBeGreaterThanOrEqual(frame.x);
    expect(y).toBeGreaterThanOrEqual(frame.y);
    expect(x + width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(y + height).toBeLessThanOrEqual(frame.y + frame.height);
  }

  const fitted = await map.getAttribute('viewBox');
  await page.getByRole('button', { name: 'Pan right' }).click();
  await expect(map).not.toHaveAttribute('viewBox', fitted);
  const panned = await map.getAttribute('viewBox');
  await page.setViewportSize(landscape);
  // Wide labels include the year once the map has redrawn.
  await expect(page.locator('.pin-selected')).toContainText('2019');
  await expect(map).toHaveAttribute('viewBox', panned);
});

test('the overlap names both sets of neighbors and links each paper to its comparison', async ({
  page
}) => {
  await page.goto('/bibliography/?paper=damrich2026&by=checked&neighbor=lee2013');
  await page.getByText('4 of 8 wording neighbors', { exact: false }).click();
  const overlap = page.locator('#overlap');
  await expect(overlap.getByRole('heading')).toHaveText([
    'In both lists',
    'Wording only',
    'Map only'
  ]);
  await expect(overlap.getByRole('link')).toHaveCount(12);
  await overlap.getByRole('link', { name: /Visualizing Similarity Data with a Mixture/ }).click();
  await expect(page.locator('#neighbor-title')).toContainText('Visualizing Similarity Data');
  await expect(page.locator('#seed-cite')).toContainText('Damrich');
  await expect(page.locator('#neighbor-evidence .ranks')).toContainText(/\b[1-8] by distance/);
});

const abort = (route) => route.abort();
for (const [failure, file, respond] of [
  ['the artwork fails', 'bibliography/map.svg', abort],
  ['the view module fails', 'site/map-view.js', abort],
  ['the geometry module fails', 'site/map-geometry.js', abort],
  [
    'the map extent is invalid',
    'bibliography/map.svg',
    (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 0 100">
          <circle data-key="damrich2026" cx="0" cy="20"/>
          <circle data-key="lee2013" cx="0" cy="80"/>
        </svg>`
      })
  ]
]) {
  test('the reader still compares papers when ' + failure, async ({ page }) => {
    await page.route('**/' + file + '*', respond);
    await page.goto('/bibliography/');
    await expect(page.locator('#map')).toContainText('could not be loaded');
    await expect(page.locator('#overlap')).toBeHidden();
    await expect(page.locator('#map-key')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Fit pair' })).toBeDisabled();
    await page.getByRole('button', { name: 'Next neighbor' }).click();
    await expect(page.locator('#neighbor-position')).toHaveText('2 / 8');
    await expect(page.locator('#neighbor-evidence .ranks')).toHaveText('Ranked 2 by wording');
  });
}

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 800 } });
  test('a crowded tap opens a searchable choice, but a ring picks the neighbor directly', async ({
    page
  }) => {
    await page.goto('/bibliography/');
    const cluster = page.locator('circle[data-key="belkin2003"]');
    // Either overlapping circle can receive the tap at Belkin's center.
    await cluster.scrollIntoViewIfNeeded();
    const dot = await cluster.boundingBox();
    await page.touchscreen.tap(dot.x + dot.width / 2, dot.y + dot.height / 2);
    const chooser = page.getByRole('dialog', { name: /nearby papers/ });
    const filter = chooser.getByRole('searchbox');
    await expect(filter).toBeFocused();
    await filter.fill('Gerber');
    await expect(chooser.getByRole('button', { name: /Laplacian Eigenmaps/ })).toHaveCount(1);
    await filter.press('Enter');
    await expect(chooser).toBeHidden();
    await expect(page.locator('#seed-cite')).toContainText('Gerber');
    // The starting paper's disk now covers Belkin's center. Both must remain reachable.
    await page.locator('.seed-marker').tap();
    await expect(chooser.getByRole('button', { name: /Belkin/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('.match-marker[data-key="pezzotti2020"]').tap();
    await expect(chooser).toBeHidden();
    await expect(page.locator('#neighbor-cite')).toContainText('Pezzotti');
    await page.getByRole('button', { name: 'Fit pair' }).tap();
    await expect(page.getByRole('button', { name: 'Pan right' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
  });
});
