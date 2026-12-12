import { keymap, mount, signal, Text, View } from 'nsh';
import { openTeamFlow, TeamFlowDialog } from '../features/team-flow';
import { focusScope, newScope, ScopeContext } from '../scope';
import { errorNotice } from '../error-notice';
import { clearProject } from '../store';

const editor = newScope('editor');
const other = newScope('other');
const calls = signal<string[]>([]);
const held: (() => void)[] = [];
for (const w of [editor, other]) w.run(() => clearProject(w.win));
focusScope(editor);

const org = {
  id: 'org_1',
  name: 'Studio Di',
  owner: 'user_di',
  state: 'pending',
  plan: null,
  billing: null,
  seats: 0,
  taken: 1,
  used: 0,
  quota: 0,
  created: '2026-12-11T00:00:00Z',
  members: [{ id: 'user_di', name: 'Di', email: null, avatar: null, role: 'owner' }],
  invitations: [],
  checkout: null,
};
const transport = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const match = String(url).match(/\/p\/([^/]+)\/api\/ops\/(hub_\w+)$/);
  if (!match) return transport(url, init);
  const [, id, op] = match;
  calls.set([...calls(), `${id}/${op}/${String(init?.body ?? '')}`]);
  // the Hub answers once the test lets it, while another window has the focus
  await new Promise<void>((r) => held.push(r));
  if (String(init?.body).includes('Taken')) return Response.json({ ok: false, error: 'that name is taken' });
  return Response.json({ ok: true, result: org });
};

keymap.bind(
  {
    f5: () => editor.run(() => void openTeamFlow()),
    f6: () => focusScope(other),
    f7: () => editor.run(() => void openTeamFlow({ org: 'org_1' })),
    f8: () => held.shift()?.(),
  },
  { when: 'always' },
);

mount(() => (
  <View class="flex-1">
    <ScopeContext.Provider value={editor}>
      <TeamFlowDialog />
    </ScopeContext.Provider>
    <ScopeContext.Provider value={other}>
      <TeamFlowDialog />
    </ScopeContext.Provider>
    <Text>{calls().at(-1)}</Text>
    <Text>{'editor error/' + (errorNotice.of(editor)()?.text ?? '')}</Text>
    <Text>{'other error/' + (errorNotice.of(other)()?.text ?? '')}</Text>
  </View>
));
