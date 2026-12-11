// Drag Studio's preview dividers in a real Chromium window. Both frames record layout at each animation frame.
// Replay against a running Studio with: node scripts/ui-perf/panel-resize.ts <url> <project> <composition> <seed> [steps] [element prop]
// The optional element and its animated property open the curve area so successive gestures alternate between dividers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { rng } from './model.ts';
import { launch, openStudio } from './studio.ts';

const [base, project, composition, seedText, stepsText = '72', element, prop] = process.argv.slice(2);
const seed = Number(seedText);
const steps = Number(stepsText);
assert(
  base && project && composition && Number.isInteger(seed) && Number.isInteger(steps) && steps > 0,
  'expected url, project, composition, seed, and optionally steps, element and property',
);
assert.equal(Boolean(element), Boolean(prop), 'the curve area needs both an element and a property');
const random = rng(seed);
type Rect = { x: number; y: number; width: number; height: number };
type Sample = { time: number; rect: Rect; viewport: Rect; step: number; held: boolean; hover: boolean };
declare global {
  interface Window {
    panelSamples: Sample[];
    panelStep: number;
  }
}

// These callbacks run in separate documents. The stage is sandboxed, so the Studio cannot read its contentDocument.
function sampleFrames(inner: boolean) {
  const win = window;
  win.panelSamples = [];
  win.panelStep = -1;
  let held = false;
  window.addEventListener('pointerdown', () => (held = true), true);
  window.addEventListener('pointerup', () => (held = false), true);
  window.addEventListener('pointercancel', () => (held = false), true);
  function tick(time: number) {
    const frame = document.querySelector(inner ? '#stage' : '[data-testid="stage-zoomed"]');
    const viewport = inner ? document.documentElement : document.querySelector('[data-testid="stage"]');
    if (frame && viewport && (inner || win.panelStep >= 0)) {
      const size = viewport.getBoundingClientRect();
      win.panelSamples.push({
        time: time + performance.timeOrigin,
        rect: frame.getBoundingClientRect().toJSON(),
        viewport: inner ? { x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight } : size.toJSON(),
        step: win.panelStep,
        held,
        hover: !inner && !!document.querySelector('[data-testid="hovered-box"]'),
      });
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

const browser = await launch('chromium');
try {
  const studio = await openStudio(
    {
      close: () => browser.close(),
      newContext: (options) =>
        browser.newContext({ ...options, viewport: element ? { width: 1280, height: 1220 } : { width: 1594, height: 1000 }, deviceScaleFactor: 1.25 }),
    },
    base,
    {
      engine: 'chromium',
      served: true,
      composition,
      project,
      storage: {
        'moga.composition': composition,
        'moga.tabs': JSON.stringify({ width: 200 }),
        'moga.toolbar-at': JSON.stringify({ x: 4000, b: 4000 }),
        'moga.layout.v2': JSON.stringify({ layout: { t: 'stack', id: 'only', tabs: ['preview'] } }),
      },
    },
  );
  const page = studio.page;
  const id = (s: string) => page.getByTestId(s);
  if (element && prop) {
    await id('element-row-' + element).click();
    await id('toolbar-adjust').click();
    await id('param-filter-' + prop).click();
    if (!(await id('curve-grip').count())) await id('curve-toggle').click();
    await id('curve-grip').waitFor();
  }
  const stage = (await Promise.all(page.frames().map(async (frame) => ((await frame.locator('#stage').count()) ? frame : null)))).find(Boolean);
  assert(stage, 'the preview must be showing a composition');
  await Promise.all([page.evaluate(sampleFrames, false), stage.evaluate(sampleFrames, true)]);
  const gestures = [];
  const slider = page.getByRole('slider').filter({ has: id('tabs-handle') });
  for (let i = 0; i < steps; i++) {
    const mask = await id('stage-mask').boundingBox();
    assert(mask);
    if (i % 12 === 0 && i !== 0) {
      await page.mouse.move(mask.x + mask.width / 2, mask.y + mask.height / 2);
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, i % 24 === 0 ? 1000 : -115);
      await page.keyboard.up('Control');
      await page.waitForTimeout(320);
    }
    const bottom = !!element && i % 2 === 1;
    const handle = bottom ? id('curve-grip') : slider;
    // The decorated tabs-handle may have zero height. Hit the slider itself, on a part exposed beside the selection toolbar.
    const start = await handle.evaluate(
      (node, fraction) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        for (const fy of [fraction, 0.5, 0.7, 0.85, 0.95, 0.2])
          for (const fx of [0.5, 0.3, 0.8]) {
            const point = { x: x + width * fx, y: y + height * fy };
            if (node.contains(document.elementFromPoint(point.x, point.y))) return point;
          }
        return null;
      },
      random.frac(0.35, 0.7),
    );
    assert(start, 'no exposed point on the divider');
    const distance = random.int(50, 300) * random.pick([-1, 1]);
    const kind = random.pick(['direct', 'reverse', 'return', 'across', 'outside']);
    const via = (d: number) => (bottom ? { x: start.x, y: Math.max(start.y - Math.max(0, mask.height - 220), start.y + d) } : { x: start.x + d, y: start.y });
    const points = [via(distance)];
    if (kind === 'reverse') points.push(via(-distance));
    if (kind === 'return') points.push(start);
    if (kind === 'outside') points.unshift({ x: -4, y: start.y });
    if (kind === 'across') points.push({ x: mask.x + mask.width * 0.41, y: bottom ? via(-120).y : mask.y + mask.height * 0.55 });
    const moves = random.int(1, 4);
    const rest = kind === 'return' ? 0 : random.int(0, 80);
    gestures.push({ i, bottom, kind, start, points, moves, rest });
    await page.mouse.move(start.x, start.y);
    await page.evaluate((step) => (window.panelStep = step), i);
    await page.mouse.down();
    for (const p of points) await page.mouse.move(p.x, p.y, { steps: moves });
    if (rest) await page.waitForTimeout(rest);
    await page.mouse.up();
    await page.waitForTimeout(65);
    await page.evaluate(() => (window.panelStep = -1));
  }
  const read = () => window.panelSamples;
  const [outer, inner] = await Promise.all([page.evaluate(read), stage.evaluate(read)]);
  const measured = [];
  let j = 0;
  for (const sample of outer) {
    while (j + 1 < inner.length && Math.abs(inner[j + 1]!.time - sample.time) < Math.abs(inner[j]!.time - sample.time)) j++;
    const film = inner[j];
    // Compare the same display refresh only. A busy renderer may skip one side of a sample.
    if (!film || Math.abs(film.time - sample.time) > 2 || !film.viewport.width || !film.viewport.height) continue;
    const sx = sample.viewport.width / film.viewport.width,
      sy = sample.viewport.height / film.viewport.height;
    const x = sample.viewport.x + film.rect.x * sx - sample.rect.x,
      y = sample.viewport.y + film.rect.y * sy - sample.rect.y;
    const delta = Math.max(
      Math.abs(x),
      Math.abs(y),
      Math.abs(x + film.rect.width * sx - sample.rect.width),
      Math.abs(y + film.rect.height * sy - sample.rect.height),
    );
    measured.push({ step: sample.step, held: sample.held, hover: sample.hover, delta: Math.round(delta * 10) / 10 });
  }
  // After release the pointer stays still until the probe stops. Only a subsequent ordinary move may re-enter element hover.
  const issues = measured.filter((s) => s.delta > 3 || s.hover);
  const out = path.resolve('out/ui-fuzz/panel-resize-' + seed);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(
    path.join(out, 'report.json'),
    JSON.stringify({ seed, gestures, samples: measured, errors: studio.errors, crashed: studio.crashed() }, null, 2),
  );
  const covered = new Set(measured.filter((s) => s.held).map((s) => s.step));
  console.log(JSON.stringify({ out, seed, steps, covered: covered.size, measured: measured.length, issues: issues.length, first: issues[0] }));
  assert.equal(covered.size, steps, 'every gesture needs a matched animation frame with the pointer held');
  assert.equal(issues.length, 0, 'stage geometry or element hover disagreed with the Studio during a divider gesture');
  assert.deepEqual(studio.errors, []);
  assert.equal(studio.crashed(), false);
  await studio.close();
} finally {
  await browser.close();
}
