// A phone (an iPhone's 393×852 pt): the stage always at the top, one section under it and a bar at the foot, no rail and
// no preview panel. The conversation is a drawer over the sections; the bar switches 素材, 批注, 历史, 导出 and 设置,
// each kept as it was; 设置 is a list of sections, each a page with a way back.
// nsh test --target web test/phone.test.tsx, against a seeded demo (node scripts/studio-seed.ts) served on 8790.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// the drawer's strip is held and pulled, or tapped: no button to press, so a drag that goes nowhere taps it
const tapStrip = (app: Awaited<ReturnType<typeof open>>) => app.drag('id:phone-chat-peek', { x: 0, y: 0 });
const out = (name: string) => `../out/phone/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a phone: the stage, each section, the conversation's drawer, and Settings as a list (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 393,
      height: 852,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.phone': 'on' },
    });
    await app.waitFor('id:phone', { timeout: 20000 });
    // the stage at the top, the conversation's drawer up under it
    await app.waitFor('id:phone-stage', { timeout: 20000 });
    await app.waitFor('id:chat-pane', { timeout: 20000 });
    expect(app.layout('id:rail-settings')).toBeNull();
    expect(app.layout('id:layout')).toBeNull();
    await app.wait(1500);
    await app.screenshot(out(`chat-${colorScheme}`));

    // the drawer goes down: the library under the stage, the conversation a strip above the bar
    await app.press('id:phone-chat-close');
    await app.waitFor('id:phone-chat-peek');
    await app.press('id:phone-tab-library');
    await app.wait(2000);
    await app.screenshot(out(`library-${colorScheme}`));

    // 批注: what the composition holds as chips, the stretch, and a note to send
    await app.press('id:phone-tab-feedback');
    await app.waitFor('id:phone-feedback', { timeout: 20000 });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.wait(1000);
    await app.screenshot(out(`feedback-${colorScheme}`));

    await app.press('id:phone-tab-history');
    await app.wait(1500);
    await app.screenshot(out(`history-${colorScheme}`));

    await app.press('id:phone-tab-exports');
    await app.wait(1000);
    await app.screenshot(out(`exports-${colorScheme}`));

    // Settings: the sections as a list (no shortcuts or panel layout on a phone), each a page with a way back
    await app.press('id:phone-tab-settings');
    await app.waitFor('id:phone-settings-list');
    expect(app.layout('id:phone-settings-keys')).toBeNull();
    expect(app.layout('id:phone-settings-panels')).toBeNull();
    await app.wait(500);
    await app.screenshot(out(`settings-${colorScheme}`));
    await app.press('id:phone-settings-agent');
    await app.waitFor('id:phone-settings-page');
    await app.wait(1000);
    await app.screenshot(out(`settings-agent-${colorScheme}`));
    await app.press('id:phone-settings-back');
    await app.waitFor('id:phone-settings-list');

    // the conversation pulled up again: still there, as it was left
    await tapStrip(app);
    await app.waitFor('id:chat-pane');
  }, 180000);
