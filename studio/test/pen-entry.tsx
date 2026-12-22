import { keymap, mount, signal, View } from 'nsh';
import { addNode, newLayer } from '../../core/node-edits.ts';
import { projectId } from '../api';
import { focusScope, newScope, ScopeContext } from '../scope';
import { tabs, playhead, selection } from '../store';
import { CLOSED } from '../features/tsx-phase';
import { tsxState } from '../features/tsx-open';
import { PreviewTools } from '../features/preview-tools';
import { PenOverlay, penMove, penPress, penRelease } from '../features/pen-tool';
import type { Point } from '../ui/spot';
import { bindShortcuts } from '../shortcuts';
import { pickTsx } from '../features/tsx-picked';

const editor = newScope('pen');
const compact = signal(false);
focusScope(editor);
const path = 'compositions/pen.tsx';
projectId.of(editor).set('pen');
tabs.of(editor).set([{ kind: 'tsx', name: path }]);
tsxState.of(editor).set({
  ...CLOSED,
  phase: 'ready',
  origin: 'pen',
  path,
  tree: {
    $tsx: 1,
    tops: [],
    form: 'value',
    root: [{ id: 'pen', tag: 'Composition', attrs: { width: '{640}', height: '{360}', duration: '{3}', fps: '{30}' }, children: [] }],
  },
});
const point = (x: number, y: number): Point => ({ pageX: x, pageY: y, locationX: x, locationY: y, modifiers: { shift: false, platform: false } });
function place(x: number, y: number, dx = 0, dy = 0) {
  penPress(point(x, y), 1);
  if (dx || dy) penMove(point(x + dx, y + dy), 1);
  penRelease();
}
keymap.bind(
  {
    'shift+f6': () =>
      editor.run(() => {
        const state = tsxState(),
          root = state.tree!.root[0]!;
        const other = addNode(newLayer('other'), { tag: 'Path', id: 'path', attrs: { d: '"M10 10 L30 30"' } });
        if (!other.ok) throw new Error(other.why);
        tsxState.set({ ...state, tree: { ...state.tree!, root: [{ ...root, children: [other.layer, newLayer('target')] }] } });
        selection.set({ scope: 'layer', scene: '', layer: 'target', picks: [{ scene: '', layer: 'target' }], label: 'target' });
      }),
    'shift+f9': () =>
      editor.run(() => {
        penPress(point(260, 160), 2);
        penMove({ ...point(180, 120), modifiers: { platform: false, shift: true, alt: true } }, 2);
      }),
    'shift+f8': () =>
      editor.run(() => {
        const state = tsxState(),
          root = state.tree!.root[0]!;
        const attrs = { w: '{40}', h: '{20}', fill: '"{md.sys.color.primary-container}"', stroke: '"{md.sys.color.primary}"', strokeWidth: '{2}' };
        tsxState.set({ ...state, tree: { ...state.tree!, root: [{ ...root, children: [{ tag: 'Rect', id: 'box', attrs, children: [] }] }] } });
        pickTsx({ kind: 'layer', layer: 'box' });
      }),
    f1: () => compact.set(true),
    f2: () =>
      editor.run(() => {
        penPress({ ...point(260, 160), modifiers: { platform: false, alt: true, shift: false } }, 1);
        penRelease();
      }),
    f3: () => editor.run(() => place(260, 160)),
    f4: () =>
      editor.run(() => {
        penPress({ ...point(75, 130), modifiers: { platform: false, shift: true } }, 1);
        penMove(point(280, 250), 1);
        penRelease();
        place(260, 160, 40, -50);
      }),
    f5: () => editor.run(() => place(180, 122.5)),
    f6: () =>
      editor.run(() => {
        place(90, 246);
        place(246, 96, 85, -31);
        place(398, 210, 64, 52);
        place(558, 112);
      }),
    f7: () => editor.run(() => place(90, 246)),
    f12: () =>
      editor.run(() => {
        const state = tsxState();
        const root = state.tree!.root[0]!;
        const attrs = { d: '"M60 200 L200 60 L300 150 Z"', fill: '"{md.sys.color.primary-container}"', stroke: '"{md.sys.color.primary}"', strokeWidth: '{4}' };
        if (root.children[0]?.id === 'painted') {
          playhead.set(playhead() === 1 ? 2 : 1);
          attrs.fill = attrs.stroke = `{[{ at: 0, value: "{md.sys.color.primary}" }, { at: 2, value: "{md.sys.color.primary-container}" }]}`;
          attrs.strokeWidth = '{[{ at: 0, value: 4 }, { at: 2, value: 8 }]}';
        }
        tsxState.set({ ...state, tree: { ...state.tree!, root: [{ ...root, children: [{ tag: 'Path', id: 'painted', attrs, children: [] }] }] } });
        pickTsx({ kind: 'layer', layer: 'painted' });
      }),
    f8: () =>
      editor.run(() => {
        const state = tsxState();
        const root = state.tree!.root[0]!;
        const previous = root.children[0];
        let d = '"M60 200 C120 80 160 80 220 140 C280 200 380 250 460 150"';
        if (previous?.id === 'curve') {
          playhead.set(1);
          const z = previous.attrs.d?.startsWith('{') ? ' Z' : '';
          const frame = (y: number) => 'M60 200 C120 80 160 80 220 140 C280 200 380 250 460 150 L510 190 L530 240 L380 ' + y + ' L160 245' + z;
          d = `{[{at:0,value:'${frame(230)}'},{at:2,value:'${frame(300)}',ease:'smooth'}]}`;
        }
        tsxState.set({
          ...state,
          tree: {
            ...state.tree!,
            root: [
              {
                ...root,
                children: [{ tag: 'Path', id: 'curve', attrs: { x: '{40}', y: '{20}', d }, children: [] }],
              },
            ],
          },
        });
        pickTsx({ kind: 'layer', layer: 'curve' });
      }),
    f9: () =>
      editor.run(() => {
        penPress(point(260, 160), 1);
        penMove(point(300, 110), 1);
      }),
    f10: () => editor.run(() => penRelease()),
    f11: () =>
      editor.run(() => {
        penPress(point(320, 220), 1);
        penMove(point(320, 100), 1);
        penRelease();
      }),
  },
  { when: 'always' },
);
mount(() => {
  bindShortcuts();
  return (
    <ScopeContext.Provider value={editor}>
      <View class="flex-1 bg-background">
        <View class="h-14 flex-row items-center justify-end px-(--space-4)">
          <PreviewTools on={true} compact={compact()} />
        </View>
        <View
          class="flex-1 bg-surface-container"
          testID="drawing-frame"
          onStartShouldSetResponder={() => true}
          onResponderGrant={(e: Point) => {
            penPress(e, 1);
          }}
          onResponderMove={(e: Point) => penMove(e, 1)}
          onResponderRelease={() => penRelease()}
          onResponderTerminate={() => penRelease(true)}
        >
          <PenOverlay k={1} ax={0} ay={0} />
        </View>
      </View>
    </ScopeContext.Provider>
  );
});
