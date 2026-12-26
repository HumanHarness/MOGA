import { keymap, mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { bring, mediaDownloadHeard, mediaHeard, mediaState, waiting } from '../features/media-state';
import { MediaChip } from '../features/preview-media';
import { dismiss, jobs, status, stopJob } from '../features/imports';
import { focusScope, newScope, ScopeContext } from '../scope';
import { reviseProject, tabs } from '../store';

const path = 'media/picture.webp';
const file = { path, size: 100, kind: 'image' as const };
const editor = newScope('editor');
const other = newScope('other');
for (const w of [editor, other]) w.run(() => projectId.set(w.win));
focusScope(editor);

keymap.bind(
  {
    f1: () => editor.run(() => void bring([file])),
    f2: () => editor.run(() => projectId.set('editor')),
    f3: () => editor.run(() => dismiss()),
    f4: () => editor.run(() => jobs()[0] && stopJob(jobs()[0].id)),
    f5: () => {
      editor.run(() => void bring([file]));
      other.run(() => void bring([file]));
      focusScope(other);
    },
    f6: () => editor.run(() => void bring([file, { ...file, path: 'media/next.webp' }])),
    f7: () => editor.run(() => projectId.set('new-project')),
    f8: () => editor.run(() => tabs.set([{ kind: 'tsx', name: 'compositions/main.tsx' }])),
    f11: () => editor.run(reviseProject),
    f9: () =>
      editor.run(() => {
        mediaDownloadHeard({
          id: 'download',
          rate: 0,
          resumedFrom: 0,
          started: new Date().toISOString(),
          url: 'later:' + path,
          label: path,
          status: 'downloading',
          received: 45,
          total: 100,
          attempt: 1,
        });
      }),
    f10: () => editor.run(() => void mediaHeard(path)),
  },
  { when: 'always' },
);

function Status(props: { name: string }) {
  const state = () => mediaState(path);
  return (
    <View>
      <MediaChip />
      <Text>{jobs().map(status).join(' / ')}</Text>
      <Text>{props.name + '/file/' + (state()?.error ?? state()?.phase ?? 'unknown')}</Text>
      <Text>{props.name + '/job/' + (jobs()[0]?.done ?? '-')}</Text>
      <Text>{props.name + '/waiting/' + waiting().progress}</Text>
    </View>
  );
}
mount(() => (
  <View class="flex-1">
    <ScopeContext.Provider value={editor}>
      <Status name="editor" />
    </ScopeContext.Provider>
    <ScopeContext.Provider value={other}>
      <Status name="other" />
    </ScopeContext.Provider>
  </View>
));
