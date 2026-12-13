// The selection toolbar is moved by its own surface (ui/floating.tsx surface): a drag from any part no control takes
// (here the 附近 label, which is only words) carries it; a drag that starts on a chip, a button or the words field leaves
// it where it is. Hovered or pressed it rises to a higher elevation (the ground's `-raised` marker: a shadow cannot be
// read; a press held on it, a finger's way, is toolbar-press.test.tsx). Pictures land in out/studio-nsh/toolbar-drag-*.png. nsh test --target web test/toolbar-drag.test.tsx, against a
// freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the toolbar is dragged by its surface, never by its controls (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await pickOnFrame(app, SEEDED.cta);
    await openWords(app, 5000);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.waitFor('id:toolbar-top', { timeout: 5000 });
    await app.wait(500);
    // no grip: the surface is the handle
    expect(app.shows('id:toolbar-grip')).toBe(false);
    const bar = () => app.layout('id:selection-toolbar')!;

    // at rest, then raised while the pointer is over it
    await app.hover('id:rail-chat');
    await app.wait(400);
    expect(app.shows('id:toolbar-ground-raised')).toBe(false);
    await app.screenshot(out(`toolbar-drag-rest-${colorScheme}`));
    await app.hover('id:toolbar-top');
    await app.waitFor('id:toolbar-ground-raised', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`toolbar-drag-hover-${colorScheme}`));

    // a drag from its surface moves it
    const start = bar();
    await app.drag('id:toolbar-top', { x: -120, y: -80 });
    await app.wait(300);
    const moved = bar();
    expect(moved.x).toBe(start.x - 120);
    expect(moved.y).toBe(start.y - 80);

    // a drag that starts on a control is the control's: the toolbar stays, and what is picked is unchanged
    const picked = app.texts().filter((t) => t.includes('cta')).length;
    for (const on of ['id:toolbar-range-from', 'id:toolbar-draft']) {
      await app.drag(on, { x: 150, y: 90 });
      await app.wait(300);
      expect(bar()).toEqual(moved);
    }
    const chip = ['ask', 'panel', 'pointer', 'action-shade', 'action-footage'].find((c) => app.shows(`id:toolbar-nearby-${c}`));
    if (chip) {
      await app.drag(`id:toolbar-nearby-${chip}`, { x: 150, y: 90 });
      await app.wait(300);
      expect(bar()).toEqual(moved);
      expect(app.shows(`id:toolbar-nearby-${chip}`)).toBe(true);
      expect(app.shows(`id:toolbar-selected-${chip}`)).toBe(false);
    }
    await openWords(app);
    expect(app.shows('id:selection-toolbar')).toBe(true);
    expect(app.texts().filter((t) => t.includes('cta')).length).toBe(picked);
  }, 60000);
