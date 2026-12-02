// Projects (FR1): every project this computer remembers, the one this window works on marked. Pressing another opens
// it in a window of its own (or brings its window forward: every project is a window); on the web, where there is one
// window, the window moves to it. A new project starts empty under the MOGA home. Projects in the
// folders indexed in Settings are listed too; exporting copies this one into the first of them. A project also goes
// out as one .moga file (saved beside the renders on the desktop, downloaded on the web) and a .moga file opens as a
// new project, so a project moves between the desktop app and the web version either way.
import { Picker as Files, Scroll, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { op, WEB, type ProjectEntry } from '../api';
import { base64 } from './assets';
import { download, reveal } from './export';
import { info, showLauncher, switchProject, tell } from '../store';
import { loadPlugins } from './plugins';
import { t as tr } from 'nsh/i18n';
import { here, perScope, scoped, scopeEffect } from '../scope';
import { spot } from '../ui/spot';
import { moved, openProject, windowOf } from '../windows';

const all = scoped<ProjectEntry[]>([]);
const making = scoped(false);
const opening = scoped(false);
const openPath = scoped('');
const newName = scoped('');
const problem = scoped('');
/** The panel's guide is done: what its demo opened or typed goes. */
export function resetProjects() {
  making.set(false);
  opening.set(false);
  newName.set('');
  openPath.set('');
  problem.set('');
}

const asked = perScope(() => ({ n: 0 }));
/** Lists the projects; only the newest ask's answer is kept (an older one, from the server the window started with
 * before the one in Storage was read, can land after it). */
const load = () => {
  const set = all.set;
  const own = asked();
  const n = ++own.n;
  return op<ProjectEntry[]>('list_projects').then(
    (r) => n === own.n && set(r),
    () => n === own.n && set([]),
  );
};
scopeEffect(() => {
  info(); // the list's opened order changes when a project opens
  void load();
});

/** Moves this window to a project (its start screen does): its tabs, conversation and library are that project's. */
export async function goTo(id: string) {
  const w = here();
  // a project open in another window is not opened twice: that window comes forward, and this one stays as it was
  const other = windowOf(id);
  if (other && other !== w) return void (await openProject(id));
  await switchProject(id);
  moved();
  await w.run(loadPlugins);
  await w.run(load);
}
/** Opens a project from the list: in its own window. */
const opens = (id: string) => openProject(id).then(() => undefined);

function Row(props: { p: ProjectEntry }) {
  const p = props.p;
  const current = () => info()?.id === p.id;
  return (
    <Press
      // the guide points at the project this window works on
      ref={spot(current() ? 'project-current' : undefined)}
      onPress={() => (p.missing || current() ? undefined : void opens(p.id))}
      selected={current()}
      disabled={p.missing}
      class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent selected:bg-secondary-container"
      accessibilityLabel={current() ? tr('projects.current', { name: p.name }) : tr('projects.open_one', { name: p.name })}
      testID={`project-${p.id}`}
    >
      <View class="h-8 w-8 items-center justify-center rounded-(--radius) bg-surface-container-high">
        <Icon name={current() ? 'folder-open' : 'folder'} size={16} tone={current() ? 'primary' : 'muted-foreground'} />
      </View>
      <View class="flex-1 gap-(--space-1)">
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{p.name}</Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-1">
          {p.missing
            ? tr('projects.missing', { dir: p.dir })
            : current()
              ? tr('projects.in_use', { dir: p.dir })
              : p.found
                ? tr('projects.found', { dir: p.dir })
                : p.dir}
        </Text>
      </View>
    </Press>
  );
}

export function ProjectsPane() {
  const create = async () => {
    const n = newName().trim();
    if (!n) return;
    const w = here();
    try {
      const p = await op<ProjectEntry>('new_project', { name: n });
      w.run(() => {
        making.set(false);
        newName.set('');
        problem.set('');
      });
      await opens(p.id);
      await w.run(load);
    } catch (e) {
      w.run(() => problem.set((e as Error).message));
    }
  };
  const exportHere = async () => {
    const w = here();
    try {
      const e = await op<ProjectEntry>('export_project', {});
      w.run(() => tell(tr('projects.exported', { dir: e.dir })));
      await w.run(load);
    } catch (e) {
      w.run(() =>
        tell((e as Error).message === 'say where to (to), or add a folder to index in Settings first' ? tr('projects.add_folder_first') : (e as Error).message),
      );
    }
  };
  const packHere = async () => {
    const w = here();
    try {
      const r = await op<{ file: string }>('pack_project', {});
      const name = r.file.split(/[\\/]/).pop()!;
      if (WEB) {
        await w.run(() => download(r.file, name));
        w.run(() => tell(tr('projects.packed_web', { file: name })));
      } else w.run(() => tell(tr('projects.packed', { file: name }), { label: tr('export.show'), run: () => void reveal(r.file) }));
    } catch (e) {
      w.run(() => tell((e as Error).message));
    }
  };
  const openPackFile = async () => {
    const w = here();
    const [f] = await Files.pickFiles({ filters: [{ name: tr('projects.pack_filter'), extensions: ['moga', 'zip'] }] });
    if (!f) return;
    if (!f.file) return w.run(() => tell(tr('projects.pack_too_large', { name: f.name })));
    try {
      const data = base64(new Uint8Array(await f.file.arrayBuffer()));
      const p = await op<ProjectEntry>('open_pack', { data }, w);
      const s = await openProject(p.id);
      s.run(() => tell(tr('projects.pack_opened', { name: p.name })));
    } catch (e) {
      w.run(() => tell((e as Error).message));
    }
  };
  const openDir = async () => {
    const d = openPath().trim();
    if (!d) return;
    const w = here();
    try {
      const p = await op<ProjectEntry>('open_project', { dir: d });
      w.run(() => {
        opening.set(false);
        openPath.set('');
        problem.set('');
      });
      await opens(p.id);
    } catch (e) {
      w.run(() => tell((e as Error).message));
    }
  };
  return (
    <View class="flex-1 gap-(--space-2)">
      <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
        <View class="flex-1" />
        <IconButton icon="layout-template" label={tr('projects.launcher')} size="sm" onPress={showLauncher} testID="project-launcher" />
        <IconButton icon="folder-input" label={tr('projects.open_folder')} size="sm" onPress={() => opening.set(!opening())} testID="project-open" />
        <IconButton icon="box" label={tr('projects.open_pack')} size="sm" onPress={() => void openPackFile()} testID="project-open-pack" />
        <IconButton icon="download" label={tr('projects.pack')} size="sm" onPress={() => void packHere()} testID="project-pack" />
        <IconButton icon="arrow-up" label={tr('projects.export')} size="sm" onPress={() => void exportHere()} testID="project-export" />
        <IconButton icon="folder-plus" label={tr('projects.new')} size="sm" onPress={() => making.set(!making())} testID="project-new" />
      </View>
      <If when={opening()}>
        <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
          <View class="flex-1">
            <TextField
              value={openPath()}
              onChange={openPath.set}
              onSubmit={() => void openDir()}
              autoFocus
              label={tr('projects.folder')}
              placeholder={tr('projects.folder_placeholder')}
              testID="project-path"
            />
          </View>
          <Button label={tr('projects.open')} size="sm" onPress={() => void openDir()} testID="project-open-go" />
        </View>
      </If>
      <If when={making()}>
        <View class="gap-(--space-1) px-(--space-4)">
          <View class="flex-row items-center gap-(--space-2)">
            <View class="flex-1">
              <TextField
                value={newName()}
                onChange={newName.set}
                onSubmit={() => void create()}
                autoFocus
                label={tr('projects.name')}
                placeholder={tr('projects.name_placeholder')}
                testID="project-name"
              />
            </View>
            <Button label={tr('format.create')} size="sm" onPress={() => void create()} testID="project-create" />
          </View>
          <If when={problem()}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text>
          </If>
        </View>
      </If>
      <Scroll class="flex-1" contentClass="gap-(--space-1) px-(--space-2) pb-(--space-4)" testID="projects">
        {all().map((p) => (
          <Row p={p} />
        ))}
      </Scroll>
    </View>
  );
}
