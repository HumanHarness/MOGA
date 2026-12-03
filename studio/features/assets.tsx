// Assets: one browser over the library (compositions, 素材 of every kind, skills) with folders, kind chips and a search
// across every folder; + brings files in. Pointing and judging happen on the timeline under the preview.
import {
  batch,
  computed,
  untracked,
  Image,
  Picker as Files,
  platform,
  Scroll,
  signal,
  Storage,
  Text,
  Video,
  View,
  type JSX,
  type PanEvent,
  type ViewRef,
} from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty } from '../ui/surface';
import { Enter } from '../ui/motion';
import { Icon, type IconName } from '../ui/icon';
import { IconButton } from '../ui/button';
import { Picker, SplitButton } from '../ui/select';
import { op, fileUrl, outUrl, type Example } from '../api';
import { base64 } from '../file-url';
import { draftSkill, examples, info, loadProject, mention, openTab, playhead, playing, quote, refresh, send, tell, templates, unmention } from '../store';
import type { Ref } from '../api';
import { isOpen, isShown, openSide, reveal } from '../panels';
import { sounding, toggleSound } from './listen';
import { concentric } from '../ui/shape';
import { Segmented } from '../ui/tabs';
import { Dialog, Popover } from 'nsh/base';
import { dialogBox } from '../ui/dialog';
import { cornersOf } from '../ui/list';
import { reloadTokens, tokenList } from './choices';
import { kindOf, openTokens } from './tokens';
import { Hint } from '../ui/button';
import { OnlinePane } from './online';
import { startPublish, startPublishFolder } from './account';

const seek = (t: number) => {
  playing.set(false);
  playhead.set(t);
};
import { SCOPE, where } from './describe';
import { spot } from '../ui/spot';
import { popMenu, RightMenu, type MenuEntry } from '../ui/menu';
import { openExport } from './export';
import { exportProject, packProject } from './projects';
import { t as tr } from 'nsh/i18n';
import { bind, here, onScope, perScope, scoped, scopeEffect } from '../scope';
import { openFormat } from './format';
import { FADE_MS, placeholderUrl } from '../ui/placeholder';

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
          <Video src={fileUrl(e.clip)} muted repeat class="absolute inset-0 h-full w-full" testID={`example-clip-${e.id}`} />
        ) : e.still ? (
          <Image src={fileUrl(e.still)} class="absolute inset-0 h-full w-full object-cover" />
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
    <View class="flex-row gap-(--space-4) rounded-(--radius-lg) bg-card p-(--space-3)" testID={`example-${e.verdict}`}>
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
                onPress={() => {
                  const w = here();
                  void send(tr('library.make_rule_prompt'), 'lesson').then(() => w.run(() => quote({ kind: 'example', id: e.id })));
                }}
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
type Kind = 'composition' | 'asset' | 'component' | 'reference' | 'media' | 'codebase' | 'code' | 'site' | 'token' | 'template' | 'skill' | 'rule' | 'example';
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
  /** A picture's or video's blurred stand-in (a ThumbHash), shown until its picture has loaded. */
  placeholder?: string;
  /** In another project (the 所有工程 view): 导入 copies it here. */
  project?: { id: string; name: string };
  /** A copy taken from another project. */
  from?: { project: string; projectName?: string; name: string };
  /** Other projects that copied it. */
  usedBy?: { project: string; projectName: string; as: string }[];
  /** A colour token's light and dark. */
  swatches?: string[];
  /** A token's type and its value as written. */
  type?: string;
  value?: string;
};
type Listing = {
  folder: string;
  folders: { path: string; name: string; items: number }[];
  items: Row[];
  counts: Record<Kind, number>;
};

// what a person sees: 合成, 素材, 技能 and 规则 (the project's lint rules; projects have their own panel). A video brought in to learn from is a video
// 素材, and the product's own source folder (a codebase, linked where it is) is a 代码 素材; templates and judged examples stay underneath (the agent reads them), out of the browser
type Media = 'motion' | 'video' | 'image' | 'audio' | 'subtitle' | 'code' | 'web';
const SHOWN: Kind[] = ['composition', 'asset', 'token', 'skill', 'rule'];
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
/** What the filter menu offers for 素材: 代码 and 网站 are not kinds of 素材 to look for (a codebase or a site is
 * something the product is built from, and code layers are elements like any other), so they keep their icon only. */
const MEDIA_FILTERS = MEDIA.filter((m) => m.id !== 'code' && m.id !== 'web');
const media = scoped<Media[]>([]);
/** A row's icon: a 素材 by what it is (a sound, a picture), anything else by its kind. */
const iconOf = (r: Row): IconName => (r.kind === 'media' && r.media ? (MEDIA.find((m) => m.id === r.media)?.icon ?? KIND_ICON.media) : KIND_ICON[r.kind]);
/** A kind in a sentence ("open composition intro"), and as a heading over a list of them. */
const KIND_NAME = (k: Kind) => tr(`library.kind.${k}`);
const KIND_TITLE = (k: Kind) => tr(`library.kinds.${k}`);
const KIND_ICON: Record<Kind, IconName> = {
  composition: 'clapperboard',
  asset: 'shapes',
  component: 'component',
  reference: 'video',
  media: 'image',
  codebase: 'folder-code',
  code: 'file-code',
  site: 'globe',
  token: 'swatch-book',
  template: 'layout-template',
  skill: 'slash',
  rule: 'ruler',
  example: 'quote',
};

type Scope = 'here' | 'all' | 'shared' | 'online';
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
  // MOGA Hub: packages other people made, to import (online.tsx)
  {
    id: 'online',
    get label() {
      return tr('library.scope.online');
    },
    icon: 'globe',
  },
];
const scope = scoped<Scope>('here');
const folder = scoped('');
const kinds = scoped<Kind[]>([]);
const query = scoped('');
const listing = scoped<Listing | null>(null);
/** Rows a panel guide shows for a while, so search, filters and picking have something to work on: drawn here only,
 * never saved in the project, never in its history, and gone when the guide ends. */
const demo = scoped<Row[]>([]);
export const showDemoRows = (rows: Pick<Row, 'kind' | 'name' | 'title' | 'detail' | 'media'>[]) => demo.set(rows.map((r) => ({ folder: '', tags: [], ...r })));
/** The guide is done: its rows go, and so do the search, filters and picks its demos made. */
export function hideDemoRows() {
  demo.set([]);
  query.set('');
  kinds.set([]);
  media.set([]);
  picked.set([]);
}
/** The demo rows that this view would list: at the top level of this project, matching the search and the kinds. */
const demoShown = () => {
  const q = query().trim().toLowerCase();
  const ks = kinds().flatMap((k) => (k === 'asset' ? ['asset', 'component', 'reference', 'media', 'codebase', 'site'] : [k]));
  return scope() !== 'here' || folder() ? [] : demo().filter((r) => (!q || r.title.toLowerCase().includes(q)) && (!ks.length || ks.includes(r.kind)));
};
/** Everything listed: the guide's demo rows first, then the project's. */
/** What was brought in lately in this window, newest first: the library lists it ahead of the rest, marked new, so a
 * file dropped into the conversation is found at the top rather than somewhere in the alphabet. */
const fresh = scoped<Imported[]>([]);
const isFresh = (r: Row) => !r.project && fresh().some((x) => r.name === x.name || r.name === x.path || x.path.endsWith('/' + r.name));
const items = () => {
  const all = [...demoShown(), ...(listing()?.items ?? [])];
  const rank = (r: Row) => fresh().findIndex((x) => r.name === x.name || r.name === x.path || x.path.endsWith('/' + r.name));
  const now = all.filter(isFresh).sort((a, b) => rank(a) - rank(b));
  return now.length ? [...now, ...all.filter((r) => !isFresh(r))] : all;
};
// the rows picked: a click picks one, Shift or ⌘ click adds or takes one away
const picked = scoped<string[]>([]);
/** What the library shows and what is picked in it, for the guide to see a person pick or bring in a file. */
export const libraryRows = () => listing()?.items ?? [];
/** The view the library shows (grid or list), so a guide can put it back. */
export const libraryView = () => view();
/** A row's detail as the server words it (in Chinese), in the language Studio shows: its kind, and the words around
 * the numbers. What the person or the agent wrote (descriptions) stays as written. */
const DETAIL_WORDS: [RegExp, (...m: string[]) => string][] = [
  [/^合成 · ([\d.]+) s · (\d+) 个元素/, (_, d, n) => tr('library.detail.composition', { d, n })],
  [/^技能 · 这个工程的/, () => tr('library.detail.skill_project')],
  [/^技能 · MOGA 自带/, () => tr('library.detail.skill_builtin')],
  [/^规则 · 这个工程的/, () => tr('library.detail.rule_project')],
  [/^规则 · 风格/, () => tr('library.detail.rule_style')],
  [/^规则 · 代码/, () => tr('library.detail.rule_code')],
  [/^素材 · 视频/, () => `${tr('chat.asset')} · ${tr('chat.video')}`],
  [/^素材 · 图片/, () => `${tr('chat.asset')} · ${tr('chat.media.image')}`],
  [/^素材 · 音频/, () => `${tr('chat.asset')} · ${tr('chat.media.audio')}`],
  [/^素材 · 字幕/, () => `${tr('chat.asset')} · ${tr('chat.media.subtitle')}`],
  [/^素材/, () => tr('chat.asset')],
  [/^模板/, () => tr('library.detail.template')],
  [/^网站/, () => tr('library.detail.site')],
  [/^Token · (\w+)/, (_, t) => `Token · ${tr(`tokens.type_${t}` as 'tokens.type_color')}`],
];
export function localDetail(detail: string) {
  for (const [re, say] of DETAIL_WORDS) {
    const m = re.exec(detail);
    if (m) return say(...m) + detail.slice(m[0].length);
  }
  return detail;
}
const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
/** The folder whose name is being typed (its path), as a new folder's is the moment it is made. */
const renaming = scoped<string | null>(null);
const newName = scoped('');
export async function browse() {
  if (scope() === 'online') return;
  const set = listing.set;
  const got = await op<Listing>('browse', {
    folder: folder(),
    scope: scope(),
    // 素材 covers the videos brought in to learn from, and the product's codebases, too
    kind: (kinds().length ? kinds() : SHOWN).flatMap((k) => (k === 'asset' ? ['asset', 'component', 'reference', 'media', 'codebase', 'site'] : [k])),
    ...(query().trim() ? { q: query().trim() } : {}),
  });
  set(got);
}
scopeEffect(() => {
  folder();
  scope();
  kinds();
  query();
  examples(); // re-read when anything is judged or changed
  templates();
  tokenList(); // a token made, changed or copied in
  void browse();
});
/** Bytes as base64, a chunk at a time (a long argument list would overflow the stack). */
/** What a file became in the project (import_file's answer): media of a kind, an asset, a skill. */
export type Imported = { kind: 'video' | 'image' | 'audio' | 'subtitle' | 'asset' | 'composition' | 'component' | 'skill'; name: string; path: string };
/** What an imported file is, as a reference a message can take along (a skill goes as /name instead). */
export const refOfImport = (x: Imported): Ref | null =>
  x.kind === 'component' || x.kind === 'skill'
    ? null
    : x.kind === 'asset' || x.kind === 'composition'
      ? { kind: x.kind, id: x.name, label: x.name }
      : x.kind === 'video'
        ? { kind: 'reference', id: x.path, label: x.name }
        : { kind: 'media', id: x.path, label: x.name };
/** Brings files into the project, each by what it is (the server decides): media, an asset definition, a skill. */
export async function importFiles(files: { name: string; file: File | null }[]): Promise<Imported[]> {
  const w = here();
  const done: string[] = [];
  const got: Imported[] = [];
  for (const f of files) {
    if (!f.file) {
      tell(tr('library.too_big', { name: f.name }));
      continue;
    }
    try {
      const data = base64(new Uint8Array(await f.file.arrayBuffer()));
      got.push(await op<Imported>('import_file', { name: f.name, data }, w));
      done.push(f.name);
    } catch (e) {
      w.run(() => tell(tr('library.import_failed', { name: f.name, why: (e as Error).message })));
    }
  }
  return w.run(() => afterImport(done, got));
}
/** A file the guide lets go over the library: brought in by its bytes, as a dropped file on the web is. */
export const importBytes = (name: string, bytes: Uint8Array) =>
  importFiles([{ name, file: { arrayBuffer: async () => bytes.buffer as ArrayBuffer } as unknown as File }]);
/** Files dropped from this computer: the server copies each from where it is. */
export async function importPaths(uris: string[]): Promise<Imported[]> {
  const w = here();
  const done: string[] = [];
  const got: Imported[] = [];
  for (const u of uris) {
    const p = decodeURIComponent(u.replace(/^file:\/\//, ''));
    const name = p.split('/').pop() ?? p;
    try {
      got.push(await op<Imported>('import_file', { path: p }, w));
      done.push(name);
    } catch (e) {
      w.run(() => tell(tr('library.import_failed', { name, why: (e as Error).message })));
    }
  }
  return w.run(() => afterImport(done, got));
}
async function afterImport(done: string[], got: Imported[]) {
  const w = here();
  if (got.length) fresh.set([...got, ...fresh().filter((x) => !got.some((g) => g.path === x.path))].slice(0, 20));
  // the library may not be on screen (a drop on the conversation): the toast takes the person there, to the top
  if (done.length)
    tell(
      tr('library.imported', { names: done.join(tr('common.list_sep')) }),
      isShown('library') ? undefined : { label: tr('library.see_in_library'), run: seeFresh },
    );
  // the project's summary too: an imported composition's tab is named by its title, as its row is
  await loadProject();
  await w.run(browse);
  return got;
}
/** The library, at the top of where everything is listed, with what was just brought in first. */
function seeFresh() {
  batch(() => {
    folder.set('');
    query.set('');
    kinds.set([]);
    scope.set('here');
  });
  reveal('library');
}
/** Files picked from the computer come into the project; what each became. */
export async function importPicked(): Promise<Imported[]> {
  const w = here();
  const files = await chooseFiles();
  return files.length ? w.run(() => importFiles(files)) : [];
}
/** Picks files MOGA can bring in (media, assets, packages), not yet brought in: the start screen holds them until the
 * project they go into is made. */
export function chooseFiles() {
  return Files.pickFiles({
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
          'zip',
          'mogapkg',
        ],
      },
    ],
  });
}
/** The product's source, a folder linked where it is (never copied) or a Git repository cloned: @ then reaches its
 * files and folders, its components and design tokens.
 * A folder dropped on the library is linked the same way. */
const linking = scoped(false);
const codePath = scoped('');
async function linkCodebase() {
  const p = codePath().trim();
  if (!p) return;
  const at = here();
  try {
    // a repository is cloned, a folder linked where it is; any other web address is a site to take the look from
    const repo =
      /^(ssh:\/\/|git@)/.test(p) ||
      /^https?:\/\/(www\.)?(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/[^/]+\/[^/]+/.test(p) ||
      /^https?:\/\/.+\.git\/?$/.test(p);
    if (/^https?:\/\//.test(p) && !repo) {
      tell(tr('library.site_opening', { url: p }));
      const w = await op<{ name: string; title: string }>('add_site', { url: p });
      at.run(() => tell(tr('library.site_added', { title: w.title || w.name, name: w.name })));
    } else {
      if (repo) tell(tr('library.cloning', { url: p }));
      const c = await op<{ name: string; files: number }>('link_codebase', repo ? { url: p } : { path: p });
      at.run(() => tell(tr('library.codebase_linked', { name: c.name, n: c.files })));
    }
    at.run(() => {
      linking.set(false);
      codePath.set('');
    });
  } catch (e) {
    at.run(() => tell((e as Error).message));
  }
  await at.run(browse);
}
// another project's rows are keyed by it too: its token set "tokens" is not this project's
const keyOf = (r: Row) => `${r.project ? r.project.id + '/' : ''}${r.kind}:${r.name}`;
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
  r.kind !== 'codebase' &&
  r.kind !== 'site' &&
  r.kind !== 'component' &&
  (r.kind !== 'media' || r.media === 'image' || r.media === 'audio');
function open(r: Row) {
  if (r.project) return void importRow(r);
  if (!opens(r)) return cite(r);
  if (r.kind === 'composition' || r.kind === 'asset' || r.kind === 'reference' || r.kind === 'media') openTab({ kind: r.kind, name: r.name });
  // a rule, a skill or a code file is text: it opens to be read
  else if (r.kind === 'rule' || r.kind === 'skill' || r.kind === 'code') openTab({ kind: 'doc', name: `${r.kind}:${r.name}` });
  // a token opens in the project's tokens, to be set
  else if (r.kind === 'token') openTokens(kindOf(r.type ?? ''), { token: `{${r.name}}` });
  else if (r.kind === 'example') {
    const e = examples().find((x) => x.id === r.name);
    if (e?.reference) openTab({ kind: 'reference', name: e.reference });
    else if (e?.composition) openTab({ kind: 'composition', name: e.composition });
    else if (e?.asset) openTab({ kind: 'asset', name: e.asset });
    if (e && (e.t !== undefined || e.from !== undefined)) seek(e.t ?? e.from ?? 0);
  }
}
/** Copies another project's composition or asset into this one; the copy is this project's own from then on. */
const importing = scoped('');
async function importRow(r: Row) {
  if (!r.project) return;
  if (r.kind === 'token') return importTokens([r]);
  importing.set(keyOf(r));
  const w = here();
  try {
    const got = await op<{ name: string }>('import_item', { project: r.project.id, kind: r.kind, name: r.name });
    await w.run(refresh);
    await w.run(browse);
    w.run(() => {
      if (r.kind === 'composition' || r.kind === 'asset') openTab({ kind: r.kind, name: got.name });
      tell(tr('library.copied_in', { title: r.title }));
    });
  } finally {
    w.run(() => importing.set(''));
  }
}
/** Copies tokens of another project's into this one's own, as files are copied. Ones this project has with another
 * value are asked about first: theirs in place of this project's, or both kept (theirs as brand.red-2). */
type Clash = { ref: string; mine: unknown; theirs: unknown };
const clashes = scoped<{ rows: Row[]; list: Clash[] } | null>(null);
async function importTokens(rows: Row[], conflicts?: 'replace' | 'copy') {
  const project = rows[0]?.project;
  if (!project) return;
  importing.set(keyOf(rows[0]!));
  const w = here();
  try {
    const got = await op<{ imported: { ref: string; as?: string }[]; shared: string[]; conflicts: Clash[] }>('import_tokens', {
      project: project.id,
      refs: rows.map((r) => `{${r.name}}`),
      ...(conflicts ? { conflicts } : {}),
    });
    if (got.conflicts.length && !conflicts) return w.run(() => clashes.set({ rows, list: got.conflicts }));
    reloadTokens();
    await w.run(browse);
    w.run(() => {
      clashes.set(null);
      picked.set([]);
      tell(tr('library.tokens_copied', { n: got.imported.length + got.shared.length }));
    });
  } catch (e) {
    w.run(() => tell((e as Error).message));
  } finally {
    w.run(() => importing.set(''));
  }
}
const say = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
/** The tokens a set being copied in would change: replace them with its values, or keep this project's. */
function ClashDialog() {
  const c = () => clashes();
  return (
    <Dialog
      open={!!c()}
      onOpenChange={({ open }) => !open && clashes.set(null)}
      accessibilityLabel={tr('library.token_clash_title')}
      style={dialogBox(480)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="token-clash"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('library.token_clash_title')}</Text>
      <Text class="tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
        {tr('library.token_clash_body', { n: c()?.list.length ?? 0 })}
      </Text>
      <Scroll class="shrink" contentClass="gap-(--space-1)">
        {(c()?.list ?? []).map((x, k, all) => (
          <View class={`flex-row items-center gap-(--space-3) bg-surface-container-highest px-(--space-3) py-(--space-2) ${cornersOf(k, all.length)}`}>
            <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{x.ref}</Text>
            <ClashValue v={x.mine} />
            <Icon name="chevron-right" size={16} tone="muted-foreground" />
            <ClashValue v={x.theirs} />
          </View>
        ))}
      </Scroll>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => clashes.set(null)} testID="token-clash-cancel" />
        <Button label={tr('library.token_clash_copy')} variant="tonal" onPress={() => void importTokens(c()!.rows, 'copy')} testID="token-clash-copy" />
        <Button label={tr('library.token_clash_replace')} onPress={() => void importTokens(c()!.rows, 'replace')} testID="token-clash-replace" />
      </View>
    </Dialog>
  );
}
/** A value in the clash list: a colour as its swatch, anything else as written. */
function ClashValue(props: { v: unknown }) {
  const v = say(props.v);
  return /^#[0-9a-f]{3,8}$/i.test(v) ? (
    <View class="h-6 w-6 rounded-(--radius-xs)" style={{ backgroundColor: v }} />
  ) : (
    <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{v}</Text>
  );
}
async function moveRows(rows: Row[], to: string) {
  const w = here();
  await op('move_to_folder', { folder: to, items: rows.map((r) => ({ kind: r.kind, name: r.name })) });
  await w.run(() => {
    picked.set([]);
    tell(tr('library.moved', { n: rows.length, to: to || tr('library.top') }), { label: tr('common.go_see'), run: () => enter(to) });
    return browse();
  });
}
/** The picked rows still listed here. */
const pickedRows = () => items().filter((r) => picked().includes(keyOf(r)));
/** 新建文件夹 makes the folder at once, named 新建文件夹 (in the Studio's language; 新建文件夹 1, 2… when that name
 * is taken here), and opens its name to be typed over. */
async function makeFolder() {
  const base = tr('library.new_folder_name');
  const taken = new Set((listing()?.folders ?? []).map((f) => f.name));
  let name = base;
  for (let i = 1; taken.has(name); i++) name = `${base} ${i}`;
  const path = folder() ? `${folder()}/${name}` : name;
  const w = here();
  await op('make_folder', { folder: path });
  await w.run(async () => {
    await browse();
    newName.set(name);
    renaming.set(path);
  });
}
/** The name typed (Enter, or the person going on to something else: another folder, a pick): the folder takes it. Empty or unchanged keeps the old one. */
async function renameFolder() {
  const from = renaming();
  if (!from) return;
  renaming.set(null);
  const name = newName().trim().replaceAll('/', ' ');
  const parent = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
  if (!name || name === from.slice(parent ? parent.length + 1 : 0)) return;
  const w = here();
  try {
    await op('rename_folder', { folder: from, to: parent ? `${parent}/${name}` : name });
  } catch (e) {
    w.run(() => tell(tr('library.rename_error', { why: (e as Error).message })));
  }
  await w.run(() => browse());
}

// going on to something else (another folder, other projects, a pick) settles the name being typed
scopeEffect(() => {
  folder();
  scope();
  picked();
  untracked(() => renaming() && void renameFolder());
});

/** Every folder, for "移动到…". */
const allFolders = scoped<string[]>([]);
scopeEffect(() => {
  listing();
  const w = here();
  void op<{ folders: { path: string }[] }>('browse', {
    folder: '',
    deep: false,
  }).then(async (top) => {
    const out: string[] = [];
    const walk = async (fs: { path: string }[]) => {
      for (const f of fs) {
        out.push(f.path);
        await walk((await op<Listing>('browse', { folder: f.path }, w)).folders);
      }
    };
    await walk(top.folders);
    w.run(() => allFolders.set(out));
  });
});

function Crumbs() {
  const parts = computed(() => (folder() ? folder().split('/') : []));
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-1) px-(--space-4) pb-(--space-2)" testID="crumbs">
      <Press
        onPress={() => enter('')}
        {...dropProps('', 'crumb')}
        class={`rounded-(--radius-sm) px-(--space-2) py-(--space-1) ${dropFill('')}`}
        accessibilityLabel={tr('library.back_to_top')}
        testID="crumb-top"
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
            {...dropProps(
              parts()
                .slice(0, k + 1)
                .join('/'),
              'crumb',
            )}
            class={`rounded-(--radius-sm) px-(--space-2) py-(--space-1) ${dropFill(
              parts()
                .slice(0, k + 1)
                .join('/'),
            )}`}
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

/** A finger starts a drag only by moving sideways, so a swipe up or down on a row scrolls the list; a mouse drags any
 * way. */
const DRAG_SIDEWAYS = platform.desktop ? undefined : { activeOffsetX: 10, failOffsetY: 10 };

/** The rows being dragged (the picked ones when the drag starts on one of them), and the folder under the pointer. */
const carrying = scoped<Row[] | null>(null);
const dropOn = scoped<string | null>(null);
const carried = (r: Row) => !!carrying()?.some((x) => keyOf(x) === keyOf(r));
/** The places a drag can be let go over (a folder, the row to go up, a crumb of the path), by the folder they stand for. */
const drops = perScope(() => new Map<string, { to: string; ref: ViewRef }>());
/** The folder whose place holds a point in the window, if any. */
async function dropAt(p: { x: number; y: number }) {
  for (const { to, ref } of drops().values()) {
    const m = await ref.measure().catch(() => null);
    if (!m) continue;
    const { x, y } = m.pagePosition;
    if (p.x >= x && p.y >= y && p.x <= x + m.bounds.size.width && p.y <= y + m.bounds.size.height) return to;
  }
  return null;
}
/** Dragging a row files it: let go over a folder, the row to go up, or a crumb of the path, and it moves there (the
 * picked rows with it). Rows of another project stay where they are; let go anywhere else, nothing moves. */
const dragProps = (r: Row) => ({
  panActivation: DRAG_SIDEWAYS,
  onPanStart: () => {
    if (r.project) return;
    const many = picked().includes(keyOf(r)) ? pickedRows().filter((x) => !x.project) : [];
    carrying.set(many.length > 1 ? many : [r]);
  },
  onPanEnd: (e: PanEvent) => {
    const rows = carrying();
    carrying.set(null);
    dropOn.set(null);
    if (!rows || e.cancelled) return;
    const w = here();
    void dropAt({ x: e.origin.x + e.translation.x, y: e.origin.y + e.translation.y }).then((to) => {
      const moving = to === null ? [] : rows.filter((x) => x.folder !== to);
      if (to !== null && moving.length) w.run(() => void moveRows(moving, to));
    });
  },
});
/** What a place takes a drag with: it files itself for dropAt, and is lit while a drag is over it. */
const dropProps = (to: string, place = 'folder') => ({
  ref: (v: ViewRef) => {
    drops().set(`${place}:${to}`, { to, ref: v });
  },
  onMouseEnter: () => carrying() && dropOn.set(to),
  onMouseLeave: () => dropOn() === to && dropOn.set(null),
});
/** A drop place's fill: quiet while something is dragged, stronger under the pointer, the hover's otherwise. */
const dropFill = (to: string, idle = 'hover:bg-accent') => (carrying() ? (dropOn() === to ? 'bg-primary/25' : 'bg-primary/10') : idle);
const refOf = (r: Row): Ref | null =>
  r.project || r.kind === 'skill' || r.kind === 'component'
    ? null
    : r.kind === 'example'
      ? { kind: 'example', id: r.name, label: r.title }
      : { kind: r.kind, id: r.name, label: r.title };

/** The far-right column of a row that can be seen or heard: a picture's thumbnail (a press opens it), or a filled
 * play button, which plays a sound in place and opens a video in its tab, playing. */
function RowMedia(props: { r: Row }) {
  const r = props.r;
  if (r.swatches?.length)
    return (
      <View class="h-10 w-14 flex-row overflow-hidden rounded-(--radius-sm)" testID={`swatches-${r.name}`}>
        {r.swatches.map((c) => (
          <View class="h-full flex-1" style={{ backgroundColor: c }} />
        ))}
      </View>
    );
  if (r.project) return null;
  if (r.kind === 'media' && r.media === 'image')
    return (
      <Press
        onPress={() => open(r)}
        accessibilityLabel={tr('library.view', { name: r.title })}
        class="h-10 w-14 overflow-hidden rounded-(--radius-sm) bg-muted"
        testID={`thumb-${r.name}`}
      >
        <Image src={fileUrl(r.name)} placeholder={placeholderUrl(r.placeholder)} fadeDuration={FADE_MS} class="h-full w-full object-cover" />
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

/** A right-click menu: a composition exports (with every composition picked with it); a project component goes online. */
const menuOf = (r: Row) => (): MenuEntry[] => {
  if (r.kind === 'component') return [{ label: tr('account.publish_menu'), onSelect: () => void startPublish(r.name, r.title) }];
  const comps = picked().includes(keyOf(r))
    ? picked()
        .filter((k) => k.startsWith('composition:'))
        .map((k) => k.slice('composition:'.length))
    : [r.name];
  return [{ label: comps.length > 1 ? tr('export.library_many', { n: comps.length }) : tr('export.library'), onSelect: () => openExport(comps) }];
};
const folderMenu = (f: { path: string; name: string }) => (): MenuEntry[] => [
  { label: tr('account.publish_folder_menu'), onSelect: () => void startPublishFolder(f.path, f.name) },
];
const hasMenu = (r: Row) => (r.kind === 'composition' || r.kind === 'component') && !r.project;
/** A row or card with its right-click menu, where it has one. */
function WithMenu(props: { r: Row; children: JSX.Element }) {
  return hasMenu(props.r) ? <RightMenu items={menuOf(props.r)}>{props.children}</RightMenu> : props.children;
}

function ItemRow(props: { r: Row }) {
  const r = props.r;
  const here = () => picked().includes(keyOf(r));
  /** Shift or ⌘: into what is picked, or out of it. */
  const add = (k: string) => picked.set(here() ? picked().filter((x) => x !== k) : [...picked(), k]);
  return (
    <WithMenu r={r}>
      <View
        onContextMenu={hasMenu(r) ? popMenu(menuOf(r)) : undefined}
        class={`flex-row items-center gap-(--space-2) rounded-(--radius-lg) pr-(--space-2) ${carried(r) ? 'bg-primary/25' : here() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
        {...dragProps(r)}
        testID={`row-${r.kind}-${r.name}`}
      >
        <View
          onPress={(e) => {
            const k = keyOf(r);
            if (e.modifiers?.shift || e.modifiers?.platform) return add(k);
            // Shift or ⌘ adds the row to what is picked, or takes it away; a double click opens it
            if (e.clickCount >= 2) return open(r);
            picked.set([k]);
          }}
          role="button"
          ref={spot(`item-${r.kind}-${r.name}`, () => (keys) => (keys?.shift ? add(keyOf(r)) : picked.set([keyOf(r)])))}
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
        <If when={isFresh(r)}>
          <Chip label={tr('library.new')} tone="primary" size="sm" testID={`new-${r.kind}-${r.name}`} />
        </If>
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
    </WithMenu>
  );
}

// ---- the library as a grid of cards (the default) or as rows: a card is a 16:9 picture of the thing (a picture's own
// file, a frame of a composition, an asset or a video) or its kind's icon, with its title and what it is under it
type View_ = 'grid' | 'list';
const view = scoped<View_>('grid');
onScope((w) => void Storage.getItem('moga.library-view').then((v) => (v === 'grid' || v === 'list') && view.of(w).set(v)));
export const setView = (v: View_) => {
  view.set(v);
  void Storage.setItem('moga.library-view', v);
};
/** Frames asked for once per row and kept: its URL, '' when it has none. */
const frames = scoped<Record<string, string>>({});
const asked = perScope(() => new Set<string>());
function frameOf(r: Row): string {
  const w = here();
  if (r.kind === 'media' && r.media === 'image') return fileUrl(r.name);
  const k = keyOf(r);
  const got = frames()[k];
  if (got !== undefined || r.project || asked().has(k)) return got ?? '';
  if (r.kind !== 'composition' && r.kind !== 'asset' && r.kind !== 'reference') return '';
  asked().add(k);
  // rendered frames live under out/, which the server hands out as /files/
  const keep = (file?: string) => w.run(() => frames.set({ ...frames(), [k]: file ? outUrl(file) : '' }));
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
    <WithMenu r={r}>
      <View
        onContextMenu={hasMenu(r) ? popMenu(menuOf(r)) : undefined}
        class={`gap-(--space-2) rounded-(--radius-lg) p-(--space-3) ${carried(r) ? 'bg-primary/25' : here() ? 'bg-secondary-container' : 'bg-surface-container-high hover:bg-surface-container-highest'}`}
        style={{ width: props.width }}
        {...dragProps(r)}
        testID={`card-${r.kind}-${r.name}`}
      >
        <View
          role="button"
          onPress={(e) => {
            const k = keyOf(r);
            // Shift or ⌘ adds it to what is picked
            if (e.modifiers?.shift || e.modifiers?.platform) return picked.set(here() ? picked().filter((x) => x !== k) : [...picked(), k]);
            // a press picks it (a sound plays in place); a double click opens it in a tab, as a row does
            if (e.clickCount >= 2) {
              open(r);
              if (r.kind === 'reference') playing.set(true);
              return;
            }
            picked.set([k]);
            if (sound) toggleSound(r.name);
          }}
          accessibilityLabel={
            plays ? `${on() ? tr('preview.pause') : tr('preview.play')} ${r.title}` : tr('library.open', { kind: KIND_NAME(r.kind), title: r.title })
          }
          class="items-center justify-center overflow-hidden bg-surface-container-lowest"
          style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
          testID={`card-open-${r.kind}-${r.name}`}
        >
          {r.swatches?.length ? (
            <SwatchStrip colors={r.swatches} />
          ) : r.kind === 'token' ? (
            <Text
              class="tabular-nums truncate px-(--space-3) text-(length:--type-title-medium) leading-(--type-title-medium-line) text-foreground"
              style={r.type === 'fontFamily' ? { fontFamily: r.value } : undefined}
            >
              {r.type === 'fontFamily' ? 'Aa' : (r.value ?? '')}
            </Text>
          ) : frameOf(r) ? (
            <Image src={frameOf(r)} placeholder={placeholderUrl(r.placeholder)} fadeDuration={FADE_MS} class="absolute inset-0 h-full w-full object-cover" />
          ) : placeholderUrl(r.placeholder) ? (
            // a video's frame is still being made: its blurred placeholder stands in meanwhile
            <Image src={placeholderUrl(r.placeholder)} class="absolute inset-0 h-full w-full object-cover" testID={`card-placeholder-${r.name}`} />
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
          <If when={isFresh(r)}>
            <Chip label={tr('library.new')} tone="primary" size="sm" testID={`new-${r.kind}-${r.name}`} />
          </If>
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
    </WithMenu>
  );
}

/** A token set's picture: its colours side by side, filling the card's picture. */
function SwatchStrip(props: { colors: string[] }) {
  return (
    <View class="absolute inset-0 flex-row" testID="swatch-strip">
      {props.colors.map((c) => (
        <View class="h-full flex-1" style={{ backgroundColor: c }} />
      ))}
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
    <View class="flex-row flex-wrap gap-(--space-3)" onLayout={bind((e) => width.set(e.bounds.size.width))} testID="library-grid">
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
  // another project's tokens picked together come in together, asked once about the ones that clash
  const theirs = () => {
    const ts = pickedRows().filter((r) => r.project && r.kind === 'token');
    return ts.filter((r) => r.project!.id === ts[0]?.project!.id);
  };
  return (
    <>
      <If when={theirs().length > 1}>
        <View
          class="mx-(--space-2) mb-(--space-2) flex-row items-center gap-(--space-2) rounded-(--radius-lg) bg-secondary-container py-(--space-1) pr-(--space-1) pl-(--space-4)"
          testID="picked-theirs"
        >
          <Text class="flex-1 tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-on-secondary-container">
            {tr('library.picked', { n: theirs().length })}
          </Text>
          <Button
            label={tr('library.import_n', { n: theirs().length })}
            icon="folder-input"
            variant="tonal"
            size="sm"
            disabled={!!importing()}
            onPress={() => void importTokens(theirs())}
            testID="picked-import"
          />
          <IconButton icon="x" label={tr('library.unpick')} size="sm" onPress={() => picked.set([])} testID="picked-clear-theirs" />
        </View>
      </If>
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
    </>
  );
}

const pickFiles = () => void importPicked().catch((e: Error) => tell(tr('library.import_error', { why: e.message })));
/** The other ways in, from 添加素材's arrow: files, a folder (a codebase, a Git repository or a website) linked where
 * it is, or what another project has. */
function addVia(v: string) {
  if (v === 'files') return pickFiles();
  if (v === 'folder') return linking.set(true);
  if (v === 'project') scope.set('all');
  if (v === 'token') openTokens('color', { create: true });
}
/** What goes out: the picked compositions (or the one in the preview) as video, or the whole project. */
function exportVia(v: string) {
  if (v === 'video')
    return openExport(
      pickedRows()
        .filter((r) => r.kind === 'composition' && !r.project)
        .map((r) => r.name),
    );
  if (v === 'pack') return void packProject();
  if (v === 'folder') return void exportProject();
}

/** How many of a kind the listing holds: 素材 counts the videos, media, codebases and sites under it too. */
const countOf = (c: Partial<Record<Kind, number>> | undefined, k: Kind) =>
  (c?.[k] ?? 0) + (k === 'asset' ? (c?.component ?? 0) + (c?.reference ?? 0) + (c?.media ?? 0) + (c?.codebase ?? 0) + (c?.site ?? 0) : 0);
/** What narrows the list beyond the search: a kind, a kind of 素材 (only while 素材 is on), or other projects. */
const filtersOn = () => (scope() !== 'here' ? 1 : 0) + kinds().length + (kinds().includes('asset') ? media().length : 0);
const toggleMedia = (m: Media) => media.set(media().includes(m) ? media().filter((x) => x !== m) : [...media(), m]);
const filtering = scoped(false);

function FilterSection(props: { title: string; children: JSX.Element | JSX.Element[]; testID?: string }) {
  return (
    <View class="gap-(--space-2)" testID={props.testID}>
      <Text class="px-(--space-1) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{props.title}</Text>
      <View class="flex-row flex-wrap gap-(--space-2)">{props.children}</View>
    </View>
  );
}

/** One button beside the search for everything that narrows the list, its menu in sections: the kinds, what kind of
 * 素材 once 素材 is on, then which projects (this one, every project, what other projects use, or MOGA Hub online).
 * The button is filled while anything is on, so a narrowed list never looks like the whole library. */
function FilterMenu(props: { counts: Partial<Record<Kind, number>> | undefined; toggle: (k: Kind) => void }) {
  const at = spot('library-filter', () => () => filtering.set(!filtering()));
  const on = () => filtersOn() > 0;
  return (
    <Popover
      open={filtering()}
      onOpenChange={({ open }) => filtering.set(open)}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="w-80 gap-(--space-4) rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
      trigger={
        <View
          ref={at}
          testID="library-filter"
          accessibilityLabel={tr('library.filter')}
          tooltip={<Hint>{tr('library.filter')}</Hint>}
          class={`h-10 w-10 items-center justify-center rounded-(--radius-full) mb-(--space-1) ${on() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
        >
          <Icon name="list-filter" size={20} tone={on() ? 'on-secondary-container' : 'muted-foreground'} />
        </View>
      }
    >
      <View class="gap-(--space-4)" testID="library-filters">
        {/* online there are only components, and no folders: the kinds wait for this project or another */}
        <If when={scope() !== 'online'}>
          <FilterSection title={tr('library.filter.kinds')} testID="kinds">
            {SHOWN.map((k) => (
              <Chip
                label={KIND_TITLE(k)}
                count={countOf(props.counts, k) ? String(countOf(props.counts, k)) : undefined}
                icon={KIND_ICON[k]}
                selected={kinds().includes(k)}
                onPress={() => props.toggle(k)}
                testID={`kind-${k}`}
              />
            ))}
          </FilterSection>
        </If>
        <If when={scope() !== 'online' && kinds().includes('asset')}>
          <FilterSection title={tr('library.filter.media')} testID="media">
            {MEDIA_FILTERS.map((m) => (
              <Chip label={m.label} icon={m.icon} selected={media().includes(m.id)} onPress={() => toggleMedia(m.id)} testID={`media-${m.id}`} />
            ))}
          </FilterSection>
        </If>
        <FilterSection title={tr('library.filter.scope')} testID="scopes">
          {SCOPES.map((x) => (
            <Chip label={x.label} icon={x.icon} selected={scope() === x.id} onPress={() => scope.set(x.id)} testID={`scope-${x.id}`} />
          ))}
        </FilterSection>
        <If when={on()}>
          <View class="flex-row justify-end">
            <Button label={tr('library.filter.clear')} icon="x" variant="text" size="sm" onPress={clearFilters} testID="library-filter-clear" />
          </View>
        </If>
      </View>
    </Popover>
  );
}
function clearFilters() {
  scope.set('here');
  kinds.set([]);
  media.set([]);
}

/** What the menu has on, under the search while the menu is shut: each a chip whose × takes it off. Nothing on, no row. */
function ActiveFilters(props: { toggle: (k: Kind) => void }) {
  const scoped_ = () => SCOPES.find((x) => x.id === scope() && x.id !== 'here');
  return (
    <If when={filtersOn() > 0}>
      <View class="flex-row flex-wrap gap-(--space-2)" testID="active-filters">
        {scoped_() ? (
          <Chip label={scoped_()!.label} icon={scoped_()!.icon} selected onRemove={() => scope.set('here')} testID={`active-scope-${scope()}`} />
        ) : null}
        {kinds().map((k) => (
          <Chip label={KIND_TITLE(k)} icon={KIND_ICON[k]} selected onRemove={() => props.toggle(k)} testID={`active-kind-${k}`} />
        ))}
        {kinds().includes('asset')
          ? MEDIA_FILTERS.filter((m) => media().includes(m.id)).map((m) => (
              <Chip label={m.label} icon={m.icon} selected onRemove={() => toggleMedia(m.id)} testID={`active-media-${m.id}`} />
            ))
          : null}
      </View>
    </If>
  );
}

/** Grid or list, as two icons at the right of the library's header (App.tsx gives it to the panel). */
export function LibraryViewSwitch() {
  return (
    <If when={scope() !== 'online'}>
      <View>
        <Segmented
          value={view()}
          onChange={setView}
          testID="library-view"
          items={[
            { value: 'grid', label: tr('library.grid'), icon: 'layout-grid' },
            { value: 'list', label: tr('library.list'), icon: 'list' },
          ]}
        />
      </View>
    </If>
  );
}

export function AssetsPane() {
  // the guide's demo rows count with the project's
  const counts = computed(() => {
    const c = listing()?.counts;
    if (!c || !demo().length) return c;
    const out = { ...c };
    for (const r of demo()) out[r.kind] = (out[r.kind] ?? 0) + 1;
    return out;
  });
  const toggle = (k: Kind) => kinds.set(kinds().includes(k) ? kinds().filter((x) => x !== k) : [...kinds(), k]);
  const over = signal(false);
  return (
    <View
      class="flex-1 rounded-(--radius-lg)"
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
      <View class="gap-(--space-2) px-(--space-4) pb-(--space-2)">
        {/* the search, and beside it what narrows it: kinds, what kind of 素材 and which projects, in one menu */}
        <View class="flex-row items-end gap-(--space-2)">
          <View class="min-w-0 flex-1">
            <TextField
              value={query()}
              onChange={query.set}
              label={tr('library.search')}
              placeholder={tr('library.search_placeholder')}
              testID="browse-search"
            />
          </View>
          <FilterMenu counts={counts()} toggle={toggle} />
        </View>
        {/* what comes in and what goes out, each a word and an icon: 添加素材 picks files, its arrow the other ways in */}
        <View class="flex-row flex-wrap items-center gap-(--space-2)" testID="library-actions">
          <SplitButton
            size="sm"
            label={tr('library.add_assets')}
            icon="plus"
            onPress={pickFiles}
            items={[
              { value: 'files', title: tr('library.add_files'), icon: 'plus' },
              { value: 'folder', title: tr('library.add_folder_ref'), icon: 'folder-code' },
              { value: 'project', title: tr('library.add_from_project'), icon: 'folder-input' },
              { value: 'token', title: tr('library.add_token'), icon: 'swatch-book' },
            ]}
            value=""
            onChange={addVia}
            menuLabel={tr('library.add_more')}
            align="start"
            testID="import"
            menuTestID="import-more"
          />
          <Picker
            outlined
            lead="download"
            label={tr('library.export')}
            placeholder={tr('library.export')}
            value={null}
            items={[
              { value: 'video', title: tr('library.export_video'), icon: 'film' },
              { value: 'pack', title: tr('library.export_pack'), icon: 'box' },
              { value: 'folder', title: tr('library.export_folder'), icon: 'arrow-up' },
            ]}
            onChange={exportVia}
            testID="library-export"
          />
          <View class="flex-1" />
          <IconButton icon="clapperboard" label={tr('preview.new_composition')} onPress={() => openFormat('new')} testID="new-composition" />
          <IconButton icon="folder-plus" label={tr('library.new_folder')} onPress={() => void makeFolder()} testID="new-folder" />
        </View>
        <ActiveFilters toggle={toggle} />
      </View>
      <If when={scope() !== 'online'}>
        <Crumbs />
      </If>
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
      <Picked />
      <ClashDialog />
      <Scroll class="flex-1" contentClass="gap-(--space-1) px-(--space-2) pb-(--space-4)" testID="browser">
        <If when={folder() && !query() && !kinds().length}>
          <Press
            onPress={() => enter(parentOf(folder()))}
            {...dropProps(parentOf(folder()), 'up')}
            class={`flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) ${dropFill(parentOf(folder()))}`}
            accessibilityLabel={tr('library.up')}
            testID="folder-up"
          >
            <Icon name="arrow-up" size={20} tone="muted-foreground" />
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('library.up')}</Text>
          </Press>
        </If>
        {/* the folder being named comes first, where 新建文件夹 was pressed, not wherever its name sorts */}
        {(scope() === 'online' ? [] : [...(listing()?.folders ?? [])].sort((a, b) => Number(b.path === renaming()) - Number(a.path === renaming()))).map((f) =>
          renaming() === f.path ? (
            <View class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-1)" testID={`folder-${f.path}`}>
              <Icon name="folder" size={20} tone="primary" />
              <View class="flex-1">
                <TextField
                  value={newName()}
                  onChange={newName.set}
                  onSubmit={() => void renameFolder()}
                  onEscape={() => renaming.set(null)}
                  autoFocus
                  selectTextOnFocus
                  label={tr('library.folder_name')}
                  testID="folder-name"
                />
              </View>
            </View>
          ) : (
            // a folder's right-click menu publishes it as a bundle: its components, skills and rules together
            <RightMenu items={folderMenu(f)}>
              <View onContextMenu={popMenu(folderMenu(f))}>
                <Press
                  onPress={() => enter(f.path)}
                  {...dropProps(f.path)}
                  class={`flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) ${dropFill(f.path)}`}
                  accessibilityLabel={tr('library.open_folder', { name: f.name })}
                  testID={`folder-${f.path}`}
                >
                  <Icon name="folder" size={20} tone="primary" />
                  <View class="flex-1">
                    <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{f.name}</Text>
                  </View>
                  <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{String(f.items)}</Text>
                </Press>
              </View>
            </RightMenu>
          ),
        )}
        {/* marks keep their richer card (the clip plays in place); everything else is a row. The rows come in once
            they have loaded, not in a cut */}
        <If when={scope() === 'online'}>
          <OnlinePane q={query} />
        </If>
        <If when={!!listing() && scope() !== 'online'}>
          <Enter class="gap-(--space-1)">
            {(() => {
              const rows = items().filter((r) => !media().length || !kinds().includes('asset') || (!!r.media && media().includes(r.media)));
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
        <If when={scope() !== 'online' && listing() && !listing()!.folders.length && !items().length}>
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
      {/* files or a folder dragged over: it says what letting go does */}
      <If when={over()}>
        <View
          class="absolute inset-0 items-center justify-center rounded-(--radius-lg) bg-primary/10"
          style={{ pointerEvents: 'none' }}
          testID="library-drop-hint"
        >
          <View class="max-w-80 items-center gap-(--space-2) rounded-(--radius-xl) bg-primary-container px-(--space-6) py-(--space-5) shadow-lg">
            <Icon name="download" size={24} tone="on-primary-container" />
            <Text class="text-center text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-on-primary-container">
              {tr('library.drop_here')}
            </Text>
            <Text class="text-center text-(length:--type-body-small) leading-(--type-body-small-line) text-on-primary-container">
              {tr('library.drop_body')}
            </Text>
          </View>
        </View>
      </If>
    </View>
  );
}
