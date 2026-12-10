// The library's state: what a row is, its kinds and media, the scope, folder, kinds and search it is browsed by, the
// listing the server gives back (with the guide's demo rows and what was brought in lately ahead), what is picked, and
// the grid or list view. Split from assets.tsx.
import { Storage, untracked } from 'nsh';
import { togglesOne, type Held } from '../ui/held';
import { type IconName, type Tone } from '../ui/icon';
import { LABELS, LOOK, iconOfComposition, isComponentIcon, type Label } from '../ui/labels';
import { op, type Ref } from '../api';
import { examples, templates } from '../store';
import { beforeProject } from '../before-project';
import { tokenList } from './choices';
import type { Imported } from './imports';
import { t as tr } from 'nsh/i18n';
import { onScope, scoped, scopeEffect } from '../scope';

export type { Imported };

export type Kind =
  | 'composition'
  | 'asset'
  | 'component'
  | 'reference'
  | 'media'
  | 'codebase'
  | 'code'
  | 'site'
  | 'document'
  | 'token'
  | 'template'
  | 'skill'
  | 'rule'
  | 'example';
export type Row = {
  kind: Kind;
  name: string;
  title: string;
  detail: string;
  folder: string;
  tags: string[];
  /** What describe said it shows (its text), for what can be described. */
  described?: string;
  good?: number;
  bad?: number;
  verdict?: 'good' | 'bad';
  media?: Media;
  /** A composition's or a video's length (s); placeholder: its picture's blurred stand-in (a ThumbHash). */
  duration?: number;
  placeholder?: string;
  /** When its file was made and last changed (ms), for what is kept in a file. */
  created?: number;
  modified?: number;
  /** In another project (the 所有工程 view): 导入 copies it here. */
  project?: { id: string; name: string };
  /** A copy taken from another project. */
  from?: { project: string; projectName?: string; name: string };
  /** Other projects that copied it. */
  usedBy?: { project: string; projectName: string; as: string }[];
  /** A colour token's light and dark. */
  swatches?: string[];
  /** Its colour label (a composition's own, or its kind's) and a composition's icon (ui/labels.ts). */
  label?: string;
  icon?: string;
  /** A token's type and its value as written. */
  type?: string;
  value?: string;
  /** A file elements show that is not there (missing.tsx): how they name it, whether it can be downloaded again. */
  missing?: { src: string; refetch: boolean; uses: number };
  /** A media file live sync left in the cloud (the web version): brought when played, not before. */
  cloud?: true;
};
/** A local library item in a message. A skill is invoked with / and another project's row is imported first. */
export const refOf = (r: Row): Ref | null => (r.project || r.kind === 'skill' ? null : { kind: r.kind, id: r.name, label: r.title });

export type Listing = {
  folder: string;
  folders: { path: string; name: string; items: number }[];
  items: Row[];
  counts: Record<Kind, number>;
  /** The tags of what the view holds, most used first. */
  tags?: { tag: string; count: number }[];
};

// what a person sees: 合成, 素材, 技能 and 规则 (the project's lint rules; projects have their own panel). A video brought in to learn from is a video
// 素材, and the product's own source folder (a codebase, linked where it is) is a 代码 素材; templates and judged examples stay underneath (the agent reads them), out of the browser
export type Media = 'motion' | 'video' | 'image' | 'audio' | 'subtitle' | 'lut' | 'code' | 'web';
export const SHOWN: Kind[] = ['composition', 'asset', 'token', 'skill', 'rule'];
export const MEDIA: { id: Media; label: string; icon: IconName }[] = [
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
    icon: 'music',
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
export const MEDIA_FILTERS = MEDIA.filter((m) => m.id !== 'code' && m.id !== 'web');
export const media = scoped<Media[]>([]);
/** The tag the library is narrowed to ('' none). */
export const tagFilter = scoped('');
/** A row's icon: a 素材 by what it is (a sound, a picture), anything else by its kind. */
export const iconOf = (r: Row): IconName =>
  r.kind === 'composition'
    ? iconOfComposition(r.icon)
    : r.kind === 'media' && r.media
      ? (MEDIA.find((m) => m.id === r.media)?.icon ?? KIND_ICON.media)
      : r.kind === 'component' && r.icon && isComponentIcon(r.icon)
        ? r.icon
        : KIND_ICON[r.kind];
/** A row's icon colour: its label's ink (a row with none, a skill or a rule, keeps the primary). */
export const inkOf = (r: Row): Tone => (r.label && (LABELS as readonly string[]).includes(r.label) ? LOOK[r.label as Label].ink : 'primary');
/** A kind in a sentence ("open composition intro"), and as a heading over a list of them. */
export const KIND_NAME = (k: Kind) => tr(`library.kind.${k}`);
export const KIND_TITLE = (k: Kind) => tr(`library.kinds.${k}`);
export const KIND_ICON: Record<Kind, IconName> = {
  composition: 'clapperboard',
  asset: 'shapes',
  component: 'component',
  reference: 'video',
  media: 'image',
  codebase: 'folder-code',
  code: 'file-code',
  site: 'globe',
  document: 'file-text',
  token: 'swatch-book',
  template: 'layout-template',
  skill: 'slash',
  rule: 'ruler',
  example: 'quote',
};

export type Scope = 'here' | 'all' | 'shared' | 'online' | 'cloud';
export const SCOPES: { id: Scope; label: string; icon: IconName }[] = [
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
  // MOGA Hub: what one published, or an organization of theirs (its private packages too)
  {
    id: 'cloud',
    get label() {
      return tr('library.scope.cloud');
    },
    icon: 'cloud',
  },
];
export const scope = scoped<Scope>('here');
/** The library lists MOGA Hub's packages, not a project's: 在线 or 云端. */
export const onHub = () => scope() === 'online' || scope() === 'cloud';
export const folder = scoped('');
export const kinds = scoped<Kind[]>([]);
export const query = scoped('');
export const listing = scoped<Listing | null>(null);
/** Rows a panel guide shows for a while, so search, filters and picking have something to work on: drawn here only,
 * never saved in the project, never in its history, and gone when the guide ends. */
export const demo = scoped<Row[]>([]);
export const showDemoRows = (rows: Pick<Row, 'kind' | 'name' | 'title' | 'detail' | 'media'>[]) => demo.set(rows.map((r) => ({ folder: '', tags: [], ...r })));
/** The guide is done: its rows go, and so do the search, filters and picks its demos made. */
export function hideDemoRows() {
  demo.set([]);
  query.set('');
  kinds.set([]);
  media.set([]);
  tagFilter.set('');
  picked.set([]);
}
/** The demo rows that this view would list: at the top level of this project, matching the search and the kinds. */
export const demoShown = () => {
  const q = query().trim().toLowerCase();
  const ks = kinds().flatMap((k) => (k === 'asset' ? ['asset', 'component', 'reference', 'media', 'codebase', 'site', 'document'] : [k]));
  return scope() !== 'here' || folder() ? [] : demo().filter((r) => (!q || r.title.toLowerCase().includes(q)) && (!ks.length || ks.includes(r.kind)));
};
/** Everything listed: the guide's demo rows first, then the project's. */
/** What was brought in lately in this window, newest first: the library lists it ahead of the rest, marked new, so a
 * file dropped into the conversation is found at the top rather than somewhere in the alphabet. */
export const fresh = scoped<Imported[]>([]);
export const isFresh = (r: Row) => !r.project && fresh().some((x) => r.name === x.name || r.name === x.path || x.path.endsWith('/' + r.name));
export const items = () => {
  const all = [...demoShown(), ...(listing()?.items ?? [])];
  const rank = (r: Row) => fresh().findIndex((x) => r.name === x.name || r.name === x.path || x.path.endsWith('/' + r.name));
  const now = all.filter(isFresh).sort((a, b) => rank(a) - rank(b));
  return now.length ? [...now, ...all.filter((r) => !isFresh(r))] : all;
};
// the rows picked: a click picks one, ⌘/Ctrl click adds or takes one away, Shift click picks every row from the last one
// clicked to it, in the order the library shows them (as in Finder and Explorer)
export const picked = scoped<string[]>([]);
/** What the library lists: everything, narrowed to the kinds of 素材 picked (the server lists every 素材). */
export const shown = () => items().filter((r) => !media().length || !kinds().includes('asset') || (!!r.media && media().includes(r.media)));
/** The row a Shift click ranges from: the last one clicked without Shift. */
const anchor = scoped('');
/** A press on a row or card with these keys held: picks it alone, adds or takes it out (⌘/Ctrl), or picks the range
 * from the anchor to it (Shift; the anchor stays, so a second Shift click redraws the range from the same row). */
export function pressPick(r: Row, held: Held) {
  const k = keyOf(r);
  const cur = untracked(picked);
  const from = untracked(anchor);
  if (held?.shift && from) {
    const order = untracked(shown)
      .filter((x) => x.kind !== 'example')
      .map(keyOf);
    const a = order.indexOf(from),
      b = order.indexOf(k);
    if (a >= 0 && b >= 0) {
      const range = order.slice(Math.min(a, b), Math.max(a, b) + 1);
      // ⌘/Ctrl with Shift adds the range to what is picked
      return picked.set(togglesOne(held) ? [...new Set([...cur, ...range])] : range);
    }
  }
  anchor.set(k);
  if (held?.shift || togglesOne(held)) return picked.set(cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]);
  picked.set([k]);
}
/** What the library shows and what is picked in it, for the guide to see a person pick or bring in a file. */
export const libraryRows = () => listing()?.items ?? [];
/** The view the library shows (grid or list), so a guide can put it back. */
export const libraryView = () => view();
/** A row's detail as the server words it (in Chinese), in the language Studio shows: its kind, and the words around
 * the numbers. What the person or the agent wrote (descriptions) stays as written. */
export const DETAIL_WORDS: [RegExp, (...m: string[]) => string][] = [
  [/^合成 · ([\d.]+) s · (\d+) 个元素/, (_, d, n) => tr('library.detail.composition', { d, n })],
  [/^技能 · 这个工程的/, () => tr('library.detail.skill_project')],
  [/^技能 · MOGA 自带/, () => tr('library.detail.skill_builtin')],
  [/^规则 · 这个工程的/, () => tr('library.detail.rule_project')],
  [/^规则 · 风格/, () => tr('library.detail.rule_style')],
  [/^规则 · 代码/, () => tr('library.detail.rule_code')],
  [/^素材 · 文件丢失 · 用在 (\d+) 处/, (_, n) => tr('missing.detail', { n })],
  [/^素材 · 视频/, () => `${tr('chat.asset')} · ${tr('chat.video')}`],
  [/^素材 · 图片/, () => `${tr('chat.asset')} · ${tr('chat.media.image')}`],
  [/^素材 · 音频/, () => `${tr('chat.asset')} · ${tr('chat.media.audio')}`],
  [/^素材 · 字幕/, () => `${tr('chat.asset')} · ${tr('chat.media.subtitle')}`],
  [/^素材/, () => tr('chat.asset')],
  [/^模板/, () => tr('library.detail.template')],
  [/^网站/, () => tr('library.detail.site')],
  [/^文档 · (\w+) · (\d+) 页/, (_, f, n) => tr('library.detail.document_pages', { f, n })],
  [/^文档/, () => tr('library.detail.document')],
  [/^Token · (\w+)/, (_, t) => `Token · ${tr(`tokens.type_${t}` as 'tokens.type_color')}`],
];
export function localDetail(detail: string) {
  for (const [re, say] of DETAIL_WORDS) {
    const m = re.exec(detail);
    if (m) return say(...m) + detail.slice(m[0].length);
  }
  return detail;
}
export const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
/** The folder whose name is being typed (its path), as a new folder's is the moment it is made. */
export const renaming = scoped<string | null>(null);
export const newName = scoped('');
/** The order the library lists in: as the project keeps them (kind by kind), or by name, length, when made or when
 * last changed, ascending or descending. Kept for the next time, like the view. The direction stays as it was when
 * what to sort by changes; pressing the same sort again flips it. */
export type Sort = 'default' | 'name' | 'duration' | 'created' | 'modified';
export type Order = 'asc' | 'desc';
export const SORTS: { id: Sort; icon: IconName }[] = [
  { id: 'default', icon: 'shapes' },
  { id: 'name', icon: 'arrow-down-a-z' },
  { id: 'duration', icon: 'timer' },
  { id: 'created', icon: 'calendar-plus' },
  { id: 'modified', icon: 'calendar-clock' },
];
export const SORT_LABEL = (s: Sort) => tr(`library.sort.${s}`);
export const sort = scoped<Sort>('default');
export const order = scoped<Order>('asc');
onScope(
  (w) =>
    void Storage.getItem('moga.library-sort').then((v) => {
      const [s, o] = (v ?? '').split(':');
      if (SORTS.some((x) => x.id === s)) sort.of(w).set(s as Sort);
      if (o === 'asc' || o === 'desc') order.of(w).set(o);
    }),
);
/** Sorts by s, keeping the direction picked before: a person who chose 降序 for names keeps it for durations. */
export function setSort(s: Sort, o: Order = order()) {
  sort.set(s);
  order.set(o);
  void Storage.setItem('moga.library-sort', `${s}:${o}`);
}
/** How long ago a time was, in the words the conversations list uses. */
const since = (t: number) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return tr('time.just_now');
  if (s < 3600) return tr('time.minutes_ago', { n: Math.floor(s / 60) });
  if (s < 86400) return tr('time.hours_ago', { n: Math.floor(s / 3600) });
  return tr('time.days_ago', { n: Math.floor(s / 86400) });
};
/** A row's detail with what the order is by, when the detail does not say it already: a sound's length, or how long
 * ago it was made or last changed. */
export function sortedDetail(r: Row, detail: string) {
  const s = sort();
  const t = s === 'created' || s === 'modified' ? r[s] : undefined;
  const note = t ? since(t) : s === 'duration' && r.kind === 'media' && r.duration !== undefined ? `${r.duration.toFixed(1)} s` : '';
  return note ? `${detail} · ${note}` : detail;
}
export async function browse() {
  if (onHub()) return;
  const set = listing.set;
  const got = await op<Listing>('browse', {
    folder: folder(),
    scope: scope(),
    // 素材 covers the videos brought in to learn from, and the product's codebases, too
    kind: (kinds().length ? kinds() : SHOWN).flatMap((k) =>
      k === 'asset' ? ['asset', 'component', 'reference', 'media', 'codebase', 'site', 'document'] : [k],
    ),
    ...(query().trim() ? { q: query().trim() } : {}),
    ...(tagFilter() ? { tag: tagFilter() } : {}),
    ...(sort() !== 'default' ? { sort: sort(), order: order() } : {}),
  });
  set(got);
}
scopeEffect(() => {
  folder();
  scope();
  kinds();
  query();
  tagFilter();
  sort();
  order();
  examples(); // re-read when anything is judged or changed
  templates();
  // nothing of a project on a start screen that opened none (store.ts beforeProject)
  if (beforeProject()) return;
  tokenList(); // a token made, changed or copied in
  void browse();
});
// another project's rows are keyed by it too: its token set "tokens" is not this project's
/** The row being copied in from another project, while it is. */
export const importing = scoped('');
export const keyOf = (r: Row) => `${r.project ? r.project.id + '/' : ''}${r.kind}:${r.name}`;
export type View_ = 'grid' | 'list';
export const view = scoped<View_>('grid');
onScope((w) => void Storage.getItem('moga.library-view').then((v) => (v === 'grid' || v === 'list') && view.of(w).set(v)));
export const setView = (v: View_) => {
  view.set(v);
  void Storage.setItem('moga.library-view', v);
};
/** A sort chip pressed: the one already on flips its direction; another takes over in the same direction. */
export const pressSort = (s: Sort) => (s === sort() && s !== 'default' ? setSort(s, order() === 'asc' ? 'desc' : 'asc') : setSort(s));
/** The icon a sort shows while it is on: which way it runs. */
export const orderIcon = () => (order() === 'asc' ? ('arrow-up-narrow-wide' as const) : ('arrow-down-wide-narrow' as const));
