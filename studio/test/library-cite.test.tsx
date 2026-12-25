// The library never edits the film: each row says what its buttons do on hover, and cites the item in the
// conversation (a skill as the /skill it asks for). Skills are in the library with everything else.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
import { libraryBesideChat, pickFilter } from './place';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`library cites into the conversation (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await libraryBesideChat(app);
    await app.waitFor('id:library-filter', { timeout: 10000 });
    // no button that changes the film from here
    expect(app.shows('label:把模板')).toBe(false);
    await pickFilter(app, 'kind-skill');
    await app.waitFor('id:row-skill-reuse', { timeout: 5000 });
    await app.hover('id:cite-skill-reuse');
    await app.waitFor('text:在对话里引用技能 /reuse', { timeout: 3000 });
    await app.screenshot(out(`library-skills-${colorScheme}`));
    await app.press('id:cite-skill-reuse');
    await app.waitFor('text:/reuse', { timeout: 3000 });
    // the snack bar says where it went, in the other panel
    await app.waitFor('id:notice >> text:对话框里用上了 /reuse', { timeout: 3000 });
    // an asset goes in as a reference
    await pickFilter(app, 'kind-skill');
    await pickFilter(app, 'kind-asset');
    await app.waitFor('id:cite-component-m3e-button', { timeout: 5000 });
    await app.press('id:cite-component-m3e-button');
    await app.waitFor('id:draft-chips');
    expect(app.texts()).toContain('Button');
    await app.waitFor('id:notice-action >> text:撤回', { timeout: 3000 });
    await app.screenshot(out(`library-cite-${colorScheme}`));
    // 撤回 takes the reference back out
    await app.press('id:notice-action');
    await app.wait(200);
    expect(app.shows('id:draft-chips >> text:Button')).toBe(false);
    expect(app.shows('id:notice')).toBe(false);
    await app.rightClick('id:handle-library');
    await app.press('id:close-library');
  }, 90000);
