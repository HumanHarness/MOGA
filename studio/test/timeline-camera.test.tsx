// Camera and null layers on the timeline, on the web target (docs/decisions/camera.md, points 5, 6 and 9; issue 1637):
// a composition in TSX with a camera shows the camera and the null as rows with their icons, each layer's 3D switch
// (pressed, the caption written `fixed` comes back into depth) and its parent; the ＋ adds a camera; a card picked shows
// its transform in 3D (x, y, z and rotation X, Y, Z). Pictures land in out/studio-nsh/timeline-camera-*.png.
// Against a running `moga serve` on its default port whose project has compositions/space.tsx (written by hand beside
// the seed, as the comment at its end shows): nsh test --target web test/timeline-camera.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`camera and null rows, the 3D switch and the parent (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.timeline.columns': JSON.stringify({ off: true, solo: true, locked: true, muted: true, sync: true, depth: true, blur: true, parent: true }),
      },
    });
    // the preview's stage is not waited for: these pictures are of the timeline and the tab, and a headless browser
    // with no WebGPU adapter cannot draw it
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'space');
    await app.waitFor('id:palette-row-composition:space', { timeout: 5000 });
    await app.press('id:palette-row-composition:space');
    await app.wait(1500);
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-head-row-camera', { timeout: 10000 });
    await app.waitFor('id:timeline-depth-card', { timeout: 5000 });
    // a camera and a null have no 3D switch; their parent is picked like any layer's
    expect(app.shows('id:timeline-depth-camera')).toBe(false);
    expect(app.shows('id:timeline-parent-camera')).toBe(true);
    await app.wait(600);
    await app.screenshot(out(`timeline-camera-${colorScheme}`));
    await app.press('id:timeline-parent-card');
    await app.waitFor('id:timeline-parent-card-rig', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`timeline-camera-parent-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.press('id:timeline-add');
    await app.waitFor('id:timeline-add-camera', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`timeline-camera-add-${colorScheme}`));
    await app.keyboard.press('escape');
    // the card's values in the tab: its transform in 3D; then the camera's
    await app.press('id:tsx-layer-card-properties');
    await app.waitFor('id:tsx-values-card', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`timeline-camera-card-${colorScheme}`));
    await app.press('id:tsx-layer-card-properties');
    await app.press('id:tsx-layer-camera-properties');
    await app.waitFor('id:tsx-values-camera', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`timeline-camera-values-${colorScheme}`));
  }, 120000);

// compositions/space.tsx (the camera's x and y are its rig's, as every parented layer's are, so 0 0 puts it at the
// rig's centre; 960 540 there would aim it at the frame's bottom-right corner and show only its top-left quarter):
// export default (
//   <Composition id="space" width={1920} height={1080} fps={30} duration={6}>
//     <Rect id="ground" w={1920} h={1080} x={960} y={540} fill="#101820" />
//     <Rect id="card" w={640} h={360} x={960} y={540} z={-200} rotateY={35} fill="#f5a524" />
//     <Text id="caption" text="景深" x={960} y={900} size={72} color="#ffffff" fixed />
//     <Null id="rig" x={960} y={540} />
//     <Camera id="camera" x={0} y={0} lens="50mm" parent="rig" />
//   </Composition>
// );
