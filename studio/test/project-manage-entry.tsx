// Home's project menu in two windows, with the project operations answered from memory when F8 lets one through:
// project-manage-window.test.tsx checks a copy, a move and taking a project off the list stay in the window whose menu
// started them, wherever the focus goes meanwhile.
import { keymap, mount, signal, Text, View } from 'nsh';
import { launchNote, projectMenu } from '../features/launch-menus';
import { indexed } from '../features/home-nav';
import { focusScope, here, newScope } from '../scope';
import { AskFirst } from '../ui/ask';

const editor = newScope('editor');
const other = newScope('other');
const reload = signal('');
const calls = signal<string[]>([]);
const pending: (() => void)[] = [];
focusScope(editor);
indexed.set(['/films/elsewhere']);

const transport = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const match = String(url).match(/\/api\/ops\/(duplicate_project|move_project|forget_project|delete_project)$/);
  if (!match) return transport(url, init);
  const input = JSON.parse(String(init?.body));
  calls.set([...calls(), match[1] + '/' + JSON.stringify(input)]);
  const result = { id: 'p9999999999', name: input.name ?? 'Card', dir: '/films/x', openedAt: '', was: input.id, trashed: false };
  return new Promise((resolve) => pending.push(() => resolve(Response.json({ ok: true, result }))));
};

const card = { id: 'p0123456789', name: 'Card', dir: '/films/card', openedAt: '' };
function choose(testID: string) {
  const menu = editor.run(() => projectMenu(card, { enter: () => {}, reload: () => reload.set(here().win) }));
  const flat = menu.flatMap((entry) => (entry && 'submenu' in entry ? [entry, ...(entry.submenu as typeof menu)] : [entry]));
  const item = flat.find((entry) => entry && 'testID' in entry && entry.testID === testID + card.id);
  if (item && 'onSelect' in item) item.onSelect?.();
}

keymap.bind(
  {
    f6: () => focusScope(other),
    f8: () => pending.shift()?.(),
    f9: () => choose('project-menu-duplicate-'),
    f10: () => choose('project-menu-forget-'),
    f11: () => choose('project-menu-move-elsewhere-'),
  },
  { when: 'always' },
);

mount(() => (
  <View class="flex-1">
    <AskFirst />
    <Text class="tabular-nums">{'calls/' + calls().length}</Text>
    <Text>{calls().at(-1)}</Text>
    <Text>{'reload/' + reload()}</Text>
    <Text>{'editor note/' + (launchNote.of(editor)()?.text ?? '')}</Text>
    <Text>{'other note/' + (launchNote.of(other)()?.text ?? '')}</Text>
  </View>
));
