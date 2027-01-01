import { expect, test } from '@playwright/test';

// Exercise the public module without the site's global styles or either map application.
test.beforeEach(async ({ page }) => {
  const field = `
    <section>
      <svg width="200" height="200"></svg>
      <div class="map-pan"><span>Pan</span></div>
      <output></output>
    </section>`;
  await page.route('**/map-test.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><link rel="stylesheet" href="/site/map-view.css">${field}${field}`
    })
  );
  await page.goto('/map-test.html');
});

function mount(section) {
  return section.evaluateHandle(async (node) => {
    const { createPointView } = await import('/site/map-view.js');
    const host = node.querySelector('svg');
    const output = node.querySelector('output');
    return createPointView(host, {
      points: [{ id: 'center', x: 50, y: 50 }],
      extent: [0, 0, 100, 100],
      maxZoom: 4,
      panHost: node.querySelector('.map-pan'),
      draw: ({ box }) => host.setAttribute('viewBox', box.join(' ')),
      onPick({ ids }) {
        output.textContent += ids[0] ?? 'miss';
      }
    });
  });
}

test('views own their controls and stop receiving input when destroyed', async ({ page }) => {
  const first = page.locator('section').first();
  const second = page.locator('section').last();
  const a = await mount(first);
  const b = await mount(second);
  const controls = first.locator('.map-pan');
  await expect(controls).toBeHidden();
  await a.evaluate((view) => view.zoomBy(2));
  await expect(controls).toBeVisible();
  await expect(second.locator('.map-pan')).toBeHidden();
  const map = first.locator('svg');
  const zoomed = await map.getAttribute('viewBox');
  await first.getByRole('button', { name: 'Pan right' }).click();
  await expect(map).not.toHaveAttribute('viewBox', zoomed);
  await a.evaluate((view) => view.destroy());
  await expect(controls.locator('button')).toHaveCount(0);
  await expect(controls.getByText('Pan')).toBeVisible();
  await b.evaluate((view) => view.zoomBy(2));
  await expect(second.locator('svg')).toHaveAttribute('viewBox', zoomed);
  await mount(first);
  await map.click();
  await expect(first.locator('output')).toHaveText('center');
});

test('destroying an open chooser removes its dialog', async ({ page }) => {
  const chooser = await page.evaluateHandle(async () => {
    const { createPointChooser } = await import('/site/map-view.js');
    const open = createPointChooser({
      describe: (id) => ({ name: id, detail: 'Nearby' }),
      choose: (id) => (document.title = id)
    });
    open(['One', 'Two'], 'Choose a point');
    return open;
  });
  const dialog = page.getByRole('dialog', { name: 'Choose a point' });
  await dialog.getByRole('button', { name: /Two/ }).click();
  await expect(page).toHaveTitle('Two');
  await chooser.evaluate((open) => open(['One'], 'Choose a point'));
  await expect(dialog).toBeVisible();
  await chooser.evaluate((open) => open.destroy());
  await expect(page.locator('dialog')).toHaveCount(0);
});

test('only a searchable group offers to map all matches, leaving single picks intact', async ({
  page
}) => {
  const chooser = await page.evaluateHandle(async () => {
    const { createPointChooser } = await import('/site/map-view.js');
    const open = createPointChooser({
      describe: (id) => ({ name: id, detail: 'Result', searchText: id }),
      choose: (id) => (document.title = id)
    });
    open(['L-BFGS', 'BFGS', 'CG'], 'Find', {
      query: 'BFGS',
      onShow: (ids, query) => (document.title = [query, ...ids].join(' / '))
    });
    return open;
  });
  const input = page.getByRole('searchbox');
  const show = page.getByRole('button', { name: 'Show on map' });
  await expect(input).toHaveValue('BFGS');
  await input.fill('Result');
  await expect(show).toBeHidden();
  await input.clear();
  await expect(show).toBeHidden();
  await input.fill(' bfgs ');
  await show.click();
  await expect(page).toHaveTitle('bfgs / BFGS / L-BFGS');
  await chooser.evaluate((open) => open(['L-BFGS', 'BFGS'], 'Nearby'));
  await expect(input).toHaveValue('');
  await input.fill('bfgs');
  await expect(show).toBeHidden();
  await input.press('Enter');
  await expect(page).toHaveTitle('BFGS');
});

test('labels reserve space for pins, other marks and previously placed names', async ({ page }) => {
  const placements = await page.evaluate(async () => {
    const { createLabelPlacer } = await import('/site/map-view.js');
    const point = { x: 120, y: 75 };
    const place = createLabelPlacer({
      width: 240,
      height: 150,
      points: [point, { x: 142, y: 75 }],
      radius: 5,
      occupied: [{ left: 0, right: 105, top: 65, bottom: 85 }]
    });
    return [place(point, 'A'), place(point, 'B'), place(point, 'C'), place({ x: -1, y: 10 }, 'D')];
  });
  expect(placements[0].y).toBeLessThan(75);
  expect(placements[1].y).toBeGreaterThan(75);
  expect(placements.slice(2)).toEqual([null, null]);
});
