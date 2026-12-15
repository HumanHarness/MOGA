// Home (the 'start' shortcut, studio/shortcuts.ts) goes back to 0:00. Playing, it plays on from there, as a video player
// does (#1545); paused, it only moves the playhead and the preview stays paused. On the native preview (macOS) and on
// the engine's page in a web view alike.
// nsh test --target macos test/home-rewind.test.tsx, against a seeded demo (node scripts/studio-seed.ts) served on 8790.
// (the headless page's sound clock runs ahead of real time, so times are checked loosely)
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const native of ['true', 'false'])
  test(`Home while playing plays on from 0:00, while paused only goes there (native preview ${native})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme: 'light',
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.native-preview': native },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    const seconds = () => {
      const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(app.value('id:clock') ?? '');
      return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
    };

    // playing a while, then Home: back to the start (a press here takes a moment, so it is a few seconds in by the time
    // the clock is read), still playing, and the time moving on from there
    await app.press('id:play');
    await app.waitFor('label:暂停', { timeout: 3000 });
    await app.waitUntil(() => seconds() > 7, { timeout: 12000 });
    await app.keyboard.press('home');
    await app.waitUntil(() => seconds() < 5, { timeout: 3000 });
    expect(app.shows('label:暂停')).toBe(true);
    const back = seconds();
    await app.waitUntil(() => seconds() > back + 0.3, { timeout: 3000 });
    expect(app.shows('label:暂停')).toBe(true);

    // paused, Home goes to 0:00 and stays paused there
    await app.press('id:play');
    await app.waitFor('label:播放', { timeout: 3000 });
    await app.waitUntil(() => seconds() > 0.2, { timeout: 2000 });
    await app.keyboard.press('home');
    await app.waitUntil(() => seconds() === 0, { timeout: 2000 });
    await app.wait(600);
    expect(seconds()).toBe(0);
    expect(app.shows('label:播放')).toBe(true);
  }, 60000);
