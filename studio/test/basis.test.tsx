// Under a reply's changes: what the agent read and followed to make them (the rules, the taste, earlier feedback), as
// chips; pressing one opens it in a few lines, with the elements it shaped.
// nsh test --target web test/basis.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`what a change was based on (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.waitFor('id:messages', { timeout: 15000 });
    await app.press('id:sessions');
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('id:turn-basis-mdemo02', { timeout: 15000 });
    await app.wait(1500);
    await app.screenshot(out(`basis-card-${colorScheme}`));
    // a rule: its doc, and the element it shaped
    await app.press('id:basis-rule:motion/shape-morph');
    await app.waitFor('id:basis-detail', { timeout: 5000 });
    await app.wait(1200);
    await app.screenshot(out(`basis-rule-${colorScheme}`));
    // an earlier piece of feedback: its note, and a way to it on the timeline
    await app.press('id:basis-rule:motion/shape-morph');
    await app.press('text:收尾 logo 放大落定很干净');
    await app.waitFor('id:basis-detail', { timeout: 5000 });
    await app.wait(1200);
    await app.screenshot(out(`basis-feedback-${colorScheme}`));
  }, 90000);
}
