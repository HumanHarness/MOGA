import { mount, View, token } from 'nsh';
import { projectId } from '../api';
import { focusScope, newScope, ScopeContext } from '../scope';
import { tabs, playhead } from '../store';
import { KeyHeader, type KeyParam } from '../features/timeline-keys';
import { keyParams } from '../features/timeline-rows';

const editor = newScope('timeline-paint');
focusScope(editor);
const row = { id: 'Logo/Leaf', label: 'Leaf', tsx: { path: 'Ink/Logo/Leaf', tag: 'Path', children: [], keyed: true }, clips: [], depth: 1 };
const param = (name: string, type: KeyParam['type'], value: unknown, to: unknown): KeyParam => ({
  prop: name,
  name,
  label: name,
  type,
  value,
  keyable: true,
  stops: [
    { t: 0, v: value },
    { t: 2, v: to },
  ],
});
const fill = param('fill', 'color', token('primary'), token('primary'));
const stroke = param('stroke', 'color', token('primary-container'), token('primary-container'));
const width = param('strokeWidth', 'number', 6, 36);
const pathData = param('d', 'text', 'M0 0 L20 20', 'M0 0 L40 40');
projectId.of(editor).set('pen');
tabs.of(editor).set([{ kind: 'tsx', name: 'compositions/Ink.tsx' }]);
playhead.of(editor).set(2);
keyParams.of(editor).set({ [row.id]: { element: 'Leaf', type: 'Path', tag: 'Path', start: 1, end: 4, fps: 30, params: [fill, stroke, width, pathData] } });
mount(() => (
  <ScopeContext.Provider value={editor}>
    <View class="flex-1 justify-end bg-background">
      <View class="w-96">
        <KeyHeader row={row} param={fill} />
        <KeyHeader row={row} param={stroke} />
        <KeyHeader row={row} param={width} />
        <KeyHeader row={row} param={pathData} />
      </View>
    </View>
  </ScopeContext.Provider>
));
