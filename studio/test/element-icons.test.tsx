// An element shows with its own icon (studio/features/labels.ts elementLook) wherever it is named: its tab, while its
// composition is in front and while another one is, the @ list, the chips in the composer and the search (⌘K).
// Against a running `moga serve` on its default port: nsh test --target web test/element-icons.test.tsx
// Pictures land in out/studio-nsh/element-icons-*.png.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`an element shows its own icon everywhere (${colorScheme})`, async () => {
    const app = await open('./element-icons-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 320 }) },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.keyboard.press('f6');
    try {
      await app.waitUntil(() => app.texts().includes('wave'), { timeout: 15000 });
      await app.wait(2500);
      await app.screenshot(out(`element-icons-tabs-${colorScheme}`));
      // another composition in front: its elements' tabs still show what they are
      await app.keyboard.press('f8');
      await app.wait(3000);
      expect(app.texts()).toContain('grade');
      await app.screenshot(out(`element-icons-tabs-elsewhere-${colorScheme}`));
      await app.keyboard.press('f9');
      await app.wait(2500);

      // @: the elements on screen and in the frame, each with its own icon
      await app.type('id:composer', '@');
      await app.waitFor('id:suggestions', { timeout: 5000 });
      await app.wait(800);
      await app.screenshot(out(`element-icons-mention-${colorScheme}`));
      // picked, each is a chip with that icon
      for (const id of ['wave', 'grade', 'slash']) {
        await app.type('id:composer', id);
        await app.wait(500);
        await app.keyboard.press('enter');
        await app.wait(400);
        await app.type('id:composer', ' @');
        await app.wait(300);
      }
      await app.keyboard.press('backspace');
      await app.keyboard.press('escape');
      await app.wait(600);
      expect(app.shows('id:composer >> id:draft-chip')).toBe(true);
      await app.screenshot(out(`element-icons-chips-${colorScheme}`));

      // the search finds them, each with its icon
      await app.keyboard.press('mod+k');
      await app.waitFor('id:palette', { timeout: 3000 });
      await app.type('id:palette-input', 'icondemo');
      await app.waitFor('id:palette-row-element:icons-demo#wave', { timeout: 8000 });
      await app.wait(800);
      await app.screenshot(out(`element-icons-search-${colorScheme}`));
      await app.keyboard.press('escape');
    } finally {
      await app.clear('id:composer');
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);
