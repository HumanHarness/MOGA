// A submenu in the web version's right-click menus, by mouse and keyboard, in the real web build (#2674).
// `pnpm web:build` first. SEED=2674 STEPS=30 node --import ./test/home.ts --test --test-force-exit test/studio-web-submenu-monkey.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { launch, openStudio, serve } from '../scripts/ui-perf/studio.ts';
import { rng } from '../scripts/ui-perf/model.ts';

// A walk of ways into a submenu and out of it: open whenever the mouse or the keyboard asks, and an item in it can be chosen
test('a submenu opens and is chosen from with the mouse and with the keyboard', { timeout: 300_000 }, async (t) => {
  const { base, server } = await serve(process.env.MOGA_WEB_DIST);
  t.after(() => server.close());
  const browser = await launch('chromium');
  t.after(() => browser.close());
  const seed = Number(process.env.SEED ?? 2674);
  const steps = Number(process.env.STEPS ?? 30);
  const random = rng(seed);
  const studio = await openStudio(browser, base, { engine: 'chromium', project: 'tobs' });
  const { page } = studio;
  page.setDefaultTimeout(10_000);
  const by = (id: string) => page.getByTestId(id).first();
  const row = by('menu-timeline-height-v1');
  const items = page.locator('[data-testid^="menu-timeline-height-"][data-testid$="-v1"]:not([data-testid="menu-timeline-height-v1"])');
  const trace: string[] = [];
  /** How high the track stood after each size was chosen. */
  const heights = new Map<string, number>();
  try {
    await page.keyboard.press('Shift+n');
    await by('format-name').waitFor();
    await page.keyboard.type('menus');
    await by('format-kind-tracks').click();
    await by('format-save').click();
    if (!(await by('panel-timeline').isVisible())) await by('rail-timeline').click();
    await by('timeline-track-number-v1').waitFor();
    for (let i = 0; i < steps; i++) {
      await by('timeline-track-number-v1').click({ button: 'right' });
      await row.waitFor();
      const into = random.pick(['hover', 'press', 'key'] as const);
      trace.push(into);
      // from the keyboard, the row takes the focus the pointer would give it
      if (into === 'press') await row.click();
      else await row.hover();
      if (into === 'key') await page.keyboard.press('ArrowRight');
      await items.first().waitFor();
      const out = random.pick(['choose', 'left', 'escape'] as const);
      trace.push(out);
      if (out === 'choose') {
        const id = random.pick(await items.evaluateAll((all) => all.map((e) => e.getAttribute('data-testid')!)));
        await by(id).click();
        await row.waitFor({ state: 'hidden' });
        await page.waitForTimeout(400);
        heights.set(id, (await by('timeline-row-v1').boundingBox())!.height);
      } else if (out === 'left') {
        // the keyboard goes into the submenu first, as Left leaves the one the focus is in
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowLeft');
        await items.first().waitFor({ state: 'hidden' });
        await row.waitFor();
      }
      for (let n = 0; n < 3 && (await row.isVisible()); n++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
      }
      await row.waitFor({ state: 'hidden' });
    }
    assert.ok(heights.size > 1, 'the walk chose more than one size');
    assert.equal(new Set(heights.values()).size, heights.size, `each size chosen gives the track its own height: ${JSON.stringify([...heights])}`);
    assert.deepEqual(studio.errors, []);
  } catch (cause) {
    throw new Error(`SEED=${seed} STEPS=${steps} trace: ${trace.join(' ')}`, { cause });
  } finally {
    await studio.close();
  }
});
