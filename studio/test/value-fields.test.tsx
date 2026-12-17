// Number fields in the tab column's values (issue #1875), on the web target: a number never wraps, the field is as wide
// as its number (a long one ends in an ellipsis), each attribute shows its own precision (a pixel size whole when it is
// whole, a pixel a decimal, a ratio two), and typed in, the field shows the value as written and is wide enough for it.
// Pictures land in out/studio-nsh/value-fields-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/value-fields.test.tsx (it puts back what it wrote).
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const [colorScheme, width] of [
  ['light', 300],
  ['dark', 300],
  ['light', 232],
  ['dark', 232],
  ['light', 420],
  ['dark', 420],
] as const)
  test(`number fields fit their values (${colorScheme}, ${width})`, async () => {
    const app = await open('./value-fields-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width }) },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
      await app.keyboard.press('f8');
      await app.press('id:tsx-layer-badge');
      await app.waitFor('id:tsx-node-bar');
      await app.press('id:tsx-node-bar');
      await app.press('id:tsx-node-spark');
      await app.waitUntil(() => app.texts().includes('1920'), { timeout: 10000 });

      // each attribute at its own precision: a whole pixel size whole, a pixel to a decimal, a ratio to two
      const texts = app.texts();
      expect(texts.includes('1080')).toBe(true);
      expect(texts.includes('24.3')).toBe(true);
      expect(texts.includes('0.86')).toBe(true);
      expect(texts.some((t) => t.startsWith('1920.'))).toBe(false);

      // a field on one line, as wide as its number: the long one wider than the short ones, all inside the column
      const short = app.layout('id:tsx-value-bar-h-field')!;
      const long = app.layout('id:tsx-value-spark-radius-field')!;
      const key = app.layout('id:tsx-value-spark-radius-key')!;
      expect(long.height).toBe(short.height);
      expect(long.width).toBeGreaterThan(short.width);
      expect(long.x + long.width <= key.x).toBe(true);
      await app.wait(300);
      await app.screenshot(out(`value-fields-${width}-${colorScheme}`));

      // typed in, the field shows the value as written, and is as wide as it
      await app.press('id:tsx-value-bar-radius-field');
      await app.waitFor('id:tsx-value-bar-radius-field-input');
      expect(app.value('id:tsx-value-bar-radius-field-input')).toBe('24.25');
      await app.press('id:tsx-value-spark-radius-field');
      await app.waitFor('id:tsx-value-spark-radius-field-input');
      expect(app.value('id:tsx-value-spark-radius-field-input')).toBe('123456.75');
      const typing = app.layout('id:tsx-value-spark-radius-field-input')!;
      expect(typing.width).toBeGreaterThan(short.width);
      await app.wait(300);
      await app.screenshot(out(`value-fields-typing-${width}-${colorScheme}`));
      // left as it was, nothing is written: the value stays as written
      await app.keyboard.press('enter');
      await app.wait(500);
      expect(app.shows('id:tsx-refused')).toBe(false);
      expect(app.texts().includes('123456.8')).toBe(true);
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1000);
    }
  });
