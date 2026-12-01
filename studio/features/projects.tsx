// Projects (FR1): every project this computer remembers, the one this window works on marked. Pressing another moves
// the window to it (its tabs, conversation and library); a new project starts empty under the MOGA home. Projects in the
// folders indexed in Settings are listed too; exporting copies this one into the first of them.
import { effect, Scroll, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { op, type ProjectEntry } from '../api';
import { info, showLauncher, switchProject, tell } from '../store';
import { loadPlugins } from './plugins';

const all = signal<ProjectEntry[]>([]);
const making = signal(false);
const opening = signal(false);
const openPath = signal('');
const newName = signal('');
const problem = signal('');

const load = () => op<ProjectEntry[]>('list_projects').then(all.set, () => all.set([]));
effect(() => {
  info(); // the list's opened order changes when a project opens
  void load();
});

export async function goTo(id: string) {
  await switchProject(id);
  await loadPlugins();
  await load();
}

function Row(props: { p: ProjectEntry }) {
  const p = props.p;
  const here = () => info()?.id === p.id;
  return (
    <Press
      onPress={() => (p.missing || here() ? undefined : void goTo(p.id))}
      selected={here()}
      disabled={p.missing}
      class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent selected:bg-secondary-container"
      accessibilityLabel={`${here() ? '当前工程' : '打开工程'} ${p.name}`}
      testID={`project-${p.id}`}
    >
      <View class="h-8 w-8 items-center justify-center rounded-(--radius) bg-surface-container-high">
        <Icon name={here() ? 'folder-open' : 'folder'} size={16} tone={here() ? 'primary' : 'muted-foreground'} />
      </View>
      <View class="flex-1 gap-(--space-1)">
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{p.name}</Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-1">
          {p.missing ? `文件夹不见了：${p.dir}` : here() ? `这个窗口正在用 · ${p.dir}` : p.found ? `在索引的文件夹里 · ${p.dir}` : p.dir}
        </Text>
      </View>
    </Press>
  );
}

export function ProjectsPane() {
  const create = async () => {
    const n = newName().trim();
    if (!n) return;
    try {
      const p = await op<ProjectEntry>('new_project', { name: n });
      making.set(false);
      newName.set('');
      problem.set('');
      await goTo(p.id);
    } catch (e) {
      problem.set((e as Error).message);
    }
  };
  const exportHere = async () => {
    try {
      const e = await op<ProjectEntry>('export_project', {});
      tell(`导出到 ${e.dir}`);
      await load();
    } catch (e) {
      tell((e as Error).message === 'say where to (to), or add a folder to index in Settings first' ? '先在设置里加一个工程文件夹' : (e as Error).message);
    }
  };
  const openDir = async () => {
    const d = openPath().trim();
    if (!d) return;
    try {
      const p = await op<ProjectEntry>('open_project', { dir: d });
      opening.set(false);
      openPath.set('');
      problem.set('');
      await goTo(p.id);
    } catch (e) {
      tell((e as Error).message);
    }
  };
  return (
    <View class="flex-1 gap-(--space-2)">
      <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
        <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          工程留在原来的文件夹里，这里只记着它们。点一个，这个窗口就换到那个工程。
        </Text>
        <IconButton icon="layout-template" label="回到启动页" size="sm" onPress={showLauncher} testID="project-launcher" />
        <IconButton icon="folder-input" label="打开工程文件夹" size="sm" onPress={() => opening.set(!opening())} testID="project-open" />
        <IconButton icon="arrow-up" label="导出这个工程到工程文件夹" size="sm" onPress={() => void exportHere()} testID="project-export" />
        <IconButton icon="folder-plus" label="新建工程" size="sm" onPress={() => making.set(!making())} testID="project-new" />
      </View>
      <If when={opening()}>
        <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
          <View class="flex-1">
            <TextField
              value={openPath()}
              onChange={openPath.set}
              onSubmit={() => void openDir()}
              autoFocus
              label="工程文件夹"
              placeholder="有 moga.json 的文件夹的路径"
              testID="project-path"
            />
          </View>
          <Button label="打开" size="sm" onPress={() => void openDir()} testID="project-open-go" />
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
                label="工程的名字"
                placeholder="比如：春季发布会"
                testID="project-name"
              />
            </View>
            <Button label="新建" size="sm" onPress={() => void create()} testID="project-create" />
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
