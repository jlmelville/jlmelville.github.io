// Run against a local HTTP preview. Use fresh contexts for independent cold visits.
import { chromium } from '@playwright/test';
import { performance } from 'node:perf_hooks';

const origin = process.argv[2] || 'http://127.0.0.1:8000';
const browser = await chromium.launch();

async function mobilePage() {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce'
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 80,
    downloadThroughput: 10_000_000 / 8,
    uploadThroughput: 2_000_000 / 8
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  return page;
}

async function measure(page, label, action) {
  const before = await page.evaluate(() => performance.getEntriesByType('resource').length);
  const start = performance.now();
  await action();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  const elapsed = Math.round(performance.now() - start);
  const transferred = await page.evaluate((offset) => {
    const resources = performance.getEntriesByType('resource').slice(offset);
    return resources.reduce((sum, entry) => sum + entry.transferSize, 0);
  }, before);
  console.log(label.padEnd(28), elapsed + ' ms', transferred + ' resource bytes');
}

try {
  const home = await mobilePage();
  await measure(home, 'Homepage', async () => {
    await home.goto(origin);
    await home.evaluate(() => document.fonts.ready);
  });
  await measure(home, 'First Austen passage', async () => {
    await home.locator('#card-austen').click();
    await home.locator('#word-list button').first().waitFor();
  });
  await measure(home, 'Next Austen passage', async () => {
    await home.locator('#word-list button').first().click();
  });
  const bib = await mobilePage();
  await measure(bib, 'Bibliography', async () => {
    await bib.goto(new URL('/bibliography/', origin).href);
    await bib.locator('.pin-start').waitFor();
    await bib.evaluate(() => document.fonts.ready);
  });
  await bib.locator('#open-search').click();
  for (const query of ['isotonic', 'the']) {
    await bib.locator('#query').fill(query);
    await measure(bib, 'Full text: ' + query, async () => {
      await bib.locator('#passage-submit').click();
      await bib.locator('#passages .hit').first().waitFor();
    });
  }
} finally {
  await browser.close();
}
