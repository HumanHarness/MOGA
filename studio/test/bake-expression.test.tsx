// Bake one expression from its row, and every property a control drives from the control (#2009), against a server
// with examples/camera-pad/jump.tsx: node scripts/test-bake-expression.ts.
import { test, open, expect } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const SHOTS = process.env.MOGA_SHOTS ?? '../out/studio-nsh';
for (const [colorScheme, width] of [
  ['light', 1440],
  ['dark', 1440],
  ['light', 1000],
] as const)
  test(`bake an expression and a control in Studio ${colorScheme} ${width}`, async () => {
    const app = await open('./bake-expression-entry.tsx', {
      locale: 'zh-CN',
      width,
      height: 920,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
    });
    const shot = (name: string) => app.screenshot(`${SHOTS}/bake-${colorScheme}-${width}-${name}.png`);
    const last = colorScheme === 'light' && width === 1000;
    await app.waitFor('id:rail-chat', { timeout: 45000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    await app.press('id:tsx-layer-J');
    await app.press('id:tsx-layer-J-properties');
    await app.waitFor('id:tsx-value-J-y-bake', { timeout: 10000 });
    await shot('row');
    // one property: simplify, preview, cancel; then preview again and apply
    await app.press('id:tsx-value-J-y-bake');
    await app.waitFor('id:tsx-value-J-y-bake-panel');
    await app.press('id:tsx-value-J-y-bake-panel-fit');
    await app.waitFor('id:tsx-value-J-y-bake-panel-tolerance-y');
    await shot('property-options');
    await app.press('id:tsx-value-J-y-bake-panel-preview');
    await app.waitFor('id:tsx-value-J-y-bake-panel-result', { timeout: 20000 });
    expect(app.shows('text:应用 3 个键')).toBe(true);
    await shot('property-preview');
    // another option drops the preview
    await app.press('id:tsx-value-J-y-bake-panel-frames');
    await app.waitFor('id:tsx-value-J-y-bake-panel-result', { state: 'gone' });
    await app.press('id:tsx-value-J-y-bake-panel-preview');
    await app.waitFor('text:应用 60 个键', { timeout: 20000 });
    await shot('property-every-frame');
    await app.press('id:tsx-value-J-y-bake-panel-cancel');
    await app.waitFor('id:tsx-value-J-y-bake-panel', { state: 'gone' });
    await shot('property-cancelled');
    if (!last) return;
    await app.press('id:tsx-value-J-y-bake');
    await app.press('id:tsx-value-J-y-bake-panel-fit');
    await app.press('id:tsx-value-J-y-bake-panel-preview');
    await app.waitFor('text:应用 3 个键', { timeout: 20000 });
    await app.press('id:tsx-value-J-y-bake-panel-confirm');
    await app.waitFor('id:tsx-value-J-y-bake', { state: 'gone', timeout: 20000 });
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    await app.wait(600);
    await shot('property-applied');
    // the control: its remaining linked property, simplified
    await app.press('id:control-options-height');
    await app.waitFor('id:control-bake', { timeout: 10000 });
    await app.press('id:control-bake');
    await app.waitFor('id:control-bake-panel');
    await shot('control-open');
    await app.press('id:control-bake-panel-fit');
    await app.press('id:control-bake-panel-preview');
    await app.waitFor('id:control-bake-panel-result', { timeout: 20000 });
    await shot('control-preview');
    await app.press('id:control-bake-panel-confirm');
    await app.waitFor('id:control-bake-panel', { state: 'gone', timeout: 20000 });
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    await app.wait(600);
    await shot('control-applied');
  }, 240000);
