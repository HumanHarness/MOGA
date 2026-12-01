// Assets: one browser over the library (compositions, assets, references, templates and judged marks) with folders,
// kind chips and a search across every folder. Pointing and judging happen on the timeline under the preview.
import { computed, effect, Image, Scroll, signal, Text, Video, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty } from '../ui/surface';
import { Icon, type IconName } from '../ui/icon';
import { IconButton } from '../ui/button';
import { Picker } from '../ui/select';
import { op, base, type Example } from '../api';
import { draftSkill, dragging, examples, info, mention, openTab, playhead, playing, quote, refresh, send, templates } from '../store';
import type { Ref } from '../api';

const seek = (t: number) => {
  playing.set(false);
  playhead.set(t);
};
import { SCOPE, where } from './describe';

function ExampleCard(props: { e: Example }) {
  const e = props.e;
  const naming = signal(false);
  const name = signal('');
  const watching = signal(false);
  const promote = async () => {
    await op('promote_example', { id: e.id, name: name().trim() });
    naming.set(false);
    await refresh();
  };
  return (
    <View
      class="flex-row gap-(--space-4) rounded-(--radius-lg) bg-card p-(--space-3)"
      {...dragProps(() => ({ kind: 'example', id: e.id, label: e.note }))}
      testID={`example-${e.verdict}`}
    >
      {/* the frame it was judged on; a stretch plays its clip in place, as it looked then */}
      <View class="w-28 self-start overflow-hidden rounded-(--radius) bg-muted" style={{ aspectRatio: 16 / 9 }}>
        <Press
          onPress={() => e.clip && watching.set(!watching())}
          accessibilityLabel={e.clip ? (watching() ? '停止播放片段' : '播放当时的片段') : '当时的画面'}
          testID={`example-media-${e.id}`}
          class="absolute inset-0 items-center justify-center"
        >
          {watching() && e.clip ? (
            <Video src={`${base()}/${e.clip}`} muted repeat class="absolute inset-0 h-full w-full" testID={`example-clip-${e.id}`} />
          ) : e.still ? (
            <Image src={`${base()}/${e.still}`} class="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <Icon name="film" tone="muted-foreground" />
          )}
          {e.clip && !watching() ? (
            <View class="absolute h-8 w-8 items-center justify-center rounded-(--radius-full) bg-primary">
              <Icon name="play" size={16} tone="primary-foreground" />
            </View>
          ) : null}
        </Press>
      </View>
      <View class="flex-1 gap-(--space-2)">
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          <Chip label={e.verdict === 'good' ? '正例' : '反例'} icon={e.verdict === 'good' ? 'thumbs-up' : 'thumbs-down'} tone={e.verdict} />
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {SCOPE[e.scope]} · {where(e)}
          </Text>
          {e.gone ? <Chip label="原素材已删除，留着当时的样子" icon="circle-exclamation-point" /> : null}
        </View>
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{e.note}</Text>
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          {e.verdict === 'bad' ? (
            e.guard ? (
              <Chip label={`规则 ${e.guard.rule} 已守住`} icon="shield-check" />
            ) : (
              <Button
                label="变成规则"
                icon="shield-check"
                variant="text"
                size="sm"
                onPress={() => send(`把这个反例变成能抓到它的规则`, 'lesson').then(() => quote({ kind: 'example', id: e.id }))}
              />
            )
          ) : e.promoted ? (
            <Chip label={`已复用为 ${e.promoted.asset ?? e.promoted.template}`} icon="layout-template" />
          ) : (
            <Button label="存成可复用" icon="layout-template" variant="text" size="sm" onPress={() => naming.set(true)} testID="promote" />
          )}
          <Button label="引用" icon="quote" variant="text" size="sm" onPress={() => quote({ kind: 'example', id: e.id })} />
          <If when={e.t !== undefined || e.from !== undefined}>
            <Button label="跳到" icon="play" variant="text" size="sm" onPress={() => seek(e.t ?? e.from ?? 0)} />
          </If>
        </View>
        <If when={naming()}>
          <View class="flex-row items-center gap-(--space-3)">
            <View class="flex-1">
              <TextField
                value={name()}
                onChange={name.set}
                onSubmit={promote}
                autoFocus
                label="正例的名字"
                placeholder="名字，比如 cardTrio"
                testID="promote-name"
              />
            </View>
            <Button label="保存" size="sm" onPress={promote} disabled={!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name())} />
          </View>
        </If>
      </View>
    </View>
  );
}

// ---- the library as one browser, like After Effects' Project panel: folders, then everything filed in them, of every
// kind. A click selects, a double click opens it in a tab; search and the kind chips look in every folder below.
type Kind = 'composition' | 'asset' | 'reference' | 'template' | 'skill' | 'example';
type Row = {
  kind: Kind;
  name: string;
  title: string;
  detail: string;
  folder: string;
  tags: string[];
  good?: number;
  bad?: number;
  verdict?: 'good' | 'bad';
  /** In another project (the 所有工程 view): 导入 copies it here. */
  project?: { id: string; name: string };
  /** A copy taken from another project. */
  from?: { project: string; projectName?: string; name: string };
  /** Other projects that copied it. */
  usedBy?: { project: string; projectName: string; as: string }[];
};
type Listing = {
  folder: string;
  folders: { path: string; name: string; items: number }[];
  items: Row[];
  counts: Record<Kind, number>;
};

const KIND_NAME: Record<Kind, string> = {
  composition: '合成',
  asset: '素材',
  reference: '参考',
  template: '模板',
  skill: '技能',
  example: '案例',
};
const KIND_ICON: Record<Kind, IconName> = {
  composition: 'clapperboard',
  asset: 'shapes',
  reference: 'video',
  template: 'layout-template',
  skill: 'slash',
  example: 'quote',
};

type Scope = 'here' | 'all' | 'shared';
const SCOPES: { id: Scope; label: string; icon: IconName }[] = [
  { id: 'here', label: '这个工程', icon: 'folder-open' },
  { id: 'all', label: '所有工程', icon: 'layers' },
  { id: 'shared', label: '别的工程在用', icon: 'folder-input' },
];
const scope = signal<Scope>('here');
const folder = signal('');
const kinds = signal<Kind[]>([]);
const query = signal('');
const listing = signal<Listing | null>(null);
const picked = signal<string | null>(null);
const making = signal(false);
const newName = signal('');
export async function browse() {
  listing.set(
    await op<Listing>('browse', {
      folder: folder(),
      scope: scope(),
      ...(kinds().length ? { kind: kinds() } : {}),
      ...(query().trim() ? { q: query().trim() } : {}),
    }),
  );
}
effect(() => {
  folder();
  scope();
  kinds();
  query();
  examples(); // re-read when anything is judged or changed
  templates();
  void browse();
});
let lastPress = 0;
const keyOf = (r: Row) => `${r.kind}:${r.name}`;
const enter = (f: string) => {
  folder.set(f);
  picked.set(null);
};

/** What a double click (or 打开) does: compositions, assets and references open in a tab; a mark opens its video. */
/** Puts a row into the conversation's message: a skill as the /skill it asks for, anything else as a reference. */
function cite(r: Row) {
  if (r.kind === 'skill') return draftSkill.set(r.name);
  const ref = refOf(r);
  if (ref) mention(ref);
}
/** What a row's own button does: open it in a tab, or for what has no tab (a template, a skill) cite it. */
const opens = (r: Row) => r.kind !== 'template' && r.kind !== 'skill';
function open(r: Row) {
  if (r.project) return void importRow(r);
  if (!opens(r)) return cite(r);
  if (r.kind === 'composition' || r.kind === 'asset' || r.kind === 'reference') openTab({ kind: r.kind, name: r.name });
  else if (r.kind === 'example') {
    const e = examples().find((x) => x.id === r.name);
    if (e?.reference) openTab({ kind: 'reference', name: e.reference });
    else if (e?.composition) openTab({ kind: 'composition', name: e.composition });
    else if (e?.asset) openTab({ kind: 'asset', name: e.asset });
    if (e && (e.t !== undefined || e.from !== undefined)) seek(e.t ?? e.from ?? 0);
  }
}
/** Copies another project's composition or asset into this one; the copy is this project's own from then on. */
const importing = signal('');
async function importRow(r: Row) {
  if (!r.project) return;
  importing.set(keyOf(r));
  try {
    const got = await op<{ name: string }>('import_item', { project: r.project.id, kind: r.kind, name: r.name });
    await refresh();
    await browse();
    if (r.kind === 'composition' || r.kind === 'asset') openTab({ kind: r.kind, name: got.name });
  } finally {
    importing.set('');
  }
}
async function moveRow(r: Row, to: string) {
  await op('move_to_folder', {
    folder: to,
    items: [{ kind: r.kind, name: r.name }],
  });
  await browse();
}
async function makeFolder() {
  const n = newName().trim();
  if (!n) return;
  await op('make_folder', { folder: folder() ? `${folder()}/${n}` : n });
  making.set(false);
  newName.set('');
  await browse();
}

/** Every folder, for "移动到…". */
const allFolders = signal<string[]>([]);
effect(() => {
  listing();
  void op<{ folders: { path: string }[] }>('browse', {
    folder: '',
    deep: false,
  }).then(async (top) => {
    const out: string[] = [];
    const walk = async (fs: { path: string }[]) => {
      for (const f of fs) {
        out.push(f.path);
        await walk((await op<Listing>('browse', { folder: f.path })).folders);
      }
    };
    await walk(top.folders);
    allFolders.set(out);
  });
});

function Crumbs() {
  const parts = computed(() => (folder() ? folder().split('/') : []));
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-1) px-(--space-4) pb-(--space-2)" testID="crumbs">
      <Press onPress={() => enter('')} class="rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent" accessibilityLabel="回到项目顶层">
        <Text class={`text-(length:--type-body-small) leading-(--type-body-small-line) ${folder() ? 'text-muted-foreground' : 'font-medium text-foreground'}`}>
          {info()?.name ?? '项目'}
        </Text>
      </Press>
      {parts().map((p, k) => (
        <>
          <Icon name="chevron-right" size={16} tone="muted-foreground" />
          <Press
            onPress={() =>
              enter(
                parts()
                  .slice(0, k + 1)
                  .join('/'),
              )
            }
            class="rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
            accessibilityLabel={`打开文件夹 ${p}`}
          >
            <Text
              class={`tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) ${k === parts().length - 1 ? 'font-medium text-foreground' : 'text-muted-foreground'}`}
            >
              {p}
            </Text>
          </Press>
        </>
      ))}
    </View>
  );
}

/** Dragging a row (or a mark) onto the conversation's composer references it there, as @ does. */
export const dragProps = (ref: () => Ref | null) => ({
  onPanStart: () => dragging.set(ref()),
  // the composer hears the release first; whatever was not dropped there is let go
  onPanEnd: () => setTimeout(() => dragging.set(null), 0),
});
const refOf = (r: Row): Ref | null =>
  r.project || r.kind === 'skill'
    ? null
    : r.kind === 'example'
      ? { kind: 'example', id: r.name, label: r.title }
      : { kind: r.kind, id: r.name, label: r.title };

function ItemRow(props: { r: Row }) {
  const r = props.r;
  const here = () => picked() === keyOf(r);
  return (
    <View
      class={`flex-row items-center gap-(--space-2) rounded-(--radius-lg) pr-(--space-2) ${dragging()?.id === r.name && dragging()?.kind === r.kind ? 'bg-primary/25' : here() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
      {...dragProps(() => refOf(r))}
      testID={`row-${r.kind}-${r.name}`}
    >
      <Press
        onPress={() => {
          // a second press on the same row soon after the first is a double click: open it
          const now = Date.now();
          if (picked() === keyOf(r) && now - lastPress < 400) open(r);
          lastPress = now;
          picked.set(keyOf(r));
        }}
        selected={here()}
        class="flex-1 flex-row items-center gap-(--space-3) rounded-(--radius-lg) py-(--space-2) pl-(--space-3)"
        accessibilityLabel={`${r.title}，${KIND_NAME[r.kind]}`}
        testID={`item-${r.kind}-${r.name}`}
      >
        <Icon name={KIND_ICON[r.kind]} size={20} tone={here() ? 'on-secondary-container' : 'primary'} />
        <View class="flex-1 gap-(--space-1)">
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{r.title}</Text>
          <Text class="tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {query() || kinds().length ? `${r.folder ? r.folder + ' · ' : ''}${r.detail}` : r.detail}
          </Text>
        </View>
      </Press>
      <If when={r.from}>
        <Chip label={`来自 ${r.from?.projectName ?? '别的工程'}`} icon="folder-input" />
      </If>
      <If when={r.usedBy?.length}>
        <Chip label={`${r.usedBy?.length} 处在用`} icon="layers" testID={`used-${r.kind}-${r.name}`} />
      </If>
      <If when={r.good}>
        <Chip label={`好 ${r.good}`} icon="thumbs-up" tone="good" />
      </If>
      <If when={r.bad}>
        <Chip label={`不好 ${r.bad}`} icon="thumbs-down" tone="bad" />
      </If>
      <If when={here() && !r.project}>
        <Picker
          icon="folder-input"
          label={`把 ${r.title} 移动到文件夹`}
          value={null}
          items={[{ value: '', title: '项目顶层' }, ...allFolders().map((f) => ({ value: f, title: f }))]}
          onChange={(to) => void moveRow(r, to)}
          testID={`move-${r.kind}-${r.name}`}
        />
      </If>
      {r.project ? (
        <Button
          label={importing() === keyOf(r) ? '导入中…' : '导入'}
          icon="folder-input"
          variant="tonal"
          size="sm"
          accessibilityLabel={`把 ${r.project.name} 的${KIND_NAME[r.kind]} ${r.title} 复制到这个工程`}
          disabled={!!importing()}
          onPress={() => void importRow(r)}
          testID={`import-${r.kind}-${r.name}`}
        />
      ) : (
        <>
          {/* the library never edits a film itself: cite it in the conversation and say what to do with it */}
          <IconButton
            icon="at-sign"
            label={`在对话里引用${KIND_NAME[r.kind]} ${r.title}`}
            size="sm"
            onPress={() => cite(r)}
            testID={`cite-${r.kind}-${r.name}`}
          />
          {opens(r) ? (
            <IconButton icon="app-window" label={`打开${KIND_NAME[r.kind]} ${r.title}`} size="sm" onPress={() => open(r)} testID={`open-${r.kind}-${r.name}`} />
          ) : null}
        </>
      )}
    </View>
  );
}

export function AssetsPane() {
  const counts = computed(() => listing()?.counts);
  const toggle = (k: Kind) => kinds.set(kinds().includes(k) ? kinds().filter((x) => x !== k) : [...kinds(), k]);
  return (
    <View class="flex-1">
      <View class="flex-row items-center gap-(--space-2) px-(--space-4) pb-(--space-2)">
        <View class="flex-1">
          <TextField value={query()} onChange={query.set} label="搜索" placeholder="名字、标签、说过的话，搜所有文件夹" testID="browse-search" />
        </View>
        <IconButton icon="folder-plus" label="新建文件夹" onPress={() => making.set(!making())} testID="new-folder" />
      </View>
      {/* which projects: this one, every project (to import from), or what of this one other projects use */}
      <View class="flex-row flex-wrap gap-(--space-2) px-(--space-4) pb-(--space-2)" testID="scopes">
        {SCOPES.map((x) => (
          <Chip label={x.label} icon={x.icon} selected={scope() === x.id} onPress={() => scope.set(x.id)} testID={`scope-${x.id}`} />
        ))}
      </View>
      {/* kinds as filter chips: none picked shows every kind */}
      <View class="flex-row flex-wrap gap-(--space-2) px-(--space-4) pb-(--space-2)" testID="kinds">
        {(['composition', 'asset', 'reference', 'template', 'skill', 'example'] as Kind[]).map((k) => (
          <Chip
            label={`${KIND_NAME[k]} ${counts()?.[k] ?? ''}`}
            icon={KIND_ICON[k]}
            selected={kinds().includes(k)}
            onPress={() => toggle(k)}
            testID={`kind-${k}`}
          />
        ))}
      </View>
      <Crumbs />
      <If when={making()}>
        <View class="flex-row items-center gap-(--space-2) px-(--space-4) pb-(--space-2)">
          <View class="flex-1">
            <TextField value={newName()} onChange={newName.set} onSubmit={makeFolder} autoFocus label="文件夹名" placeholder="比如 片头" testID="folder-name" />
          </View>
          <Button label="建好" icon="check" size="sm" onPress={makeFolder} testID="folder-create" />
        </View>
      </If>
      <Scroll class="flex-1" contentClass="gap-(--space-1) px-(--space-2) pb-(--space-4)" testID="browser">
        <If when={folder() && !query() && !kinds().length}>
          <Press
            onPress={() => enter(folder().includes('/') ? folder().slice(0, folder().lastIndexOf('/')) : '')}
            class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent"
            accessibilityLabel="上一层"
          >
            <Icon name="arrow-up" size={20} tone="muted-foreground" />
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">上一层</Text>
          </Press>
        </If>
        {(listing()?.folders ?? []).map((f) => (
          <Press
            onPress={() => enter(f.path)}
            class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent"
            accessibilityLabel={`打开文件夹 ${f.name}`}
            testID={`folder-${f.path}`}
          >
            <Icon name="folder" size={20} tone="primary" />
            <View class="flex-1">
              <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{f.name}</Text>
            </View>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{String(f.items)}</Text>
          </Press>
        ))}
        {/* marks keep their richer card (the clip plays in place); everything else is a row */}
        {(listing()?.items ?? []).map((r) => {
          const e = r.kind === 'example' ? examples().find((x) => x.id === r.name) : undefined;
          return e ? <ExampleCard e={e} /> : <ItemRow r={r} />;
        })}
        <If when={listing() && !listing()!.folders.length && !listing()!.items.length}>
          <Empty
            icon="folder"
            title={query() ? '没有找到' : scope() === 'shared' ? '还没有别的工程用这里的东西' : folder() ? '这个文件夹是空的' : '这个工程还是空的'}
            body={
              query()
                ? '换个词，或者少选几种类型。'
                : scope() === 'shared'
                  ? '别的工程导入这里的合成或素材后，会列在这里。'
                  : folder()
                    ? '选中一项，用“移动到”放进来。'
                    : '在「所有工程」里可以把别的工程的合成和素材导进来。'
            }
          />
        </If>
      </Scroll>
    </View>
  );
}
