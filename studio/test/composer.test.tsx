// The composer: one rounded box, the words on top and a row under them of @, /, the model that answers, and send.
// The buttons open the same lists typing @ or / would; the model can be switched for the next message.
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`composer (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      storage: { 'moga.settings': ZH },
    });
    await app.staged({ timeout: 20000 });
    await app.waitFor('id:composer-box');
    // the server has answered what the Studio asks as it opens, so the @ list's rows come soon after they are asked for
    await app.waitFor('id:messages', { timeout: 20000 });
    expect(app.shows('id:engine-pick')).toBe(true);
    await app.screenshot(out(`composer-${colorScheme}`));
    // @ from the button: the sign goes in, its list opens
    await app.press('id:composer-at');
    await app.waitFor('id:suggestions', { timeout: 5000 });
    await app.screenshot(out(`composer-at-${colorScheme}`));
    // / after words: a space, then the skills
    await app.keyboard.press('Escape');
    await app.keyboard.press('Backspace');
    await app.type('id:composer', '看看');
    await app.press('id:composer-slash');
    await app.waitUntil(() => app.texts().includes('看看 /'), { timeout: 3000 });
    await app.waitFor('id:suggestions', { timeout: 5000 });
    // the model: the list of engines, ones not ready greyed out
    await app.press('id:engine-pick');
    await app.waitUntil(() => app.texts().includes('DeepSeek'), { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`composer-model-${colorScheme}`));
  }, 90000);
