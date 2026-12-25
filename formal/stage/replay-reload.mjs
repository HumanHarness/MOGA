// Replay the same-document and inspector cases of PreviewReload.tla against a running Studio.
// URL=http://localhost:8790 node formal/stage/replay-reload.mjs promo world say
// Arguments identify an open composition, one of its inline compositions, and a child of that element.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const [composition, group, child] = process.argv.slice(2);
if (!process.env.URL || !composition || !group || !child) throw new Error('Supply URL and arguments: composition inline-composition child');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  await page.addInitScript(() => {
    for (const [key, value] of Object.entries({
      launcher: 'off',
      setup: 'done',
      'ask-analytics': 'off',
      tabs: JSON.stringify({ width: 290, place: 'right', elements: true }),
    })) {
      localStorage.setItem('nsh:app.moga.studio:moga.' + key, value);
    }
  });
  await page.goto(process.env.URL);
  const id = (key) => page.getByTestId(key);
  const root = id('tab-handle-composition-' + composition);
  await root.click();
  await id('stage-ready').waitFor({ timeout: 60000 });
  await id('element-row-' + group).waitFor();
  const stageElement = await id('stage-frame').locator('iframe').elementHandle();
  const stage = await stageElement.contentFrame();
  const documentRequests = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/engine-source') documentRequests.push(r.url());
  });
  await stage.evaluate(() => {
    window.stageLoadCount = 0;
    window.addEventListener('message', ({ data }) => {
      const msg = typeof data === 'string' ? JSON.parse(data) : data;
      if (msg?.type === 'load') window.stageLoadCount++;
    });
  });
  await id('element-open-' + group).click();
  await id('element-row-' + child).click();
  const values = id('element-values-' + child);
  assert.equal(await values.count(), 0);
  const disclose = id('element-adjust-' + child);
  await disclose.click();
  await values.waitFor();
  await disclose.click();
  await values.waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 1200, height: 820 });
  await root.click();
  await id('element-row-' + group).waitFor();
  await id('element-open-' + group).click();
  await id('element-row-' + child).waitFor();
  await page.waitForTimeout(700);
  assert.deepEqual(documentRequests, []);
  assert.equal(await stage.evaluate(() => window.stageLoadCount), 0);
  console.log('Selected, disclosed, resized and navigated inline with zero stage loads or document requests.');
} finally {
  await browser.close();
}
