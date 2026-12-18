// A video brought in that looks like camera Log (colour_hint): its notice, then the curve menu its action opens with
// the camera maker's curves first. Light and dark, 简体中文, against stubbed operations.
// nsh test --target web test/log-hint-shots.test.tsx
import { open, test } from 'nsh/test';

const editor = 'http://127.0.0.1:8790/p/editor/api/ops/';
const ok = (result: unknown) => ({ body: { ok: true, result } });
const clip = { path: '/Volumes/A001/A005C004_220408_R08Y.mp4', id: 'clip', name: 'A005C004_220408_R08Y.mp4' };
const out = (name: string) => `../out/studio-nsh/log-hint/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a clip that looks like Log (${colorScheme})`, async () => {
    const app = await open('./log-hint-entry.tsx', {
      locale: 'zh-CN',
      width: 960,
      height: 600,
      colorScheme,
      network: {
        ['POST ' + editor + 'import_file']: ok({ ...clip, kind: 'video' }),
        ['POST ' + editor + 'colour_hint']: ok({ media: 'media:clip', path: clip.path, looksLog: true, why: '', maker: 'ARRI', candidates: [] }),
        ['POST ' + editor + 'info']: ok({ id: 'editor', compositions: [] }),
        ['POST ' + editor + 'browse']: ok({ folder: '', rows: [] }),
        ['POST ' + editor + 'list_examples']: ok([]),
        ['POST ' + editor + 'list_templates']: ok([]),
        ['POST ' + editor + 'list_references']: ok([clip]),
        ['POST ' + editor + 'list_media']: ok([]),
        ['POST ' + editor + 'list_tokens']: ok([]),
        ['POST ' + editor + 'history']: ok([]),
        ['POST ' + editor + 'timeline']: ok({ composition: 'parent', duration: 6, fps: 30, compositions: [], tracks: [] }),
      },
    });
    await app.keyboard.press('f6');
    await app.waitFor('id:notice-action', { timeout: 10000 });
    await app.wait(400);
    await app.screenshot(out(`notice-${colorScheme}`));
    await app.keyboard.press('f8');
    // the web draws the menu itself
    await app.waitFor('text:使用原始色彩', { timeout: 10000 });
    await app.wait(400);
    await app.screenshot(out(`menu-${colorScheme}`));
  }, 60000);
