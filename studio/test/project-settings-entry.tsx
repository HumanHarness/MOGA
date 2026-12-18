import { keymap, mount, signal, Text, View } from 'nsh';
import { launchNote, projectMenu } from '../features/launch-menus';
import { openProjectSettings, ProjectSettingsDialog } from '../features/project-settings';
import { focusScope, here, newScope, ScopeContext } from '../scope';
import { clearProject, info } from '../store';
import { AskFirst } from '../ui/ask';

const editor = newScope('editor');
const other = newScope('other');
const shown = signal(editor);
const reload = signal('');
const calls = signal<string[]>([]);
const pending: ((ok: boolean) => void)[] = [];
function project(id: string) {
  clearProject(id);
  info.set({ id, dir: id, name: id, compositions: [], assets: [], langs: [], tokens: 0 });
}
for (const w of [editor, other]) w.run(() => project(w.win));
focusScope(editor);

const transport = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  // the colour section reads the project's colour management as the dialog opens: built-in, at once
  if (String(url).endsWith('/api/ops/project_colour')) return Response.json({ ok: true, result: { mode: 'built-in' } });
  const match = String(url).match(/\/p\/([^/]+)\/api\/ops\/(project_settings|rename_project)$/);
  if (!match) return transport(url, init);
  const input = JSON.parse(String(init?.body));
  const [, id, op] = match;
  calls.set([...calls(), [id, op, JSON.stringify(input)].join('/')]);
  const read = calls().length;
  const result = { dir: id, lang: 'en', name: input.name ?? 'read ' + read, about: input.about ?? 'about ' + read };
  return new Promise((resolve) => pending.push((ok) => resolve(Response.json(ok ? { ok, result } : { ok, error: 'Save failed' }))));
};

keymap.bind(
  {
    f5: () => shown().run(openProjectSettings),
    f6: () => {
      const w = shown() === editor ? other : editor;
      focusScope(w);
      shown.set(w);
    },
    f7: () => shown().run(() => project('replacement')),
    f8: () => pending.shift()?.(true),
    f9: () => pending.pop()?.(true),
    f10: () => pending.shift()?.(false),
    f11: () => {
      const card = { id: 'p0123456789', name: 'Card', dir: 'card', openedAt: '' };
      const menu = editor.run(() => projectMenu(card, { enter: () => {}, reload: () => reload.set(here().win) }));
      const item = menu.find((entry) => entry && 'testID' in entry && entry.testID === 'project-menu-rename-' + card.id);
      if (item && 'onSelect' in item) item.onSelect?.();
    },
  },
  { when: 'always' },
);

mount(() => (
  <View class="flex-1">
    <If
      when={shown() === editor}
      else={
        <ScopeContext.Provider value={other}>
          <ProjectSettingsDialog />
        </ScopeContext.Provider>
      }
    >
      <ScopeContext.Provider value={editor}>
        <ProjectSettingsDialog />
      </ScopeContext.Provider>
    </If>
    <AskFirst />
    <Text class="tabular-nums">{'calls/' + calls().length}</Text>
    <Text>{calls().at(-1)}</Text>
    <Text>{'editor/' + info.of(editor)()?.name}</Text>
    <Text>{'other/' + info.of(other)()?.name}</Text>
    <Text>{'reload/' + reload()}</Text>
    <Text>{'editor note/' + (launchNote.of(editor)()?.text ?? '')}</Text>
  </View>
));
