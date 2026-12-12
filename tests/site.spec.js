import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('choose any Austen passage, retrace it and return to its card', async ({ page }) => {
  await page.goto('/');
  const card = page.getByRole('link', { name: /Jane Austen’s nearest neighbors/ });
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
});

test('the force point field becomes usable only after the inspector loads', async ({ page }) => {
  const dataRequest = Promise.withResolvers();
  await page.route('**/study/forces-data.js', (route) => dataRequest.resolve(route));
  await page.goto('/#forces');
  const inspector = page.locator('#force-inspector');
  // A closed <details> hides even an uninitialized field. Check the stage's own initial
  // state before the browser opens the disclosure and queues its toggle event.
  await expect(inspector.locator('.stage')).toHaveAttribute('hidden', '');
  await inspector
    .getByText('How close are Barnes–Hut and FFT to the exact force?', { exact: true })
    .press('Enter');
  await expect(inspector.getByRole('status')).toHaveText('Loading the experiment…');
  await expect(inspector.getByRole('spinbutton', { name: 'Point' })).toHaveCount(0);
  await (await dataRequest.promise).continue();
  const point = inspector.getByRole('spinbutton', { name: 'Point' });
  await point.fill('4200');
  await point.press('Enter');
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

test('editing a search while the passage index loads keeps results for the current query', async ({
  page
}) => {
  const indexRequest = Promise.withResolvers();
  await page.route('**/search-index.json*', (route) => indexRequest.resolve(route));
  // Coverage and search share the index. The coverage list is a visible completion
  // signal for the held response, even when the finder discards its stale results.
  await page.goto('/bibliography/#missing-texts');
  const coverage = page.locator('#missing-texts');
  await expect(coverage.getByText('Loading coverage…')).toBeVisible();
  await page.getByRole('button', { name: /Find a paper/ }).click();
  const query = page.getByRole('searchbox');
  await query.fill('the');
  await query.press('Enter');
  const status = page.getByRole('dialog').getByRole('status');
  await expect(status).toHaveText('Looking up passages.');
  await query.fill('isotonic');
  await (await indexRequest.promise).continue();
  await expect(coverage.getByText('Loading coverage…')).toHaveCount(0);
  await expect(coverage.getByText(/Coverage is unavailable/)).toHaveCount(0);
  await expect(status).toHaveText(/matching titles or authors/);
  await expect(page.locator('#passages')).toBeEmpty();
});

test('expanding passage matches focuses the first additional result', async ({ page }) => {
  await page.goto('/bibliography/');
  await page.getByRole('button', { name: /Find a paper/ }).click();
  const query = page.getByRole('searchbox');
  await query.fill('the');
  await query.press('Enter');
  const more = page.getByRole('button', { name: 'Show more passage matches' });
  await expect(more).toBeVisible();
  const hits = page.locator('#passages article').getByRole('button');
  const previousCount = await hits.count();
  await more.press('Enter');
  await expect(hits.nth(previousCount)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Find a paper/ })).toBeFocused();
});

test('paper tooltip stays open under the pointer and dismisses with Escape', async ({ page }) => {
  await page.goto('/bibliography/');
  await page.clock.install();
  const label = page.getByRole('button', { name: /Read starting paper details/ });
  await label.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toBeVisible();
  await tip.hover();
  await expect.poll(() => tip.evaluate((el) => el.matches(':hover'))).toBe(true);
  // Advance past the tooltip's dismissal delay while the pointer stays on its text.
  await page.clock.fastForward(1000);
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
      ['/#austen', page.locator('#word-list').getByRole('button').first()],
      ['/bibliography/', page.getByRole('button', { name: /Find a paper/ })]
    ]) {
      await page.goto(url);
      await expect(ready).toBeEnabled();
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
    ['/#austen', page.locator('#word-list').getByRole('button').first()],
    ['/#forces', page.locator('#jump-switch')],
    [
      '/#density',
      page.frameLocator('.leopold-explorer').locator('input[type=range][aria-valuetext]')
    ],
    ['/bibliography/', page.getByRole('button', { name: /Find a paper/ })],
    ['/bibliography/?q=isotonic', page.locator('#passages article').getByRole('button').first()]
  ]) {
    await page.goto(url);
    await expect(ready).toBeVisible();
    await expect(ready).toBeEnabled();
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      audit.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
      url
    ).toEqual([]);
  }
});

test('Writing takes readers to the selected articles', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Writing', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Selected writing' })).toBeInViewport();
});

test('a lower map result brings the new quotation into view on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#austen');
  const last = page.locator('#map-list button').last();
  await last.scrollIntoViewIfNeeded();
  const quote = page.locator('#active-quote');
  await expect(quote).not.toBeInViewport();
  await last.press('Enter');
  await expect(page.locator('#bookline')).toBeFocused();
  await expect(quote).toContainText('Northanger Abbey');
  await expect(quote).toBeInViewport({ ratio: 1 });
});

test('missing reading notes leave old pairs, other comparisons and search available', async ({
  page
}) => {
  await page.route('**/connections.json*', (route) => route.abort());
  await page.goto('/bibliography/?paper=damrich2026&by=checked&neighbor=lee2013');
  await expect(page.locator('#error')).toContainText('Reading notes');
  await expect(page.locator('#neighbor-cite')).toContainText('Lee et al.');
  await expect(page.locator('#modes button')).toHaveText(['Wording', 'References']);
  await expect(page.locator('#neighbor-evidence')).toContainText('6 shared references');
  await page.getByRole('button', { name: /Find a paper/ }).click();
  const query = page.getByRole('searchbox');
  await query.fill('isotonic');
  await query.press('Enter');
  await expect(page.locator('#passages article[data-id="lee2013"]')).toBeVisible();
});
