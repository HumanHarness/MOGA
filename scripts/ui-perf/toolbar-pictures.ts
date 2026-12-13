// Build the Studio (pnpm studio:web), then run node scripts/ui-perf/toolbar-pictures.ts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { outPath } from '../../studio/file-url.ts';
import { launch, openStudio, serveDesktop } from './studio.ts';

const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-toolbar-pictures-'));
fs.mkdirSync(path.join(project, 'compositions'));
fs.writeFileSync(path.join(project, 'moga.json'), JSON.stringify({ name: 'Selection pictures' }));
const shape = (id: string, x: number, fill: string, anim: object) => ({
  id,
  type: 'shape',
  start: 0,
  end: 6,
  props: { x, y: 130, w: 80, h: 80, fill },
  anim: [{ ...anim, at: 1.5, dur: 0.25, ease: 'linear' }],
});
fs.writeFileSync(
  path.join(project, 'compositions/main.json'),
  JSON.stringify({
    version: 2,
    meta: { width: 640, height: 360, fps: 12 },
    elements: [
      shape('tile', 100, '#ff0000', { prop: 'fill', from: '#ff0000', to: '#0000ff' }),
      shape('other', 290, '#00dd00', { prop: 'w', from: 80, to: 160 }),
    ],
  }),
);

const server = await serveDesktop(project);
const browser = await launch('chromium');
try {
  const { page } = await openStudio(browser, server.base, {
    engine: 'chromium',
    served: true,
    project,
    composition: 'main',
    storage: { 'moga.composition': 'main', 'moga.toolbar-at': JSON.stringify({ x: 100, b: 50 }) },
  });
  const clock = page.getByTestId('clock').locator('input').or(page.locator('input[data-testid=clock]')).first();
  await clock.fill('1');
  await clock.press('Enter');
  await clock.blur();
  await page.getByTestId('element-row-tile').click();
  // the pick shows the pick toolbar; 批注 opens the words with the picked cards
  await page.getByTestId('pick-comment').click();
  const tile = page.getByTestId('toolbar-card-picture-tile');
  await tile.waitFor();

  // Hold the requested frame until the neighbor's new width proves its measurement has arrived.
  let release!: () => void;
  const gate = new Promise<void>((ok) => (release = ok));
  await page.route('**/api/ops/still', async (route) => {
    if (route.request().postDataJSON().t?.[0] > 1) await gate;
    await route.continue();
  });
  const still = page
    .waitForResponse((r) => r.url().endsWith('/api/ops/still') && r.request().postDataJSON().t?.[0] > 1)
    .then(async (r) => (await r.json()).result[0].file as string);
  const handle = await page.getByTestId('toolbar-range-from').boundingBox();
  assert(handle);
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 45, y, { steps: 5 });
  await page.mouse.up();
  await page.getByTestId('toolbar-card-about-other').filter({ hasText: '160×80' }).waitFor();
  const crop = page.waitForResponse(async (r) => r.url().endsWith('/api/ops/cut_still') && r.request().postDataJSON().file === (await still));
  release();
  const files = (await (await crop).json()).result.map((f: { file: string }) => '/' + outPath(f.file));
  await page.waitForFunction((files: string[]) => {
    const node = document.querySelector('[data-testid=toolbar-card-picture-tile]');
    const img = node instanceof HTMLImageElement ? node : node?.querySelector('img');
    return img?.complete && img.naturalWidth > 0 && files.some((file) => img.src.endsWith(file));
  }, files);
  console.log('The selected element shows a crop of the new start frame.');

  const picture = await tile.elementHandle();
  assert(picture);
  await page.getByTestId('toolbar-nearby-other').click();
  await page.getByTestId('toolbar-selected-other').waitFor();
  assert(await picture.evaluate((node) => node.isConnected), 'selecting a neighbor detached the existing picture');
  console.log('Selecting a neighbor keeps the displayed picture mounted.');
  // Make two edits without moving the note. Let the newer frame arrive while the old still's reply is held.
  function gateReply() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => (resolve = done));
    return { promise, resolve };
  }
  const firstReady = gateReply();
  const letOldThrough = gateReply();
  const oldSent = gateReply();
  let holdNext = true;
  await page.route('**/api/ops/still', async (route) => {
    if (!holdNext) return route.continue();
    holdNext = false;
    const response = await route.fetch();
    firstReady.resolve();
    await letOldThrough.promise;
    await route.fulfill({ response });
    oldSent.resolve();
  });
  const edit = async (fill: string, h: number) => {
    const result = await page.request.post(server.base + '/api/ops/set_props', {
      data: { composition: 'main', element: 'other', props: { fill, h } },
    });
    assert.equal((await result.json()).ok, true);
  };
  const yellow = () =>
    page.waitForFunction(() => {
      const node = document.querySelector('[data-testid=toolbar-card-picture-other]');
      const img = node instanceof HTMLImageElement ? node : node?.querySelector('img');
      if (!img?.complete || !img.naturalWidth) return false;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, Math.floor(img.naturalWidth / 2), Math.floor(img.naturalHeight / 2), 1, 1, 0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return r === 255 && g === 255 && b === 0;
    });
  await edit('#aa00ff', 120);
  await page.getByTestId('toolbar-card-about-other').filter({ hasText: '160×120' }).waitFor();
  await firstReady.promise;
  await edit('#ffff00', 160);
  await page.getByTestId('toolbar-card-about-other').filter({ hasText: '160×160' }).waitFor();
  await yellow();
  letOldThrough.resolve();
  await oldSent.promise;
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await yellow();
  assert(await picture.evaluate((node) => node.isConnected), 'same-frame edits detached the neighboring card');
  console.log('The latest same-frame edit supplies both the measured box and the displayed pixels, even after a late reply.');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
