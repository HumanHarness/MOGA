// The app has found or started its MOGA and has not had its first answer yet: the lock goes on saying that MOGA starts,
// and does not tell the person to start one in a terminal (#3144). One that is gone by then is not waited for without
// end: the lock says how to start one.
import { expect, open, test } from 'nsh/test';

test('beta: a MOGA found is still starting until its first answer, and one that died is not waited for', async () => {
  let asks = 0;
  const app = await open('../App.tsx', {
    locale: 'en',
    width: 1280,
    height: 860,
    platform: 'macos',
    // the address set by hand: the look for a MOGA finds it, and the first question after that takes its time and fails
    network: {
      'POST http://127.0.0.1:8797/api/ops/beta': () =>
        ++asks === 1 ? { body: { ok: true, result: { unlocked: false } } } : { status: 503, body: '', delay: 3000 },
    },
    storage: {
      'moga.settings': JSON.stringify({ ui: 'en' }),
      'moga.server': 'http://127.0.0.1:8797',
      'moga.launcher': 'off',
      'moga.seen-version': '99.0.0',
      'moga.onboarded': '1',
      'moga.beta': 'on',
      'moga.ask-analytics': 'off',
    },
  });
  await app.waitUntil(() => asks >= 2, { timeout: 30000 });
  await app.waitFor('id:beta-engine-starting', { timeout: 1000 });
  expect(app.shows('id:beta-start-moga')).toBe(false);
  await app.waitFor('id:beta-start-moga', { timeout: 30000 });
}, 60000);
