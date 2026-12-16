// An element's own tab, on the web target: under the tabs, the values its code declares, a keyed one unfolding to its
// keyframes and their curves; chips for all and each keyed value, and the keyframes on a row of their own over the play
// bar's track. The overview stays neutral until explicitly selecting a property.
// Pictures land in out/studio-nsh/params-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/params.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`an element's values and keyframes (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 320, params: false }),
        'moga.params': JSON.stringify({ snap: true }),
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:param-list', { timeout: 15000 });
      expect(app.shows('id:param-list-toggle')).toBe(false);
      expect(app.shows('id:param-heading')).toBe(true);
      await app.waitFor('id:param-row-angle', { timeout: 10000 });
      await app.wait(2000);
      for (const n of ['angle', 'size', 'fade', 'tint', 'glow', 'shape']) expect(app.shows(`id:param-row-${n}`)).toBe(true);
      await app.press('id:param-keyed-only');
      await app.waitUntil(() => !app.shows('id:param-row-glow'));
      expect(app.shows('id:param-row-angle')).toBe(true);
      await app.press('id:param-keyed-only');
      await app.waitFor('id:param-row-glow');
      // All moments share the same neutral overview until a property is picked.
      for (const f of [0, 45, 90]) expect(app.shows(`id:playbar-key-${f}`)).toBe(true);
      expect(app.shows('id:playbar-property')).toBe(false);
      expect(app.shows('id:playbar-key-0-here')).toBe(true);
      expect(app.shows('id:playbar-key-75')).toBe(true);
      expect(app.shows('id:playbar-key-75-size')).toBe(false);
      expect(app.shows('id:playbar-key-0-size')).toBe(false);
      expect(app.shows('id:playbar-key-0-fade')).toBe(false);
      expect(app.shows('id:snap-toggle')).toBe(true);
      for (const id of ['key-prev', 'key-next', 'key-follows']) expect(app.shows(`id:${id}`)).toBe(false);
      // the row sits directly over the track, as wide as it
      const keys = app.layout('id:playbar-keys')!;
      const track = app.layout('id:playbar')!;
      expect(keys.y + keys.height <= track.y + 1).toBe(true);
      expect(Math.abs(keys.width - track.width) <= 2).toBe(true);
      await app.screenshot(out(`params-${colorScheme}`));

      // Seeking leaves all tracks visible.
      await app.press('id:playbar-key-75');
      await app.wait(1200);
      expect(app.shows('id:playbar-key-75-size')).toBe(false);
      expect(app.shows('id:playbar-key-75-here')).toBe(true);
      expect(app.shows('id:playbar-key-0-size')).toBe(false);
      expect(app.shows('id:playbar-key-45')).toBe(true);
      expect(app.shows('id:playbar-key-45-angle')).toBe(false);
      await app.screenshot(out(`params-follow-${colorScheme}`));
      // the line of chips over the keyframe row: 全部 and one per value with keyframes, 全部 picked
      const chips = app.layout('id:key-chips')!;
      expect(chips.y + chips.height <= keys.y + 1).toBe(true);
      for (const n of ['all', 'angle', 'size', 'fade']) expect(app.shows(`id:key-chip-${n}`)).toBe(true);
      // the playhead already on the size's 2.5 s: a press again there picks the size, its keyframe picked out
      await app.press('id:playbar-key-75');
      await app.wait(800);
      expect(app.shows('id:playbar-key-75-focus')).toBe(true);
      expect(app.shows('id:playbar-key-0-size')).toBe(true);
      expect(app.shows('id:playbar-key-45')).toBe(false);
      expect(app.shows('id:param-pin-size')).toBe(false);
      expect(app.shows('id:param-filters')).toBe(false);
      expect(app.shows('id:param-row-size')).toBe(true);
      await app.screenshot(out(`params-focus-${colorScheme}`));
      // 全部 in the line over the row: every value's moments again
      await app.press('id:key-chip-all');
      await app.wait(600);
      expect(app.shows('id:playbar-key-45')).toBe(true);
      expect(app.shows('id:param-pin-size')).toBe(false);

      // the angle's chip: the row shows its keyframes alone, in its colour, nothing muted
      await app.press('id:key-chip-angle');
      await app.wait(600);
      for (const f of [0, 45, 90]) expect(app.shows(`id:playbar-key-${f}-angle`)).toBe(true);
      expect(app.shows('id:playbar-key-75')).toBe(false);
      await app.screenshot(out(`params-picked-${colorScheme}`));
      // its keyframes unfolded on its row: B is a press away
      await app.press('id:param-stops-toggle-angle');
      await app.wait(400);
      await app.press('id:param-stop-angle-45');
      await app.wait(1500);
      expect(app.texts().some((t) => t.includes('90°'))).toBe(true);
      // the column's heading no longer names the keyframe at the playhead
      expect(app.texts()).not.toContain('在关键帧 B');
      expect(app.shows('id:param-ease-angle-45')).toBe(false);
      await app.screenshot(out(`params-attr-${colorScheme}`));
      const angle = () => Number(app.accessibility('id:param-angle-field')?.value);
      expect(angle()).toBe(90);
      await app.press('id:param-angle-field');
      await app.waitFor('id:param-angle-field-input');
      await app.clear('id:param-angle-field-input');
      await app.type('id:param-angle-field-input', '123456789012.3');
      expect(app.value('id:param-angle-field-input')).toBe('123456789012.3');
      await app.keyboard.press('escape');
      await app.waitFor('id:param-angle-field');
      expect(angle()).toBe(90);
      await app.drag('id:param-angle-field', { x: 20, y: 0 });
      await app.waitUntil(() => angle() > 90);
      await app.wait(700);
      expect(angle()).toBe(110);
      expect(app.shows('id:param-stop-angle-45')).toBe(true);
      await app.screenshot(out(`params-drag-${colorScheme}`));
      await app.press('id:key-chip-all');

      // the colour picker, with the design system's colours
      await app.press('id:param-tint-color');
      await app.wait(800);
      await app.screenshot(out(`params-color-${colorScheme}`));
      await app.keyboard.press('escape');
      // no adjustment element over it: no note under its colour
      expect(app.shows('id:param-graded-tint')).toBe(false);

      // under an adjustment element, its colour says it is graded and by which one
      await app.keyboard.press('shift+f6');
      await app.waitFor('id:param-graded-tint', { timeout: 15000 });
      await app.wait(1500);
      expect(app.texts().some((t) => t.includes('cool-grade'))).toBe(true);
      expect(app.shows('id:param-graded-angle')).toBe(false);
      await app.screenshot(out(`params-graded-${colorScheme}`));

      // the adjustment element's own tab: the whole picture graded, and its grade as values to tune and keyframe
      await app.keyboard.press('shift+f3');
      await app.waitFor('id:param-row-saturation', { timeout: 15000 });
      await app.wait(1500);
      for (const n of ['lut', 'opacity', 'exposure', 'contrast', 'saturation', 'temperature', 'tint']) expect(app.shows(`id:param-row-${n}`)).toBe(true);
      expect(app.shows('id:param-key-toggle-saturation')).toBe(true);
      await app.screenshot(out(`params-grade-${colorScheme}`));
      // its LUT: a choice among the project's colour looks
      await app.press('id:param-lut-choice');
      await app.wait(800);
      await app.screenshot(out(`params-lut-${colorScheme}`));
      await app.keyboard.press('escape');

      // a star shape's own tab: its kind, points, inner radius and rounding as values, beside its paint
      await app.keyboard.press('shift+f9');
      await app.waitFor('id:param-list', { timeout: 15000 });
      await app.wait(2000);
      await app.screenshot(out(`params-shape-${colorScheme}`));
      for (const n of ['kind', 'sides', 'inner', 'radius', 'fill', 'stroke', 'strokeWidth']) expect(app.shows(`id:param-row-${n}`)).toBe(true);
      expect(app.shows('id:param-key-toggle-sides')).toBe(true);
      await app.press('id:param-kind-choice');
      await app.wait(800);
      await app.screenshot(out(`params-shape-kind-${colorScheme}`));
      await app.keyboard.press('escape');
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);

test('nearby property chips, search and live readout', async () => {
  const app = await open('./params-entry.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1000,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790', 'moga.ask-analytics': 'off', 'moga.launcher': 'off', 'moga.settings': ZH },
  });
  await app.waitFor('id:rail-chat', { timeout: 60000 });
  await app.keyboard.press('shift+f4');
  try {
    await app.waitFor('id:key-chip-options', { timeout: 20000 });
    expect(app.shows('id:key-chip-channel1')).toBe(true);
    expect(app.shows('id:key-chip-channel2')).toBe(false);
    expect(app.shows('id:playbar-property')).toBe(false);
    await app.press('id:key-chip-options');
    await app.waitFor('id:key-limit-3');
    await app.press('id:key-limit-3');
    await app.waitUntil(() => !app.shows('id:key-chip-channel0'));
    await app.wait(350);
    const last = app.layout('id:key-limit-8')!;
    expect(last.x + last.width <= 1600).toBe(true);
    await app.screenshot(out('strip-options'));
    expect(app.shows('id:key-option-angle')).toBe(true);
    await app.type('id:key-chip-search', 'tint');
    await app.waitUntil(() => !app.shows('id:key-option-angle'));
    await app.screenshot(out('strip-results'));
    await app.waitFor('id:key-option-tint');
    await app.press('id:key-option-tint');
    await app.waitFor('id:key-chip-tint');
    await app.waitFor('id:playbar-value');
    await app.wait(350);
    expect(app.shows('id:playbar-color')).toBe(true);
    await app.screenshot(out('strip-color'));
    expect(app.shows('id:pick-toolbar')).toBe(false);
    await app.press('id:key-chip-all');
    await app.press('id:key-chip-angle');
    const reading = () => app.accessibility('id:playbar-property')?.value ?? '';
    await app.waitUntil(() => reading() === '0°');
    await app.press('id:play');
    await app.waitUntil(() => reading().endsWith('°') && reading() !== '0°', { timeout: 25000 });
    await app.wait(450);
    expect(app.shows('id:key-chip-size')).toBe(true);
    await app.press('id:play');
    await app.wait(350);
    await app.screenshot(out('strip-live'));
    await app.press('id:key-chip-all');
    expect(app.shows('id:playbar-property')).toBe(false);
    await app.screenshot(out('strip-all'));
  } catch (error) {
    await app.screenshot(out('strip-failure'));
    throw error;
  } finally {
    await app.keyboard.press('f7');
    await app.wait(1000);
  }
}, 120000);
