// pnpm studio:web && node --test --test-force-exit test/studio-composition-source.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { launch, openStudio, serveDesktop } from '../scripts/ui-perf/studio.ts';

test('long composition source stays complete and fresh, and returning preserves the paused frame', { timeout: 180_000 }, async (t) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-source-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const composition = {
    version: 2,
    meta: { width: 320, height: 180, duration: 10, fps: 30 },
    elements: Array.from({ length: 120 }, (_, i) => ({
      id: 'mark-' + i,
      type: 'shape',
      props: { x: i, y: 50, w: 10, h: 10, fill: '#4269ff' },
      anim: Array.from({ length: 12 }, (_, k) => ({ prop: 'y', at: k / 2, dur: 0.5, from: k * 3, to: k * 3 + 3 })),
    })),
  };
  const source = JSON.stringify(composition, null, 2);
  fs.mkdirSync(path.join(project, 'compositions'));
  fs.writeFileSync(path.join(project, 'moga.json'), JSON.stringify({ name: 'Source check' }));
  fs.writeFileSync(path.join(project, 'compositions/world.json'), source);
  const { base, close } = await serveDesktop(project);
  const browser = await launch('chromium');
  t.after(async () => {
    await browser.close();
    await close();
  });
  const s = await openStudio(browser, base, { engine: 'chromium', served: true, project });
  await s.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { page } = s;
  const toggle = page.getByTestId('layer-source').first();
  const clock = page.getByTestId('clock').first().locator('input');
  const stage = page.getByTestId('stage').first();
  const frame = s.stage();
  assert.ok(frame);
  const mark = frame.locator('[data-layer="mark-0"]');
  const start = await mark.getAttribute('style');
  await clock.fill('2');
  await clock.press('Enter');
  await frame.waitForFunction((style) => document.querySelector('[data-layer="mark-0"]')?.getAttribute('style') !== style, start);
  await page.mouse.move(0, 0);
  const pixels = await stage.screenshot();
  const bounds = await stage.boundingBox();
  const editor = page.getByTestId('doc-json');
  const copy = async () => {
    await editor.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    return page.evaluate(() => navigator.clipboard.readText());
  };
  s.takeOps();
  let loads = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.endsWith('/api/stage')) loads++;
  });
  for (let opening = 0; opening < 2; opening++) {
    await page.getByTestId('header-more-preview').first().click();
    await toggle.click();
    assert.deepEqual(JSON.parse(await copy()), composition);
    assert.deepEqual(await stage.boundingBox(), bounds, 'source keeps the stage at its painted size');
    assert.ok((await editor.locator('*').count()) < source.split('\n').length, 'only visible rows should mount');
    assert.equal(s.takeOps().read_item ?? 0, opening === 0 ? 1 : 0);
    await page.getByTestId('header-more-preview').first().click();
    await toggle.click();
    await editor.waitFor({ state: 'hidden' });
    await page.getByTestId('stage-ready').first().waitFor();
    await page.mouse.move(0, 0);
    assert.equal(s.stage(), frame);
    assert.equal(await clock.inputValue(), '0:02.00');
    assert.ok((await stage.screenshot()).equals(pixels));
    assert.equal(loads, 0);
  }
  await page.getByTestId('header-more-preview').first().click();
  await toggle.click();
  await editor.waitFor();
  const edited = page.waitForResponse((r) => r.url().endsWith('/api/ops/read_item') && r.ok());
  const op = (name: string, input: unknown) =>
    fetch(base + '/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  const world = (await (await op('get_composition', { name: 'world' })).json()).result;
  const res = await op('put_composition', { name: 'world', composition: { ...world, meta: { ...world.meta, title: 'Changed while reading' } } });
  const change = await res.json();
  assert.ok(change.ok, change.error);
  await edited;
  assert.equal(JSON.parse(await copy()).meta.title, 'Changed while reading');
  assert.deepEqual(s.errors, []);
});
