import { keymap, mount, View } from 'nsh';
import { projectId } from '../api';
import { focusScope, newScope, ScopeContext } from '../scope';
import { tabs } from '../store';
import { CLOSED } from '../features/tsx-phase';
import { tsxState } from '../features/tsx-open';
import { GraphPane } from '../features/graph-view';
import { pickTsx } from '../features/tsx-picked';

const editor = newScope('log');
focusScope(editor);
const path = 'compositions/log.tsx';
projectId.of(editor).set('log');
tabs.of(editor).set([{ kind: 'tsx', name: path }]);
tsxState.of(editor).set({
  ...CLOSED,
  phase: 'ready',
  path,
  tree: {
    $tsx: 1,
    tops: [],
    form: 'value',
    root: [
      {
        id: 'film',
        tag: 'Composition',
        attrs: { width: '{640}', height: '{360}', duration: '{3}', fps: '{30}' },
        children: [
          { tag: 'Video', id: 'clip', attrs: { src: '"media/clip.mp4"' }, children: [] },
          {
            tag: 'Image',
            id: 'still',
            attrs: { src: '"media/still.png"', logPreset: '"applelog"', logStrength: '{50}', cstTarget: '"logc3-awg3"' },
            children: [],
          },
        ],
      },
    ],
  },
});
editor.run(() => pickTsx({ kind: 'layer', layer: 'clip' }));
keymap.bind({ f2: () => editor.run(() => pickTsx({ kind: 'layer', layer: 'still' })) }, { when: 'always' });
mount(() => (
  <ScopeContext.Provider value={editor}>
    <View class="flex-1 bg-background">
      <GraphPane />
    </View>
  </ScopeContext.Provider>
));
