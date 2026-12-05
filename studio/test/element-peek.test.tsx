// Which element a row or a chip names, before it is pressed: each element's main colours as dots after its name (a
// shape's fill, a text's colour, up to three for one of several colours, none for a picture), in the tab column's
// element list and the selection toolbar's chips; and the element outlined on the preview while a row, a chip or a
// nested composition's tab is hovered or held, the pick left as it was. A held press let go picks; dragged off, it
// picks nothing. The web target has no finger to hold still: peek.test.tsx holds one on the headless iPad.
// Pictures, light and dark, at a desktop's and an iPad's size, land in out/studio-nsh/element-peek-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/element-peek.test.tsx
import { expect, open, test } from 'nsh/test';
// the demo's own colours (elements-entry.tsx draws with them)
import C from './fixtures/peek-colors.json';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;

/** A dot's colour as #rrggbb, however the style reports it. */
const hexOf = (c: string | null | undefined) => {
  if (!c) return null;
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
  if (!m) return c.toLowerCase().slice(0, 7);
  return '#' + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('');
};
const dot = (app: App, id: string, i = 0) => hexOf(app.viewStyle(`id:${id}-${i}`)?.backgroundColor);
const dots = (app: App, id: string) => [0, 1, 2, 3].filter((i) => app.shows(`id:${id}-${i}`)).length;

const stack = (id: string, ...tabs: string[]) => ({ t: 'stack', id, tabs });
/** An iPad's window, the conversation beside the preview: room for the tab column's names. */
const IPAD_LAYOUT = JSON.stringify({ layout: { t: 'split', id: 'root', axis: 'row', kids: [stack('a', 'chat'), stack('b', 'preview')] } });
const SIZES = [
  { name: 'desktop', width: 1440, height: 900, layout: {} },
  { name: 'ipad', width: 1180, height: 820, layout: { 'moga.layout.v2': IPAD_LAYOUT } },
] as const;

for (const size of SIZES)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`colour dots and outlines before a press (${size.name}, ${colorScheme})`, async () => {
      const app = await open('./elements-entry.tsx', {
        locale: 'zh-CN',
        width: size.width,
        height: size.height,
        colorScheme,
        network: 'live',
        storage: {
          'moga.ask-analytics': 'off',
          'moga.settings': ZH,
          'moga.launcher': 'off',
          'moga.tabs': JSON.stringify({ width: 240 }),
          ...size.layout,
        },
      });
      const shot = (what: string) => app.screenshot(out(`element-peek-${what}-${size.name}-${colorScheme}`));
      await app.waitFor('id:stage-ready', { timeout: 30000 });
      await app.drag('id:rail-chat', { x: 0, y: 0 });
      await app.keyboard.press('f6');
      // the project is shared with the other tests: the demo composition goes again whatever happens
      try {
        await app.waitFor('id:tab-composition-list-demo', { timeout: 15000 });
        await app.waitFor('id:element-colors-demo-swatch', { timeout: 10000 });
        await app.wait(1500);

        // a shape's fill, a text's colour, three for a gradient and its stroke, none for a picture or a nested composition
        expect(dot(app, 'element-colors-demo-swatch')).toBe(C.swatch);
        expect(dots(app, 'element-colors-demo-swatch')).toBe(1);
        expect(dot(app, 'element-colors-demo-caption')).toBe(C.caption);
        expect(dots(app, 'element-colors-demo-band')).toBe(3);
        expect([0, 1, 2].map((i) => dot(app, 'element-colors-demo-band', i))).toEqual([C.bandFrom, C.bandTo, C.bandStroke]);
        expect(app.shows('id:element-row-demo-pic')).toBe(true);
        expect(app.shows('id:element-colors-demo-pic')).toBe(false);
        expect(app.shows('id:element-colors-demo-shot')).toBe(false);
        // a token is its colour in the theme shown: the card's dot changes with the theme
        const card = dot(app, 'element-colors-demo-card');
        expect(card).toBeTruthy();
        await app.setColorScheme(colorScheme === 'light' ? 'dark' : 'light');
        await app.waitUntil(() => dot(app, 'element-colors-demo-card') !== card, { timeout: 5000 });
        await app.setColorScheme(colorScheme);
        await app.waitUntil(() => dot(app, 'element-colors-demo-card') === card, { timeout: 5000 });
        await shot('dots');

        // hovered, a row outlines its element and picks nothing
        await app.hover('id:element-row-demo-band');
        await app.waitFor('id:hovered-box', { timeout: 3000 });
        expect(app.shows('id:selection-toolbar')).toBe(false);
        await shot('hover');

        // dragged off a row, its press picks nothing, and no outline is left (a finger held still: peek.test.tsx)
        await app.drag('id:element-row-demo-caption', { x: 260, y: 0 });
        await app.wait(500);
        expect(app.shows('id:selection-toolbar')).toBe(false);
        expect(app.shows('id:hovered-box')).toBe(false);
        // let go on the row, the press picks
        await app.press('id:element-row-demo-swatch');
        await app.waitFor('id:selection-toolbar', { timeout: 3000 });
        await app.waitFor('id:picked-box-demo-swatch', { timeout: 3000 });

        await app.keyboard.press('escape');
        await app.wait(300);

        // the toolbar's chips: an element in a nested composition picked on the frame carries its colour in the path,
        // its 已选 chip, as its neighbours do theirs; hovered, the composition it is in is outlined, and a neighbour hovered is too, the
        // pick left as it was
        await app.clear('id:clock');
        await app.type('id:clock', '2');
        await app.submit('id:clock');
        await app.wait(600);
        // a click on the frame's middle, where the nested composition draws its card over the other one
        await app.drag('id:inspector', { x: 0, y: 0 });
        await app.waitFor('id:picked-box-demo-inner-card', { timeout: 5000 });
        await app.waitFor('id:toolbar-selected-demo-inner-card-colors-0', { timeout: 3000 });
        await app.hover('id:level-scene');
        await app.waitFor('id:hovered-box', { timeout: 3000 });
        await app.waitFor('id:toolbar-nearby', { timeout: 5000 });
        const near = ['demo-swatch', 'demo-caption', 'demo-band', 'demo-card'].find((id) => app.shows(`id:toolbar-nearby-${id}`));
        expect(near).toBeTruthy();
        expect(app.shows(`id:toolbar-nearby-${near}-colors-0`)).toBe(true);
        await app.hover(`id:toolbar-nearby-${near}`);
        await app.waitFor('id:hovered-box', { timeout: 3000 });
        expect(app.shows(`id:picked-box-${near}`)).toBe(false);
        expect(app.shows('id:picked-box-demo-inner-card')).toBe(true);
        await shot('chip-hover');
        await app.keyboard.press('escape');
        await app.wait(300);

        // a nested composition's tab, hovered, outlines it where the composition in front draws it
        await app.press('id:element-open-demo-shot');
        await app.waitFor('id:tab-composition-teaser-slash', { timeout: 5000 });
        await app.press('id:tab-handle-composition-list-demo');
        await app.waitFor('id:element-row-demo-shot', { timeout: 5000 });
        await app.wait(1500);
        await app.hover('id:element-list-toggle');
        await app.waitUntil(() => !app.shows('id:hovered-box'), { timeout: 3000 });
        await app.hover('id:tab-handle-composition-teaser-slash');
        await app.waitFor('id:hovered-box', { timeout: 3000 });
        expect(app.shows('id:selection-toolbar')).toBe(false);
        await shot('tab-hover');
      } finally {
        // the other tests open the project's first composition
        await app.keyboard.press('f7');
        await app.wait(1500);
      }
    }, 150000);
