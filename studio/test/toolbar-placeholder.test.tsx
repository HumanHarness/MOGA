// The toolbar's words field holds its placeholder on one line, cut with an ellipsis where the row is too narrow for it,
// so the field stays one line tall until something is typed. nsh test --target web test/toolbar-placeholder.test.tsx,
// against a freshly seeded demo (node scripts/studio-seed.ts --lang en).
import { expect, open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';

import { openWords } from './words';
const EN = JSON.stringify({ ui: 'en' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the toolbar's placeholder stays on one line (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'en',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': EN, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await pickOnFrame(app, SEEDED.headline);
    await openWords(app, 5000);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(out(`toolbar-placeholder-${colorScheme}`));
    // empty, the field is as tall as the send button beside it: one line
    const field = app.layout('id:toolbar-draft')!;
    const send = app.layout('id:toolbar-send')!;
    expect(field.height <= send.height + 4).toBe(true);
  });
