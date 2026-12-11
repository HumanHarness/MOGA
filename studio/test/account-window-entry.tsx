import { keymap, mount, signal, Text, View } from 'nsh';
import { AccountDialogs, Labeled, requireSignIn, signOut } from '../features/account';
import { Creator } from '../features/creator';
import { focusScope, here, newScope, ScopeContext } from '../scope';
import { clearProject, notice } from '../store';

const editor = newScope('editor');
const other = newScope('other');
const calls = signal<string[]>([]);
const next = signal('');
const held: (() => void)[] = [];
for (const w of [editor, other]) w.run(() => clearProject(w.win));
focusScope(editor);

const user = { id: 'user_di', name: 'Di' };
const answers: Record<string, unknown> = {
  hub_sign_in: {
    device_code: 'dev-1',
    user_code: 'MOGA-1001',
    verification_uri: 'https://example.com',
    verification_uri_complete: 'https://example.com/?c=1',
    interval: 1,
    expires_in: 60,
  },
  hub_sign_in_check: { user },
  hub_sign_out: { signedOut: true },
  hub_creator: { creator: true, since: '2026-12-11T00:00:00Z' },
  beta: { unlocked: false },
};
const transport = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const match = String(url).match(/\/p\/([^/]+)\/api\/ops\/(hub_\w+|beta)$/);
  if (!match) return transport(url, init);
  const [, id, op] = match;
  if (op !== 'beta') calls.set([...calls(), `${id}/${op}/${String(init?.body ?? '')}`]);
  // the check and the sign-out wait until the test lets them through, while another window has the focus
  if (op !== 'hub_sign_in' && op !== 'beta') await new Promise<void>((r) => held.push(r));
  return Response.json({ ok: true, result: answers[op] });
};

keymap.bind(
  {
    f5: () => editor.run(() => requireSignIn(() => next.set(here().win))),
    f6: () => focusScope(other),
    f7: () => editor.run(() => void signOut()),
    f8: () => held.shift()?.(),
  },
  { when: 'always' },
);

mount(() => (
  <View class="flex-1">
    <ScopeContext.Provider value={editor}>
      <AccountDialogs />
      <Creator Row={(p) => <View>{p.children}</View>} Labeled={Labeled} creator={() => false} reload={() => Promise.resolve()} />
    </ScopeContext.Provider>
    <Text class="tabular-nums">{'calls/' + calls().length}</Text>
    <Text>{calls().at(-1)}</Text>
    <Text>{'next/' + next()}</Text>
    <Text>{'editor notice/' + (notice.of(editor)()?.text ?? '')}</Text>
    <Text>{'other notice/' + (notice.of(other)()?.text ?? '')}</Text>
  </View>
));
