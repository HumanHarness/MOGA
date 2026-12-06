// Before / after pictures of missing files: the note on opening, the library's marked cards, the element list's mark
// and the list that relinks them. nsh test --target web test/missing-shots.test.tsx, against `moga serve` on 8790 with
// a copy of examples/sample whose media/studio-take.webm and media/coffee.webp were deleted.
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const AFTER = true;
const out = (name: string) => `../out/studio-nsh/missing/${AFTER ? 'after' : 'before'}-${name}.png`;

const SIZES = { desktop: { width: 1440, height: 900 }, ipad: { width: 1180, height: 820 } } as const;

for (const device of ['desktop', 'ipad'] as const)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`missing files (${device}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        ...SIZES[device],
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
      });
      await app.waitFor('id:composer', { timeout: 20000 });
      await app.wait(2000);
      const tag = `${device}-${colorScheme}`;
      // on opening: the snack bar says how many are missing (after any other note on opening, such as a newer version)
      if (AFTER) await app.waitFor('text:丢失的素材：2 个', { timeout: 20000 });
      await app.screenshot(out(`open-${tag}`));
      // the library: where they were, marked
      await app.press('id:rail-library');
      await app.waitFor('id:browser', { timeout: 10000 });
      await pickFilter(app, 'kind-asset');
      await app.wait(1500);
      await app.screenshot(out(`library-${tag}`));
      // the composition that shows the missing video: its element row, and the note over the preview
      await pickFilter(app, 'kind-asset');
      await app.type('id:browse-search', 'el-frame-long');
      await app.wait(1200);
      // as a row, whose open button shows at any width
      await app.press('label:列表');
      await app.wait(600);
      await app.press('id:open-composition-el-frame-long');
      await app.wait(2500);
      await app.screenshot(out(`preview-${tag}`));
      if (AFTER) {
        // from the element's mark (or, folded to icons on a narrow preview, the note over it)
        await app.press(app.shows('id:element-missing-rec') ? 'id:element-missing-rec' : 'id:media-relink');
        await app.waitFor('id:missing-dialog', { timeout: 5000 });
        await app.wait(800);
        await app.screenshot(out(`dialog-${tag}`));
      }
    }, 120000);
