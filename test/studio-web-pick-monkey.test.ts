// Picking clips on the timeline with Ctrl, ⌘, Shift and a box, in any order, in the real web build (#2658,
// docs/decisions/timeline.md §7.1): after each step the clips lit are the ones the way of picking names.
// `pnpm web:build` first. SEED=2658 STEPS=60 node --import ./test/home.ts --test --test-force-exit test/studio-web-pick-monkey.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { launch, openStudio, serve } from '../scripts/ui-perf/studio.ts';
import { rng } from '../scripts/ui-perf/model.ts';

/** Two tracks' clips, by when each starts and ends (the second of a time goes on a track of its own). */
const CLIPS = [
  [0, 0.8],
  [1.4, 2.2],
  [2.8, 3.6],
  [0.4, 1.8],
  [2.4, 3.2],
];

test('the clips picked are lit, whatever way each was picked', { timeout: 300_000 }, async (t) => {
  const { base, server } = await serve(process.env.MOGA_WEB_DIST);
  t.after(() => server.close());
  const browser = await launch('chromium');
  t.after(() => browser.close());
  const seed = Number(process.env.SEED ?? 2658);
  const steps = Number(process.env.STEPS ?? 60);
  const random = rng(seed);
  const studio = await openStudio(browser, base, { engine: 'chromium', project: 'tobs' });
  const { page } = studio;
  page.setDefaultTimeout(10_000);
  const by = (id: string) => page.getByTestId(id).first();
  const trace: string[] = [];
  try {
    await page.keyboard.press('Shift+n');
    await by('format-name').waitFor();
    await page.keyboard.type('picks');
    await by('format-kind-tracks').click();
    await by('format-save').click();
    if (!(await by('panel-timeline').isVisible())) await by('rail-timeline').click();
    await by('timeline-track-number-v1').waitFor();
    const added = await page.evaluate(async (clips) => {
      const out: { ok: boolean; error?: string }[] = [];
      for (const [start, end] of clips) {
        const body = JSON.stringify({ composition: 'picks', start, end, text: `${start}`, items: [{ kind: 'text' }] });
        out.push(await (await fetch('/api/ops/add_elements', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).json());
      }
      return out;
    }, CLIPS);
    assert.deepEqual(
      added.filter((r) => !r.ok),
      [],
    );
    /** Each clip as it lies on the page, and whether it is lit. */
    const clips = () =>
      page.locator('[data-testid^="timeline-clip-body-"]').evaluateAll((all) =>
        all.map((e) => {
          const id = e.getAttribute('data-testid')!.slice('timeline-clip-body-'.length);
          const whole = document.querySelector(`[data-testid="timeline-clip-${id}"]`)!;
          const { x, y, right, bottom } = whole.getBoundingClientRect();
          return { id, row: id.slice(0, id.indexOf('/')), x, y, right, bottom, lit: whole.getAttribute('aria-selected') === 'true' };
        }),
      );
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid^="timeline-clip-body-"]').length === n, CLIPS.length);
    await page.waitForTimeout(1000);
    const laid = await clips();
    const rows = [...new Set(laid.toSorted((a, b) => a.y - b.y).map((c) => c.row))];
    const [left, right] = [Math.min(...laid.map((c) => c.x)), Math.max(...laid.map((c) => c.right))].map(Math.round) as [number, number];
    const [top, bottom] = [Math.min(...laid.map((c) => c.y)), Math.max(...laid.map((c) => c.bottom))].map(Math.round) as [number, number];
    assert.ok(rows.length > 1, 'the clips lie on more than one track');
    /** Whether a press there falls on the lanes: the pick's own toolbar floats over some of them. */
    const free = (p: { x: number; y: number }) => page.evaluate(({ x, y }) => !document.elementFromPoint(x, y)?.closest('[data-testid="pick-toolbar"]'), p);
    let picked = new Set<string>();
    let last: string | undefined;
    const ways = new Set<string>();
    for (let i = 0; i < steps; i++) {
      const way = random.pick(['alone', 'Control', 'Meta', 'Shift', 'box'] as const);
      ways.add(way);
      if (way === 'box') {
        // from an empty place on a lane to anywhere over them, neither so near a clip's edge that a pixel decides
        const at = () => ({ x: random.int(left, right + 40), y: random.int(top + 2, bottom - 2) });
        const clear = (p: { x: number; y: number }) =>
          laid.every((c) => [c.x, c.right].every((e) => Math.abs(p.x - e) > 4) && [c.y, c.bottom].every((e) => Math.abs(p.y - e) > 4));
        const over = (p: { x: number; y: number }) => laid.some((c) => p.x > c.x && p.x < c.right && p.y > c.y && p.y < c.bottom);
        let from = at();
        while (!clear(from) || over(from) || !(await free(from))) from = at();
        let to = at();
        while (!clear(to) || Math.hypot(to.x - from.x, to.y - from.y) < 20) to = at();
        trace.push(`box ${JSON.stringify([from, to])}`);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 6 });
        await page.mouse.up();
        const [l, r] = [Math.min(from.x, to.x), Math.max(from.x, to.x)];
        const [u, d] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
        picked = new Set(laid.filter((c) => c.x < r && c.right > l && c.y < d && c.bottom > u).map((c) => c.id));
      } else {
        const middle = (c: (typeof laid)[number]) => ({ x: (c.x + c.right) / 2, y: (c.y + c.bottom) / 2 });
        let c = random.pick(laid);
        while (!(await free(middle(c)))) c = random.pick(laid);
        const on = middle(c);
        trace.push(`${way} ${c.id}`);
        if (way !== 'alone') await page.keyboard.down(way);
        await page.mouse.click(on.x, on.y);
        if (way !== 'alone') await page.keyboard.up(way);
        const a = way === 'Shift' ? laid.find((x) => x.id === last) : undefined;
        if (a) {
          // the rectangle of time and rows from the last press without Shift
          const [l, r] = [Math.min(a.x, c.x), Math.max(a.right, c.right)];
          const span = [rows.indexOf(a.row), rows.indexOf(c.row)].toSorted((x, y) => x - y);
          picked = new Set(
            laid.filter((x) => rows.indexOf(x.row) >= span[0]! && rows.indexOf(x.row) <= span[1]! && x.x < r - 1 && x.right > l + 1).map((x) => x.id),
          );
        } else {
          if (way === 'alone') picked = new Set([c.id]);
          else if (!picked.delete(c.id)) picked.add(c.id);
          last = c.id;
        }
      }
      await page.waitForTimeout(350);
      const lit = (await clips()).filter((c) => c.lit).map((c) => c.id);
      assert.deepEqual(lit.toSorted(), [...picked].toSorted(), `step ${i}`);
    }
    assert.equal(ways.size, 5, 'every way of picking was taken');
    assert.deepEqual(studio.errors, []);
  } catch (cause) {
    throw new Error(`SEED=${seed} STEPS=${steps} trace: ${trace.join('; ')}`, { cause });
  } finally {
    await studio.close();
  }
});
