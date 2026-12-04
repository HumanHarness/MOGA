// An assignment waiting on the person's answers: its card in the orchestrator's conversation says so and opens it,
// where they are answered. Needs `moga serve` on its default port, on a project with an orchestrator titled 整理笔记文件夹
// whose assignment's turn waits on ask_person questions. nsh test --target web test/assignment-ask-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/assignment-ask-${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`an assignment's questions show on its orchestrator (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.review': JSON.stringify({ auto: true }) },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.press('id:sessions').catch(() => {});
    await app.press('id:session-list >> text:整理笔记文件夹');
    await app.waitFor('id:assignment-ask-open', { timeout: 30000 });
    await app.wait(800);
    await app.screenshot(out(`waiting-${colorScheme}`));
    await app.press('id:assignment-ask-open');
    await app.waitFor('id:assignment-bar', { timeout: 15000 });
    await app.wait(800);
    await app.screenshot(out(`opened-${colorScheme}`));
    expect(app.shows('id:back-to-orchestrator')).toBe(true);
  }, 600000);
