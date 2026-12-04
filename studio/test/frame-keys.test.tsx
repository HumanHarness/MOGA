// The frame's keys: C comments on the whole frame shown (the play bar's 批注), Shift+C quotes it into the composer
// (with every element on it, not sent), and neither does anything while a person types. The 批注 button's hint names its
// key. nsh test --target web test/frame-keys.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const chips = 'id:composer >> id:draft-chip';
// what the seeded teaser draws at 1.2 s
const ON_FRAME = 11;

for (const colorScheme of ['light', 'dark'] as const)
  test(`C comments on the frame, Shift+C quotes it, typing takes neither (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.clear('id:clock');
    await app.type('id:clock', '1.2');
    await app.submit('id:clock');
    await app.wait(400);
    // the button's hint says the key
    await app.hover('id:comment-frame');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('批注整帧画面') && t.includes('C')), { timeout: 3000 });
    await app.screenshot(out(`frame-keys-hint-${colorScheme}`));
    // off the field: C comments on the whole frame and every element on it
    await app.keyboard.press('c');
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.hover('id:toolbar-range');
    await app.waitUntil(() => app.texts().some((t) => t === `${ON_FRAME} 个组件`), { timeout: 5000 });
    await app.screenshot(out(`frame-keys-c-${colorScheme}`));
    await app.press('id:toolbar-close');
    await app.wait(400);
    // Shift+C, nothing picked: the frame goes into the composer as one chip, not sent
    await app.keyboard.press('shift+c');
    await app.waitUntil(() => app.count(chips) === 1, { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`frame-keys-shift-c-${colorScheme}`));
    // typing a c in the composer is a letter, not a comment
    await app.type('id:composer', 'c');
    await app.wait(400);
    expect(app.shows('id:selection-toolbar')).toBe(false);
    await app.keyboard.press('shift+c');
    await app.wait(400);
    expect(app.count(chips)).toBe(1);
  }, 60000);
