// pnpm web:build && node --import ./test/home.ts --test test/studio-preview-transform.test.ts
// Drive the built web Studio. A toolbar or an empty transform canvas alone cannot pass this test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Frame, Page } from 'playwright';
import { PNG } from 'pngjs';
import { launch, openStudio, serve } from '../scripts/ui-perf/studio.ts';

async function preview(t: TestContext) {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-preview-transform-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  fs.mkdirSync(path.join(project, 'compositions'));
  fs.writeFileSync(path.join(project, 'moga.json'), JSON.stringify({ name: 'Preview handles' }));
  fs.writeFileSync(
    path.join(project, 'compositions/main.tsx'),
    `export default (
    <Composition id="main" width={960} height={540} fps={30} duration={4} background="#edf0f5">
      <Rect id="card" x={480} y={270} w={300} h={160} fill="#f0c020" />
      <Text id="title" x={690} y={80} size={54} text="远程创作" color="#1420cf" />
    </Composition>
  );`,
  );
  const { base, server } = await serve();
  t.after(() => server.close());
  const browser = await launch('chromium');
  t.after(() => browser.close());
  return openStudio(browser, base, { engine: 'chromium', project });
}

/** Holds actual load messages, so a write succeeds while the old picture remains on screen. */
const holdLoads = (engine: Frame) =>
  engine.evaluateHandle(() => {
    const queue: string[] = [];
    const pause = (e: MessageEvent) => {
      if (typeof e.data === 'string' && e.data.startsWith('{') && JSON.parse(e.data).type === 'load') {
        e.stopImmediatePropagation();
        queue.push(e.data);
      }
    };
    addEventListener('message', pause, true);
    return {
      queue,
      resume() {
        removeEventListener('message', pause, true);
        dispatchEvent(new MessageEvent('message', { data: queue.at(-1) }));
      },
    };
  });

async function pixelAt(page: Page, x: number, y: number) {
  const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  return [...PNG.sync.read(png).data];
}

test('a finished path stays visible until the stage draws the write', { timeout: 90_000 }, async (t) => {
  const { page, stage, takeOps, errors } = await preview(t);
  const frame = await page.getByTestId('stage-zoomed').boundingBox();
  const engine = stage();
  assert.ok(frame && engine);
  const x = Math.round(frame.x + frame.width * 0.16);
  const y = Math.round(frame.y + frame.height * 0.3);
  const background = await pixelAt(page, x, y);
  const loads = await holdLoads(engine);
  await page.keyboard.press('g');
  // The left edge crosses the point read, so an open or unfilled path shows there too.
  const corners = [
    [x, y - 40],
    [x, y + 40],
    [x + 60, y + 40],
  ] as const;
  for (const [cx, cy] of corners) await page.mouse.click(cx, cy);
  await page.getByTestId('pen-draft').waitFor();
  await page.mouse.click(...corners[0]);
  await engine.waitForFunction((held) => held.queue.length > 0, loads, { timeout: 10000 });
  assert.notDeepEqual(await pixelAt(page, x, y), background, 'no gap between the write and the first frame');
  await loads.evaluate((held) => held.resume());
  await loads.dispose();
  await page.getByTestId('pen-released').waitFor({ state: 'detached', timeout: 15000 });
  assert.notDeepEqual(await pixelAt(page, x, y), background, 'the stage now draws the path itself');
  assert.equal(takeOps().write_tsx_nodes, 1);
  assert.deepEqual(errors, []);
});

test('a released shape stays visible until the stage draws the write, even during another drag', { timeout: 90_000 }, async (t) => {
  const { page, stage, takeOps, errors } = await preview(t);
  const frame = await page.getByTestId('stage-zoomed').boundingBox();
  const engine = stage();
  assert.ok(frame && engine);
  const loads = await holdLoads(engine);
  const x = Math.round(frame.x + frame.width * 0.16);
  const y = Math.round(frame.y + frame.height * 0.3);
  const pixel = () => pixelAt(page, x, y);
  const background = await pixel();
  await page.keyboard.press('q');
  const drag = async (cy: number) => {
    await page.mouse.move(x - 35, cy - 25);
    await page.mouse.down();
    await page.mouse.move(x + 35, cy + 25, { steps: 4 });
  };
  await drag(y);
  const overlay = page.getByTestId('shape-draft');
  await overlay.waitFor();
  const fill = await pixel();
  assert.notDeepEqual(fill, background);
  await page.mouse.up();
  await engine.waitForFunction((held) => held.queue.length > 0, loads, { timeout: 10000 });
  assert.deepEqual(await pixel(), fill, 'no gap between the write and the first frame');
  await drag(y + 100);
  assert.deepEqual(await pixel(), fill, 'a second drag keeps the first shape visible');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.deepEqual(await pixel(), fill, 'Escape only removes the second shape');
  await loads.evaluate((held) => held.resume());
  await loads.dispose();
  await overlay.waitFor({ state: 'detached', timeout: 15000 });
  assert.notDeepEqual(await pixel(), background, 'the stage now draws the shape itself');
  assert.equal(takeOps().write_tsx_nodes, 1);
  assert.deepEqual(errors, []);
});

test('touch one corner with the marquee, then move, stretch, turn and undo in the web preview', { timeout: 180_000 }, async (t) => {
  const { page, errors, takeOps, stage: previewStage } = await preview(t);
  const mouse = page.mouse;
  const bounds = async (id: string) => {
    // A stage reply can replace the selection between a visibility check and a second DOM read.
    const rect = await page.waitForFunction(
      (id) => {
        const box = document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
        if (box?.width && box.height) return { x: box.x, y: box.y, width: box.width, height: box.height };
        return null;
      },
      id,
      { timeout: 10000 },
    );
    const box = await rect.jsonValue();
    await rect.dispose();
    assert.ok(box, id);
    return box;
  };
  const frame = await bounds('stage-zoomed');
  const x = frame.x + frame.width / 2,
    y = frame.y + frame.height / 2;
  await mouse.move(x - frame.width * 0.3, y - frame.height * 0.32);
  await mouse.down();
  await mouse.move(x - frame.width * 0.1, y - frame.height * 0.06, { steps: 12 });
  await page.getByTestId('marquee-hit-card').waitFor({ timeout: 10000 });
  await mouse.up();
  const card = 'picked-box-card';
  const before = await bounds(card);
  assert.equal(await page.getByTestId('marquee').count(), 0);
  assert.equal(await page.getByTestId('picked-region').count(), 0);
  async function changed(key: 'x' | 'width' | 'height', expected: number) {
    await page.waitForFunction(
      ({ key, expected }) => {
        const b = document.querySelector('[data-testid="picked-box-card"]')?.getBoundingClientRect();
        return b && Math.abs(b[key] - expected) < 3;
      },
      { key, expected },
      { timeout: 10000 },
    );
    return bounds(card);
  }
  // Read the rendered pixels independently of the overlay. Wait for a draw on software WebGPU too.
  async function cardPixel(x: number, y: number, yellow: boolean) {
    for (let i = 0; i < 40; i++) {
      const { data } = PNG.sync.read(await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } }));
      if ((data[0]! > 200 && data[1]! > 150 && data[2]! < 100) === yellow) return;
      await page.waitForTimeout(50);
    }
    assert.fail(`card pixel at ${x}, ${y} should be ${yellow ? 'yellow' : 'background'}`);
  }
  const stage = previewStage();
  assert.ok(stage);
  await stage.evaluate(() => {
    const canvas = document.querySelector('canvas')!;
    canvas.dataset.draws = '0';
    addEventListener('message', (e) => {
      if (typeof e.data === 'string' && e.data.startsWith('{') && JSON.parse(e.data).type === 'frame')
        canvas.dataset.draws = String(Number(canvas.dataset.draws) + 1);
    });
  });
  async function hold(x: number, y: number, dx: number, dy: number) {
    await mouse.move(x, y);
    await mouse.down();
    await mouse.move(x + dx, y + dy, { steps: 12 });
  }
  async function release() {
    const held = await bounds(card);
    assert.equal(takeOps().transform_elements ?? 0, 0, 'holding does not write history');
    const drift = await page.evaluateHandle((held) => {
      let max = 0;
      let handle = 0;
      const sample = () => {
        const rect = document.querySelector('[data-testid="picked-box-card"]')?.getBoundingClientRect();
        if (rect) for (const key of ['x', 'y', 'width', 'height'] as const) max = Math.max(max, Math.abs(rect[key] - held[key]));
        handle = requestAnimationFrame(sample);
      };
      sample();
      return () => {
        cancelAnimationFrame(handle);
        return max;
      };
    }, held);
    const draws = await stage!.evaluate(() => document.querySelector('canvas')!.dataset.draws);
    const written = page.waitForResponse((r) => r.url().endsWith('/api/ops/transform_elements'), { timeout: 10000 });
    await mouse.up();
    const result = await (await written).json();
    assert.ok(result.ok, result.error);
    // The Studio asks for a frame after loading the write. Catch a jump back to the old bounds in between.
    await stage!.waitForFunction((n) => document.querySelector('canvas')!.dataset.draws !== n, draws, { timeout: 20000 });
    const after = await bounds(card);
    const max = await drift.evaluate((stop) => stop());
    await drift.dispose();
    assert.ok(max < 3, `selection jumped by ${max}px during the handoff`);
    for (const key of ['x', 'y', 'width', 'height'] as const) assert.ok(Math.abs(after[key] - held[key]) < 3, key);
    assert.equal(takeOps().transform_elements, 1, 'one history edit per release');
  }

  const right = before.x + before.width + 30;
  await hold(x, y, 62, 38);
  await changed('x', before.x + 62);
  await cardPixel(right, y, true);
  await page.keyboard.press('Escape');
  await mouse.up();
  await changed('x', before.x);
  await cardPixel(right, y, false);
  assert.equal(takeOps().transform_elements ?? 0, 0, 'Escape discards the in-memory move');

  await hold(x, y, 62, 38);
  const moved = await changed('x', before.x + 62);
  assert.ok(Math.abs(moved.y - before.y - 38) < 3);
  await cardPixel(right, y, true);
  await release();
  await hold(moved.x + moved.width, moved.y + moved.height / 2, 50, 0);
  const wider = await changed('width', moved.width + 50);
  assert.ok(Math.abs(wider.x - moved.x) < 2, 'stretch keeps the opposite edge in place');
  assert.ok(Math.abs(wider.height - moved.height) < 2);
  await cardPixel(moved.x + moved.width + 25, moved.y + 30, true);
  await release();
  // A second width drag starts with scaleX already written. Its pixels must still agree with the handles.
  await hold(wider.x + wider.width, wider.y + wider.height / 2, -40, 0);
  await changed('width', wider.width - 40);
  await cardPixel(wider.x + wider.width - 24, wider.y + 30, false);
  await page.keyboard.press('Escape');
  await mouse.up();
  await changed('width', wider.width);
  await cardPixel(wider.x + wider.width - 24, wider.y + 30, true);
  assert.equal(takeOps().transform_elements ?? 0, 0);
  const radius = wider.height / 2 + 24;
  await hold(wider.x + wider.width / 2, wider.y - 24, radius, radius);
  await changed('height', wider.width);
  await cardPixel(wider.x + wider.width / 2 + 20, wider.y - 30, true);
  await release();
  await page.keyboard.press('Control+z');
  await changed('height', wider.height);
  await cardPixel(wider.x + wider.width / 2 + 20, wider.y - 30, false);

  // Compare the blue glyphs with the selection independently of the stage's box messages.
  const lineX = frame.x + (frame.width * 690) / 960;
  const lineY = frame.y + (frame.height * 80) / 540;
  await mouse.click(lineX, lineY);
  const title = await bounds('picked-box-title');
  async function textInBox() {
    const box = await bounds('picked-box-title');
    const clip = { x: frame.x, y: box.y, width: frame.width, height: box.height };
    const { data, width } = PNG.sync.read(await page.screenshot({ clip }));
    let left = width,
      right = -1;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! > 70 || data[i + 1]! > 90 || data[i + 2]! < 150) continue;
      const col = (i / 4) % width;
      left = Math.min(left, col);
      right = Math.max(right, col);
    }
    return right > left && Math.abs(frame.x + (left + right) / 2 - (box.x + box.width / 2)) < 4;
  }
  async function checkText(expectedX: number) {
    for (let i = 0; i < 20; i++) {
      if (Math.abs((await bounds('picked-box-title')).x - expectedX) < 3 && (await textInBox())) return;
      await page.waitForTimeout(50);
    }
    assert.fail(`the title and selection should both reach x=${expectedX}`);
  }
  await checkText(title.x);
  await hold(lineX, lineY, -frame.width / 4, 0);
  await checkText(title.x - frame.width / 4);
  await page.keyboard.press('Escape');
  await mouse.up();
  await checkText(title.x);
  assert.equal(takeOps().transform_elements ?? 0, 0);
  assert.deepEqual(errors, []);
});
