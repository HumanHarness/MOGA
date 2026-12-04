// A phone (an iPhone's 393×852 pt): one section at a time and a bar at the foot, no rail and no preview panel. The bar
// switches 对话, 素材, 历史, 导出 and 设置, each kept as it was; 设置 is a list of sections, each a page with a way back.
// nsh test --target web test/phone.test.tsx, against a seeded demo (node scripts/studio-seed.ts) served on 8790.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/phone/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a phone: the bar, each section, and Settings as a list (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 393,
      height: 852,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.phone': 'on' },
    });
    await app.waitFor('id:phone', { timeout: 20000 });
    await app.waitFor('id:chat-pane', { timeout: 20000 });
    // no rail, no panels: the conversation fills the window above the bar
    expect(app.layout('id:rail-settings')).toBeNull();
    expect(app.layout('id:layout')).toBeNull();
    await app.wait(1500);
    await app.screenshot(out(`chat-${colorScheme}`));

    await app.press('id:phone-tab-library');
    await app.wait(2000);
    await app.screenshot(out(`library-${colorScheme}`));

    // tapping the active composition opens the full-screen phone preview, with play/loop and a back button
    await app.press('id:phone-tab-chat');
    await app.waitFor('id:phone-open-preview');
    await app.press('id:phone-open-preview');
    await app.waitFor('id:phone-preview');
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.wait(1000);
    await app.screenshot(out(`preview-${colorScheme}`));
    await app.press('id:phone-preview-back');
    await app.waitFor('id:chat-pane');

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

    // back to the conversation: still there, as it was left
    await app.press('id:phone-tab-chat');
    await app.waitFor('id:chat-pane');
  }, 180000);
