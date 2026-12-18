// The preview's camera tools on the web target (docs/decisions/camera.md §10; issue 1639): on a composition with a
// camera the preview's tools have 选择 / 环绕 / 平移 / 推拉 (in the header where it has room, else in its tools panel),
// and Shift+V steps through them. Pictures land in out/studio-nsh/camera-tool-*.png. Against a running `moga serve`
// on its default port whose project has compositions/space.tsx (as test/timeline-camera.test.tsx writes it):
// nsh test --target web test/camera-tool.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the camera tools on a composition with a camera (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    // the preview's stage is not waited for: a headless browser with no WebGPU adapter cannot draw it
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'space');
    await app.waitFor('id:palette-row-composition:space', { timeout: 5000 });
    await app.press('id:palette-row-composition:space');
    await app.wait(1500);
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-head-row-camera', { timeout: 10000 });
    // the header is narrow beside the chat: the tools are in their panel
    if (!app.shows('id:camera-motion-bar')) await app.press('id:preview-tools');
    await app.waitFor('id:camera-motion-bar', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`camera-tool-${colorScheme}`));
    await app.press('id:camera-motion-orbit');
    await app.wait(300);
    await app.screenshot(out(`camera-motion-orbit-${colorScheme}`));
    expect(app.shows('id:camera-motion-pan')).toBe(true);
  }, 120000);
