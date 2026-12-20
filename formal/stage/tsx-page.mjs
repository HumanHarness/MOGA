// After pnpm web:build, run with a TSX project and composition. Hold the engine HTML while the tab mounts.
import assert from 'node:assert/strict';
import { launch, openStudio, serve } from '../../scripts/ui-perf/studio.ts';

process.env.MOGA_FILE_MANAGER = 'off';
const [project, composition] = process.argv.slice(2);
assert(project && composition, 'Pass the project directory and TSX composition name');
const { base, server } = await serve(process.env.STAGE_DIST);
const browser = await launch('chromium');
try {
  const { page } = await openStudio(browser, base, { engine: 'chromium', project, composition });
  await page.addInitScript(() => {
    if (window !== top) return;
    const fetchPage = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await fetchPage(input, init);
      const url = new URL(input.url ?? input, location.href);
      if (url.pathname.endsWith('/runtime/engine-stage.html')) {
        await new Promise((resolve) => (window.releaseEngine = resolve));
      }
      if (url.pathname.endsWith('/api/ops/read_tsx')) window.readTsx = true;
      return response;
    };
  });
  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => window.readTsx && !!window.releaseEngine);
  await page.getByTestId('stage-frame').waitFor({ state: 'attached' });
  const mounted = await page.getByTestId('stage-frame').locator('iframe').count();
  await page.evaluate(() => window.releaseEngine());
  assert.equal(mounted, 0, 'The TSX frame mounted another page while waiting for its engine HTML');
  await page.getByTestId('stage-ready').waitFor({ state: 'attached', timeout: 60000 });
} finally {
  await browser.close();
  await server.close();
}
