import { keymap, mount, signal, Text, View } from 'nsh';
import { PublicShareDialog, sharePublicly } from '../features/public-share';
import { focusScope, newScope, ScopeContext } from '../scope';
import { clearProject } from '../store';

const editor = newScope('editor');
const other = newScope('other');
const calls = signal<string[]>([]);
for (const w of [editor, other]) w.run(() => clearProject(w.win));
focusScope(editor);

// a link paused by its organization's policy, and one MOGA took down, as the Hub answers them (hub/shares.ts)
const base = { shared: true, url: 'https://app.trymoga.app/s/sh_1', include: ['chats'], allow_copy: true, views: 3 };
const answers: Record<string, unknown> = {
  pj_policy: { ...base, project: 'pj_policy', allowed: false, reason: 'policy', error: 'no', state: 'paused' },
  pj_down: { ...base, project: 'pj_down', allowed: true, by: 'members', state: 'taken_down', taken_down: 'a copyright claim' },
};
const transport = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const match = String(url).match(/\/p\/([^/]+)\/api\/ops\/(cloud_share_info)$/);
  if (!match) return transport(url, init);
  const [, id, op] = match;
  calls.set([...calls(), `${id}/${op}/${String(init?.body ?? '')}`]);
  const { id: project } = JSON.parse(String(init?.body ?? '{}')) as { id: string };
  return Response.json({ ok: true, result: answers[project] });
};

keymap.bind(
  {
    f5: () => editor.run(() => sharePublicly('pj_policy')),
    f6: () => editor.run(() => sharePublicly('pj_down')),
  },
  { when: 'always' },
);

mount(() => (
  <View class="flex-1">
    <ScopeContext.Provider value={editor}>
      <PublicShareDialog />
    </ScopeContext.Provider>
    <Text>{calls().at(-1)}</Text>
  </View>
));
