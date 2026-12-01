// The library never edits the film: each row says what its buttons do on hover, and cites the item in the
// conversation (a skill as the /skill it asks for). Skills are in the library with everything else.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`library cites into the conversation (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:pin-chat');
    await app.press('id:rail-library');
    await app.waitFor('id:kind-skill', { timeout: 10000 });
    // no button that changes the film from here
    expect(app.shows('label:把模板')).toBe(false);
    await app.press('id:kind-skill');
    await app.waitFor('id:row-skill-review', { timeout: 5000 });
    await app.hover('id:cite-skill-review');
    await app.waitFor('text:在对话里引用技能 /review', { timeout: 3000 });
    await app.screenshot(out(`library-skills-${colorScheme}`));
    await app.press('id:cite-skill-review');
    await app.waitFor('text:/review', { timeout: 3000 });
    // an asset goes in as a reference
    await app.press('id:kind-skill');
    await app.press('id:kind-asset');
    await app.waitFor('id:cite-asset-botCard', { timeout: 5000 });
    await app.press('id:cite-asset-botCard');
    await app.waitFor('id:draft-chips');
    expect(app.texts()).toContain('botCard');
    await app.screenshot(out(`library-cite-${colorScheme}`));
  }, 90000);
