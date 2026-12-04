// Keyboard shortcuts in the focused window, the clock chip that counts in time or frames, and changing a key in Settings.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`shortcuts and the time chip (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // a pick no longer opens the 反馈与历史 panel: the card is in it
    if (!app.shows('id:history')) await app.press('id:rail-history');
    const clock = () => app.value('id:clock');
    await app.clear('id:clock');
    await app.type('id:clock', '2');
    await app.submit('id:clock');
    await app.waitUntil(() => clock() === '0:02.00', { timeout: 3000 });
    // the arrows step a frame, Shift and an arrow a second
    await app.keyboard.press('right');
    await app.waitUntil(() => clock() === '0:02.03', { timeout: 3000 });
    await app.keyboard.press('shift+right');
    await app.waitUntil(() => clock() === '0:03.03', { timeout: 3000 });
    await app.keyboard.press('left');
    await app.waitUntil(() => clock() === '0:03.00', { timeout: 3000 });
    // the chip counts frames instead, and takes a frame number
    await app.press('id:clock-unit');
    await app.waitUntil(() => clock() === '90', { timeout: 3000 });
    await app.screenshot(out(`clock-frames-${colorScheme}`));
    await app.clear('id:clock');
    await app.type('id:clock', '45');
    await app.submit('id:clock');
    await app.press('id:clock-unit');
    await app.waitUntil(() => clock() === '0:01.50', { timeout: 3000 });
    await app.screenshot(out(`clock-time-${colorScheme}`));
    // Space plays and pauses
    await app.keyboard.press('space');
    await app.waitFor('label:暂停', { timeout: 3000 });
    await app.keyboard.press('space');
    await app.waitFor('label:播放', { timeout: 3000 });
    // C comments on the frame
    await app.keyboard.press('c');
    await app.waitFor('id:card-path', { timeout: 3000 });
    // the comment's words have the focus: Escape leaves them first, then lets go of the frame
    await app.keyboard.press('escape');
    await app.wait(200);
    await app.keyboard.press('escape');
    await app.wait(300);
    expect(app.shows('id:feedback-card')).toBe(false);

    // ⌘, (Ctrl+, off a Mac) opens Settings, and again goes back to the panels
    await app.keyboard.press('mod+,');
    await app.waitFor('id:settings-nav-keys', { timeout: 3000 });
    await app.keyboard.press('mod+,');
    await app.waitUntil(() => !app.shows('id:settings-nav-keys'), { timeout: 3000 });

    // a key of one's own, in Settings
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-keys');
    await app.waitFor('id:key-play');
    await app.press('id:key-edit-next-frame');
    await app.type('id:key-input-next-frame', 'space');
    await app.submit('id:key-input-next-frame');
    await app.waitUntil(() => app.texts().some((t) => t.endsWith('已经用于「播放 / 暂停」')), { timeout: 3000 });
    await app.clear('id:key-input-next-frame');
    await app.type('id:key-input-next-frame', '.');
    await app.submit('id:key-input-next-frame');
    await app.waitFor('label:下一帧 恢复默认', { timeout: 3000 });
    await app.screenshot(out(`settings-keys-${colorScheme}`));
    // back to the panels, the new key steps a frame
    await app.press('id:rail-settings');
    await app.wait(300);
    const before = clock();
    await app.keyboard.press('.');
    await app.wait(500);
    await app.waitUntil(() => clock() !== before, { timeout: 3000 });
    await app.press('id:rail-settings');
    await app.press('label:下一帧 恢复默认');
  }, 120000);
