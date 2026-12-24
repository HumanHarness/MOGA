import { mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { followProject } from '../features/live';
import { focusScope, newScope, ScopeContext } from '../scope';
import { previewRevision } from '../timeline-read';

const editor = newScope('editor');
editor.run(() => projectId.set('editor'));
focusScope(editor);
mount(() => (
  <View class="flex-1">
    <ScopeContext.Provider value={editor}>
      <Text>{'drawn/' + previewRevision()}</Text>
    </ScopeContext.Provider>
  </View>
));
editor.run(followProject);
