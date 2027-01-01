import { expect, test } from '@playwright/test';

test('zoom reveals readable paper names, then years, and a label opens its paper', async ({
  page
}) => {
  await page.goto('/bibliography/');
  const overview = page.locator('#paper-landmarks');
  const labels = page.locator('.paper-labels text');
  const isomap = labels.filter({ hasText: 'Isomap' });
  const zoom = page.getByRole('button', { name: 'Zoom in' });
  await expect(overview).toBeVisible();
  await expect(labels).toHaveCount(0);
  await zoom.click();
  await expect(overview).toBeHidden();
  await expect(isomap).toHaveText('Isomap');
  const size = (await isomap.boundingBox()).height;
  await zoom.click();
  await expect(isomap).toHaveText('Isomap · 2000');
  // Measure screen pixels. A scaled label can still report the right CSS font size.
  expect(Math.abs((await isomap.boundingBox()).height - size)).toBeLessThan(1);
  await expect(isomap).toBeInViewport();
  await isomap.click();
  await expect(page.locator('#seed-cite')).toContainText('Tenenbaum');
  await page.locator('#reset-map').click();
  await expect(overview).toBeVisible();
  await expect(labels).toHaveCount(0);
});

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

test('a title search frames the results and keeps the current comparison and manual pan', async ({
  page
}) => {
  const pair = '/bibliography/?paper=damrich2026&by=references&neighbor=lee2013';
  await page.goto(pair);
  const map = page.getByRole('group', { name: /Paper map\./ });
  const query = page.getByRole('searchbox');
  const button = (name) => page.getByRole('button', { name });
  const results = button(/Results for “perplexity”/);
  await page.locator('#map-key summary').click();
  await button(/Costs and divergences/).click();
  await button('Find a paper').click();
  await query.fill('perplexity');
  await button(/Show on map.*Titles/).click();
  await expect(map).toBeFocused();
  await expect(page).toHaveURL(pair);
  await expect(results).toContainText('“perplexity” (3) · Titles and authors');
  await expect(page.locator('#reset-map')).toHaveText('4×');
  await expect(page.locator('#paper-points .search-result')).toHaveCount(3);
  await expect(page.locator('#paper-points .dimmed')).toHaveCount(0);
  await expect(page.locator('.paper-labels text[data-key="cao2017"]')).toBeVisible();
  for (const key of ['cao2017', 'debodt2018-tt', 'strickert2012']) {
    await expect(page.locator(`circle.search-result[data-key="${key}"]`)).toBeInViewport();
  }
  const fitted = await map.getAttribute('viewBox');
  await button('Pan right').click();
  const panned = await map.getAttribute('viewBox');
  expect(panned).not.toBe(fitted);
  await results.click();
  await expect(query).toHaveValue('perplexity');
  await expect(page.locator('#passages')).toBeEmpty();
  await query.fill('no-such-paper');
  await expect(button(/Show on map/)).toHaveCount(0);
  await query.press('Escape');
  await expect(page).toHaveURL(pair);
  await expect(map).toHaveAttribute('viewBox', panned);
  await button('Fit results').click();
  await expect(map).toHaveAttribute('viewBox', fitted);
  await button('Next neighbor').click();
  await expect(page).not.toHaveURL(pair);
  await expect(results).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(pair);
  await expect(results).toBeVisible();
  const beforeClear = await map.getAttribute('viewBox');
  await button('Clear search').click();
  await expect(button('Find a paper')).toBeFocused();
  await expect(
    page.locator('#paper-points .search-result, #paper-points .search-dimmed')
  ).toHaveCount(0);
  await expect(map).toHaveAttribute('viewBox', beforeClear);
  await expect(page.locator('#neighbor-cite')).toContainText('Lee');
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
    await page.getByRole('button', { name: 'Find a paper' }).click();
    await page.getByRole('searchbox').fill('perplexity');
    await expect(page.locator('#catalog-results .find-result')).toHaveCount(3);
    await expect(page.getByRole('button', { name: /Show on map/ })).toHaveCount(0);
  });
}

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 800 } });
  test('pinned citations leave author matches reachable on a small map', async ({ page }) => {
    await page.goto('/bibliography/');
    await page.getByRole('button', { name: 'Find a paper' }).tap();
    await page.getByRole('searchbox').fill('Hinton');
    await page.getByRole('button', { name: /Show on map.*Titles/ }).tap();
    const results = page.locator('#paper-points circle.search-result');
    await expect(results).toHaveCount(5);
    const covered = await results.evaluateAll((dots) =>
      dots
        .filter((dot) => {
          const { x, y, width, height } = dot.getBoundingClientRect();
          return document.elementFromPoint(x + width / 2, y + height / 2)?.matches('.pin-label');
        })
        .map((dot) => dot.dataset.key)
    );
    expect(covered).toEqual([]);
    await page.locator('.paper-labels text[data-key="sutskever2013"]').tap();
    await expect(page.locator('#seed-cite')).toContainText('Sutskever');
    await expect(results).toHaveCount(5);
  });

  test('all matching papers stay highlighted when opening a full-text result', async ({ page }) => {
    await page.goto('/bibliography/?q=negative+sampling');
    const passages = page.locator('#passages');
    await expect(passages.locator('article')).toHaveCount(8);
    await passages.getByRole('button', { name: /Show on map/ }).tap();
    const results = page.getByRole('button', { name: /Results for “negative sampling”/ });
    await expect(results).toContainText('“negative sampling” (24) · Full text');
    await expect(page.locator('#paper-points .search-result')).toHaveCount(24);
    await expect(page.locator('#paper-points .search-dimmed')).toHaveCount(141);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await results.tap();
    await expect(page.getByRole('searchbox')).toHaveValue('negative sampling');
    await passages.locator('article[data-id="mcinnes2018"] button').tap();
    await expect(page.locator('#seed-cite')).toContainText('McInnes');
    await expect(results).toBeVisible();
    await page.getByRole('button', { name: 'Fit results' }).tap();
    await expect(page.locator('#paper-points .search-result')).toHaveCount(24);
    await expect(page.locator('#seed-cite')).toContainText('McInnes');
  });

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
