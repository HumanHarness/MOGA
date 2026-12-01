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
import { copy, fail, fraction, iconOf as jobIcon, pending, queue, send as sendFile, status, Bar, type ImportJob, type Imported } from './imports';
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
import { t as tr } from 'nsh/i18n';

/** The frame a mark was judged on; a stretch plays its clip in place, as it looked then. */
export function ExampleMedia(props: { e: Example; class: string }) {
  const e = props.e;
  const watching = signal(false);
  return (
    <View class={`${props.class} self-start overflow-hidden rounded-(--radius) bg-muted`} style={{ aspectRatio: 16 / 9 }}>
      <Press
        onPress={() => e.clip && watching.set(!watching())}
        accessibilityLabel={e.clip ? (watching() ? tr('library.stop_clip') : tr('library.play_clip')) : tr('library.frame_then')}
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
          <Chip
            label={e.verdict === 'good' ? tr('common.good_example') : tr('common.bad_example')}
            icon={e.verdict === 'good' ? 'thumbs-up' : 'thumbs-down'}
            tone={e.verdict}
          />
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {SCOPE(e.scope)} · {where(e)}
          </Text>
          {e.gone ? <Chip label={tr('library.gone')} icon="circle-exclamation-point" /> : null}
        </View>
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{e.note}</Text>
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          {e.verdict === 'bad' ? (
            e.guard ? (
              <Chip label={tr('library.guarded', { rule: e.guard.rule })} icon="shield-check" />
            ) : (
              <Button
                label={tr('library.make_rule')}
                icon="shield-check"
                variant="text"
                size="sm"
                onPress={() => send(tr('library.make_rule_prompt'), 'lesson').then(() => quote({ kind: 'example', id: e.id }))}
              />
            )
          ) : null}
          <Button
            label={tr('common.quote')}
            icon="quote"
            variant="text"
            size="sm"
            onPress={() => {
              quote({ kind: 'example', id: e.id });
              tell(tr('library.example_quoted'));
            }}
          />
          <If when={e.t !== undefined || e.from !== undefined}>
            <Button label={tr('library.go_to')} icon="play" variant="text" size="sm" onPress={() => seek(e.t ?? e.from ?? 0)} />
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
  {
    id: 'motion',
    get label() {
      return tr('library.media.motion');
    },
    icon: 'component',
  },
  {
    id: 'video',
    get label() {
      return tr('library.media.video');
    },
    icon: 'video',
  },
  {
    id: 'image',
    get label() {
      return tr('library.media.image');
    },
    icon: 'image',
  },
  {
    id: 'audio',
    get label() {
      return tr('library.media.audio');
    },
    icon: 'mic',
  },
  {
    id: 'subtitle',
    get label() {
      return tr('library.media.subtitle');
    },
    icon: 'type',
  },
  {
    id: 'code',
    get label() {
      return tr('library.media.code');
    },
    icon: 'folder-code',
  },
  {
    id: 'web',
    get label() {
      return tr('library.media.web');
    },
    icon: 'globe',
  },
];
const media = signal<Media[]>([]);
/** A row's icon: a 素材 by what it is (a sound, a picture), anything else by its kind. */
const iconOf = (r: Row): IconName => (r.kind === 'media' && r.media ? (MEDIA.find((m) => m.id === r.media)?.icon ?? KIND_ICON.media) : KIND_ICON[r.kind]);
/** A kind in a sentence ("open composition intro"), and as a heading over a list of them. */
const KIND_NAME = (k: Kind) => tr(`library.kind.${k}`);
const KIND_TITLE = (k: Kind) => tr(`library.kinds.${k}`);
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
  {
    id: 'here',
    get label() {
      return tr('library.scope.here');
    },
    icon: 'folder-open',
  },
  {
    id: 'all',
    get label() {
      return tr('library.scope.all');
    },
    icon: 'layers',
  },
  {
    id: 'shared',
    get label() {
      return tr('library.scope.shared');
    },
    icon: 'folder-input',
  },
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
/** A row's detail as the server words it (in Chinese), in the language Studio shows: its kind, and the words around
 * the numbers. What the person or the agent wrote (descriptions) stays as written. */
const DETAIL_WORDS: [RegExp, (...m: string[]) => string][] = [
  [/^合成 · ([\d.]+) s · (\d+) 个场景/, (_, d, n) => tr('library.detail.composition', { d, n })],
  [/^技能 · 这个工程的/, () => tr('library.detail.skill_project')],
  [/^技能 · MOGA 自带/, () => tr('library.detail.skill_builtin')],
  [/^素材 · 视频/, () => `${tr('chat.asset')} · ${tr('chat.video')}`],
  [/^素材 · 图片/, () => `${tr('chat.asset')} · ${tr('chat.media.image')}`],
  [/^素材 · 音频/, () => `${tr('chat.asset')} · ${tr('chat.media.audio')}`],
  [/^素材 · 字幕/, () => `${tr('chat.asset')} · ${tr('chat.media.subtitle')}`],
  [/^素材/, () => tr('chat.asset')],
  [/^模板/, () => tr('library.detail.template')],
  [/^网站/, () => tr('library.detail.site')],
];
export function localDetail(detail: string) {
  for (const [re, say] of DETAIL_WORDS) {
    const m = re.exec(detail);
    if (m) return say(...m) + detail.slice(m[0].length);
  }
  return detail;
}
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
export type { Imported };
/** What an imported file is, as a reference a message can take along (a skill goes as /name instead). */
export const refOfImport = (x: Imported): Ref =>
  x.kind === 'asset'
    ? { kind: 'asset', id: x.name, label: x.name }
    : x.kind === 'video'
      ? { kind: 'reference', id: x.path, label: x.name }
      : { kind: 'media', id: x.path, label: x.name };
/** The library and what lists media read themselves again once a file came in. */
export const reread = async () => {
  await refresh();
  await browse();
};
/** Brings files into the project, each by what it is (the server decides): media, an asset definition, a skill. All of
 * them go on the imports card at once, then come in one after another, each showing how far it has got. */
export async function importFiles(files: { name: string; file: File | null }[]): Promise<Imported[]> {
  const ids = queue(files.map((f) => ({ name: f.name, bytes: f.file?.size ?? 0 })));
  const got: Imported[] = [];
  for (const [n, f] of files.entries()) {
    if (!f.file) {
      fail(ids[n], tr('imports.too_big'));
      continue;
    }
    try {
      got.push(await sendFile(ids[n], f.name, f.file));
      // each one shows in the library as soon as it is in, not when the last one is
      await reread();
    } catch {
      // the card says why, with a retry
    }
  }
  return got;
}
/** A file the guide lets go over the library, or one pasted: brought in by its bytes, as a dropped file on the web is. */
export const importBytes = (name: string, bytes: Uint8Array) =>
  importFiles([{ name, file: { size: bytes.length, arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer } as unknown as File }]);
/** Files dropped from this computer: the server copies each from where it is. */
export async function importPaths(uris: string[]): Promise<Imported[]> {
  const paths = uris.map((u) => decodeURIComponent(u.replace(/^file:\/\//, '')));
  const ids = queue(paths.map((p) => ({ name: p.split('/').pop() ?? p, bytes: 0 })));
  const got: Imported[] = [];
  for (const [n, p] of paths.entries()) {
    try {
      got.push(await copy(ids[n], p));
      await reread();
    } catch {}
  }
  return got;
}
/** Files picked from the computer come into the project; what each became. */
export async function importPicked(): Promise<Imported[]> {
  const files = await Files.pickFiles({
    multiple: true,
    filters: [
      {
        name: tr('library.files_filter'),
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
      tell(tr('library.site_opening', { url: p }));
      const w = await op<{ name: string; title: string }>('add_site', { url: p });
      tell(tr('library.site_added', { title: w.title || w.name, name: w.name }));
    } else {
      if (repo) tell(tr('library.cloning', { url: p }));
      const c = await op<{ name: string; files: number }>('link_codebase', repo ? { url: p } : { path: p });
      tell(tr('library.codebase_linked', { name: c.name, n: c.files }));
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
  if (!quiet)
    said(r.kind === 'skill' ? tr('library.skill_used', { name: r.name }) : tr('library.quoted', { title: r.title }), ref ? [ref] : [], r.kind === 'skill');
}
/** The snack bar after citing: what went where, and a step on (to the conversation when it is not showing, else undo). */
function said(text: string, refs: Ref[], skill = false) {
  if (!isOpen('chat')) return tell(text, { label: tr('common.go_see'), run: () => openSide('chat') });
  tell(text, { label: tr('shortcut.undo'), run: () => (skill ? draftSkill.set('') : refs.forEach(unmention)) });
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
    tell(tr('library.copied_in', { title: r.title }));
  } finally {
    importing.set('');
  }
}
async function moveRows(rows: Row[], to: string) {
  await op('move_to_folder', { folder: to, items: rows.map((r) => ({ kind: r.kind, name: r.name })) });
  picked.set([]);
  tell(tr('library.moved', { n: rows.length, to: to || tr('library.top') }), { label: tr('common.go_see'), run: () => enter(to) });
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
      <Press
        onPress={() => enter('')}
        class="rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
        accessibilityLabel={tr('library.back_to_top')}
      >
        <Text class={`text-(length:--type-body-small) leading-(--type-body-small-line) ${folder() ? 'text-muted-foreground' : 'font-medium text-foreground'}`}>
          {info()?.name ?? tr('library.project')}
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
            accessibilityLabel={tr('library.open_folder', { name: p })}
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
        accessibilityLabel={tr('library.view', { name: r.title })}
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
      accessibilityLabel={`${on() ? tr('preview.pause') : tr('preview.play')} ${r.title}`}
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
        accessibilityLabel={tr('library.row', { title: r.title, kind: KIND_NAME(r.kind) })}
        testID={`item-${r.kind}-${r.name}`}
      >
        <Icon name={iconOf(r)} size={20} tone={here() ? 'on-secondary-container' : 'primary'} />
        <View class="flex-1 gap-(--space-1)">
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{r.title}</Text>
          <Text class="tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {query() || kinds().length ? `${r.folder ? r.folder + ' · ' : ''}${localDetail(r.detail)}` : localDetail(r.detail)}
          </Text>
        </View>
      </View>
      <If when={r.from}>
        <Chip label={tr('library.from', { project: r.from?.projectName ?? tr('common.another_project') })} icon="folder-input" />
      </If>
      <If when={r.usedBy?.length}>
        <Chip label={tr('library.used_by', { n: r.usedBy?.length })} icon="layers" testID={`used-${r.kind}-${r.name}`} />
      </If>
      <If when={r.good}>
        <Chip label={`${tr('common.good')} ${r.good}`} icon="thumbs-up" tone="good" />
      </If>
      <If when={r.bad}>
        <Chip label={`${tr('common.bad')} ${r.bad}`} icon="thumbs-down" tone="bad" />
      </If>
      <If when={here() && picked().length === 1 && !r.project}>
        <Picker
          icon="folder-input"
          label={tr('library.move_one', { title: r.title })}
          value={null}
          items={[{ value: '', title: tr('library.top') }, ...allFolders().map((f) => ({ value: f, title: f }))]}
          onChange={(to) => void moveRows([r], to)}
          testID={`move-${r.kind}-${r.name}`}
        />
      </If>
      {r.project ? (
        <Button
          label={importing() === keyOf(r) ? tr('library.importing') : tr('library.import')}
          icon="folder-input"
          variant="tonal"
          size="sm"
          accessibilityLabel={tr('library.copy_here', { project: r.project.name, kind: KIND_NAME(r.kind), title: r.title })}
          disabled={!!importing()}
          onPress={() => void importRow(r)}
          testID={`import-${r.kind}-${r.name}`}
        />
      ) : (
        <>
          {/* the library never edits a film itself: cite it in the conversation and say what to do with it */}
          <IconButton
            icon="at-sign"
            label={tr('library.cite', { kind: KIND_NAME(r.kind), title: r.title })}
            size="sm"
            onPress={() => cite(r)}
            testID={`cite-${r.kind}-${r.name}`}
          />
          {opens(r) ? (
            <IconButton
              icon="app-window"
              label={tr('library.open', { kind: KIND_NAME(r.kind), title: r.title })}
              size="sm"
              onPress={() => open(r)}
              testID={`open-${r.kind}-${r.name}`}
            />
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
        accessibilityLabel={
          plays ? `${on() ? tr('preview.pause') : tr('preview.play')} ${r.title}` : tr('library.open', { kind: KIND_NAME(r.kind), title: r.title })
        }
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
            label={tr('library.cite', { kind: KIND_NAME(r.kind), title: r.title })}
            size="sm"
            onPress={() => cite(r)}
            testID={`cite-${r.kind}-${r.name}`}
          />
        )}
      </View>
      <Text class="tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
        {localDetail(r.detail).replace(/^[^·]+ · /, '')}
      </Text>
      <If when={r.good || r.bad || r.project}>
        <View class="flex-row flex-wrap gap-(--space-2)">
          <If when={r.good}>
            <Chip label={`${tr('common.good')} ${r.good}`} icon="thumbs-up" tone="good" />
          </If>
          <If when={r.bad}>
            <Chip label={`${tr('common.bad')} ${r.bad}`} icon="thumbs-down" tone="bad" />
          </If>
          <If when={r.project}>
            <Button
              label={importing() === keyOf(r) ? tr('library.importing') : tr('library.import')}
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

/** The bar on a placeholder's picture: short enough to sit inside the narrowest card. */
const PLACEHOLDER_BAR = 96;
/** A file still coming in, where it will show: its kind's icon on the picture, its name, how far it has got. */
function ImportingCard(props: { j: ImportJob; width: number }) {
  const j = () => props.j;
  return (
    <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container p-(--space-3)" style={{ width: props.width }} testID={`importing-${j().name}`}>
      <View class="items-center justify-center gap-(--space-3) bg-surface-container-lowest" style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}>
        <Icon name="upload" size={24} tone="primary" />
        <View style={{ width: PLACEHOLDER_BAR }}>
          <Bar value={fraction(j())} />
        </View>
      </View>
      <View class="flex-row items-center gap-(--space-2)">
        <Icon name={jobIcon(j())} size={16} tone="muted-foreground" />
        <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-muted-foreground">{j().name}</Text>
      </View>
      <Text class="tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{status(j())}</Text>
    </View>
  );
}
/** The same as a row, for the list view. */
function ImportingRow(props: { j: ImportJob }) {
  const j = () => props.j;
  return (
    <View
      class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) bg-surface-container px-(--space-3) py-(--space-2)"
      testID={`importing-${j().name}`}
    >
      <Icon name={jobIcon(j())} size={20} tone="muted-foreground" />
      <View class="flex-1 gap-(--space-1)">
        <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-muted-foreground">{j().name}</Text>
        <Bar value={fraction(j())} />
      </View>
      <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{status(j())}</Text>
    </View>
  );
}

/** The cards in as many columns as fit, each the same width; files still coming in first. */
function Grid(props: { rows: Row[]; coming?: ImportJob[] }) {
  const width = signal(0);
  const GAP = 8;
  const cols = () => Math.max(1, Math.floor((width() + GAP) / (CARD_MIN + GAP)));
  // a pixel spare, so rounding never pushes the last card of a row onto the next
  const w = () => Math.floor((width() - GAP * (cols() - 1)) / cols()) - 1;
  return (
    <View class="flex-row flex-wrap gap-(--space-3)" onLayout={(e) => width.set(e.bounds.size.width)} testID="library-grid">
      {width() ? (props.coming ?? []).map((j) => <ImportingCard j={j} width={w()} />) : null}
      {width() ? props.rows.map((r) => <ItemCard r={r} width={w()} />) : null}
    </View>
  );
}

function citeAll(rows: Row[]) {
  rows.forEach((r) => cite(r, true));
  said(
    tr('library.quoted_n', { n: rows.length }),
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
        <Text class="flex-1 tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-on-secondary-container">
          {tr('library.picked', { n: rows().length })}
        </Text>
        <IconButton icon="at-sign" label={tr('library.cite_n', { n: rows().length })} size="sm" onPress={() => citeAll(rows())} testID="picked-cite" />
        <Picker
          icon="folder-input"
          label={tr('library.move_n', { n: rows().length })}
          value={null}
          items={[{ value: '', title: tr('library.top') }, ...allFolders().map((f) => ({ value: f, title: f }))]}
          onChange={(to) => void moveRows(rows(), to)}
          testID="picked-move"
        />
        <IconButton icon="x" label={tr('library.unpick')} size="sm" onPress={() => picked.set([])} testID="picked-clear" />
      </View>
    </If>
  );
}

export function AssetsPane() {
  const counts = computed(() => listing()?.counts);
  // files on their way in show where they will land: in this project's library, not while looking at others'
  const coming = () => (scope() === 'here' ? pending() : []);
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
          <TextField value={query()} onChange={query.set} label={tr('library.search')} placeholder={tr('library.search_placeholder')} testID="browse-search" />
        </View>
        <IconButton
          icon="plus"
          label={tr('library.import_hint')}
          onPress={() => void importPicked().catch((e: Error) => tell(tr('library.import_error', { why: e.message })))}
          testID="import"
        />
        <IconButton icon="folder-code" label={tr('library.add_code_hint')} onPress={() => linking.set(!linking())} testID="link-codebase" />
        <IconButton icon="folder-plus" label={tr('library.new_folder')} onPress={() => making.set(!making())} testID="new-folder" />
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
            label={`${KIND_TITLE(k)} ${(counts()?.[k] ?? 0) + (k === 'asset' ? (counts()?.reference ?? 0) + (counts()?.media ?? 0) + (counts()?.codebase ?? 0) + (counts()?.site ?? 0) : 0) || ''}`}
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
            { value: 'grid', label: tr('library.grid') },
            { value: 'list', label: tr('library.list') },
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
              label={tr('library.code_or_site')}
              placeholder={tr('library.code_or_site_placeholder')}
              testID="codebase-path"
            />
          </View>
          <Button label={tr('library.add')} icon="plus" size="sm" onPress={linkCodebase} testID="codebase-link" />
        </View>
      </If>
      <If when={making()}>
        <View class="flex-row items-center gap-(--space-2) px-(--space-4) pb-(--space-2)">
          <View class="flex-1">
            <TextField
              value={newName()}
              onChange={newName.set}
              onSubmit={makeFolder}
              autoFocus
              label={tr('library.folder_name')}
              placeholder={tr('library.folder_placeholder')}
              testID="folder-name"
            />
          </View>
          <Button label={tr('library.create')} icon="check" size="sm" onPress={makeFolder} testID="folder-create" />
        </View>
      </If>
      <Picked />
      <Scroll class="flex-1" contentClass="gap-(--space-1) px-(--space-2) pb-(--space-4)" testID="browser">
        <If when={folder() && !query() && !kinds().length}>
          <Press
            onPress={() => enter(folder().includes('/') ? folder().slice(0, folder().lastIndexOf('/')) : '')}
            class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent"
            accessibilityLabel={tr('library.up')}
          >
            <Icon name="arrow-up" size={20} tone="muted-foreground" />
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('library.up')}</Text>
          </Press>
        </If>
        {(listing()?.folders ?? []).map((f) => (
          <Press
            onPress={() => enter(f.path)}
            class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent"
            accessibilityLabel={tr('library.open_folder', { name: f.name })}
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
                  {view() === 'grid' ? (
                    <Grid rows={rest} coming={coming()} />
                  ) : (
                    <>
                      {coming().map((j) => (
                        <ImportingRow j={j} />
                      ))}
                      {rest.map((r) => (
                        <ItemRow r={r} />
                      ))}
                    </>
                  )}
                </>
              );
            })()}
          </Enter>
        </If>
        <If when={listing() && !listing()!.folders.length && !listing()!.items.length && !coming().length}>
          <Empty
            icon="folder"
            title={
              query()
                ? tr('library.empty.none')
                : scope() === 'shared'
                  ? tr('library.empty.shared')
                  : folder()
                    ? tr('library.empty.folder')
                    : tr('library.empty.project')
            }
            body={
              query()
                ? tr('library.empty.none_body')
                : scope() === 'shared'
                  ? tr('library.empty.shared_body')
                  : folder()
                    ? tr('library.empty.folder_body')
                    : tr('library.empty.project_body')
            }
          />
        </If>
      </Scroll>
    </View>
  );
}
