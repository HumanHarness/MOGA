import { keymap, mount, signal, Storage, Text, View } from 'nsh';
import { projectId } from '../api';
import { focusScope, newScope, ScopeContext } from '../scope';
import { columnRefs, pin, pins, unpin } from '../features/pins';
import { TabSide } from '../features/tab-column';

const first = newScope('first');
const second = newScope('second');
focusScope(first);
const visible = signal(true);
const item = (name: string) => ({ kind: 'doc' as const, name });
first.run(() => {
  projectId.set('pin-test');
  // Before Storage.getItem resolves.
  pin(item('one'));
  unpin(item('gone'));
});
second.run(() => {
  projectId.set('pin-test');
  pin(item('two'));
});
keymap.bind(
  {
    f5: () => first.run(() => pin(item('three'))),
    f6: () => second.run(() => unpin(item('one'))),
    f7: () => visible.set(!visible()),
    f8: () =>
      first.run(() => {
        const refs = columnRefs();
        void Storage.setItem('test.refs', JSON.stringify([!!refs.grid, !!refs.list, refs.cells.size, refs.tabs.size]));
      }),
    f9: () => second.run(() => projectId.set('elsewhere')),
  },
  { when: 'always' },
);
mount(() => (
  <View class="flex-1">
    <Text>
      {'first/' +
        pins
          .of(first)()
          .map((p) => p.name)
          .join(',')}
    </Text>
    <Text>
      {'second/' +
        pins
          .of(second)()
          .map((p) => p.name)
          .join(',')}
    </Text>
    <ScopeContext.Provider value={first}>
      <If when={visible()}>
        <TabSide>
          <View class="flex-1" />
        </TabSide>
      </If>
    </ScopeContext.Provider>
  </View>
));
