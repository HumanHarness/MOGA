// Assets: one browser over the library (compositions, 素材 of every kind, skills) with folders, kind chips and a search
// across every folder; + brings files in. Pointing and judging happen on the timeline under the preview.
import { computed, effect, Image, Picker as Files, Scroll, signal, Storage, Text, Video, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty } from '../ui/surface';
import { Enter } from '../ui/motion';
import { Icon, type IconName } from '../ui/icon';
import { IconButton } from '../ui/button';
import { Picker } from '../ui/select';
import { op, base, type Example } from '../api';
import { draftSkill, dragging, examples, info, mention, openTab, playhead, playing, quote, refresh, send, tell, templates, unmention } from '../store';
import type { Ref } from '../api';
import { isOpen, openSide } from '../panels';
import { sounding, toggleSound } from './listen';
import { concentric } from '../ui/shape';
import { Segmented } from '../ui/tabs';

const seek = (t: number) => {
  playing.set(false);
  playhead.set(t);
};
import { SCOPE, where } from './describe';
import { spot } from '../ui/spot';

/** The frame a mark was judged on; a stretch plays its clip in place, as it looked then. */
export function ExampleMedia(props: { e: Example; class: string }) {
  const e = props.e;
  const watching = signal(false);
  return (
    <View class={`${props.class} self-start overflow-hidden rounded-(--radius) bg-muted`} style={{ aspectRatio: 16 / 9 }}>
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
  );
}

/** A good / bad mark: the frame it was judged on (a stretch plays its clip as it looked then), what was said, and what
 * to do with it. */
export function ExampleCard(props: { e: Example }) {
  const e = props.e;

  return (
    <View
      class="flex-row gap-(--space-4) rounded-(--radius-lg) bg-card p-(--space-3)"
      {...dragProps(() => ({ kind: 'example', id: e.id, label: e.note }))}
      testID={`example-${e.verdict}`}
    >
      <ExampleMedia e={e} class="w-28" />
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
          ) : null}
          <Button
            label="引用"
            icon="quote"
            variant="text"
            size="sm"
            onPress={() => {
              quote({ kind: 'example', id: e.id });
              tell('这条案例引用进了对话框');
            }}
          />
          <If when={e.t !== undefined || e.from !== undefined}>
            <Button label="跳到" icon="play" variant="text" size="sm" onPress={() => seek(e.t ?? e.from ?? 0)} />
          </If>
        </View>
      </View>
    </View>
  );
}

// ---- the library as one browser, like After Effects' Project panel: folders, then everything filed in them, of every
// kind. A click selects, a double click opens it in a tab; search and the kind chips look in every folder below.
type Kind = 'composition' | 'asset' | 'reference' | 'media' | 'codebase' | 'code' | 'site' | 'template' | 'skill' | 'example';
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
  media?: Media;
  /** A composition's or a video's length (s). */
  duration?: number;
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

// what a person sees: 合成, 素材 and 技能 (projects have their own panel). A video brought in to learn from is a video
// 素材, and the product's own source folder (a codebase, linked where it is) is a 代码 素材; templates and judged examples stay underneath (the agent reads them), out of the browser
type Media = 'motion' | 'video' | 'image' | 'audio' | 'subtitle' | 'code' | 'web';
const SHOWN: Kind[] = ['composition', 'asset', 'skill'];
const MEDIA: { id: Media; label: string; icon: IconName }[] = [
  { id: 'motion', label: '动效', icon: 'component' },
  { id: 'video', label: '视频', icon: 'video' },
  { id: 'image', label: '图片', icon: 'image' },
  { id: 'audio', label: '音频', icon: 'mic' },
  { id: 'subtitle', label: '字幕', icon: 'type' },
  { id: 'code', label: '代码', icon: 'folder-code' },
  { id: 'web', label: '网站', icon: 'globe' },
];
const media = signal<Media[]>([]);
/** A row's icon: a 素材 by what it is (a sound, a picture), anything else by its kind. */
const iconOf = (r: Row): IconName => (r.kind === 'media' && r.media ? (MEDIA.find((m) => m.id === r.media)?.icon ?? KIND_ICON.media) : KIND_ICON[r.kind]);
const KIND_NAME: Record<Kind, string> = {
  composition: '合成',
  asset: '素材',
  reference: '素材',
  media: '素材',
  codebase: '代码库',
  code: '代码文件',
  site: '网站',
  template: '模板',
  skill: '技能',
  example: '案例',
};
const KIND_ICON: Record<Kind, IconName> = {
  composition: 'clapperboard',
  asset: 'shapes',
  reference: 'video',
  media: 'image',
  codebase: 'folder-code',
  code: 'file-code',
  site: 'globe',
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
// the rows picked: a click picks one, Shift or ⌘ click adds or takes one away
const picked = signal<string[]>([]);
/** What the library shows and what is picked in it, for the guide to see a person pick or bring in a file. */
export const libraryRows = () => listing()?.items ?? [];
const making = signal(false);
const newName = signal('');
export async function browse() {
  listing.set(
    await op<Listing>('browse', {
      folder: folder(),
      scope: scope(),
      // 素材 covers the videos brought in to learn from, and the product's codebases, too
      kind: (kinds().length ? kinds() : SHOWN).flatMap((k) => (k === 'asset' ? ['asset', 'reference', 'media', 'codebase', 'site'] : [k])),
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
/** Bytes as base64, a chunk at a time (a long argument list would overflow the stack). */
function base64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
/** What a file became in the project (import_file's answer): media of a kind, an asset, a skill. */
export type Imported = { kind: 'video' | 'image' | 'audio' | 'subtitle' | 'asset' | 'skill'; name: string; path: string };
/** What an imported file is, as a reference a message can take along (a skill goes as /name instead). */
export const refOfImport = (x: Imported): Ref =>
  x.kind === 'asset'
    ? { kind: 'asset', id: x.name, label: x.name }
    : x.kind === 'video'
      ? { kind: 'reference', id: x.path, label: x.name }
      : { kind: 'media', id: x.path, label: x.name };
/** Brings files into the project, each by what it is (the server decides): media, an asset definition, a skill. */
export async function importFiles(files: { name: string; file: File | null }[]): Promise<Imported[]> {
  const done: string[] = [];
  const got: Imported[] = [];
  for (const f of files) {
    if (!f.file) {
      tell(`${f.name} 太大，没有导入`);
      continue;
    }
    try {
      got.push(await op<Imported>('import_file', { name: f.name, data: base64(new Uint8Array(await f.file.arrayBuffer())) }));
      done.push(f.name);
    } catch (e) {
      tell(`${f.name}：${(e as Error).message}`);
    }
  }
  if (done.length) tell(`导入了 ${done.join('、')}`);
  await refresh();
  await browse();
  return got;
}
/** A file the guide lets go over the library: brought in by its bytes, as a dropped file on the web is. */
export const importBytes = (name: string, bytes: Uint8Array) =>
  importFiles([{ name, file: { arrayBuffer: async () => bytes.buffer as ArrayBuffer } as unknown as File }]);
/** Files dropped from this computer: the server copies each from where it is. */
export async function importPaths(uris: string[]): Promise<Imported[]> {
  const done: string[] = [];
  const got: Imported[] = [];
  for (const u of uris) {
    const p = decodeURIComponent(u.replace(/^file:\/\//, ''));
    const name = p.split('/').pop() ?? p;
    try {
      got.push(await op<Imported>('import_file', { path: p }));
      done.push(name);
    } catch (e) {
      tell(`${name}：${(e as Error).message}`);
    }
  }
  if (done.length) tell(`导入了 ${done.join('、')}`);
  await refresh();
  await browse();
  return got;
}
/** Files picked from the computer come into the project; what each became. */
export async function importPicked(): Promise<Imported[]> {
  const files = await Files.pickFiles({
    multiple: true,
    filters: [
      {
        name: '素材和技能',
        extensions: [
          'mp4',
          'mov',
          'webm',
          'm4v',
          'mkv',
          'png',
          'jpg',
          'jpeg',
          'gif',
          'webp',
          'svg',
          'avif',
          'mp3',
          'wav',
          'm4a',
          'aac',
          'ogg',
          'flac',
          'srt',
          'vtt',
          'ass',
          'json',
          'md',
        ],
      },
    ],
  });
  return files.length ? importFiles(files) : [];
}
/** The product's source, a folder linked where it is (never copied) or a Git repository cloned: @ then reaches its
 * files and folders, its components and design tokens.
 * A folder dropped on the library is linked the same way. */
const linking = signal(false);
const codePath = signal('');
async function linkCodebase() {
  const p = codePath().trim();
  if (!p) return;
  try {
    // a repository is cloned, a folder linked where it is; any other web address is a site to take the look from
    const repo =
      /^(ssh:\/\/|git@)/.test(p) ||
      /^https?:\/\/(www\.)?(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/[^/]+\/[^/]+/.test(p) ||
      /^https?:\/\/.+\.git\/?$/.test(p);
    if (/^https?:\/\//.test(p) && !repo) {
      tell(`正在打开 ${p}，截图并读取它的设计风格…`);
      const w = await op<{ name: string; title: string }>('add_site', { url: p });
      tell(`加入了网站 ${w.title || w.name}，在对话里 @${w.name} 就能照它的风格做`);
    } else {
      if (repo) tell(`正在克隆 ${p}…`);
      const c = await op<{ name: string; files: number }>('link_codebase', repo ? { url: p } : { path: p });
      tell(`链接了代码库 ${c.name}（${c.files} 个文件），在对话里 @ 文件名就能引用`);
    }
    linking.set(false);
    codePath.set('');
  } catch (e) {
    tell((e as Error).message);
  }
  await browse();
}
const keyOf = (r: Row) => `${r.kind}:${r.name}`;
const enter = (f: string) => {
  folder.set(f);
  picked.set([]);
};

/** What a double click (or 打开) does: compositions, assets and references open in a tab; a mark opens its video. */
/** Puts a row into the conversation's message: a skill as the /skill it asks for, anything else as a reference. */
function cite(r: Row, quiet = false) {
  const ref = r.kind === 'skill' ? null : refOf(r);
  if (r.kind === 'skill') draftSkill.set(r.name);
  else if (ref) mention(ref);
  else return;
  if (!quiet) said(r.kind === 'skill' ? `对话框里用上了 /${r.name}` : `在对话框里引用了 ${r.title}`, ref ? [ref] : [], r.kind === 'skill');
}
/** The snack bar after citing: what went where, and a step on (to the conversation when it is not showing, else undo). */
function said(text: string, refs: Ref[], skill = false) {
  if (!isOpen('chat')) return tell(text, { label: '去看看', run: () => openSide('chat') });
  tell(text, { label: '撤回', run: () => (skill ? draftSkill.set('') : refs.forEach(unmention)) });
}
/** What a row's own button does: open it in a tab, or for what has no tab (a template, a skill) cite it. */
const opens = (r: Row) =>
  r.kind !== 'template' &&
  r.kind !== 'skill' &&
  r.kind !== 'codebase' &&
  r.kind !== 'site' &&
  (r.kind !== 'media' || r.media === 'image' || r.media === 'audio');
function open(r: Row) {
  if (r.project) return void importRow(r);
  if (!opens(r)) return cite(r);
  if (r.kind === 'composition' || r.kind === 'asset' || r.kind === 'reference' || r.kind === 'media') openTab({ kind: r.kind, name: r.name });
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
    tell(`把 ${r.title} 复制进了这个工程`);
  } finally {
    importing.set('');
  }
}
async function moveRows(rows: Row[], to: string) {
  await op('move_to_folder', { folder: to, items: rows.map((r) => ({ kind: r.kind, name: r.name })) });
  picked.set([]);
  tell(`${rows.length} 个移到了${to || '项目顶层'}`, { label: '去看看', run: () => enter(to) });
  await browse();
}
/** The picked rows still listed here. */
const pickedRows = () => (listing()?.items ?? []).filter((r) => picked().includes(keyOf(r)));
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

/** The far-right column of a row that can be seen or heard: a picture's thumbnail (a press opens it), or a filled
 * play button, which plays a sound in place and opens a video in its tab, playing. */
function RowMedia(props: { r: Row }) {
  const r = props.r;
  if (r.project) return null;
  if (r.kind === 'media' && r.media === 'image')
    return (
      <Press
        onPress={() => open(r)}
        accessibilityLabel={`看 ${r.title}`}
        class="h-10 w-14 overflow-hidden rounded-(--radius-sm) bg-muted"
        testID={`thumb-${r.name}`}
      >
        <Image src={`${base()}/${r.name}`} class="h-full w-full object-cover" />
      </Press>
    );
  const sound = r.kind === 'media' && r.media === 'audio';
  if (!sound && r.kind !== 'reference') return null;
  const on = () => sound && sounding() === r.name;
  return (
    <Press
      onPress={() => {
        if (sound) return toggleSound(r.name);
        open(r);
        playing.set(true);
      }}
      accessibilityLabel={on() ? `暂停 ${r.title}` : `播放 ${r.title}`}
      class="h-10 w-10 items-center justify-center rounded-(--radius-full) bg-primary hover:bg-primary/90"
      testID={`play-${r.kind}-${r.name}`}
    >
      <Icon name={on() ? 'pause' : 'play'} size={20} tone="primary-foreground" />
    </Press>
  );
}

function ItemRow(props: { r: Row }) {
  const r = props.r;
  const here = () => picked().includes(keyOf(r));
  return (
    <View
      class={`flex-row items-center gap-(--space-2) rounded-(--radius-lg) pr-(--space-2) ${dragging()?.id === r.name && dragging()?.kind === r.kind ? 'bg-primary/25' : here() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
      {...dragProps(() => refOf(r))}
      testID={`row-${r.kind}-${r.name}`}
    >
      <View
        onPress={(e) => {
          const k = keyOf(r);
          // Shift or ⌘ adds the row to what is picked, or takes it away; a double click opens it
          if (e.modifiers?.shift || e.modifiers?.platform) return picked.set(here() ? picked().filter((x) => x !== k) : [...picked(), k]);
          if (e.clickCount >= 2) return open(r);
          picked.set([k]);
        }}
        role="button"
        ref={spot(`item-${r.kind}-${r.name}`, () => () => picked.set([keyOf(r)]))}
        class="flex-1 flex-row items-center gap-(--space-3) rounded-(--radius-lg) py-(--space-2) pl-(--space-3)"
        accessibilityLabel={`${r.title}，${KIND_NAME[r.kind]}`}
        testID={`item-${r.kind}-${r.name}`}
      >
        <Icon name={iconOf(r)} size={20} tone={here() ? 'on-secondary-container' : 'primary'} />
        <View class="flex-1 gap-(--space-1)">
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{r.title}</Text>
          <Text class="tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {query() || kinds().length ? `${r.folder ? r.folder + ' · ' : ''}${r.detail}` : r.detail}
          </Text>
        </View>
      </View>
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
      <If when={here() && picked().length === 1 && !r.project}>
        <Picker
          icon="folder-input"
          label={`把 ${r.title} 移动到文件夹`}
          value={null}
          items={[{ value: '', title: '项目顶层' }, ...allFolders().map((f) => ({ value: f, title: f }))]}
          onChange={(to) => void moveRows([r], to)}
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
      <RowMedia r={r} />
    </View>
  );
}

// ---- the library as a grid of cards (the default) or as rows: a card is a 16:9 picture of the thing (a picture's own
// file, a frame of a composition, an asset or a video) or its kind's icon, with its title and what it is under it
type View_ = 'grid' | 'list';
const view = signal<View_>('grid');
void Storage.getItem('moga.library-view').then((v) => (v === 'grid' || v === 'list') && view.set(v));
const setView = (v: View_) => {
  view.set(v);
  void Storage.setItem('moga.library-view', v);
};
/** Frames asked for once per row and kept: its URL, '' when it has none. */
const frames = signal<Record<string, string>>({});
const asked = new Set<string>();
function frameOf(r: Row): string {
  if (r.kind === 'media' && r.media === 'image') return `${base()}/${r.name}`;
  const k = keyOf(r);
  const got = frames()[k];
  if (got !== undefined || r.project || asked.has(k)) return got ?? '';
  if (r.kind !== 'composition' && r.kind !== 'asset' && r.kind !== 'reference') return '';
  asked.add(k);
  // rendered frames live under out/, which the server hands out as /files/
  const keep = (file?: string) => frames.set({ ...frames(), [k]: file ? `${base()}/files/${file.replace(/^out\//, '')}` : '' });
  // a frame part way in, where something is usually on screen
  const t = r.duration ? +(r.duration * 0.4).toFixed(2) : 1;
  (r.kind === 'reference'
    ? op<{ file: string }>('reference_frame', { reference: r.name, t })
    : op<{ file: string }[]>('still', { [r.kind]: r.name, t: [t] }).then((x) => x[0])
  )
    .then((f) => keep(f?.file))
    .catch(() => keep());
  return '';
}
/** The card's inset and the picture's corner, concentric with the card's. */
const CARD_PAD = 'space-3';
const PICTURE_RADIUS = concentric('radius-lg', CARD_PAD);
/** The narrowest a card gets before the grid drops a column. */
const CARD_MIN = 168;

function ItemCard(props: { r: Row; width: number }) {
  const r = props.r;
  const here = () => picked().includes(keyOf(r));
  const sound = r.kind === 'media' && r.media === 'audio';
  const plays = sound || r.kind === 'reference';
  const on = () => sound && sounding() === r.name;
  return (
    <View
      class={`gap-(--space-2) rounded-(--radius-lg) p-(--space-3) ${dragging()?.id === r.name && dragging()?.kind === r.kind ? 'bg-primary/25' : here() ? 'bg-secondary-container' : 'bg-surface-container-high hover:bg-surface-container-highest'}`}
      style={{ width: props.width }}
      {...dragProps(() => refOf(r))}
      testID={`card-${r.kind}-${r.name}`}
    >
      <View
        role="button"
        onPress={(e) => {
          const k = keyOf(r);
          // Shift or ⌘ adds it to what is picked; a plain press picks it and opens it to look at or play
          if (e.modifiers?.shift || e.modifiers?.platform) return picked.set(here() ? picked().filter((x) => x !== k) : [...picked(), k]);
          picked.set([k]);
          if (sound) return toggleSound(r.name);
          open(r);
          if (r.kind === 'reference') playing.set(true);
        }}
        accessibilityLabel={`${plays ? (on() ? '暂停' : '播放') : '打开'} ${r.title}`}
        class="items-center justify-center overflow-hidden bg-surface-container-lowest"
        style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
        testID={`card-open-${r.kind}-${r.name}`}
      >
        {frameOf(r) ? (
          <Image src={frameOf(r)} class="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <Icon name={iconOf(r)} size={24} tone="muted-foreground" />
        )}
        {plays ? (
          <View class="absolute right-(--space-3) bottom-(--space-3) h-10 w-10 items-center justify-center rounded-(--radius-full) bg-primary">
            <Icon name={on() ? 'pause' : 'play'} size={20} tone="primary-foreground" />
          </View>
        ) : null}
      </View>
      <View class="flex-row items-center gap-(--space-2)">
        <Icon name={iconOf(r)} size={16} tone={here() ? 'on-secondary-container' : 'primary'} />
        <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{r.title}</Text>
        {r.project ? null : (
          <IconButton
            icon="at-sign"
            label={`在对话里引用${KIND_NAME[r.kind]} ${r.title}`}
            size="sm"
            onPress={() => cite(r)}
            testID={`cite-${r.kind}-${r.name}`}
          />
        )}
      </View>
      <Text class="tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
        {r.detail.replace(/^(合成|素材|技能|模板) · /, '')}
      </Text>
      <If when={r.good || r.bad || r.project}>
        <View class="flex-row flex-wrap gap-(--space-2)">
          <If when={r.good}>
            <Chip label={`好 ${r.good}`} icon="thumbs-up" tone="good" />
          </If>
          <If when={r.bad}>
            <Chip label={`不好 ${r.bad}`} icon="thumbs-down" tone="bad" />
          </If>
          <If when={r.project}>
            <Button
              label={importing() === keyOf(r) ? '导入中…' : '导入'}
              icon="folder-input"
              variant="tonal"
              size="sm"
              disabled={!!importing()}
              onPress={() => void importRow(r)}
              testID={`import-${r.kind}-${r.name}`}
            />
          </If>
        </View>
      </If>
    </View>
  );
}

/** The cards in as many columns as fit, each the same width. */
function Grid(props: { rows: Row[] }) {
  const width = signal(0);
  const GAP = 8;
  const cols = () => Math.max(1, Math.floor((width() + GAP) / (CARD_MIN + GAP)));
  // a pixel spare, so rounding never pushes the last card of a row onto the next
  const w = () => Math.floor((width() - GAP * (cols() - 1)) / cols()) - 1;
  return (
    <View class="flex-row flex-wrap gap-(--space-3)" onLayout={(e) => width.set(e.bounds.size.width)} testID="library-grid">
      {width() ? props.rows.map((r) => <ItemCard r={r} width={w()} />) : null}
    </View>
  );
}

function citeAll(rows: Row[]) {
  rows.forEach((r) => cite(r, true));
  said(
    `在对话框里引用了 ${rows.length} 个`,
    rows.map(refOf).filter((x): x is Ref => !!x),
  );
}
/** Several rows picked: cite them all in the conversation, or move them into a folder together. */
function Picked() {
  const rows = () => pickedRows().filter((r) => !r.project);
  return (
    <If when={rows().length > 1}>
      <View
        class="mx-(--space-2) mb-(--space-2) flex-row items-center gap-(--space-2) rounded-(--radius-lg) bg-secondary-container py-(--space-1) pr-(--space-1) pl-(--space-4)"
        testID="picked-bar"
      >
        <Text class="flex-1 tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-on-secondary-container">{`选了 ${rows().length} 个`}</Text>
        <IconButton icon="at-sign" label={`在对话里引用这 ${rows().length} 个`} size="sm" onPress={() => citeAll(rows())} testID="picked-cite" />
        <Picker
          icon="folder-input"
          label={`把这 ${rows().length} 个移动到文件夹`}
          value={null}
          items={[{ value: '', title: '项目顶层' }, ...allFolders().map((f) => ({ value: f, title: f }))]}
          onChange={(to) => void moveRows(rows(), to)}
          testID="picked-move"
        />
        <IconButton icon="x" label="不选了" size="sm" onPress={() => picked.set([])} testID="picked-clear" />
      </View>
    </If>
  );
}

export function AssetsPane() {
  const counts = computed(() => listing()?.counts);
  const toggle = (k: Kind) => kinds.set(kinds().includes(k) ? kinds().filter((x) => x !== k) : [...kinds(), k]);
  const over = signal(false);
  return (
    <View
      class={`flex-1 rounded-(--radius-lg) ${over() ? 'bg-primary/10' : ''}`}
      // files dropped on the library come in as + brings them: by their bytes (the web) or where they are (the desktops)
      onFileDragEnter={() => over.set(true)}
      onFileDragLeave={() => over.set(false)}
      onFileDrop={(e) => {
        over.set(false);
        if (e.files.length) return void importFiles(e.files);
        void importPaths(e.uris);
      }}
      testID="library-drop"
      ref={spot('library-drop', undefined, { drop: (name, bytes) => void importBytes(name, bytes) })}
    >
      <View class="flex-row items-center gap-(--space-2) px-(--space-4) pb-(--space-2)">
        <View class="flex-1">
          <TextField value={query()} onChange={query.set} label="搜索" placeholder="名字、标签、说过的话，搜所有文件夹" testID="browse-search" />
        </View>
        <IconButton
          icon="plus"
          label="导入：视频、图片、音频、字幕、动效（.json）、技能（.md）"
          onPress={() => void importPicked().catch((e: Error) => tell(`导入没有成功：${e.message}`))}
          testID="import"
        />
        <IconButton
          icon="folder-code"
          label="添加代码库或网站：源码文件夹、Git 仓库，或照着做风格的官网网址"
          onPress={() => linking.set(!linking())}
          testID="link-codebase"
        />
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
        {SHOWN.map((k) => (
          <Chip
            label={`${KIND_NAME[k]} ${(counts()?.[k] ?? 0) + (k === 'asset' ? (counts()?.reference ?? 0) + (counts()?.media ?? 0) + (counts()?.codebase ?? 0) + (counts()?.site ?? 0) : 0) || ''}`}
            icon={KIND_ICON[k]}
            selected={kinds().includes(k)}
            onPress={() => toggle(k)}
            testID={`kind-${k}`}
          />
        ))}
        <View class="flex-1" />
        <Segmented
          value={view()}
          onChange={setView}
          items={[
            { value: 'grid', label: '网格' },
            { value: 'list', label: '列表' },
          ]}
        />
      </View>
      {/* 素材 by what it is: code that moves, or media brought in */}
      <If when={kinds().includes('asset')}>
        <View class="flex-row flex-wrap gap-(--space-2) px-(--space-4) pb-(--space-2)" testID="media">
          {MEDIA.map((m) => (
            <Chip
              label={m.label}
              icon={m.icon}
              selected={media().includes(m.id)}
              onPress={() => media.set(media().includes(m.id) ? media().filter((x) => x !== m.id) : [...media(), m.id])}
              testID={`media-${m.id}`}
            />
          ))}
        </View>
      </If>
      <Crumbs />
      <If when={linking()}>
        <View class="flex-row items-center gap-(--space-2) px-(--space-4) pb-(--space-2)">
          <View class="flex-1">
            <TextField
              value={codePath()}
              onChange={codePath.set}
              onSubmit={linkCodebase}
              autoFocus
              label="代码库或网站"
              placeholder="源码文件夹路径、Git 仓库地址，或官网网址"
              testID="codebase-path"
            />
          </View>
          <Button label="加入" icon="plus" size="sm" onPress={linkCodebase} testID="codebase-link" />
        </View>
      </If>
      <If when={making()}>
        <View class="flex-row items-center gap-(--space-2) px-(--space-4) pb-(--space-2)">
          <View class="flex-1">
            <TextField value={newName()} onChange={newName.set} onSubmit={makeFolder} autoFocus label="文件夹名" placeholder="比如 片头" testID="folder-name" />
          </View>
          <Button label="建好" icon="check" size="sm" onPress={makeFolder} testID="folder-create" />
        </View>
      </If>
      <Picked />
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
        {/* marks keep their richer card (the clip plays in place); everything else is a row. The rows come in once
            they have loaded, not in a cut */}
        <If when={!!listing()}>
          <Enter class="gap-(--space-1)">
            {(() => {
              const rows = (listing()?.items ?? []).filter((r) => !media().length || !kinds().includes('asset') || (!!r.media && media().includes(r.media)));
              const marks = rows
                .filter((r) => r.kind === 'example')
                .map((r) => examples().find((x) => x.id === r.name))
                .filter((e): e is Example => !!e);
              const rest = rows.filter((r) => r.kind !== 'example');
              return (
                <>
                  {marks.map((e) => (
                    <ExampleCard e={e} />
                  ))}
                  {view() === 'grid' ? <Grid rows={rest} /> : rest.map((r) => <ItemRow r={r} />)}
                </>
              );
            })()}
          </Enter>
        </If>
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
