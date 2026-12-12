import { test, expect } from '@playwright/test';

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the opening comparison and the article are still readable', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.opening-lines td')).toHaveText(['4 of 5', '0 of 5']);
    await expect(page.getByRole('link', { name: 'Read the Austen experiment' })).toBeVisible();
    await expect(page.locator('#card-austen')).toBeHidden();
  });
});

test('the split sentence and counts agree with the published Austen run', async ({ page }) => {
  await page.goto('/');
  expect(await page.evaluate(() => window.AUSTEN)).toBeUndefined();
  await page.locator('#card-austen').click();
  await expect(page.locator('#word-list button')).toHaveCount(5);
  const counts = await page.evaluate(() => {
    const { words, map, passage, text } = window.AUSTEN;
    const kept = words.map((row, i) => row.filter((j) => map[i].includes(j)).length);
    const openings = kept.filter((_, i) => passage[i] === 1);
    const fiveOthers = (row, i) => new Set(row).size === 5 && !row.includes(i);
    return {
      fiveOthers: words.every(fiveOthers) && map.every(fiveOthers),
      total: kept.length,
      none: kept.filter((n) => n === 0).length,
      fourOrMore: kept.filter((n) => n >= 4).length,
      openings: openings.filter((n) => n >= 4).length,
      byline: text.filter((s, i) => passage[i] === 1 && /by Jane Austen/i.test(s)).length
    };
  });
  expect(counts).toEqual({
    fiveOthers: true,
    total: 7344,
    none: 4601,
    fourOrMore: 21,
    openings: 6,
    byline: 6
  });
  await expect(page.locator('#experiments')).toContainText(/7,344.*21/s);
  for (const [i, kept] of [4, 0].entries()) {
    const row = page.locator('.opening-lines tbody tr').nth(i);
    const quote = await row.locator('th').innerText();
    await expect(page.locator('#bookline')).toHaveText('Pride & Prejudice · Passage ' + (i + 1));
    await expect(page.locator('#full-passage')).toContainText(quote.replace(/[“”]/g, ''));
    await expect(page.locator('#overlap')).toContainText(kept + ' of 5');
    await expect(row.locator('td')).toHaveText(kept + ' of 5');
    await expect(row.locator('.kept')).toHaveCount(kept);
    if (i === 0) await page.locator('#compare-passage').click();
  }
  await expect(page.locator('#passage-note')).toContainText('4,601');
  await page.locator('#compare-passage').click();
  await expect(page.locator('#passage-number')).toHaveValue('1');
});

test('each suggested Austen quotation occurs in the selected passage', async ({ page }) => {
  await page.goto('/#austen');
  const choices = page.locator('#start-passage');
  await expect(choices).toBeVisible();
  const options = choices.locator('option');
  await expect(options.first()).toBeAttached();
  for (const option of await options.all()) {
    await choices.selectOption(await option.getAttribute('value'));
    const quote = await page.locator('#active-quote').innerText();
    await expect(page.locator('#full-passage')).toContainText(quote.replace(/[“”…]/g, ''));
  }
});

test('the hybrid switch precedes the first faster tree timing', async ({ page }) => {
  await page.goto('/#forces');
  await expect(page.locator('#summary-forces')).toContainText(/2\.3×.*2\.5×/s);
  await page.locator('#jump-switch').click();
  await expect(page.locator('#scale-value')).toHaveText('2.3×');
  await expect(page.locator('#chosen-method')).toHaveText('Mutual tree');
  await expect(page.locator('#fft-time')).toHaveText('12.9 ms');
  await expect(page.locator('#tree-time')).toHaveText('14.0 ms');
  await page.locator('#jump-faster').click();
  await expect(page.locator('#layout-scale')).toBeFocused();
  await expect(page.locator('#scale-value')).toHaveText('2.5×');
  const time = async (id) => parseFloat(await page.locator(id).innerText());
  expect(await time('#tree-time')).toBeLessThan(await time('#fft-time'));
});

test('the embedded and standalone density plots start at different fits', async ({ page }) => {
  await page.goto('/#density');
  const explorer = page.frameLocator('.leopold-explorer');
  await expect(explorer.locator('#ratio')).toHaveText('1.0×');
  await explorer.locator('#density').press('End');
  await expect(explorer.locator('#ratio')).toHaveText('66.9×');
  await page.getByRole('link', { name: 'Open the explorer on its own' }).click();
  await expect(page.locator('#density')).toHaveValue('0.5');
  await expect(page.locator('#ratio')).toHaveText('9.7×');
});

test('the paper preview and Back open the advertised comparison', async ({ page }) => {
  await page.goto('/');
  const preview = page.locator('#paper-map');
  await expect(preview).toContainText(/137th.*49th.*7th/s);
  await preview.click();
  const pair = page.url();
  const ranks = page.locator('#neighbor-evidence .ranks');
  await expect(page.locator('#seed-cite')).toContainText('Damrich');
  await expect(page.locator('#neighbor-cite')).toContainText('Lee et al.');
  await expect(page.locator('#neighbor-position')).toHaveText(/^7 \//);
  await expect(ranks).toContainText(/49 by wording.*137 by distance/);
  await expect(page.locator('#neighbor-evidence')).toContainText('6 shared references');
  await page.getByRole('button', { name: 'Next neighbor' }).click();
  await expect(page).not.toHaveURL(pair);
  await page.goBack();
  await expect(page).toHaveURL(pair);
  await expect(ranks).toContainText('49 by wording');
});
