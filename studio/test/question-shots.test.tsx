// A question the agent asked: it went on with the recommended answers, and the card stays open to answer later, with the
// recommended option marked; one answer is a radio, several are checkboxes. Needs `moga serve` on its default port, on a project whose newest conversation's
// reply asked ask_person questions no one answered. nsh test --target web test/question-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/question-${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a question that did not hold the work up (${colorScheme})`, async () => {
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
    // the newest conversation is the one open
    await app.waitFor('id:ask-goes-on', { timeout: 30000 });
    await app.wait(800);
    await app.screenshot(out(`open-${colorScheme}`));
    expect(app.shows('id:ask-send')).toBe(true);
    // one answer is a radio, several are checkboxes
    await app.press('id:option-0-1');
    await app.press('id:option-1-0');
    await app.press('id:option-1-2');
    await app.waitFor('id:radio-on');
    await app.wait(400);
    await app.screenshot(out(`picked-${colorScheme}`));
    expect(app.shows('id:checkbox-on')).toBe(true);
  }, 600000);
