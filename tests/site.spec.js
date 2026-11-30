import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('choose any Austen passage, retrace it and return to its card', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#writing article')).toHaveCount(3);
  const card = page.locator('#card-austen');
  await card.press('Enter');
  await expect(page.locator('#austen-question')).toBeFocused();
  for (const [book, passage] of [
    ['Pride & Prejudice', '883'],
    ['Persuasion', '802']
  ]) {
    await page.getByRole('combobox', { name: 'Book', exact: true }).selectOption({ label: book });
    await page.getByLabel('Passage', { exact: true }).fill(passage);
    await page.getByLabel('Passage', { exact: true }).press('Enter');
    await expect(page.locator('#bookline')).toHaveText(book + ' · Passage ' + passage);
    await expect(page.locator('#bookline')).toBeFocused();
  }
  await page.getByRole('button', { name: 'Previous passage' }).click();
  await expect(page.locator('#passage-number')).toHaveValue('883');
  await page.getByRole('button', { name: /Close Jane Austen/ }).click();
  await expect(card).toBeFocused();
  await page.goBack();
  await expect(page.locator('#austen')).toBeVisible();
});

test('failed experiment downloads can be retried in place', async ({ page }) => {
  await page.route('**/study/crossover-data.js', (route) => route.abort(), { times: 1 });
  await page.goto('/#forces');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#chosen-method')).toHaveText(/FFT/);
  await page.locator('#jump-switch').click();
  await expect(page.locator('#chosen-method')).toContainText(/tree/i);
  await page.locator('#force-inspector summary').first().click();
  await page.locator('#point-number').fill('4200');
  await page.locator('#point-number').press('Enter');
  await expect(page.locator('#point-label')).toContainText('4,200');
});

test('a failed shared map module can be loaded again without reloading the page', async ({
  page
}) => {
  await page.route('**/site/point-map.js', (route) => route.abort(), { times: 1 });
  await page.goto('/#austen');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#word-list button')).toHaveCount(5);
});

test('paper search ignores stale queries and focuses the first added passage result', async ({
  page
}) => {
  await page.goto('/bibliography/');
  await page.getByRole('button', { name: /Find a paper/ }).click();
  let release;
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/search-index.json*', async (route) => {
    await hold;
    await route.continue();
  });
  const query = page.getByRole('searchbox');
  await query.fill('the');
  const request = page.waitForRequest(/search-index\.json/);
  await query.press('Enter');
  await request;
  await query.fill('isotonic');
  const finished = page.waitForResponse(/search-index\.json/);
  release();
  await (await finished).finished();
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );
  await expect(page.locator('#passages')).toBeEmpty();
  await query.fill('the');
  await query.press('Enter');
  await page.getByRole('button', { name: 'Show more passage matches' }).press('Enter');
  const hits = page.locator('#passages .find-result');
  await expect(hits).toHaveCount(18);
  await expect(hits.nth(8)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Find a paper/ })).toBeFocused();
});

test('paper tooltip stays open under the pointer and dismisses with Escape', async ({ page }) => {
  await page.goto('/bibliography/');
  const label = page.locator('.pin-start');
  await label.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toBeVisible();
  await tip.hover();
  await expect.poll(() => tip.evaluate((el) => el.matches(':hover'))).toBe(true);
  // Wait past the dismissal delay before checking the pointer made it across the gap.
  await page.waitForTimeout(300);
  await expect(tip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

test('catalog load failures leave a readable error and no empty comparison controls', async ({
  page
}) => {
  await page.route('**/papers.json*', (route) => route.abort());
  await page.goto('/bibliography/');
  await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('.neighbor-sheet')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Next neighbor' })).toHaveCount(0);
});

for (const width of [320, 768, 1280]) {
  test('homepage and paper reader reflow at ' + width + ' CSS pixels', async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const [url, ready] of [
      ['/#austen', '#bookline'],
      ['/bibliography/', '#neighbor-title']
    ]) {
      await page.goto(url);
      await expect(page.locator(ready)).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
    }
  });
}

test('opened experiments, bibliography and finder pass automated accessibility checks', async ({
  page
}) => {
  for (const [url, ready] of [
    ['/#austen', '#bookline'],
    ['/#forces', '#fft-time'],
    ['/#density', 'iframe.leopold-explorer'],
    ['/bibliography/', '#neighbor-title'],
    ['/bibliography/?q=isotonic', '#passages .hit']
  ]) {
    await page.goto(url);
    await expect(page.locator(ready).first()).toBeVisible();
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      audit.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
      url
    ).toEqual([]);
  }
});
