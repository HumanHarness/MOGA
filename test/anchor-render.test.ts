import { after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import type { Doc } from '../core/types.ts';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { tmpProject } from './helpers.ts';
import { test } from './slow-test.ts';

const server = await listen(createStageHandler(createContext(tmpProject()).project), 0);
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  server.close();
});

const meta = { width: 200, height: 160, fps: 30, duration: 3, background: '#ffffff' };
async function stage(doc: Doc) {
  const page = await browser.newPage({ viewport: { width: meta.width, height: meta.height } });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html`);
  await page.evaluate(async (d) => {
    await window.ready;
    await window.MOGA.load(d, {}, { live: true, at: 0 });
  }, doc);
  return page;
}

test('a keyed inline anchor moves the nested frame, its ground and its contents together under the parent camera', async () => {
  const doc: Doc = {
    version: 2,
    meta,
    camera: { props: { x: 110, y: 80, zoom: 1 } },
    elements: [
      {
        id: 'world',
        type: 'composition',
        start: 1,
        end: 3,
        background: '#0000ff',
        props: { anchorX: 0, anchorY: 0, x: 100, y: 45, scale: 0.5, rotate: 90, opacity: 0.5 },
        anim: [{ prop: 'anchorX', at: 0, from: 0, to: 40, ease: { linear: 1 } }],
        elements: [
          {
            id: 'inner',
            type: 'composition',
            elements: [{ id: 'marker', type: 'shape', props: { x: 40, y: 20, w: 20, h: 12, anchorX: 0, anchorY: 0, fill: '#ff0000' } }],
          },
        ],
      },
    ],
  };
  const page = await stage(doc);
  try {
    const frame = async (t: number) => {
      await page.evaluate((t) => window.renderFrame(t), t);
      return PNG.sync.read(await page.screenshot());
    };
    const rgb = (p: PNG, x: number, y: number) => [...p.data.subarray(4 * (y * p.width + x), 4 * (y * p.width + x) + 3)];
    const start = await frame(1);
    const middle = await frame(1.5);
    const red = rgb(start, 77, 70);
    const blue = rgb(start, 77, 60);
    assert.ok(red[0] === 255 && Math.abs(red[1]! - 128) <= 1 && red[2] === red[1], `red faded once: ${red}`);
    assert.ok(blue[2] === 255 && Math.abs(blue[1]! - 128) <= 1 && blue[0] === blue[1], `ground faded once: ${blue}`);
    assert.deepEqual(rgb(middle, 77, 60), red);
    assert.deepEqual(rgb(middle, 77, 70), blue);
    assert.deepEqual(rgb(start, 95, 60), [255, 255, 255]);
    assert.deepEqual((await frame(1)).data, start.data, 'seeking back restores the same pixels');
  } finally {
    await page.close();
  }
});

test('an anchor edit reuses the stage and defaults the other axis to the centre of intrinsic text', async () => {
  const doc: Doc = { version: 2, meta, elements: [{ id: 'label', type: 'text', props: { text: 'Anchor', x: 80, y: 60, fontSize: 20 } }] };
  const page = await stage(doc);
  try {
    const before = await page.locator('[data-layer="label"]').elementHandle();
    const measured = await before!.boundingBox();
    assert.ok(measured && Math.abs(measured.x + measured.width / 2 - 80) < 0.1);
    doc.elements![0]!.props!.anchorX = 0;
    await page.evaluate((d) => window.MOGA.load(d, {}, { live: true, at: 0 }), doc);
    assert.equal(await before!.evaluate((el) => el.isConnected), true);
    const after = await before!.boundingBox();
    assert.ok(after && Math.abs(after.x - 80) < 0.1);
    assert.equal(after.y, measured.y);
  } finally {
    await page.close();
  }
});

test('the inline placement turns the incoming transition with the frame', async () => {
  const page = await stage({
    version: 2,
    meta,
    elements: [
      { id: 'first', type: 'composition', end: 1, elements: [] },
      {
        id: 'next',
        type: 'composition',
        start: 1,
        end: 3,
        transition: { type: 'push', dur: 1 },
        props: { x: 100, y: 20, anchorX: 0, anchorY: 0, rotate: 90 },
        elements: [{ id: 'mark', type: 'shape', props: { x: 20, y: 20, w: 10, h: 10 } }],
      },
    ],
  });
  try {
    await page.evaluate(() => window.renderFrame(1.5));
    const mid = await page.locator('[data-layer="mark"]').boundingBox();
    await page.evaluate(() => window.renderFrame(2));
    const end = await page.locator('[data-layer="mark"]').boundingBox();
    assert.deepEqual(mid, { x: 75, y: 135, width: 10, height: 10 });
    assert.deepEqual(end, { x: 75, y: 35, width: 10, height: 10 });
  } finally {
    await page.close();
  }
});

test('live tuning an inline placement moves the instance without tuning matching ids in a referenced composition', async () => {
  const page = await stage({
    version: 2,
    meta,
    elements: [{ id: 'world', type: 'composition', elements: [{ id: 'instance', type: 'composition', props: { composition: 'source' } }] }],
    precomps: { source: { version: 2, meta, elements: [{ id: 'world', type: 'shape', props: { x: 40, y: 20, w: 20, h: 10 } }] } },
  });
  try {
    const child = page.locator('[data-nested="world"]');
    const start = await child.boundingBox();
    await page.evaluate(async () => {
      window.MOGA.tune({ world: { anchorX: 0 } });
      await window.renderFrame(0);
    });
    const moved = await child.boundingBox();
    assert.ok(start && moved);
    assert.equal(moved.x - start.x, meta.width / 2);
    assert.equal(moved.width, start.width);
  } finally {
    await page.close();
  }
});

test('picking hits the transformed frame for inline and referenced compositions', async () => {
  const page = await stage({
    version: 2,
    meta,
    elements: [
      { id: 'inline', type: 'composition', props: { x: 60, y: 80, rotate: 45, scale: 0.4 }, elements: [] },
      { id: 'instance', type: 'composition', props: { composition: 'source', x: 160, y: 50, anchorX: 0, anchorY: 0, w: 30, h: 20 } },
    ],
    precomps: { source: { version: 2, meta, elements: [] } },
  });
  try {
    const picked = await page.evaluate(async () => {
      const ask = (x: number, y: number) =>
        new Promise<string[]>((resolve) => {
          Object.assign(window, {
            nsh: {
              postMessage(s: string) {
                const m = JSON.parse(s);
                if (m.type === 'pick') resolve(m.layers.map((l: { layer: string }) => l.layer));
              },
            },
          });
          postMessage(JSON.stringify({ type: 'pick', x, y }), '*');
        });
      postMessage(JSON.stringify({ type: 'solo', selectable: ['inline', 'instance'] }), '*');
      return [await ask(60, 80), await ask(12, 32), await ask(179, 65), await ask(150, 45)];
    });
    assert.deepEqual(picked, [['inline'], [], ['instance'], []]);
  } finally {
    await page.close();
  }
});

test('a keyed anchor moves a card and its attached element as one plane', async () => {
  const page = await stage({
    version: 2,
    meta,
    elements: [
      {
        id: 'card',
        type: 'shape',
        props: { x: 60, y: 70, w: 40, h: 20 },
        anim: [
          { prop: 'anchorX', from: 20, to: 0, at: 0, ease: { linear: 1 } },
          { prop: 'rotate', from: 0, to: 90, at: 0, ease: { linear: 1 } },
        ],
      },
      { id: 'mark', card: 'card', type: 'shape', props: { x: 60, y: 70, w: 4, h: 4 } },
    ],
  });
  try {
    for (const t of [0, 0.5, 1]) {
      await page.evaluate((at) => window.renderFrame(at), t);
      const [card, mark] = await Promise.all(['card', 'mark'].map((id) => page.locator(`[data-layer="${id}"]`).boundingBox()));
      assert.ok(card && mark);
      assert.ok(Math.abs(card.x + card.width / 2 - mark.x - mark.width / 2) < 0.01);
      assert.ok(Math.abs(card.y + card.height / 2 - mark.y - mark.height / 2) < 0.01);
    }
  } finally {
    await page.close();
  }
});

test('a follower uses the actual width of an anchored text card listed after it', async () => {
  const page = await stage({
    version: 2,
    meta,
    elements: [
      { id: 'mark', card: 'text', type: 'shape', props: { x: 50, y: 60, w: 4, h: 4 } },
      { id: 'text', type: 'text', props: { text: 'Anchor', x: 50, y: 60, anchorX: 0 } },
    ],
  });
  try {
    const [label, mark] = await Promise.all(['text', 'mark'].map((id) => page.locator(`[data-layer="${id}"]`).boundingBox()));
    assert.ok(label && mark);
    assert.ok(Math.abs(label.x + label.width / 2 - mark.x - mark.width / 2) < 0.02);
  } finally {
    await page.close();
  }
});

test('opening a composition shows its own frame and camera, then returning restores its placement on the same stage', async () => {
  const page = await stage({
    version: 2,
    meta,
    camera: { props: { x: 110, y: 80 } },
    elements: [
      {
        id: 'world',
        type: 'composition',
        props: { x: 115, anchorX: 80, rotate: 90, opacity: 0.4 },
        camera: { props: { x: 95, y: 80 } },
        elements: [
          {
            id: 'inside',
            type: 'composition',
            props: { x: 110, opacity: 0.7 },
            camera: { props: { x: 97, y: 80 } },
            elements: [{ id: 'ref', type: 'composition', props: { composition: 'source', x: 100, y: 80 } }],
          },
        ],
      },
    ],
    precomps: {
      source: {
        version: 2,
        meta,
        elements: [{ id: 'inside', type: 'composition', props: { x: 107 }, elements: [{ id: 'mark', type: 'shape', props: { x: 50, y: 60, w: 10, h: 10 } }] }],
      },
    },
  });
  try {
    const mark = await page.locator('[data-nested="mark"]').elementHandle();
    const original = await mark!.boundingBox();
    assert.ok(original);
    const scope = async (group: string, layers: string[], selectable: string[]) => {
      await page.evaluate((m) => postMessage(JSON.stringify({ type: 'solo', ...m }), '*'), { group, layers, selectable });
    };
    const at = (x: number) => page.waitForFunction((x) => Math.abs(document.querySelector('[data-nested="mark"]')!.getBoundingClientRect().x - x) < 0.01, x);
    const world = page.locator('[data-group="world"]');
    const inside = page.locator('[data-group="inside"]');
    await scope('world', ['world', 'inside', 'ref'], ['inside']);
    await at(70);
    assert.equal(await world.evaluate((el) => getComputedStyle(el).opacity), '1');
    assert.equal(await inside.evaluate((el) => getComputedStyle(el).opacity), '0.7');
    await scope('inside', ['inside', 'ref'], ['ref']);
    await at(55);
    assert.equal(await inside.evaluate((el) => getComputedStyle(el).opacity), '1');
    await scope('', [], ['world']);
    await at(original.x);
    assert.deepEqual(await mark!.boundingBox(), original);
    assert.equal(await world.evaluate((el) => getComputedStyle(el).opacity), '0.4');
  } finally {
    await page.close();
  }
});
