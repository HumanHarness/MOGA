// With the mouse, in add mode (moga.pickMode), a click on a timeline block adds it to what is picked, no Shift. Hovering a block shows its buttons
// (打开, 引用, 批注) only when it is wide enough to keep its middle free: on a narrow block they would sit under the
// pointer, and a click meant to pick it would open it in a tab instead.
// nsh test --target web test/click-add.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`clicks in the middle of narrow blocks pick them, not open them (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.pickMode': 'add', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
    for (const l of ['kicker', 'headline', 'sub']) {
      expect(app.layout(`id:part-intro-${l}`)!.width < 300).toBe(true);
      await app.hover(`id:part-intro-${l}`);
      await app.wait(300);
      expect(app.shows(`id:part-open-intro-${l}`)).toBe(false);
      await app.drag(`id:part-intro-${l}`, { x: 0 });
      // apart, so two clicks are not a double click
      await app.wait(700);
    }
    await app.waitFor('text:3 个组件', { timeout: 5000 });
    for (const l of ['kicker', 'headline', 'sub']) expect(app.shows(`id:part-intro-${l} >> id:picked`)).toBe(true);
    await app.screenshot(out(`click-add-${colorScheme}`));
  }, 60000);
