// A text's units over the preview (docs/decisions/text-animators.md §5), on the web target with a GPU: in `type`, the
// title opened on the timeline and its clip clicked, the playhead early in its cascade; the preview outlines each unit numbered
// in the order they start, the moving ones in the primary colour. Pictures land in out/studio-nsh/preview-units-*.png.
// Against a running `moga serve` with the seeded demo and its text animators (node scripts/studio-seed.ts --units):
// nsh test --target web test/preview-units.test.tsx. The preview needs a GPU: without one it cannot draw, and no unit
// is outlined.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a picked text's units are outlined on the preview (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1400,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'type');
    await app.waitFor('id:palette-row-composition:type', { timeout: 5000 });
    await app.press('id:palette-row-composition:type');
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-open-title', { timeout: 10000 });
    await app.press('id:timeline-open-title');
    await app.waitFor('id:timeline-units-head-title', { timeout: 10000 });
    // early in the cascade, where the title is drawn: the first units moving, the rest waiting
    const ruler = app.layout('id:timeline-ruler')!;
    await app.drag('id:timeline-ruler', { x: -ruler.width * 0.4 });
    // picked by a click on its clip, as a click on the preview picks it (the TSX tab's layer list picks for its values)
    await app.drag('id:timeline-clip-title', { x: 0, y: 0 });
    await app.waitFor('id:picked-box-title', { timeout: 10000 });
    await app.waitFor('id:stage-unit-title-0', { timeout: 15000 });
    expect(app.layout('id:stage-unit-title-7')).not.toBeNull();
    await app.wait(600);
    await app.screenshot(out(`preview-units-${colorScheme}`));
  }, 120000);
