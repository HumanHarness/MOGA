// The guide: from Settings, a pointer walks the Studio. Each step lights one control and says what it is for; on
// 点一下看看 the pointer clicks it and the Studio really does what that click does (it plays, a panel opens).
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** The pointer has arrived (or clicked): the card's button takes a press again. */
async function ready(app: Awaited<ReturnType<typeof open>>) {
  for (let i = 0; i < 150 && !app.enabled('id:guide-next'); i++) await app.wait(100);
  if (!app.enabled('id:guide-next')) throw new Error('the guide never got ready: ' + app.texts().slice(-6).join(' | '));
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a walk-through that clicks for real (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-general');
    await app.press('id:settings-guide');
    // step 1: the conversation, lit, with its card beside it
    await app.waitFor('id:guide-card >> text:对话', { timeout: 5000 });
    expect(app.shows('id:guide-card >> text:1 / 8')).toBe(true);
    expect(app.shows('id:panel-chat')).toBe(true);
    await ready(app);
    await app.screenshot(out(`guide-step-${colorScheme}`));
    await app.press('id:guide-next');
    await app.waitFor('id:guide-card >> text:告诉它要什么');
    await ready(app);
    await app.press('id:guide-next');
    // play: the pointer clicks it, and it really plays
    await app.waitFor('id:guide-card >> text:播放');
    await ready(app);
    expect(app.shows('id:guide-next >> text:点一下看看')).toBe(true);
    await app.press('id:guide-next');
    await ready(app);
    await app.waitFor('id:guide-card >> text:正在播放。再点一下就停在这一帧。', { timeout: 5000 });
    expect(app.shows('label:暂停')).toBe(true);
    await app.screenshot(out(`guide-clicked-${colorScheme}`));
    await app.press('id:guide-next');
    await app.waitFor('id:guide-card >> text:停下来');
    await ready(app);
    await app.press('id:guide-next');
    await app.waitFor('id:guide-card >> text:停住了。现在说的反馈都会带上这个时间点。', { timeout: 5000 });
    expect(app.shows('label:播放')).toBe(true);
    // skipped from here: the guide is gone and the Studio is as the clicks left it
    await app.press('id:guide-skip');
    await app.wait(200);
    expect(app.shows('id:guide')).toBe(false);
  }, 120000);
