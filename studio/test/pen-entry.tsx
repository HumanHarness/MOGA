import { keymap, mount, View } from 'nsh';
import { projectId } from '../api';
import { focusScope, newScope, ScopeContext } from '../scope';
import { tabs } from '../store';
import { CLOSED } from '../features/tsx-phase';
import { tsxState } from '../features/tsx-open';
import { PreviewTools } from '../features/preview-tools';
import { PenOverlay, penMove, penPress, penRelease } from '../features/pen-tool';
import type { Point } from '../ui/spot';
import { bindShortcuts } from '../shortcuts';

const editor = newScope('pen');
focusScope(editor);
const path = 'compositions/pen.tsx';
projectId.of(editor).set('pen');
tabs.of(editor).set([{ kind: 'tsx', name: path }]);
tsxState.of(editor).set({
  ...CLOSED,
  phase: 'ready',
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
    f6: () =>
      editor.run(() => {
        place(90, 246);
        place(246, 96, 85, -31);
        place(398, 210, 64, 52);
        place(558, 112);
      }),
    f7: () => editor.run(() => place(90, 246)),
  },
  { when: 'always' },
);
mount(() => {
  bindShortcuts();
  return (
    <ScopeContext.Provider value={editor}>
      <View class="flex-1 bg-background">
        <View class="h-14 flex-row items-center px-(--space-4)">
          <PreviewTools on={true} />
        </View>
        <View class="flex-1 bg-surface-container">
          <PenOverlay k={1} ax={0} ay={0} />
        </View>
      </View>
    </ScopeContext.Provider>
  );
});
