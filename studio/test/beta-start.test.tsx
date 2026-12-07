// The released app before MOGA runs: nothing answers at the server's address, so the lock asks for `moga serve`
// instead of opening on nothing, then moves on to the invite code by itself once MOGA answers. Run with nothing on
// 127.0.0.1:8797, and start `MOGA_HOME=$(mktemp -d) moga serve --port 8797` about 15 seconds in: the last test waits
// for it (up to a minute and a half).
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const [lang, colorScheme] of [
  ['en', 'light'],
  ['en', 'dark'],
  ['zh-CN', 'light'],
  ['zh-CN', 'dark'],
] as const)
  test(`beta: asks for moga serve until MOGA answers (${lang}, ${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: lang,
      width: 1280,
      height: 860,
      colorScheme,
      network: 'live',
      storage: {
        'moga.settings': JSON.stringify({ ui: lang }),
        'moga.server': 'http://127.0.0.1:8797',
        'moga.launcher': 'off',
        'moga.seen-version': '99.0.0',
        'moga.onboarded': '1',
        'moga.beta': 'on',
        'moga.ask-analytics': 'off',
      },
    });
    await app.waitFor('id:beta-start-moga', { timeout: 30000 });
    expect(app.shows('text:npx -y @botharness/moga serve')).toBe(true);
    await app.wait(600);
    await app.screenshot(out(`beta-start-${lang}-${colorScheme}`));
    if (lang === 'zh-CN' && colorScheme === 'dark') {
      await app.waitFor('id:beta-code-form', { timeout: 90000 });
      expect(app.shows('id:beta-start-moga')).toBe(false);
      await app.wait(600);
      await app.screenshot(out('beta-start-then-code-zh-CN-dark'));
    }
  });

// the released app starting its own MOGA (features/engine.ts), shown with `moga.engine`: copying it out of the app
// (determinate), unpacking and starting (indeterminate), 24 s in
for (const state of ['files', 'unpacking', 'starting'] as const)
  for (const [lang, colorScheme] of [
    ['en', 'light'],
    ['en', 'dark'],
    ['zh-CN', 'light'],
    ['zh-CN', 'dark'],
  ] as const)
    test(`beta: shows MOGA starting with its progress, ${state} (${lang}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: lang,
        width: 1280,
        height: 860,
        colorScheme,
        storage: {
          'moga.settings': JSON.stringify({ ui: lang }),
          'moga.server': 'http://127.0.0.1:8797',
          'moga.engine': state,
          'moga.launcher': 'off',
          'moga.seen-version': '99.0.0',
          'moga.onboarded': '1',
          'moga.beta': 'on',
          'moga.ask-analytics': 'off',
        },
      });
      await app.waitFor('id:beta-engine-starting', { timeout: 30000 });
      expect(app.shows('id:beta-start-moga')).toBe(false);
      expect(app.shows('id:beta-engine-progress')).toBe(true);
      expect(app.shows('id:beta-engine-elapsed')).toBe(true);
      await app.wait(900);
      await app.screenshot(out(`engine-${state}-${lang}-${colorScheme}`));
    });
