// The code panel of a composition written in TSX (features/tsx-code-panel.tsx, docs/decisions/nodes.md TB12), on the
// web target: the preview header's source button shows the file, numbered; a press on a node's line picks that node, its lines
// marked; a press on a layer's line picks the layer, all its lines marked; a write flashes the lines it changed, said on
// each. Pictures land in out/studio-nsh/tsx-code-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// (a raw copy is printed in the canonical form by its first write, which flashes every line it reorders: run twice)
// on its default port: nsh test --target web test/tsx-code.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const selected = (app: Awaited<ReturnType<typeof open>>, n: number) => app.accessibility(`id:tsx-code-line-${n}`)?.selected === true;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a composition in TSX: its code, a line picking what it writes (${colorScheme})`, async () => {
    const app = await open('./tsx-code-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 420 }) },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
      await app.press('id:header-more-preview');
      await app.press('id:layer-source');
      await app.waitFor('id:tsx-code-line-9');
      expect(app.shows('id:tsx-code-unlined')).toBe(false);
      expect(app.shows('id:tsx-rows')).toBe(true);

      // line 8 writes the badge's bar: pressed, the bar is picked and only its line is marked
      await app.press('id:tsx-code-line-8');
      await app.wait(200);
      expect(selected(app, 8)).toBe(true);
      expect(selected(app, 9)).toBe(false);
      await app.screenshot(out(`tsx-code-node-${colorScheme}`));

      // line 4 opens the badge layer: pressed, the layer is picked and all its lines marked
      await app.press('id:tsx-code-line-4');
      await app.wait(200);
      for (const n of [4, 5, 8, 12]) expect(selected(app, n)).toBe(true);
      expect(selected(app, 13)).toBe(false);

      // a write of the bar's radius flashes the line it changed, and says so on it
      await app.keyboard.press('f8');
      await app.waitFor('id:tsx-phase-ready', { timeout: 10000 });
      await app.wait(100);
      expect(app.accessibility('id:tsx-code-line-8')?.name).toBe('第 8 行，刚改过');
      expect(app.accessibility('id:tsx-code-line-9')?.name).toBe('第 9 行');
      await app.screenshot(out(`tsx-code-flash-${colorScheme}`));
      await app.wait(1500);
      expect(app.accessibility('id:tsx-code-line-8')?.name).toBe('第 8 行');
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1000);
    }
  });
