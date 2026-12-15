// Run against a disposable copy of the Kiko acceptance project. Only navigation and seeking use test shortcuts.
import { open, test, expect } from 'nsh/test';

const stack = (id: string) => ({ t: 'stack', id, tabs: [id] });
export function checkKiko(server: string, colorScheme: 'dark' | 'light', reopen: boolean) {
  test(
    reopen ? 'Kiko · reopen and seek' : 'Kiko · switch, keyframes, layout reference and parent edit',
    async () => {
      const app = await open('./kiko-entry.tsx', {
        platform: 'macos',
        locale: 'zh-CN',
        colorScheme,
        network: 'live',
        width: 1540,
        height: 1050,
        storage: {
          'moga.server': server,
          'moga.native-preview': 'true',
          'moga.ask-analytics': 'off',
          'moga.launcher': 'off',
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.tabs': JSON.stringify({ width: 390 }),
          'moga.layout.v2': JSON.stringify({
            layout: { t: 'split', id: 'root', axis: 'col', kids: [stack('preview'), stack('graph')] },
            fronts: {},
            sizes: { root: [580, 400] },
            homes: {},
            floating: [],
          }),
        },
      });
      const shot = async (name: string) => {
        await app.wait(750);
        await app.screenshot('../out/studio-nsh/kiko-' + name + '.png');
      };
      const ready = async () => {
        await app.wait(600);
        await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
        expect(app.shows('id:tsx-refused')).toBe(false);
      };
      await app.waitFor('id:rail-chat', { timeout: 60000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-kiko', { timeout: 30000 });
      await app.wait(1600);
      if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
      if (!reopen) await shot('start');
      await app.waitFor('id:graph-ref-line-kiko-slotOf');
      await app.press('id:tsx-layer-kiko-properties');
      await app.wait(350);
      await app.scroll('id:tsx-rows', 300);
      await app.wait(350);
      await app.waitFor('id:tsx-value-kiko-blink-switch');
      expect(app.shows('id:tsx-value-kiko-blink-key')).toBe(true);
      if (reopen) {
        await app.keyboard.press('f7');
        await app.wait(1500);
        await shot('reopen');
        expect(app.texts()).toContain('32.00');
        if (!app.shows('id:graph-comp-parent-kiko')) await app.press('id:graph-crumb-comp');
        await app.waitFor('id:graph-ref-drift-kiko-parent');
        await shot('reopen-graph');
        await app.keyboard.press('f9');
        await app.wait(1200);
        await shot('middle');
        expect(app.texts()).toContain('16.00');
        return;
      }
      await shot('before');
      await app.press('id:tsx-value-kiko-glassesColor-key');
      await ready();
      const bind = async (target: string) => {
        await app.press('id:tsx-value-kiko-slotOf-target');
        await app.waitFor('text:line / ' + target);
        await app.press('text:line / ' + target);
        await ready();
        expect(app.texts()).toContain('line / ' + target);
      };
      await bind('end');
      await shot('rebound');
      await bind('seat');
      await app.press('id:tsx-value-kiko-blink-key');
      await ready();
      await app.press('id:tsx-value-kiko-yaw-key');
      await ready();
      await app.keyboard.press('f7');
      await app.wait(350);
      await app.press('id:tsx-value-kiko-blink-switch');
      await ready();
      await app.press('id:tsx-value-kiko-yaw-field');
      await app.waitFor('id:tsx-value-kiko-yaw-field-input');
      for (let i = 0; i < 5; i++) await app.keyboard.press('backspace');
      await app.type('id:tsx-value-kiko-yaw-field-input', '32');
      await app.submit('id:tsx-value-kiko-yaw-field-input');
      await ready();
      await shot('keys');
      await app.press('id:tsx-value-kiko-glassesColor-color');
      await app.waitFor('id:tsx-value-kiko-glassesColor-color-area');
      await app.drag('id:tsx-value-kiko-glassesColor-color-area', { x: 42, y: 18 });
      await app.wait(700);
      await app.keyboard.press('escape');
      await ready();
      await shot('color');
      if (!app.shows('id:graph-comp-parent-kiko')) await app.press('id:graph-crumb-comp');
      await app.waitFor('id:graph-comp-parent-kiko');
      await app.press('id:graph-comp-parent-kiko');
      await app.waitFor('id:graph-comp-pick-parent-drift');
      await shot('choose');
      await app.keyboard.press('escape');
      await app.wait(300);
      expect(app.shows('id:graph-comp-pick-parent-drift')).toBe(false);
      await app.press('id:graph-comp-parent-kiko');
      await app.waitFor('id:graph-comp-pick-parent-drift');
      await app.keyboard.press('down');
      await app.keyboard.press('enter');
      await ready();
      await app.waitFor('id:graph-ref-drift-kiko-parent');
      await app.waitFor('id:graph-ref-line-kiko-slotOf');
      await shot('after');
      await app.press('id:graph-layer-kiko');
      await app.waitFor('id:graph-layer-kiko-picked');
      await app.press('id:graph-enter-kiko');
      await app.waitFor('id:graph-inside-head');
      await app.press('id:graph-inside-backplate');
      await app.press('id:graph-def-location');
      await shot('inside');
      await app.press('id:graph-def-location');
      await app.press('id:graph-edit-definition');
      await app.waitFor('id:graph-def-source');
      await shot('shared');
      await app.type('id:graph-def-source', '{50}');
      await app.press('id:graph-def-apply');
      await ready();
      await shot('definition');
      await app.press('id:graph-clear-slotOf');
      await ready();
      await app.press('id:graph-layout-kiko-slotOf');
      await app.press('text:line / seat');
      await ready();
      await shot('connected');
      await app.press('id:graph-crumb-comp');
      if (app.shows('id:tsx-value-kiko-slotOf-target')) await app.press('id:tsx-layer-kiko-properties');
      await app.press('id:graph-enter-twin');
      await app.waitFor('id:graph-layout-twin-slotOf');
      await app.press('id:graph-layout-twin-slotOf');
      await app.press('text:line / seat');
      await ready();
      await app.press('id:graph-clear-slotOf');
      await ready();
      await app.press('id:graph-layout-twin-slotOf');
      await app.press('text:line / end');
      await ready();
      await app.press('id:graph-crumb-comp');
      await app.press('id:graph-show-map');
      await app.waitFor('id:graph-map-target');
      await app.press('id:graph-map-target');
      await app.press('text:twin.yaw');
      await app.type('id:graph-map-high', '28');
      await app.press('id:graph-map-clamp');
      await shot('map');
      await app.press('id:graph-map-apply');
      await ready();
      await app.waitFor('id:graph-ref-drift-twin-yaw');
      await app.press('id:graph-show-trace');
      await shot('trace');
      await app.press('id:playbar-undo');
      await app.wait(2500);
      expect(app.shows('id:graph-ref-drift-twin-yaw')).toBe(false);
      await app.wait(4500);
      await app.press('id:playbar-redo');
      await app.waitFor('id:graph-ref-drift-twin-yaw', { timeout: 15000 });
      await shot('redo');
      await app.press('id:graph-to-twin.yaw');
      await app.waitFor('id:graph-instance');
      await app.press('id:graph-crumb-comp');
      await app.press('id:graph-from-twin.yaw');
      await app.waitFor('id:graph-crumb-layer');
    },
    210000,
  );
}
