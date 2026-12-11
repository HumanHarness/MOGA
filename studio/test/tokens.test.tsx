// The project's design tokens, each a 素材 of the library (filed in folders) opened in the project's tokens tab: colours
// light and dark with how many places use them, a size of the design system set for this project by a drag (it becomes
// the project's), a token of its own made by name, and another project's tokens copied in as files are (one with the
// same name asked about first: replace, or keep both).
// nsh test --target web test/tokens.test.tsx, against `moga serve` with the standard seed (scripts/studio-seed.ts): each
// test sets up what it looks at itself (tokens-entry.tsx, F6): brand.primary filed in 品牌, and a second project 品牌规范
// with tokens of its own.
import { expect, open, test } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const HEADLINE = '{video.type.headline}';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the project's tokens (${colorScheme})`, async () => {
    const app = await open('./tokens-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.wait(2000);
    await app.keyboard.press('f6');
    await app.press('id:rail-library');
    await app.waitFor('id:folder-品牌', { timeout: 20000 });
    await app.press('id:folder-品牌');
    await app.waitFor('id:card-open-token-brand.primary', { timeout: 10000 });
    await app.wait(1000);
    await app.screenshot(out(`tokens-library-${colorScheme}`));
    // a double click opens it among the project's tokens, in their tab
    await app.press('id:card-open-token-brand.primary');
    await app.press('id:card-open-token-brand.primary');
    await app.waitFor('id:token-edit-{brand.primary}-light', { timeout: 10000 });
    await app.wait(1500);
    await app.screenshot(out(`tokens-colors-${colorScheme}`));
    // a name people read, beside its id: the library shows it
    await app.type('id:token-name-{brand.primary}', '品牌主色');
    await app.wait(2000);
    await app.screenshot(out(`tokens-named-${colorScheme}`));
    // a colour of the design system opened: its light and dark value
    await app.press('id:token-open-{md.sys.color.primary}');
    await app.waitFor('id:token-edit-{md.sys.color.primary}-light', { timeout: 3000 });
    await app.wait(500);
    await app.screenshot(out(`tokens-color-open-${colorScheme}`));
    // sizes: the headline size used in the video, dragged bigger, is the project's from then on
    await app.press('id:tokens-kind-size');
    await app.press(`id:token-open-${HEADLINE}`);
    await app.waitFor(`id:token-edit-${HEADLINE}-value`, { timeout: 3000 });
    const writes = () => app.requests().filter((r) => r.url.endsWith('/api/ops/put_token')).length;
    const before = writes();
    await app.drag(`id:token-edit-${HEADLINE}-value`, { x: 24 });
    await app.waitFor(`id:token-delete-${HEADLINE}`, { timeout: 8000 });
    expect(writes() - before).toBe(1);
    await app.scroll('id:tokens', -3000);
    await app.wait(1500);
    await app.screenshot(out(`tokens-size-set-${colorScheme}`));
    // a size of its own, made by name
    await app.press('id:tokens-new');
    await app.waitFor('id:token-new-name', { timeout: 3000 });
    await app.type('id:token-new-name', 'size.title');
    await app.wait(300);
    await app.screenshot(out(`tokens-new-${colorScheme}`));
    await app.press('id:token-new-create');
    await app.waitFor('id:token-{size.title}', { timeout: 8000 });
    await app.wait(800);
    await app.screenshot(out(`tokens-made-${colorScheme}`));
    // the headline back to the design system's value
    await app.press(`id:token-delete-${HEADLINE}`);
    await app.waitFor(`id:tokens-kit`, { timeout: 8000 });
  }, 120000);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`another project's tokens copied in, like files (${colorScheme})`, async () => {
    const app = await open('./tokens-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.wait(2000);
    await app.keyboard.press('f6');
    await app.press('id:rail-library');
    await app.waitFor('id:folder-品牌', { timeout: 20000 });
    // every project's tokens: 品牌规范's, each to copy in
    await pickFilter(app, 'kind-token');
    await pickFilter(app, 'scope-all');
    await app.waitFor('id:import-token-brand.primary', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`tokens-all-${colorScheme}`));
    // brand.primary is another colour here: replace it, or keep both
    await app.press('id:import-token-brand.primary');
    await app.waitFor('id:token-clash', { timeout: 8000 });
    await app.wait(600);
    await app.screenshot(out(`tokens-clash-${colorScheme}`));
    await app.press('id:token-clash-cancel');
    await app.waitUntil(() => !app.shows('id:token-clash'));
    await app.press('id:import-token-brand.primary');
    await app.waitFor('id:token-clash-copy');
    await app.press('id:token-clash-copy');
    await app.waitFor('id:card-open-token-brand.primary-2', { timeout: 10000 });
    // importing the original again still offers to put the other project's value in its place
    await app.press('id:import-token-brand.primary');
    await app.waitFor('id:token-clash-replace');
    await app.press('id:token-clash-replace');
    await app.waitUntil(() => !app.shows('id:token-clash'));
    // a colour of theirs this project lacks comes straight in
    await app.press('id:import-token-brand.sky');
    await app.wait(1500);
    // back in this project's library: the copies beside the folder 品牌
    await pickFilter(app, 'scope-here');
    await app.waitFor('id:card-open-token-brand.sky', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`tokens-copied-${colorScheme}`));
  }, 120000);
}
