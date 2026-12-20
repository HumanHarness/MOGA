import { keymap, mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { FormatDialog, formatDialog, openFormat } from '../features/format';
import { exportDialog } from '../features/export';
import { focusScope, newScope, ScopeContext } from '../scope';
import { bindShortcuts } from '../shortcuts';
import { activeTab, info, timeline } from '../store';

const editor = newScope('editor');
const baseInfo = { id: 'editor', dir: 'editor', name: 'editor', compositions: [], assets: [], langs: [], tokens: 0 };
projectId.of(editor).set('editor');
info.of(editor).set(baseInfo);
timeline.of(editor).set({ width: 1920, height: 1080, fps: 30, duration: 5 } as ReturnType<typeof timeline>);
focusScope(editor);

editor.run(() => bindShortcuts());

keymap.bind(
  {
    f5: () => editor.run(() => openFormat('edit')),
    f6: () => editor.run(() => info.set(null)),
    f7: () => editor.run(() => info.set({ ...baseInfo, view: true })),
    f8: () => editor.run(() => info.set(baseInfo)),
    f9: () => editor.run(() => exportDialog.set(!exportDialog())),
  },
  { when: 'always' },
);

mount(() => (
  <View class="flex-1">
    <ScopeContext.Provider value={editor}>
      <FormatDialog />
    </ScopeContext.Provider>
    <Text>{'mode/' + (formatDialog.of(editor)() ?? 'closed')}</Text>
    <Text>{'tab/' + (activeTab.of(editor)() ? `${activeTab.of(editor)()!.kind}:${activeTab.of(editor)()!.name}` : 'none')}</Text>
  </View>
));
