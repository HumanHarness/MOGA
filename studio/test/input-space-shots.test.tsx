// A camera clip read in a space of the project's colour configuration (docs/decisions/colour.md#input-space): the
// import's notice names the camera its metadata said and the config space it is read in, and the preview's curve
// picker lists the config's spaces first, the one in use checked, with the camera its metadata named marked among the
// built-in curves. Light and dark, 简体中文, against stubbed operations.
// nsh test --target web test/input-space-shots.test.tsx
import { open, test } from 'nsh/test';

const editor = 'http://127.0.0.1:8790/p/editor/api/ops/';
const ok = (result: unknown) => ({ body: { ok: true, result } });
const clip = { path: '/Volumes/A001/A005C004_220408_R08Y.mp4', id: 'clip', name: 'A005C004_220408_R08Y.mp4' };
const read = { colour: 'ocio:ARRI LogC4 Footage', detected: 'logc4-awg4' };
const reference = { ...clip, ...read, duration: 8, fps: 25, width: 1920, height: 1080, bytes: 1 << 26, good: [], bad: [] };
const project = {
  mode: 'config',
  config: 'media/colour/studio/config.ocio',
  working: 'ACEScg',
  name: 'studio',
  inputs: [
    { name: 'ARRI LogC4 Footage', family: 'Input/ARRI', usable: false },
    { name: 'Sony S-Log3 Footage', family: 'Input/Sony', usable: false },
    { name: 'sRGB Texture', family: 'Utility', usable: true },
  ],
};
const out = (name: string) => `../out/studio-nsh/input-space/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a clip read in a config space (${colorScheme})`, async () => {
    const app = await open('./input-space-entry.tsx', {
      locale: 'zh-CN',
      width: 960,
      height: 640,
      colorScheme,
      network: {
        ['POST ' + editor + 'import_file']: ok({ ...clip, kind: 'video', src: 'media:clip', ...read, autoColour: true }),
        ['POST ' + editor + 'project_colour']: ok(project),
        ['POST ' + editor + 'info']: ok({ id: 'editor', compositions: [] }),
        ['POST ' + editor + 'browse']: ok({ folder: '', rows: [] }),
        ['POST ' + editor + 'list_examples']: ok([]),
        ['POST ' + editor + 'list_templates']: ok([]),
        ['POST ' + editor + 'list_references']: ok([reference]),
        ['POST ' + editor + 'list_media']: ok([]),
        ['POST ' + editor + 'list_tokens']: ok([]),
        ['POST ' + editor + 'history']: ok([]),
        ['POST ' + editor + 'timeline']: ok({ composition: 'parent', duration: 6, fps: 30, compositions: [], tracks: [] }),
      },
    });
    await app.keyboard.press('f6');
    await app.waitFor('text:「A005C004_220408_R08Y.mp4」的元数据是 ARRI · LogC4 / ARRI Wide Gamut 4，已按色彩配置里的 ARRI LogC4 Footage 读取', {
      timeout: 10000,
    });
    await app.wait(400);
    await app.screenshot(out(`notice-${colorScheme}`));
    await app.keyboard.press('f7');
    await app.waitFor('id:colour-picker', { timeout: 10000 });
    await app.press('id:colour-picker');
    await app.waitFor('text:Sony S-Log3 Footage · 色彩配置', { timeout: 10000 });
    await app.waitFor('text:ARRI · LogC4 / ARRI Wide Gamut 4 · 元数据', { timeout: 10000 });
    await app.wait(400);
    await app.screenshot(out(`menu-${colorScheme}`));
  }, 60000);
