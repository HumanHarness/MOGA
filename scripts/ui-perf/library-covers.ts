// Run against a served Studio whose project has at least four local components in the library root.
// node scripts/ui-perf/library-covers.ts <url> <example name or absolute project path> <composition>
import assert from 'node:assert/strict';
import { launch, openStudio } from './studio.ts';

const [base, project, composition] = process.argv.slice(2);
assert(base && project && composition, 'expected url, project and composition');
const browser = await launch('chromium');
try {
  const { page } = await openStudio(browser, base, {
    served: true,
    engine: 'chromium',
    project,
    composition,
    storage: { 'moga.composition': composition, 'moga.library-view': 'grid' },
  });
  // Let the real operations finish one by one, so even a warm cache cannot deliver
  // the next picture before the test has sampled the previous one.
  const release: (() => void)[] = [];
  const gates = Array.from({ length: 4 }, () => new Promise<void>((ok) => release.push(ok)));
  let requests = 0;
  await page.route('**/api/ops/still', async (route) => {
    if (route.request().postDataJSON()?.component) await gates[requests++];
    await route.continue();
  });
  await page.getByTestId('rail-library').click();
  for (const filter of ['kind-asset', 'media-motion']) {
    const chip = page.getByTestId(filter);
    if (!(await chip.isVisible())) await page.getByTestId('library-filter').click();
    await chip.click();
    await page.keyboard.press('Escape');
  }
  const selector = '[data-testid^="cover-component-"]';
  release[0]!();
  await page.locator(selector).first().waitFor({ timeout: 150_000 });
  const stage = page.getByTestId('stage-frame');
  const preview = await stage.locator('iframe').elementHandle();
  assert(preview, 'the main preview must be mounted alongside the library');
  const first = await page.locator(selector).first().elementHandle();
  assert(first);
  const frame = await stage.screenshot();
  for (const count of [2, 3, 4]) {
    release[count - 1]!();
    await page.waitForFunction(
      ([sel, n]) => new Set([...document.querySelectorAll(sel)].map((e) => e.getAttribute('data-testid'))).size >= n,
      [selector, count] as const,
      { timeout: 75_000 },
    );
    assert(await first.evaluate((e) => e.isConnected), 'another component replaced the first cover');
    assert(await preview.evaluate((e) => e.isConnected), 'another component replaced the main preview');
    assert(frame.equals(await stage.screenshot()), 'the paused preview changed as a component cover arrived');
  }
  console.log('Four distinct component covers arrived. The first cover and main preview stayed mounted, and the paused preview pixels matched.');
} finally {
  await browser.close();
}
