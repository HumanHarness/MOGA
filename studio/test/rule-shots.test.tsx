// Pictures of the project's lint rules as library items: the 规则 chip in the library, @ in the composer, and rules
// and skills opened to be read in a document tab.
// nsh test --target web test/rule-shots.test.tsx, against `moga serve` with a project whose TASTE.md has rules.
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/rules/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`rules (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:composer', { timeout: 20000 });
    await app.wait(1500);
    await app.type('id:composer', '这条规则是不是太严了 @not-m');
    await app.wait(1500);
    await app.screenshot(out(`rule-mention-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.wait(800);
    await app.screenshot(out(`rule-picked-${colorScheme}`));
    await app.clear('id:composer');
    await app.press('id:rail-library');
    await app.waitFor('id:browser', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`library-${colorScheme}`));
    await pickFilter(app, 'kind-rule');
    await app.wait(1200);
    await app.screenshot(out(`library-rules-${colorScheme}`));
    // each opens to be read: a taste rule as a page, a code rule as its source, a skill as its Markdown
    await app.press('id:open-rule-not-muddy');
    await app.waitFor('id:doc-stage', { timeout: 10000 });
    await app.wait(1200);
    await app.screenshot(out(`doc-rule-${colorScheme}`));
    await app.press('id:open-rule-brand-share');
    await app.wait(1200);
    await app.screenshot(out(`doc-code-${colorScheme}`));
    await pickFilter(app, 'kind-rule');
    await pickFilter(app, 'kind-skill');
    await app.wait(800);
    await app.press('id:open-skill-rule');
    await app.wait(1200);
    await app.screenshot(out(`doc-skill-${colorScheme}`));
  }, 90000);
