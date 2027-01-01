import '../features/selection-toolbar';
import '../features/pick-toolbar';
import { mount, View } from 'nsh';
import { projectId } from '../api';
import { focusScope, newScope, ScopeContext } from '../scope';
import { tabs } from '../store';
import { CLOSED } from '../features/tsx-phase';
import { tsxState } from '../features/tsx-open';

import { presence } from '../features/presence';
import { Toolbar } from '../features/preview-header';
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

presence.of(editor).set(['林', '周', '苏', '陈', '李'].map((name, i) => ({ id: String(i), name, kind: 'person', state: 'here' })));
mount(() => (
  <ScopeContext.Provider value={editor}>
    <View class="flex-1 bg-surface-container-low">
      <Toolbar still={() => false} steps={() => true} film={() => true} />
    </View>
  </ScopeContext.Provider>
));
