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
      // Collapse the composition controls so the instance row is in view on short displays.
      await app.press('id:tsx-composition-properties');
      await app.waitFor('id:tsx-layer-kiko-properties');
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
      await app.press('id:graph-show-trace');
      await app.waitFor('id:graph-ref-drift-twin-yaw');
      await app.press('id:playbar-undo');
      await app.wait(2500);
      expect(app.shows('id:graph-ref-drift-twin-yaw')).toBe(false);
      await app.wait(4500);
      await app.press('id:playbar-redo');
      await app.waitFor('id:graph-ref-drift-twin-yaw', { timeout: 15000 });
      await shot('redo');
      await app.press('id:graph-show-trace');
      await app.waitFor('id:graph-to-twin.yaw');
      await app.press('id:graph-to-twin.yaw');
      await app.waitFor('id:graph-instance');
      await app.press('id:graph-crumb-comp');
      await app.press('id:graph-from-twin.yaw');
      await app.waitFor('id:graph-crumb-layer');
    },
    210000,
  );
}

export function checkMapping(server: string, colorScheme: 'dark' | 'light', reopen: boolean) {
  test(
    reopen ? 'Kiko · seek a saved mapping' : 'Kiko · one draft in chat, the property and graph',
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
          'moga.ask-analytics': 'off',
          'moga.launcher': 'off',
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.tabs': JSON.stringify({ width: 330 }),
          'moga.layout.v2': JSON.stringify({
            layout: {
              t: 'split',
              id: 'root',
              axis: 'row',
              kids: [stack('chat'), { t: 'split', id: 'work', axis: 'col', kids: [stack('preview'), stack('graph')] }],
            },
            fronts: {},
            sizes: { root: [345, 1160], work: [630, 350] },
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

      await app.keyboard.press('f7');
      await app.press('id:graph-show-trace');
      await app.waitFor('id:graph-source-twin.yaw');
      await app.press('id:graph-source-twin.yaw');
      await app.waitFor('id:mapping-detail');
      await app.press('id:mapping-output');
      await app.waitFor('id:tsx-layer-twin');
      await app.wait(650);
      await shot('flow-ready');
      await app.waitFor('id:tsx-value-twin-yaw-binding');
      await app.press('id:tsx-value-twin-yaw-binding');
      await app.wait(350);
      if (reopen) {
        await app.keyboard.press('f9');
        await app.wait(800);
        expect(app.texts()).toContain('15.5');
        await shot('flow-reopen');
        return;
      }
      await app.waitFor('id:mapping-proposal');
      await app.press('id:mapping-proposal');
      await app.waitFor('id:mapping-apply');
      await app.keyboard.press('f9');
      await app.wait(700);
      expect(app.texts()).toContain('15.5');
      await shot('flow-chat');
      await app.press('id:mapping-curve');
      await app.press('text:平方');
      await app.wait(500);
      expect(app.texts()).toContain('7.75');
      await app.press('id:mapping-curve');
      await app.press('text:贝塞尔');
      await app.drag('id:mapping-plot', { x: 32, y: -25 });
      await shot('flow-curve');
      await app.press('id:mapping-cancel');
      await app.keyboard.press('f7');
      await app.wait(700);
      expect(app.shows('id:mapping-apply')).toBe(false);
      expect(app.texts()).toContain('28');
      await app.press('id:mapping-more');
      await app.press('id:graph-map-flip');
      await app.press('id:graph-map-apply');
      await app.waitFor('id:mapping-apply');
      await shot('flow-flipped');
      await app.press('id:mapping-cancel');
      await app.press('id:mapping-high');
      await app.waitFor('id:mapping-high-input');
      for (let i = 0; i < 6; i++) await app.keyboard.press('backspace');
      await app.type('id:mapping-high-input', '31');
      await app.submit('id:mapping-high-input');
      await app.waitFor('id:mapping-apply');
      expect(app.texts()).toContain('31');
      await shot('flow-proposal');
      await app.press('id:mapping-compare');
      await shot('flow-original');
      await app.press('id:mapping-compare');
      await app.press('id:mapping-apply');
      await ready();
      await app.waitFor('id:mapping-keys');
      await shot('flow-applied');
      await app.press('id:mapping-keys');
      await app.press('id:mapping-confirm');
      await ready();
      await app.waitFor('id:tsx-value-twin-yaw-key');
      await shot('flow-keys');
      await app.press('id:playbar-undo');
      await app.waitFor('id:tsx-value-twin-yaw-binding', { timeout: 20000 });
      await app.press('id:tsx-value-twin-yaw-graph');
      await app.waitFor('id:mapping-driver');
      await app.press('id:mapping-driver');
      await app.waitFor('id:inline-parameters');
      await shot('flow-driver');
    },
    120000,
  );
}

// The same public control feeds either a chain or three independent mappings.
export function checkTrace(server: string, colorScheme: 'light' | 'dark', reopen: boolean, fanout: boolean) {
  const kind = fanout ? 'fanout' : 'chain';
  test(
    'Kiko · ' + kind + (reopen ? ' · reopen' : ' · edit'),
    async () => {
      const app = await open('./kiko-entry.tsx', {
        platform: 'macos',
        locale: 'zh-CN',
        colorScheme,
        network: 'live',
        width: 1320,
        height: 950,
        storage: {
          'moga.server': server,
          'moga.launcher': 'off',
          'moga.ask-analytics': 'off',
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.layout.v2': JSON.stringify({
            layout: { t: 'split', id: 'root', axis: 'col', kids: [stack('preview'), stack('graph')] },
            fronts: {},
            sizes: { root: [566, 367] },
            homes: {},
            floating: [],
          }),
        },
      });
      const press = async (id: string) => {
        await app.waitFor('id:' + id, { timeout: 10000 });
        await app.press('id:' + id);
        await app.wait(350);
      };
      const shot = async (s: string) => {
        await app.wait(600);
        await app.screenshot('../out/studio-nsh/kiko-' + kind + '-' + colorScheme + '-' + s + '.png');
      };
      const has = (n: number) => expect(app.texts()).toContain(String(n));
      await app.waitFor('id:rail-preview', { timeout: 50000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-kiko', { timeout: 30000 });
      await app.wait(1300);
      if (app.shows('id:error-notice-close')) await press('error-notice-close');
      await app.keyboard.press('f9');
      await app.wait(1100);
      await press('control-trace-drift');
      await app.waitFor(fanout ? 'id:trace-list' : 'id:trace-chain');
      await shot(reopen ? 'reopened' : 'start');
      expect(app.texts()).toContain('风力');
      if (reopen) {
        has(21);
        has(-24);
        if (fanout) has(9);
        return;
      }
      has(14);
      has(-8);
      if (fanout) {
        has(6);
        await app.waitFor('id:graph-source-kiko.pitch');
      } else {
        await press('trace-toggle');
        await app.waitFor('id:trace-list');
        await shot('list');
        await press('trace-toggle');
        await app.waitFor('id:trace-chain');
        await press('control-options-drift');
        await app.waitFor('id:camera-record');
        await shot('record');
        await press('control-options-drift');
      }
      await app.drag('id:control-slider-drift', { x: 25, y: 0 });
      await app.waitFor('id:camera-cancel');
      await shot('drag');
      await press('camera-cancel');
      has(14);
      has(-8);
      await press('control-number-drift');
      await app.waitFor('id:control-number-drift-input');
      for (let i = 0; i < 6; i++) await app.keyboard.press('backspace');
      await app.type('id:control-number-drift-input', '0.75');
      await app.submit('id:control-number-drift-input');
      await shot('draft');
      has(21);
      has(-18);
      if (fanout) has(9);
      await press('control-key-drift');
      await app.wait(1400);
      await shot('key');
      has(21);
      has(-18);
      await press('param-stops-toggle-drift/value');
      await shot('stops');
      await press('param-stops-toggle-drift/value');
      await press('graph-source-twin.yaw');
      await app.waitFor('id:mapping-detail');
      await shot('detail');
      await press('mapping-curve');
      await app.press('text:线性');
      await app.waitFor('id:mapping-apply');
      await shot('proposal');
      has(-24);
      await press('mapping-apply');
      await app.wait(1500);
      await press('mapping-close');
      await app.waitFor(fanout ? 'id:trace-list' : 'id:trace-chain');
      await shot('saved');
      has(21);
      has(-24);
      if (fanout) has(9);
      await press('graph-show-trace');
      await app.waitFor('id:graph-layer-kiko');
    },
    150000,
  );
}

export function checkControls(server: string, colorScheme: 'dark' | 'light', reopen: boolean) {
  const kind = 'rig';
  test(
    'Kiko controls ' + (reopen ? 'reopen' : 'edit'),
    async () => {
      const app = await open('./kiko-entry.tsx', {
        platform: 'macos',
        locale: 'zh-CN',
        colorScheme,
        network: 'live',
        width: 1320,
        height: 1100,
        storage: {
          'moga.server': server,
          'moga.launcher': 'off',
          'moga.ask-analytics': 'off',
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.layout.v2': JSON.stringify({
            layout: { t: 'split', id: 'root', axis: 'col', kids: [stack('preview'), stack('graph')] },
            fronts: {},
            sizes: { root: [532, 542] },
            homes: {},
            floating: [],
          }),
        },
      });
      const press = async (id: string) => {
        await app.waitFor('id:' + id, { timeout: 10000 });
        await app.press('id:' + id);
        await app.wait(350);
      };
      const shot = async (s: string) => {
        await app.wait(600);
        await app.screenshot('../out/studio-nsh/kiko-' + kind + '-' + colorScheme + '-' + s + '.png');
      };
      await app.waitFor('id:rail-preview', { timeout: 50000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-kiko', { timeout: 30000 });
      await app.wait(1300);
      if (app.shows('id:error-notice-close')) await press('error-notice-close');

      await press('graph-controls');
      await shot(reopen ? 'reopen' : 'before');
      if (reopen) {
        await app.waitFor('id:rig-edge-twin.yaw');
        await press('rig-edge-twin.yaw');
        await shot('saved');
        await press('rig-cancel');
        await press('rig-field-aim-axis');
        await app.waitFor('id:rig-field-aim1');
        await press('rig-add');
        await app.type('id:rig-name', 'tempo');
        await press('rig-create');
        await app.waitFor('id:rig-field-tempo');
        await shot('created');
        return;
      }
      const drag = async (from: string, to: string) => {
        await app.waitFor('id:tsx-phase-ready');
        await app.drag('id:rig-port-' + from, 'id:rig-target-' + to);
        await app.wait(850);
      };
      await drag('accent', 'kiko.yaw');
      expect(app.shows('id:rig-edge-kiko.yaw')).toBe(false);
      await drag('turn', 'kiko.yaw');
      await shot('first');
      await app.waitFor('id:rig-edge-kiko.yaw');
      await drag('turn', 'twin.yaw');
      await app.waitFor('id:rig-edge-twin.yaw', { timeout: 12000 });
      await drag('accent', 'twin.glassesColor');
      await app.waitFor('id:rig-edge-twin.glassesColor', { timeout: 12000 });
      await drag('autoBlink', 'kiko.blink');
      await app.waitFor('id:rig-edge-kiko.blink', { timeout: 12000 });
      await shot('fanout');
      await press('rig-edge-kiko.yaw');
      await press('rig-range');
      await app.waitFor('id:mapping-detail');
      await shot('range');
      await press('mapping-close');
      await app.wait(650);
      await drag('bias', 'twin.yaw');
      await app.waitFor('id:rig-editor');
      await shot('sum');
      if (colorScheme === 'dark') {
        await app.type('id:rig-expression', ' * 0.5');
        await shot('formula');
      }
      await press('rig-apply');
      await app.wait(800);
      await press('rig-field-turn');
      await app.waitFor('id:rig-field-turn-input');
      for (let i = 0; i < 6; i++) await app.keyboard.press('backspace');
      await app.type('id:rig-field-turn-input', '24');
      await app.submit('id:rig-field-turn-input');
      await app.wait(800);
      await app.waitUntil(() => app.texts().includes('24'));
      await press('rig-field-autoBlink');
      await press('rig-field-turn-key');
      await app.wait(850);
      await shot('key');
      await app.keyboard.press('f7');
      await app.wait(550);
      await press('rig-field-turn');
      await app.waitFor('id:rig-field-turn-input');
      for (let i = 0; i < 6; i++) await app.keyboard.press('backspace');
      await app.type('id:rig-field-turn-input', '36');
      await app.submit('id:rig-field-turn-input');
      await app.wait(950);
      await shot('second');
      await app.keyboard.press('f8');
      await app.wait(600);
      await press('rig-edge-kiko.blink');
      await press('rig-cut');
      await app.wait(700);
      expect(app.shows('id:rig-edge-kiko.blink')).toBe(false);
      await press('rig-edge-twin.yaw');
      await shot('after');
      expect(app.shows('id:tsx-refused')).toBe(false);
    },
    120000,
  );
}

export function checkOrbit(server: string, colorScheme: 'dark' | 'light', reopen: boolean, multi = false, along = false) {
  const kind = along ? 'path' : multi ? 'multi' : 'orbit';
  test(
    'Kiko camera orbit ' + (reopen ? 'reopen' : 'edit'),
    async () => {
      const app = await open('./kiko-entry.tsx', {
        platform: 'macos',
        locale: 'zh-CN',
        colorScheme,
        network: 'live',
        width: 1500,
        height: 1100,
        storage: {
          ...(multi ? { 'moga.tabs': JSON.stringify({ width: 330 }) } : {}),
          'moga.server': server,
          'moga.launcher': 'off',
          'moga.ask-analytics': 'off',
          'moga.timeline.columns': JSON.stringify({ off: true, solo: true, locked: true, muted: true, sync: true, depth: true, blur: true, parent: true }),
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.layout.v2': JSON.stringify({
            layout: { t: 'split', id: 'root', axis: 'col', kids: [stack('preview'), stack('timeline')] },
            fronts: {},
            sizes: { root: [664, 410] },
            homes: {},
            floating: [],
          }),
        },
      });
      const press = async (id: string) => {
        await app.waitFor('id:' + id, { timeout: 10000 });
        await app.press('id:' + id);
        await app.wait(350);
      };
      const shot = async (s: string) => {
        await app.wait(600);
        await app.screenshot('../out/studio-nsh/kiko-' + kind + '-' + colorScheme + '-' + s + '.png');
      };
      await app.waitFor('id:rail-preview', { timeout: 50000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-kiko', { timeout: 30000 });
      await app.wait(1300);
      if (app.shows('id:error-notice-close')) await press('error-notice-close');

      await app.waitFor('id:timeline-head-row-orbit', { timeout: 10000 });
      if (multi) {
        await shot(reopen ? 'reopened' : 'start');
        await press('timeline-next-cut');
        await shot('cut');
        await app.keyboard.press('f11');
        await app.wait(600);
        await app.drag('id:timeline-clip-orbit', { x: 0, y: 0 });
        await app.wait(700);
        await shot(reopen ? 'saved' : 'selected');
        expect(app.shows('id:timeline-covered-orbit-1')).toBe(true);
        if (along) {
          await press('camera-lens-orbit');
          await press('camera-transform-orbit');
          await shot(reopen ? 'verified' : 'manual');
          expect(app.shows(reopen ? '沿运动路径朝向' : '手动旋转')).toBe(true);
          if (!reopen) {
            // Replayable Studio interleavings on either side of the cut. All actions must be reachable.
            let seed = colorScheme === 'light' ? 1641 : 1746;
            let current = '手动旋转';
            const modes = { manual: '手动旋转', target: '对准目标', path: '沿运动路径朝向' };
            for (let round = 0; round < 2; round++) {
              const actions = ['manual', 'target', 'path', 'f9', 'f10', 'f11'] as const;
              const deck = [...actions];
              while (deck.length) {
                seed = (seed * 16807) % 2147483647;
                const action = deck.splice(seed % deck.length, 1)[0]!;
                if (action === 'f9' || action === 'f10' || action === 'f11') {
                  await app.keyboard.press(action);
                  await app.wait(250);
                } else {
                  await press('camera-orient-orbit-' + action);
                  current = modes[action];
                }
                await app.waitFor(current, { timeout: 5000 });
                expect(app.shows('id:tsx-refused')).toBe(false);
              }
            }
            await app.keyboard.press('f11');
            await press('camera-orient-orbit-manual');
            await press('camera-orient-orbit-target');
            await shot('target');
            expect(app.shows('对准目标')).toBe(true);
            await press('camera-orient-orbit-path');
            await shot('inactive');
            expect(app.shows('沿运动路径朝向')).toBe(true);
            await press('playbar-undo');
            await shot('undo-target');
            expect(app.shows('对准目标')).toBe(true);
            await press('camera-orient-orbit-manual');
            await app.keyboard.press('f9');
            await shot('manual-frame');
            expect(app.shows('手动旋转')).toBe(true);
            await press('camera-orient-orbit-path');
            await shot('path-frame');
            expect(app.shows('沿运动路径朝向')).toBe(true);
          }
          await app.keyboard.press('f10');
          await shot(reopen ? 'seek' : 'resume');
          await app.keyboard.press('f9');
          await shot(reopen ? 'back' : 'back-before-reopen');
          expect(app.shows('id:tsx-refused')).toBe(false);
          return;
        }
        if (!reopen) {
          const field = colorScheme === 'dark' ? 'camera-orbit-mm' : 'tsx-value-orbit-lens-field';
          await press(field);
          await app.waitFor('id:' + field + '-input');
          for (let i = 0; i < 7; i++) await app.keyboard.press('backspace');
          await app.type('id:' + field + '-input', colorScheme === 'dark' ? '26' : '780');
          await app.submit('id:' + field + '-input');
          await shot('edited');
          expect(app.shows('780.00')).toBe(true);
          await press('timeline-next-cut');
          await shot('resume');
          await press('playbar-undo');
          await shot('undo');
          await press('timeline-blur-orbit');
          await shot('blur');
          await press('timeline-blur-orbit');
          await press('camera-lens-orbit');
          await press('camera-transform-orbit');
          await shot('transform');
          await press('timeline-open-orbit');
          await shot('groups');
          await press('timeline-transform-orbit');
          await shot('fold');
          await press('timeline-open-orbit');
          await press('timeline-prev-cut');
          await app.drag('id:timeline-clip-orbit', { x: 0, y: 0 });
          await app.keyboard.press('mod+]');
          await app.wait(750);
          await shot('reorder');
          expect(app.shows('id:timeline-covered-detail-1')).toBe(true);
          await press('playbar-undo');
          await app.drag('id:timeline-tail-detail', { x: -68, y: 0 });
          await shot('trim');
          await press('playbar-undo');
        } else {
          await press('timeline-next-cut');
          await press('timeline-next-cut');
          await shot('gap');
        }
        expect(app.shows('id:tsx-refused')).toBe(false);
        return;
      }
      await shot(reopen ? 'reopened' : 'start');
      await app.keyboard.press('f7');
      await app.wait(800);
      await shot(reopen ? 'saved' : 'turn');
      if (reopen) {
        await app.keyboard.press('f10');
        await app.wait(700);
        await shot('detail');
        return;
      }
      if (!app.shows('id:camera-motion-bar')) await press('preview-tools');
      await press('camera-motion-orbit');
      await app.keyboard.press('escape');
      await app.drag('id:inspector', { x: 32, y: -16 });
      await app.wait(1200);
      await shot('drag');
      expect(app.shows('id:tsx-refused')).toBe(false);
    },
    120000,
  );
}

export function checkCameraAgent(server: string, colorScheme: 'dark' | 'light', reopen: boolean, replyId: string) {
  test('Kiko · camera links ' + (reopen ? 'reopen' : 'undo and redo'), async () => {
    const app = await open('./kiko-entry.tsx', {
      platform: 'macos',
      locale: 'zh-CN',
      colorScheme,
      network: 'live',
      width: 1540,
      height: 1050,
      storage: {
        'moga.server': server,
        'moga.ask-analytics': 'off',
        'moga.launcher': 'off',
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
        'moga.tabs': JSON.stringify({ width: 330 }),
        'moga.layout.v2': JSON.stringify({
          layout: {
            t: 'split',
            id: 'root',
            axis: 'row',
            kids: [stack('chat'), { t: 'split', id: 'work', axis: 'col', kids: [stack('preview'), stack('timeline')] }],
          },
          fronts: {},
          sizes: { root: [390, 1115], work: [630, 350] },
          homes: {},
          floating: [],
        }),
      },
    });
    const shot = async (name: string) => {
      await app.wait(750);
      await app.screenshot('../out/studio-nsh/kiko-' + name + '.png');
    };

    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:timeline-head-row-orbit', { timeout: 30000 });
    await app.wait(1400);
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    const prefix = 'camera-agent-' + colorScheme + '-';
    await shot(prefix + 'chat');
    await app.waitFor('id:reply-place-' + replyId + '-0', { timeout: 10000 });
    await app.press('id:reply-place-' + replyId + '-0');
    await app.wait(950);
    await shot(prefix + 'lens');
    expect(app.shows('id:tsx-value-orbit-lens-field')).toBe(true);
    await app.press('id:reply-place-' + replyId + '-1');
    await app.wait(950);
    await shot(prefix + (reopen ? 'reopen' : 'key'));
    expect(app.shows('id:tsx-value-pivot-rotateY-field')).toBe(true);
    expect(app.texts()).toContain('30');
    expect(app.shows('id:graph-show-trace')).toBe(false);
    if (reopen) return;
    await app.press('id:playbar-undo');
    await app.wait(1300);
    await shot(prefix + 'undo');
    expect(app.shows('id:timeline-head-row-orbit')).toBe(false);
    expect(app.shows('id:timeline-head-row-pivot')).toBe(false);
    await app.press('id:playbar-redo');
    await app.waitFor('id:timeline-head-row-orbit', { timeout: 10000 });
    await shot(prefix + 'redo');
  });
}

export { checkDepth } from './kiko-depth';
export { checkAxis } from './kiko-axis';
export { checkViews } from './kiko-views';
export { checkFocus } from './kiko-focus';
export { checkFollow } from './kiko-follow';
