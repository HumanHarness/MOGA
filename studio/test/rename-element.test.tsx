// An element's name on its timeline block: a double click on the name types a new one in place, as in After Effects;
// the element keeps its id, and the block shows the name from then on.
// nsh test --target web test/rename-element.test.tsx (against the demo project: node scripts/studio-seed.ts)
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`rename an element on the timeline (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      // a manual clock: the two taps of the double click come as close together as a person's
      clock: {},
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.waitFor('id:part-name-intro-kicker', { timeout: 10000 });
    // closer in, so the block is wide enough to read its name
    for (let k = 0; k < 3; k++) await app.keyboard.press('mod+plus');
    await app.wait(300);
    await app.drag('id:part-name-intro-kicker', { x: 0 });
    await app.drag('id:part-name-intro-kicker', { x: 0 });
    await app.waitFor('id:part-name-field', { timeout: 5000 });
    await app.type('id:part-name-field', `角标${colorScheme === 'dark' ? ' 2' : ''}`);
    await app.wait(2000);
    await app.screenshot(out(`rename-element-typing-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.waitFor(`label:角标${colorScheme === 'dark' ? ' 2' : ''}：双击改名`, { timeout: 10000 });
    await app.wait(2000);
    await app.screenshot(out(`rename-element-${colorScheme}`));
  }, 60000);
