// System notifications have a Settings page of their own: one switch for all (on by default), a test, and one switch
// per kind of event. Turning things off sticks on this device. On a short window both the sections and the page scroll.
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const storage = { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) };

for (const colorScheme of THEMES)
  test(`Settings › Notifications: all on by default, each kind turns off (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, storage });
    await app.staged({ timeout: 20000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-notifications');
    await app.waitFor('id:settings-notify-agentAsks');
    await app.wait(400);
    await app.screenshot(out(`settings-notify-${colorScheme}`));
    // one kind off: only it is stored
    await app.press('id:settings-notify-replyDone');
    expect(JSON.parse(app.storage()['moga.notify'])).toEqual({ on: true, off: ['replyDone'] });
    // all off: the kinds keep their own choice, greyed out under it
    await app.press('id:settings-notify');
    await app.wait(400);
    await app.screenshot(out(`settings-notify-off-${colorScheme}`));
    expect(JSON.parse(app.storage()['moga.notify'])).toEqual({ on: false, off: ['replyDone'] });
  }, 60000);

test('on a short window the Settings sections and page both scroll', async () => {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1280, height: 520, storage });
  await app.staged({ timeout: 20000 });
  await app.press('id:rail-settings');
  // the last section is below the fold: pressing it scrolls the list to it
  expect(app.layout('id:settings-nav-about')!.clipped).toBe(true);
  await app.scroll('id:settings-nav', 600);
  expect(app.layout('id:settings-nav-about')!.clipped).toBe(false);
  await app.press('id:settings-nav-notifications');
  await app.waitFor('id:settings-notify');
  // the page is taller than the window: it scrolls up under its header
  const top = app.layout('id:settings-notify-test')!.y;
  await app.scroll('id:settings', 800);
  expect(app.layout('id:settings-notify-test')!.y).toBeLessThan(top);
  expect(app.layout('id:settings-notify-agentAsks')!.clipped).toBe(false);
  await app.wait(300);
  await app.screenshot(out('settings-short-light'));
}, 60000);
