// The preview's playback: played again where it stopped at the end it starts from the beginning (the button and Space
// alike), and the loop button beside the time plays on from the beginning instead of stopping.
// (the headless page's sound clock runs ahead of real time, so times are checked loosely)
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test('play again from the end, and loop', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  const seconds = () => {
    const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(app.value('id:clock') ?? '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  };
  const go = async (v: string) => {
    await app.clear('id:clock');
    await app.type('id:clock', v);
    await app.submit('id:clock');
  };

  // the loop is off: playing stops on the last frame
  expect(app.shows('label:循环播放：关。点按开启')).toBe(true);
  await go('10');
  await app.press('id:play');
  await app.waitFor('label:播放', { timeout: 5000 });
  const end = seconds();
  expect(end).toBeGreaterThan(10.4);
  // the play button starts it again from the beginning
  await app.press('id:play');
  await app.waitFor('label:暂停', { timeout: 3000 });
  await app.waitUntil(() => seconds() < 5, { timeout: 3000 });
  await app.press('id:play');
  // and so does Space
  await go('10');
  await app.keyboard.press('space');
  await app.waitFor('label:播放', { timeout: 5000 });
  await app.keyboard.press('space');
  await app.waitFor('label:暂停', { timeout: 3000 });
  await app.waitUntil(() => seconds() < 5, { timeout: 3000 });
  await app.keyboard.press('space');
  await app.waitFor('label:播放', { timeout: 3000 });

  // with the loop on, it plays on from the beginning
  await app.press('id:loop');
  await app.waitFor('label:循环播放：开。点按关闭', { timeout: 3000 });
  await go('10');
  await app.keyboard.press('space');
  await app.waitUntil(() => seconds() < 5, { timeout: 5000 });
  expect(app.shows('label:暂停')).toBe(true);
  await app.keyboard.press('space');
}, 90000);
