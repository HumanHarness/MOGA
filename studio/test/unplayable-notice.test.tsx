// The Studio says when the browser cannot play a clip draw an <Html> page or find a file it names (features/stage-page.ts), light and dark,
// in Chinese and English. nsh test --target web test/unplayable-notice.test.tsx
import { open, test } from 'nsh/test';
import { picture, THEMES } from './pictures';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const locale of ['zh-CN', 'en'] as const)
  for (const colorScheme of THEMES)
    test(`unplayable notices ${locale} ${colorScheme}`, async () => {
      const app = await open('./unplayable-notice-entry.tsx', { locale, colorScheme, width: 960, height: 540 });
      if (locale === 'zh-CN') await app.keyboard.press('f7');
      await app.keyboard.press('f5');
      await app.waitFor('id:notice-text');
      await app.wait(400);
      await picture(app, out(`unplayable-clip-${locale}-${colorScheme}`));
      await app.keyboard.press('f6');
      await app.wait(400);
      await picture(app, out(`unplayable-html-${locale}-${colorScheme}`));
      await app.keyboard.press('f8');
      await app.wait(400);
      await picture(app, out(`unplayable-missing-${locale}-${colorScheme}`));
      // it stays over what is under it (the play bar), so a person can close it
      await app.press('id:notice-close');
      await app.waitFor('id:notice-text', { state: 'gone' });
      await app.keyboard.press('f9');
      await app.waitFor('id:notice-text');
      await app.wait(400);
      await picture(app, out(`processor-draws-${locale}-${colorScheme}`));
      // said once: it is so until the computer is restarted
      await app.press('id:notice-close');
      await app.keyboard.press('f9');
      await app.waitFor('id:notice-text', { state: 'gone' });
    });
