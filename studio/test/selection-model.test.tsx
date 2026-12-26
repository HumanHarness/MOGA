// The selection model (docs/decisions/studio.md#selection-model), on the web target: a press on an element adds it to
// what is picked and a second press takes it out, the same on the frame, on its row in the tab column's element list and
// on its chip in the selection toolbar; a press on nothing in the frame lets everything go. The list, the frame's outlines and the chips show one selection. The toolbar's
// chips stand in two rows, 已选 over 附近: a press moves a chip from one to the other, and the other 附近 chips keep their places. Pictures land in out/studio-nsh/selection-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/selection-model.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

import { closePanel } from './place';
import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
/** The elements of the demo composition (elements-entry.tsx) a nearby chip may offer. */
/** When demo-card alone is drawn under the frame's middle (demo-inner-card covers it from 1 to 3 s). */
const MID = 3.5;
const DEMO = ['demo-title', 'demo-card', 'demo-shot', 'demo-inner', 'demo-inner-card', 'demo-swatch', 'demo-caption', 'demo-band', 'demo-pic'];

const rowOn = (app: App, id: string) => !!app.accessibility(`id:tsx-layer-${id}`)?.selected;
const inPick = (app: App, id: string) => app.shows(`id:toolbar-selected-${id}`);
const offeredNow = (app: App, id: string) => app.shows(`id:toolbar-nearby-${id}`);
const outlined = (app: App, id: string) => app.shows(`id:picked-box-${id}`);
/** Where the chips stand in their row, from the first of them: a press may scroll the row to its chip. */
const bounds = (app: App, ids: string[]) =>
  ids.map((id) => {
    const l = app.layout(`id:toolbar-nearby-${id}`)!;
    const first = app.layout(`id:toolbar-nearby-${ids[0]}`)!;
    return [id, Math.round(l.x - first.x), Math.round(l.y), Math.round(l.width), Math.round(l.height)];
  });

async function at(app: App, t: number) {
  await app.waitUntil(() => !app.shows('id:notice-text'), { timeout: 10000 });
  await app.clear('id:clock');
  await app.type('id:clock', String(t));
  await app.submit('id:clock');
  await app.wait(500);
}

// a desktop window, and an iPad's (11-inch, landscape)
const SIZES = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'ipad', width: 1180, height: 820 },
] as const;

for (const size of SIZES)
  for (const colorScheme of THEMES)
    test(`picking adds and toggles, everywhere (${size.name}, ${colorScheme})`, async () => {
      const shot = (name: string) => out(`selection-${name}-${size.name}-${colorScheme}`);
      const app = await open('./elements-entry.tsx', {
        locale: 'zh-CN',
        width: size.width,
        height: size.height,
        colorScheme,
        // the toolbar kept at the window's top right, off the element list (clamped inside the window)
        storage: {
          'moga.settings': ZH,
          'moga.pickMode': 'add',
          'moga.tabs': JSON.stringify({ width: 240 }),
          'moga.toolbar-at': JSON.stringify({ x: 4000, b: 4000 }),
        },
      });
      await app.staged({ timeout: 30000 });
      // the conversation closed: beside it an iPad's frame lies under the toolbar
      await app.wait(1000);
      await closePanel(app, 'chat');
      await app.keyboard.press('f6');
      // the project is shared with the other tests: the demo composition goes again whatever happens
      try {
        await app.waitFor('id:tab-tsx-compositions/list-demo.tsx', { timeout: 15000 });
        await app.waitFor('id:tsx-layer-demo-card', { timeout: 10000 });
        await app.waitUntil(() => !app.texts().includes('预览加载中…'), { timeout: 30000 });
        await app.wait(2500);
        await at(app, MID);

        // the list picks, and the frame shows it (list → frame)
        await app.press('id:tsx-layer-demo-title');
        await app.waitFor('id:picked-box-demo-title', { timeout: 5000 });
        expect(rowOn(app, 'demo-title')).toBe(true);

        // a click on the frame adds what is under it, never drops what was picked; the list lights it (frame → list)
        await app.drag('id:stage', { x: 0, y: 0 });
        await app.waitFor('id:picked-box-demo-card', { timeout: 5000 });
        await app.waitUntil(() => outlined(app, 'demo-title'), { timeout: 3000 });
        await app.waitUntil(() => rowOn(app, 'demo-card'), { timeout: 3000 });
        expect(rowOn(app, 'demo-title')).toBe(true);
        await app.wait(400);
        await app.screenshot(shot('frame-adds'));

        // the same click again takes it out
        await app.wait(500);
        await app.drag('id:stage', { x: 0, y: 0 });
        await app.waitUntil(() => !outlined(app, 'demo-card'), { timeout: 5000 });
        expect(rowOn(app, 'demo-card')).toBe(false);
        await app.waitUntil(() => outlined(app, 'demo-title'), { timeout: 3000 });

        // Even with additive clicks on the canvas, a plain row click inspects that element alone.
        await app.press('id:tsx-layer-demo-card');
        await app.waitFor('id:picked-box-demo-card', { timeout: 5000 });
        expect(rowOn(app, 'demo-title')).toBe(false);
        expect(app.shows('id:element-values-demo-card')).toBe(false);

        // a press on nothing in the frame lets everything go: the toolbar covers the clock now, so Esc first and
        // back to the start (nothing is drawn under the frame's middle at 0.1 s), and the pick again from the list
        await app.keyboard.press('escape');
        await app.wait(300);
        await at(app, 0.1);
        await app.press('id:tsx-layer-demo-title');
        await openWords(app, 3000);
        await app.waitFor('id:selection-toolbar', { timeout: 3000 });
        await app.drag('id:stage', { x: 0, y: 0 });
        await app.waitUntil(() => !app.shows('id:selection-toolbar'), { timeout: 3000 });
        expect(rowOn(app, 'demo-title')).toBe(false);
        await at(app, MID);

        // the toolbar's chips: what is picked over what is near it, a chip moving between the two rows
        await app.wait(500);
        await app.drag('id:stage', { x: 0, y: 0 });
        await openWords(app, 5000);
        await app.waitFor('id:toolbar-cards', { timeout: 5000 });
        await app.wait(800);
        expect(inPick(app, 'demo-card')).toBe(true);
        // no chip says the pick again: the 已选 row does
        expect(app.shows('id:level-layer')).toBe(false);
        const offered = DEMO.filter((id) => offeredNow(app, id));
        expect(offered.length).toBeGreaterThan(0);
        const chip = offered[0]!;
        const rest = offered.slice(1);
        const before = bounds(app, rest);
        await app.screenshot(shot('nearby'));

        // on: picked, outlined on the frame and lit in the list, the chip up in 已选, the other chips where they were
        await app.press(`id:toolbar-nearby-${chip}`);
        await app.waitFor(`id:picked-box-${chip}`, { timeout: 5000 });
        await app.waitUntil(() => inPick(app, chip) && !offeredNow(app, chip), { timeout: 3000 });
        expect(outlined(app, 'demo-card')).toBe(true);
        if (app.shows(`id:tsx-layer-${chip}`)) expect(rowOn(app, chip)).toBe(true);
        await app.wait(800);
        for (const id of rest) expect(offeredNow(app, id)).toBe(true);
        await app.screenshot(shot('nearby-on'));

        // off: out of the pick, the chip back down in 附近, in the place it had
        await app.press(`id:toolbar-selected-${chip}`);
        await app.waitUntil(() => !outlined(app, chip), { timeout: 5000 });
        await app.waitUntil(() => offeredNow(app, chip) && !inPick(app, chip), { timeout: 3000 });
        expect(outlined(app, 'demo-card')).toBe(true);
        await app.wait(800);
        for (const id of offered) expect(offeredNow(app, id)).toBe(true);
        expect(bounds(app, rest)).toEqual(before);

        // the toolbar keeps its size however many are picked
        const tall = app.layout('id:selection-toolbar')!.height;
        for (const id of offered) await app.press(`id:toolbar-nearby-${id}`);
        await app.wait(800);
        for (const id of offered) expect(inPick(app, id)).toBe(true);
        expect(app.layout('id:selection-toolbar')!.height).toBe(tall);
        await app.screenshot(shot('nearby-all'));
      } finally {
        await app.keyboard.press('escape');
        await app.keyboard.press('f7');
        await app.wait(1500);
      }
    }, 120000);
