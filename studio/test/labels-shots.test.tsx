// Light and dark pictures of colour labels (core/labels.ts): each composition in its own label and icon, each kind of
// element and asset in its colour, wherever the Studio shows them (library, tabs, timeline, pick boxes, palette, chat,
// history, exports). Against `moga serve` on the demo project (node scripts/studio-seed.ts gives its compositions
// labels); pictures in out/labels/.
// nsh test --target web test/labels-shots.test.tsx
import { open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const shot = (app: App, name: string, scheme: string) => app.screenshot(`../out/labels/${name}-${scheme}.png`);
/** A step that may not be there in an older build (the before pictures run this file too). */
const maybe = async (step: () => Promise<unknown>) => {
  try {
    await step();
  } catch {
    /* not in this build */
  }
};

/** The Studio on the demo project, the timeline given more room. */
const start = async (colorScheme: 'light' | 'dark') => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 1000,
    colorScheme,
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      'moga.library-view': 'list',
      'moga.layout.v2': JSON.stringify({ sizes: { main: [38, 62] } }),
    },
  });
  await app.waitFor('id:stage-ready', { timeout: 30000 });
  return app;
};

for (const colorScheme of ['light', 'dark'] as const) {
  test(`colour labels: library, timeline, pick (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-library', { x: 0, y: 0 });
    // the palette finds both compositions, each with its icon
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette', { timeout: 3000 });
    await app.type('id:palette-input', 'teaser');
    await app.waitFor('id:palette-row-composition:teaser-slash', { timeout: 5000 });
    await app.wait(500);
    await shot(app, 'palette', colorScheme);
    await app.keyboard.press('escape');
    await app.press('id:group-header-action');
    await app.wait(2000);
    await shot(app, 'library-timeline', colorScheme);
    // a nested composition picked whole: a box over each of its elements, each in its kind's colour
    await app.drag('id:group-block-action', { x: 0 });
    await app.wait(800);
    await app.drag('id:inspector', { x: 0 });
    await app.wait(1500);
    await shot(app, 'pick', colorScheme);
    await maybe(() => app.press('label:取消选中'));
  });
  test(`colour labels: chat, history, exports (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    // the conversation: its tool calls on the teaser, and the composition quoted in the composer
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.press('id:sessions');
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('id:messages', { timeout: 15000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'teaser');
    await app.waitFor('id:palette-row-composition:teaser', { timeout: 5000 });
    await app.keyboard.press('shift+enter');
    await app.wait(1500);
    await shot(app, 'chat', colorScheme);
    await app.press('id:rail-history');
    await app.wait(1500);
    await shot(app, 'history', colorScheme);
    await app.press('id:rail-exports');
    await app.wait(1500);
    await shot(app, 'exports', colorScheme);
  });
}
