// Run against the served motion example: node scripts/ui-perf/preview-pictures.ts <url>
// A later draft or search result must leave the first picture on screen.
import assert from 'node:assert/strict';
import { launch, openStudio } from './studio.ts';

const [base] = process.argv.slice(2);
assert(base, 'expected a Studio URL serving examples/motion');
const browser = await launch('chromium');
try {
  const { page } = await openStudio(browser, base, {
    engine: 'chromium',
    served: true,
    project: 'motion',
    composition: 'showcase',
    storage: { 'moga.composition': 'showcase' },
  });
  const clock = page.getByTestId('clock').locator('input').or(page.locator('input[data-testid=clock]')).first();
  async function cite(t: number) {
    await clock.fill(String(t));
    await clock.press('Enter');
    await clock.blur();
    await page.keyboard.press('Shift+c');
  }
  await cite(2);
  const drafts = page.getByTestId('draft-preview').locator('img');
  await drafts.first().waitFor();
  const original = await drafts.first().elementHandle();
  assert(original);
  let finishStill!: () => void;
  const holdStill = new Promise<void>((ok) => (finishStill = ok));
  await page.route('**/api/ops/still', async (r) => {
    if (r.request().postDataJSON()?.t?.includes(7)) await holdStill;
    await r.continue();
  });
  const requested = page.waitForRequest((r) => r.url().endsWith('/ops/still') && r.postDataJSON()?.t?.includes(7));
  await cite(7);
  await requested;
  assert(await original.evaluate((n) => n.isConnected), 'adding a draft replaced the first picture');
  finishStill();
  await drafts.nth(1).waitFor();
  assert(await original.evaluate((n) => n.isConnected), 'loading the second draft replaced the first picture');

  // The palette draws one element at a time. Hold the second measurement until the first picture is mounted.
  let finishMeasurement!: () => void;
  const holdMeasurement = new Promise<void>((ok) => (finishMeasurement = ok));
  let measurements = 0;
  await page.route('**/api/ops/elements_at', async (r) => {
    if (r.request().postDataJSON()?.composition === 'showcase' && ++measurements > 1) await holdMeasurement;
    await r.continue();
  });
  await page.keyboard.press('Control+k');
  await page.getByTestId('palette-input').click();
  await page.keyboard.type('s');
  const filter = page.getByTestId('palette-kind-element');
  if (await filter.isVisible()) await filter.click();
  const pictures = page.locator('[data-testid^="palette-picture-element:"]');
  await pictures.first().waitFor({ timeout: 60_000 });
  const first = await pictures.first().elementHandle();
  assert(first);
  finishMeasurement();
  await pictures.nth(1).waitFor();
  assert(await first.evaluate((n) => n.isConnected), 'loading the second element replaced the first picture');
  console.log('Draft and palette pictures kept their mounted nodes as the next still arrived.');
} finally {
  await browser.close();
}
