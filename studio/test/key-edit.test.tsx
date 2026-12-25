// Editing one value's keyframes on the play bar's keyframe row, on the web target: with the angle's chip pressed, a
// press on a keyframe picks it out and takes the playhead there, a second press opens its value, set in its field and
// written as it closes; a keyframe held and dragged moves on whole frames and never past its neighbour; where the
// playhead stands on no keyframe, the hollow diamond adds one there with its value open; the delete key takes the one
// picked out away. With the size's chip pressed: its value follows the slider on the stage before anything is written
// (no history entry), and is written once as it closes, by a press outside, Escape or done; reset puts it back; the
// trash takes the keyframe away on a second press (the first turns it red, for 5 s); the play bar's undo and redo.
// Pictures land in out/studio-nsh/key-edit-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/key-edit.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

/** How many entries the history holds, and the size the stage draws the element with at 2.5 s (params-entry.tsx F8). */
async function probe(app: App): Promise<{ history: number; stage: number }> {
  const n = app.storage()['test.probe'];
  await app.keyboard.press('f8');
  await app.waitUntil(() => app.storage()['test.probe'] !== n, { timeout: 8000 });
  const s = app.storage();
  const stage = s['test.stage-size']!;
  if (stage.startsWith('error')) throw new Error(`the stage could not be asked: ${stage}`);
  return { history: Number(s['test.history']), stage: Number(JSON.parse(stage)) };
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a value's keyframes edited on the play bar (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 320 }),
        'moga.params': JSON.stringify({ snap: true }),
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:key-chip-spinner/param:angle', { timeout: 15000 });
      await app.wait(1500);
      await app.press('id:key-chip-spinner/param:angle');
      await app.wait(600);

      // a press picks B (1.5 s) out and takes the playhead there; a second opens its value
      await app.drag('id:playbar-key-45', { x: 0, y: 0 });
      await app.waitFor('id:playbar-key-45-focus', { timeout: 5000 });
      expect(app.shows('id:key-value')).toBe(false);
      await app.drag('id:playbar-key-45', { x: 0, y: 0 });
      await app.waitFor('id:key-value', { timeout: 5000 });
      expect(app.shows('id:key-value-fresh')).toBe(false);
      // its row of icons: reset (nothing to put back yet), delete and done
      expect(app.enabled('id:key-value-reset')).toBe(false);
      expect(app.enabled('id:key-value-delete')).toBe(true);
      expect(app.enabled('id:key-value-done')).toBe(true);
      await app.screenshot(out(`key-edit-value-${colorScheme}`));
      // its value typed in: 90 becomes 120, written as Escape closes it
      await app.press('id:key-value-spinner/param:angle-field');
      await app.waitFor('id:key-value-spinner/param:angle-field-input', { timeout: 3000 });
      for (let i = 0; i < 4; i++) await app.keyboard.press('backspace');
      await app.type('id:key-value-spinner/param:angle-field-input', '120');
      await app.submit('id:key-value-spinner/param:angle-field-input');
      await app.wait(600);
      expect(app.texts()).toContain('120');
      expect(app.enabled('id:key-value-reset')).toBe(true);
      await app.screenshot(out(`key-edit-set-${colorScheme}`));
      await app.keyboard.press('escape');
      await app.wait(1500);
      expect(app.shows('id:key-value')).toBe(false);
      expect(app.texts()).toContain('120');

      // held and dragged far to the left: it stops a frame after A, never on or past it (a frame from A it is drawn as
      // a tick, picked out at the playhead, and A beside it as one too: param-looks.ts lookAt)
      await app.drag('id:playbar-key-45', { x: -3000, y: 0 });
      await app.waitFor('id:playbar-key-1-focus', { timeout: 8000 });
      await app.wait(800);
      expect(app.shows('id:playbar-key-45')).toBe(false);
      expect(app.accessibility('id:playbar-keys')!.value).toBe('关键帧：3');
      expect(app.shows('id:playbar-key-90')).toBe(true);
      // a drag never opens the value
      expect(app.shows('id:key-value')).toBe(false);
      await app.screenshot(out(`key-edit-drag-${colorScheme}`));

      // a second on, between keyframes: the hollow diamond at the playhead adds one there, its value open
      await app.keyboard.press('shift+right');
      await app.wait(800);
      await app.waitFor('id:playbar-key-ghost', { timeout: 5000 });
      await app.screenshot(out(`key-edit-ghost-${colorScheme}`));
      await app.press('id:playbar-key-ghost');
      await app.waitFor('id:key-value-fresh', { timeout: 8000 });
      await app.wait(800);
      expect(app.shows('id:playbar-key-31')).toBe(true);
      expect(app.shows('id:playbar-key-ghost')).toBe(false);
      await app.screenshot(out(`key-edit-added-${colorScheme}`));
      await app.keyboard.press('escape');
      await app.wait(400);

      // the delete key takes the keyframe picked out away
      await app.keyboard.press('backspace');
      await app.waitFor('id:playbar-key-ghost', { timeout: 8000 });
      expect(app.shows('id:playbar-key-31')).toBe(false);
      expect(app.shows('id:playbar-key-ghost')).toBe(true);

      // the size, keyed 420 at 0 s and 600 at 2.5 s: its second keyframe's value opened
      await app.press('id:key-chip-spinner/param:size');
      await app.wait(600);
      await app.drag('id:playbar-key-75', { x: 0, y: 0 });
      await app.waitFor('id:playbar-key-75-focus', { timeout: 5000 });
      await app.drag('id:playbar-key-75', { x: 0, y: 0 });
      await app.waitFor('id:key-value', { timeout: 5000 });
      await app.wait(800);
      const start = await probe(app);
      expect(start.stage).toBe(600);

      // the slider dragged: the stage draws the new size at once, and nothing is written
      await app.drag('id:key-value-spinner/param:size-range', { x: -90, y: 0 });
      await app.wait(600);
      const dragged = await probe(app);
      expect(dragged.stage).toBeLessThan(600);
      expect(dragged.history).toBe(start.history);
      expect(app.shows('id:key-value')).toBe(true);
      await app.screenshot(out(`key-edit-live-${colorScheme}`));

      // reset: back to 600 on the stage, still nothing written
      await app.press('id:key-value-reset');
      await app.wait(600);
      const reset = await probe(app);
      expect(reset.stage).toBe(600);
      expect(reset.history).toBe(start.history);
      expect(app.enabled('id:key-value-reset')).toBe(false);

      // dragged again, then a press outside: written once, and the stage keeps the size it showed
      await app.drag('id:key-value-spinner/param:size-range', { x: -60, y: 0 });
      await app.wait(400);
      const shown = (await probe(app)).stage;
      expect(shown).toBeLessThan(600);
      // the pointer down and up on the keyframe row, between keyframes: outside the value
      await app.drag('id:playbar-keys', { x: 0, y: 0 });
      await app.wait(2000);
      expect(app.shows('id:key-value')).toBe(false);
      const outside = await probe(app);
      expect(outside.history).toBe(start.history + 1);
      expect(outside.stage).toBe(shown);

      // opened again and closed untouched: nothing written
      await app.wait(500);
      await app.drag('id:playbar-key-75', { x: 0, y: 0 });
      await app.waitFor('id:key-value', { timeout: 5000 });
      await app.press('id:key-value-done');
      await app.wait(1500);
      expect((await probe(app)).history).toBe(start.history + 1);

      // dragged, then Escape: written once
      await app.drag('id:playbar-key-75', { x: 0, y: 0 });
      await app.waitFor('id:key-value', { timeout: 5000 });
      await app.drag('id:key-value-spinner/param:size-range', { x: 40, y: 0 });
      await app.wait(400);
      const escaped = (await probe(app)).stage;
      await app.keyboard.press('escape');
      await app.wait(2000);
      const esc = await probe(app);
      expect(esc.history).toBe(start.history + 2);
      expect(esc.stage).toBe(escaped);

      // dragged, then done: written once
      await app.drag('id:playbar-key-75', { x: 0, y: 0 });
      await app.waitFor('id:key-value', { timeout: 5000 });
      await app.drag('id:key-value-spinner/param:size-range', { x: 30, y: 0 });
      await app.wait(400);
      const done = (await probe(app)).stage;
      await app.press('id:key-value-done');
      await app.wait(2000);
      const ticked = await probe(app);
      expect(ticked.history).toBe(start.history + 3);
      expect(ticked.stage).toBe(done);

      // the trash asks twice: a first press turns it red and deletes nothing; left alone 5 s it lets go
      await app.drag('id:playbar-key-75', { x: 0, y: 0 });
      await app.waitFor('id:key-value', { timeout: 5000 });
      await app.press('id:key-value-delete');
      await app.waitFor('id:key-value-delete-confirm', { timeout: 3000 });
      expect(app.shows('id:playbar-key-75')).toBe(true);
      await app.screenshot(out(`key-edit-confirm-${colorScheme}`));
      await app.wait(5500);
      expect(app.shows('id:key-value-delete-confirm')).toBe(false);
      expect(app.shows('id:key-value-delete')).toBe(true);
      expect((await probe(app)).history).toBe(start.history + 3);
      // pressed twice: the keyframe goes
      await app.press('id:key-value-delete');
      await app.waitFor('id:key-value-delete-confirm', { timeout: 3000 });
      await app.press('id:key-value-delete-confirm');
      await app.waitFor('id:playbar-key-ghost', { timeout: 8000 });
      expect(app.shows('id:playbar-key-75')).toBe(false);
      expect(app.shows('id:key-value')).toBe(false);
      expect((await probe(app)).history).toBe(start.history + 4);

      // the play bar's undo brings it back, its redo takes it away again
      // (a notice that stays, an engine built without pages says one, lies over the button)
      if (app.shows('id:notice-close')) await app.press('id:notice-close');
      await app.wait(400);
      await app.press('id:playbar-undo');
      await app.waitFor('id:playbar-key-75', { timeout: 8000 });
      await app.screenshot(out(`key-edit-undo-${colorScheme}`));
      // what was undone is said over the bottom of the window, over the redo button, until it goes (store.ts tell)
      await app.wait(6500);
      await app.press('id:playbar-redo');
      await app.waitFor('id:playbar-key-ghost', { timeout: 8000 });
      expect(app.shows('id:playbar-key-75')).toBe(false);

      // on a value's only keyframe the trash is off
      await app.drag('id:playbar-key-0', { x: 0, y: 0 });
      await app.waitFor('id:playbar-key-0-focus', { timeout: 5000 });
      await app.drag('id:playbar-key-0', { x: 0, y: 0 });
      await app.waitFor('id:key-value', { timeout: 5000 });
      expect(app.enabled('id:key-value-delete')).toBe(false);
      await app.keyboard.press('escape');
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 180000);
