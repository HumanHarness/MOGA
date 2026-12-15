// The play bar's keyframe row over a composition in TSX (features/tsx-keys.ts, docs/decisions/nodes.md TB8), on the web
// target: a node value with keyframes has its chip over the row; picked, its keyframes are drawn in its colour; a press
// on one takes the playhead there; held and dragged, it moves to another frame and is written to the file
// (write_tsx_nodes), the tab column saying writing, then saved. Pictures land in out/studio-nsh/tsx-keys-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/tsx-keys.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a composition in TSX: its node keyframes on the play bar (${colorScheme})`, async () => {
    const app = await open('./tsx-keys-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 300 }),
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
      // no keyed node value: no chips over the row
      expect(app.shows('id:key-chip-badge/bar/radius')).toBe(false);
      await app.keyboard.press('f8');
      await app.waitFor('id:key-chip-badge/bar/radius', { timeout: 10000 });
      expect(app.shows('id:key-chip-all')).toBe(true);

      // picked: the row holds its keyframes alone; a press on B (0.6 s, frame 18 at 30 fps) takes the playhead there
      await app.press('id:key-chip-badge/bar/radius');
      await app.waitFor('id:playbar-key-18', { timeout: 5000 });
      await app.drag('id:playbar-key-18', { x: 0, y: 0 });
      await app.waitFor('id:playbar-key-18-focus', { timeout: 5000 });
      await app.screenshot(out(`tsx-keys-picked-${colorScheme}`));

      // held and dragged to the right, B moves to a later frame and is written to the file
      await app.drag('id:playbar-key-18', { x: 80, y: 0 });
      await app.waitFor('id:tsx-phase-ready', { timeout: 10000 });
      await app.wait(500);
      expect(app.shows('id:playbar-key-18')).toBe(false);
      expect(app.shows('id:tsx-refused')).toBe(false);
      await app.screenshot(out(`tsx-keys-moved-${colorScheme}`));
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1000);
    }
  });
