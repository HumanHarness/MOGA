// The Marketplace's items, one by one, as trymoga.app/market lists them: the chips that list items (组件, 技能, 调色风格,
// 设计令牌, 规则: hub_items kind) and the media chips (图片, 视频, 音乐, 音效: hub_items kind media, by type and use), and
// under 全部 what a search finds of every kind. Each from component packages, bundles and media packages alike, and
// imported alone into this project (hub_import items). A card: its cover (a component's frame), its kind's chip and the
// package it comes from, its title and words, who published it, and 导入. A media file's cover is what it is: a picture
// itself; a video its poster, and the pointer moving across it scrubs through ten of its frames (one strip of stills: no
// video plays in the list); a sound its waveform from the peaks the Hub keeps, with ▶ to hear it (one sound at a time:
// listen.ts) and its length. Its cover or title opens it on its own (market-item-detail.tsx), larger, playing.
import { effect, signal, Text, untracked, View, type Signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Empty, Picture } from '../ui/surface';
import { Icon } from '../ui/icon';
import { concentric } from '../ui/shape';
import { CircularProgress } from '../ui/progress';
import { LOOK } from '../ui/labels';
import { base, rpc, stillInProject } from '../api';
import { ask as cachedAsk, kept } from '../query';
import { launching, mode, refresh, tell } from '../store';
import { bind, here, scopedLinked } from '../scope';
import { CardImport } from './card-import';
import { cardJob, cardKey, importFromHub, importItemFromHub } from './imports';
import { placeLayer } from './timeline-add';
import { heard, sounding, toggleSound } from './listen';
import { openMarketPreview } from './market-preview-open';
import { filterLabel, isMediaFilter, itemLook, kindIcon, kindLabel, MEDIA_FILTERS, type ItemFilter, type MediaFilter } from './package-kinds';
import { coverOf, type HubCard, type HubSort } from './online';
import { CardList } from './card-list';

/** What a media file says about itself on the Hub (ops/media-meta.ts MediaInfo). */
export type MediaInfo = {
  type?: 'image' | 'video' | 'audio';
  use?: string;
  duration?: number;
  width?: number;
  height?: number;
  fps?: number;
  loop?: { start: number; end: number };
  bpm?: number;
  key?: string;
  peaks?: string;
  credit?: { author?: string; source?: string; title?: string; license?: string };
};

/** One item on the Hub, as hub_items lists it (and hub_info a bundle's, without its package). */
export type HubItem = {
  kind: string;
  name: string;
  title: string;
  description: string;
  /** it is the whole package (a component package's one component) */
  whole?: boolean;
  media?: MediaInfo;
  previews?: Record<string, string>;
  /** each cover 640 wide (WebP) by theme, for cards */
  thumbs?: { light?: string; dark?: string };
  placeholders?: Record<string, string>;
  /** a shared layer: how long it plays (its keyframes at the times they had) */
  layer?: { duration: number; fps: number };
  /** a layer's add_elements package, once imported: @scope/name/<layer> */
  place?: string;
  /** a sound to hear (an .m4a), a video's ten frames side by side (a JPEG), the file itself */
  audio?: string;
  sprite?: string;
  file?: string;
  package: HubCard & { license?: string; publisher?: { name: string; avatar?: string } };
  imported?: boolean;
  /** the file's sha256: the same file in two packages (a category's pack and the pack of all) shows once */
  sha256?: string;
};

/** What a list of items lists: one kind of item, one kind of media file, or (`any`) every kind, for a search. */
export type ItemsFilter = ItemFilter | MediaFilter | 'any';

export type Items = {
  filter: () => ItemsFilter;
  q: () => string;
  sort: () => HubSort;
  found: Signal<HubItem[] | null>;
  failed: Signal<string>;
  more: Signal<boolean>;
  loadingMore: Signal<boolean>;
  limit: number;
  asked: { n: number };
  /** Opens an item on its own (the detail view). */
  onOpen?: (i: HubItem) => void;
};

export const keyOf = (i: HubItem) => i.sha256 ?? `${i.package.name} ${i.kind}:${i.name}`;

async function searchItems(m: Items, next = false) {
  const w = here();
  const ask = next ? m.asked.n : ++m.asked.n;
  const offset = next ? (m.found()?.length ?? 0) : 0;
  const f = m.filter();
  const input = {
    ...(isMediaFilter(f) ? { kind: 'media' as const, ...MEDIA_FILTERS[f] } : f === 'any' ? {} : { kind: f }),
    query: m.q().trim(),
    sort: m.sort(),
    limit: m.limit,
    ...(offset ? { offset } : {}),
  };
  // kept in the Studio's cache by what it was asked with (query.ts): the same chip again shows at once
  const key = ['hub_items', JSON.stringify(input)];
  const show = (r: { items: HubItem[] }) => {
    m.failed.set('');
    const had = next ? (m.found() ?? []) : [];
    const seen = new Set(had.map(keyOf));
    m.found.set([...had, ...r.items.filter((i) => !seen.has(keyOf(i)) && !!seen.add(keyOf(i)))]);
    m.more.set(r.items.length === m.limit);
  };
  const before = next ? undefined : kept<{ items: HubItem[] }>(key);
  if (before) show(before);
  try {
    const r = await cachedAsk(key, () => rpc('hub_items', input, w));
    if (ask !== m.asked.n) return;
    show(r);
  } catch (e) {
    if (ask !== m.asked.n) return;
    if (next || before) return m.more.set(false);
    m.found.set([]);
    m.more.set(false);
    m.failed.set((e as Error).message);
  }
}

/** The next page of items, when there is one and none is on its way. */
export async function loadMoreItems(m: Items) {
  if (!m.more() || m.loadingMore() || !m.found()?.length) return;
  m.loadingMore.set(true);
  try {
    await searchItems(m, true);
  } finally {
    m.loadingMore.set(false);
  }
}

/** The items matching the words searched for under one chip (none: nothing is asked), a page at a time, in the
 * Marketplace's order; asked again when any of them changes. */
export function useItems(props: {
  q: () => string;
  filter: () => ItemsFilter | null;
  sort?: () => HubSort;
  limit?: number;
  onOpen?: (i: HubItem) => void;
}): Items {
  const m: Items = {
    filter: () => props.filter() ?? 'any',
    q: props.q,
    sort: () => props.sort?.() ?? 'hot',
    found: signal<HubItem[] | null>(null),
    failed: signal(''),
    more: signal(false),
    loadingMore: signal(false),
    limit: props.limit ?? 30,
    asked: { n: 0 },
    onOpen: props.onOpen,
  };
  effect(() => {
    props.q();
    m.sort();
    if (props.filter() === null) return;
    void untracked(() => (m.found.set(null), searchItems(m)));
  });
  return m;
}

/** Brings one item into this project: a component package's component as its package, anything else alone (hub_import
 * items); a shared layer with its package, then into the composition on the timeline at the playhead (placeLayer).
 * True once it is in. */
export async function importItem(i: HubItem): Promise<boolean> {
  const w = here();
  const current = stillInProject(w);
  const ok = i.whole ? await importFromHub({ name: i.package.name, title: i.title }) : await importItemFromHub(i.package.name, `${i.kind}:${i.name}`, i.title);
  if (!ok || !current()) return false;
  if (i.kind === 'layer' && (await placeLayer(`${i.package.name}/${i.name}`, w))) {
    if (!current()) return false;
    w.run(() => tell(tr('market.layer_placed', { title: i.title })));
    return true;
  }
  // it is in, whether or not the project can be read again just now
  await w.run(refresh).catch(() => {});
  if (!current()) return false;
  w.run(() => tell(tr('library.online.imported_now', { title: i.title })));
  return true;
}

/** The items brought in from this window since it opened, by keyOf: every card and view of one says 已导入 at once. */
const brought = scopedLinked<ReadonlySet<string>>(() => {
  base();
  return new Set();
});
/** Whether this project has the item: as the Hub's answer said, or brought in since. */
export const isIn = (i: HubItem) => !!i.imported || brought().has(keyOf(i));

/** The items on their way in from this window, by keyOf: their download, then placing them or reading the project
 * again. Every card and view of one shows it, and others can be brought in meanwhile. */
const bringing = scopedLinked<ReadonlySet<string>>(() => {
  base();
  return new Set();
});
/** An item's download, while it goes or once it failed. */
const itemJob = (i: HubItem) => cardJob(i.whole ? cardKey(i.package.name) : cardKey(i.package.name, `${i.kind}:${i.name}`));
/** Whether an item's card shows its download rather than 导入: on its way in, or it failed. */
export const inFlight = (i: HubItem) => bringing().has(keyOf(i)) || (!isIn(i) && itemJob(i)?.state === 'failed');

/** Imports an item of a list and marks it in there (and in `also`, the list a detail view was opened from). */
export async function importListed(m: Pick<Items, 'found'>, i: HubItem, also?: Pick<Items, 'found'>) {
  const w = here();
  const key = keyOf(i);
  const current = stillInProject(w);
  if (bringing().has(key)) return;
  bringing.update((all) => new Set([...all, key]));
  const mark = (l: Pick<Items, 'found'>) => l.found.set((l.found() ?? []).map((x) => (keyOf(x) === key ? { ...x, imported: true } : x)));
  try {
    if ((await importItem(i)) && current())
      w.run(() => {
        brought.set(new Set([...brought(), key]));
        mark(m);
        if (also) mark(also);
      });
  } finally {
    if (current()) w.run(() => bringing.update((all) => new Set([...all].filter((k) => k !== key))));
  }
}

/** Seconds as a card's badge says them: 0.6 s, 12 s, 1:05. */
export function lengthOf(s: number): string {
  if (s < 10) return `${Math.round(s * 10) / 10} s`;
  if (s < 60) return `${Math.round(s)} s`;
  const r = Math.round(s);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
}

/** The peaks the Hub keeps (min/max signed-byte pairs, base64) as `bars` heights from 0 to 1, the loudest of each span. */
export function barsOf(peaks: string | undefined, bars: number): number[] {
  if (!peaks) return [];
  let raw = '';
  try {
    raw = atob(peaks);
  } catch {
    return [];
  }
  const pairs = Math.floor(raw.length / 2);
  if (!pairs) return [];
  const amp = (k: number) => Math.max(Math.abs((raw.charCodeAt(2 * k) << 24) >> 24), Math.abs((raw.charCodeAt(2 * k + 1) << 24) >> 24)) / 127;
  const out: number[] = [];
  for (let b = 0; b < bars; b++) {
    let top = 0;
    for (let k = Math.floor((b * pairs) / bars); k < Math.max(Math.floor(((b + 1) * pairs) / bars), Math.floor((b * pairs) / bars) + 1); k++)
      top = Math.max(top, amp(Math.min(k, pairs - 1)));
    out.push(top);
  }
  // drawn against the loudest, so a quiet sound still shows its shape
  const most = Math.max(...out, 0.001);
  return out.map((v) => v / most);
}

const CARD_PAD = 'space-3';
export const PICTURE_RADIUS = concentric('radius-lg', CARD_PAD);
const CARD_MIN = 168;
const WAVE_H = 40;
const BARS = 40;

export function Badge(props: { text: string; testID?: string }) {
  return (
    <View class="absolute bottom-(--space-1) right-(--space-1) rounded-(--radius-sm) bg-black/60 px-(--space-1)" testID={props.testID}>
      <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-white">{props.text}</Text>
    </View>
  );
}

/** An item's cover in the theme on screen (a picture itself), with its size; else its kind's mark on its kind's tint,
 * as the site draws an item with no cover (a skill, a rule). */
function CoverTop(props: { i: HubItem }) {
  const i = props.i;
  const src = coverOf(i, mode());
  const label = kindLabel(itemLook(i));
  const tint = !src && label ? LOOK[label] : undefined;
  return (
    <View
      class={`items-center justify-center overflow-hidden ${tint ? tint.fillSoft : 'bg-surface-container-lowest'}`}
      style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
    >
      {src ? (
        <Picture src={src} placeholder={i.placeholders?.[mode()] ?? i.placeholders?.light} class="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <Icon name={kindIcon(itemLook(i))} size={24} tone={tint?.ink ?? 'muted-foreground'} />
      )}
      {i.media?.width && i.media.height ? <Badge text={`${i.media.width}×${i.media.height}`} /> : null}
      {i.layer ? <Badge text={lengthOf(i.layer.duration)} testID={`item-length-${i.name}`} /> : null}
    </View>
  );
}

/** A video: its poster, and across it, as the pointer moves, the one of its ten frames under the pointer. */
function VideoTop(props: { i: HubItem; width: number }) {
  const i = props.i;
  const frame = signal(-1);
  const box = props.width;
  const poster = coverOf(i, mode());
  return (
    <View
      class="overflow-hidden bg-surface-container-lowest"
      style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
      onMouseMove={bind((e) => i.sprite && frame.set(Math.max(0, Math.min(9, Math.floor((e.position.x / Math.max(1, box)) * 10)))))}
      onMouseLeave={() => frame.set(-1)}
      testID={`media-video-${i.name}`}
    >
      {poster ? <Picture src={poster} class="absolute inset-0 h-full w-full object-cover" /> : null}
      {i.sprite && frame() >= 0 ? (
        // the strip is ten frames wide: moved left by the frame's place, it shows that one
        <View class="absolute inset-y-0" style={{ left: -frame() * box, width: box * 10 }} testID={`media-frame-${i.name}`}>
          <Picture src={i.sprite} class="h-full w-full object-fill" />
        </View>
      ) : null}
      {!poster && !i.sprite ? (
        <View class="flex-1 items-center justify-center">
          <Icon name="film" size={24} tone="muted-foreground" />
        </View>
      ) : null}
      {i.media?.duration ? <Badge text={lengthOf(i.media.duration)} /> : null}
    </View>
  );
}

/** A sound's waveform, filled in its colour as far as it has played (`played`, 0 to 1). */
export function Wave(props: { i: HubItem; played: () => number; height: number; bars: number; testID?: string }) {
  const look = LOOK[kindLabel(itemLook(props.i)) ?? 'pink'];
  const bars = barsOf(props.i.media?.peaks, props.bars);
  return (
    <View class="flex-1 flex-row items-center gap-(--space-1)" style={{ height: props.height }} testID={props.testID}>
      {bars.map((v, k) => (
        <View
          class={`flex-1 rounded-(--radius-full) ${k / bars.length < props.played() ? look.solid : look.fill}`}
          style={{ height: Math.max(2, Math.round(v * props.height)) }}
        />
      ))}
    </View>
  );
}

/** A sound: ▶ to hear it, its waveform (filled as far as it has played) and its length. */
function SoundTop(props: { i: HubItem }) {
  const i = props.i;
  const key = i.audio ?? '';
  const on = () => !!key && sounding() === key;
  const played = () => (on() && heard().d > 0 ? heard().t / heard().d : 0);
  return (
    <View class="flex-row items-center gap-(--space-2) rounded-(--radius-sm) bg-surface-container-lowest p-(--space-2)">
      <IconButton
        icon={on() ? 'pause' : 'play'}
        label={tr(on() ? 'market.media.pause' : 'market.media.play', { title: i.title })}
        size="sm"
        disabled={!key}
        onPress={() => key && toggleSound(key)}
        testID={`media-play-${i.name}`}
      />
      <Wave i={i} played={played} height={WAVE_H} bars={BARS} testID={`media-wave-${i.name}`} />
      {i.media?.duration ? (
        <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground" testID={`media-length-${i.name}`}>
          {lengthOf(i.media.duration)}
        </Text>
      ) : null}
    </View>
  );
}

/** Who made it, with its licence when that asks for credit (CC-BY, CC-BY-SA); nothing for a CC0 file of no one's. */
export function creditLine(i: HubItem): string {
  const c = i.media?.credit;
  const license = c?.license ?? i.package.license ?? '';
  const by = c?.author ? tr('market.media.by', { author: c.author }) : '';
  return [by, license.startsWith('CC-BY') ? license.replace(/-(\d)\.(\d)$/, ' $1.$2') : ''].filter(Boolean).join(' · ');
}

/** What the Hub says of a file nobody described (picture, video, sound) says nothing the chip does not. */
export const wordsOf = (i: HubItem) => (i.kind === 'media' && ['picture', 'video', 'sound'].includes(i.description) ? '' : i.description);

/** An item's chip: its kind's colour, icon and name (a media file's: 图片, 视频, 音乐, 音效). */
export function ItemChip(props: { i: Pick<HubItem, 'kind' | 'name' | 'media'> }) {
  const k = itemLook(props.i);
  return <Chip label={filterLabel(k)} icon={kindIcon(k)} look={kindLabel(k)} size="sm" />;
}

/** An item's 导入; its download while it comes in, or why it did not, with a retry; 已导入 once it is here. */
export function ItemAction(props: { m: Pick<Items, 'found'>; i: HubItem; also?: Pick<Items, 'found'> }) {
  // read in the markup, so a view that keeps the item (its detail) follows it to 已导入
  const i = () => props.i;
  const bring = () => void importListed(props.m, i(), props.also);
  return (
    <View class={`flex-row items-center ${inFlight(i()) ? 'min-w-0 flex-1' : ''}`}>
      {inFlight(i()) ? (
        <CardImport job={() => itemJob(i())} on="item" name={`${i().kind}-${i().name}`} retry={bring} />
      ) : isIn(i()) ? (
        <Chip label={tr('market.media.imported')} icon="check" testID={`item-imported-${i().kind}-${i().name}`} />
      ) : (
        <Button label={tr('library.import')} icon="download" variant="tonal" size="sm" onPress={bring} testID={`item-import-${i().kind}-${i().name}`} />
      )}
    </View>
  );
}

/** What the market preview tab shows large: a component or a composition playing, a media file. */
export const previewable = (i: HubItem) =>
  i.kind === 'layer' || i.kind === 'component' || i.kind === 'composition' || (i.kind === 'media' && !!(i.file || i.audio || i.previews));

/** One item's card: what it shows or sounds like, its kind and its package, its title and words, and 导入. */
export function ItemCard(props: { m: Pick<Items, 'found' | 'onOpen'>; i: HubItem; width: number; from?: boolean }) {
  const i = props.i;
  const f = itemLook(i);
  const inner = props.width - 24;
  const words = [creditLine(i), i.media?.bpm ? `${i.media.bpm} BPM` : '', wordsOf(i)].filter(Boolean).join(' · ');
  const open = props.m.onOpen;
  const head = (
    <>
      <View class="flex-row items-center gap-(--space-2)">
        <ItemChip i={i} />
        {props.from === false ? null : (
          <Text class="flex-1 truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
            {tr('market.from', { pack: i.package.title || i.package.name })}
          </Text>
        )}
      </View>
      <View class="flex-row items-center gap-(--space-2)">
        <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{i.title}</Text>
        {i.media?.loop ? <Icon name="repeat" size={14} tone="muted-foreground" /> : null}
      </View>
    </>
  );
  return (
    // a press anywhere on the card opens the item's own view; a sound's ▶ and the buttons keep their own presses
    <View
      class={`gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high ${open ? 'hover:bg-surface-container-highest' : ''} p-(--space-3)`}
      style={{ width: props.width }}
      onPress={open ? () => open(i) : undefined}
      role={open ? 'button' : undefined}
      accessibilityLabel={open ? tr('market.details', { title: i.title }) : undefined}
      testID={`item-${i.kind}-${i.name}`}
    >
      {f === 'music' || f === 'sfx' ? <SoundTop i={i} /> : null}
      {open ? (
        <View class="gap-(--space-2)" testID={`item-open-${i.kind}-${i.name}`}>
          {f === 'video' ? <VideoTop i={i} width={inner} /> : f === 'music' || f === 'sfx' ? null : <CoverTop i={i} />}
          {head}
        </View>
      ) : (
        <>
          {f === 'video' ? <VideoTop i={i} width={inner} /> : f === 'music' || f === 'sfx' ? null : <CoverTop i={i} />}
          {head}
        </>
      )}
      {words ? (
        <Text
          class="line-clamp-2 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
          testID={`item-words-${i.kind}-${i.name}`}
        >
          {words}
        </Text>
      ) : null}
      <View class="flex-row items-center gap-(--space-2)">
        {/* its download takes the whole foot: a card is narrow */}
        {inFlight(i) ? null : (
          <Text class="flex-1 truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
            {i.package.publisher?.name ?? ''}
          </Text>
        )}
        {previewable(i) && !inFlight(i) ? (
          <IconButton
            icon="eye"
            label={tr('market.preview.open_one', { title: i.title })}
            size="sm"
            // beside a project, the preview's 素材预览 tab; on the Home (no project's preview) its own view, playing
            onPress={() => (launching() ? props.m.onOpen?.(i) : openMarketPreview(i))}
            testID={`item-preview-${i.kind}-${i.name}`}
          />
        ) : null}
        <ItemAction m={props.m} i={i} />
      </View>
    </View>
  );
}

/** A grid of item cards that fits the width it has: a sound's card two to a row where pictures fit three. Only the
 * cards near the screen are made; `onLoadMore` asks for the next page as the end comes near. */
export function ItemGrid(props: { m: Pick<Items, 'found' | 'onOpen'>; items: HubItem[]; from?: boolean; onLoadMore?: () => void; testID: string }) {
  const sounds = () => props.items.length > 0 && props.items.every((i) => ['music', 'sfx'].includes(itemLook(i)));
  return (
    <CardList
      items={props.items}
      keyOf={keyOf}
      min={sounds() ? CARD_MIN * 1.5 : CARD_MIN}
      // a sound's waveform, or a 16:9 cover; its chip and title, its words, who published it and 导入
      height={(w) => (sounds() ? WAVE_H + 16 : Math.round(((w - 24) * 9) / 16)) + 150}
      onLoadMore={props.onLoadMore}
      testID={props.testID}
      card={(i, w) => <ItemCard m={props.m} i={i()} width={w()} from={props.from} />}
    />
  );
}

/** The items under one chip, as cards; or why there are none, or that the Hub cannot be reached. */
export function ItemList(props: { m: Items; empty?: { title: string; body?: string }; onLoadMore?: () => void }) {
  const m = props.m;
  return (
    <View class="gap-(--space-2)" testID="items">
      <If when={m.failed()}>
        <View class="items-center gap-(--space-2)">
          <Empty icon="globe" title={tr('library.online.offline_title')} body={tr('library.online.offline_body')} />
          <Button label={tr('library.online.retry')} icon="refresh-cw" variant="tonal" size="sm" onPress={() => void searchItems(m)} testID="items-retry" />
        </View>
      </If>
      <If when={!m.failed() && !!m.found() && !m.found()!.length && !!props.empty}>
        <Empty icon={m.filter() === 'any' ? 'search' : kindIcon(m.filter())} title={props.empty?.title ?? ''} body={props.empty?.body} />
      </If>
      {/* kept while pages come in, so the cards already made stay as they are */}
      <If when={!m.failed() && !(m.found() && !m.found()!.length)}>
        <ItemGrid m={m} items={m.found() ?? []} onLoadMore={props.onLoadMore} testID="items-grid" />
      </If>
      {m.loadingMore() ? (
        <View class="items-center py-(--space-2)" testID="items-loading-more">
          <CircularProgress size={24} />
        </View>
      ) : null}
    </View>
  );
}
