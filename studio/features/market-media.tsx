// The Marketplace's media (图片, 视频, 音乐, 音效): MOGA Hub's pictures, video and sound one file at a time (hub_items kind
// media, by type and use), from media packages and bundles alike, each imported alone into this project's media. A
// picture's card shows it; a video's shows its poster, and the pointer moving across it scrubs through ten of its frames
// (one strip of stills: no video plays in the list); a sound's card draws its waveform from the peaks the Hub keeps, with
// ▶ to hear it before importing (one sound at a time, as everywhere: listen.ts) and its length. A file that names who
// made it says so under its title, with its licence when that asks for credit.
import { effect, signal, Text, untracked, View, type Signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Empty, Picture } from '../ui/surface';
import { Icon } from '../ui/icon';
import { concentric } from '../ui/shape';
import { CircularProgress } from '../ui/progress';
import { LOOK } from '../ui/labels';
import { op } from '../api';
import { mode, refresh, tell } from '../store';
import { bind, here } from '../scope';
import { importItemFromHub } from './imports';
import { heard, sounding, toggleSound } from './listen';
import { kindIcon, kindInk, kindLabel, MEDIA_FILTERS, mediaFilterOf, type MediaFilter } from './package-kinds';

/** What a media file says about itself on the Hub (ops/media-meta.ts MediaInfo). */
type MediaInfo = {
  type: 'image' | 'video' | 'audio';
  use?: string;
  duration?: number;
  width?: number;
  height?: number;
  loop?: { start: number; end: number };
  bpm?: number;
  peaks?: string;
  credit?: { author?: string; source?: string; title?: string; license?: string };
};

/** One media file on the Hub, as hub_items lists it. */
export type MediaItem = {
  kind: 'media';
  name: string;
  title: string;
  description: string;
  media?: MediaInfo;
  previews?: Record<string, string>;
  placeholders?: Record<string, string>;
  /** a sound to hear (an .m4a), a video's ten frames side by side (a JPEG) */
  audio?: string;
  sprite?: string;
  package: { name: string; version: string; license?: string; publisher?: { name: string } };
  imported?: boolean;
  /** the file's sha256: the same file in two packages (a category's pack and the pack of all) shows once */
  sha256?: string;
};

export type Media = {
  filter: () => MediaFilter;
  /** whether a media chip is on: none, and nothing is asked */
  on: () => boolean;
  q: () => string;
  found: Signal<MediaItem[] | null>;
  failed: Signal<string>;
  more: Signal<boolean>;
  loadingMore: Signal<boolean>;
  importing: Signal<string>;
  limit: number;
  asked: { n: number };
};

const keyOf = (i: MediaItem) => i.sha256 ?? `${i.package.name} ${i.name}`;

async function searchMedia(m: Media, next = false) {
  const ask = next ? m.asked.n : ++m.asked.n;
  const offset = next ? (m.found()?.length ?? 0) : 0;
  try {
    const r = await op<{ items: MediaItem[] }>('hub_items', {
      kind: 'media',
      ...MEDIA_FILTERS[m.filter()],
      query: m.q().trim(),
      sort: 'hot',
      limit: m.limit,
      ...(offset ? { offset } : {}),
    });
    if (ask !== m.asked.n) return;
    m.failed.set('');
    const had = next ? (m.found() ?? []) : [];
    const seen = new Set(had.map(keyOf));
    m.found.set([...had, ...r.items.filter((i) => !seen.has(keyOf(i)) && !!seen.add(keyOf(i)))]);
    m.more.set(r.items.length === m.limit);
  } catch (e) {
    if (ask !== m.asked.n) return;
    if (next) return m.more.set(false);
    m.found.set([]);
    m.more.set(false);
    m.failed.set((e as Error).message);
  }
}

/** The next page of media, when there is one and none is on its way. */
export async function loadMoreMedia(m: Media) {
  if (!m.more() || m.loadingMore() || !m.found()?.length) return;
  m.loadingMore.set(true);
  try {
    await searchMedia(m, true);
  } finally {
    m.loadingMore.set(false);
  }
}

/** The media matching the words searched for under one media chip, a page at a time; searched again when either changes. */
export function useMedia(props: { q: () => string; filter: () => MediaFilter | null }): Media {
  const m: Media = {
    filter: () => props.filter() ?? 'sfx',
    on: () => props.filter() !== null,
    q: props.q,
    found: signal<MediaItem[] | null>(null),
    failed: signal(''),
    more: signal(false),
    loadingMore: signal(false),
    importing: signal(''),
    limit: 30,
    asked: { n: 0 },
  };
  effect(() => {
    props.q();
    if (props.filter() === null) return;
    void untracked(() => (m.found.set(null), searchMedia(m)));
  });
  return m;
}

async function importMedia(m: Media, i: MediaItem) {
  const w = here();
  m.importing.set(keyOf(i));
  try {
    if (!(await importItemFromHub(i.package.name, `media:${i.name}`, i.title))) return;
    await w.run(refresh);
    w.run(() => {
      tell(tr('library.online.imported_now', { title: i.title }));
      m.found.set((m.found() ?? []).map((x) => (keyOf(x) === keyOf(i) ? { ...x, imported: true } : x)));
    });
  } finally {
    w.run(() => m.importing.set(''));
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
const PICTURE_RADIUS = concentric('radius-lg', CARD_PAD);
const CARD_MIN = 168;
const WAVE_H = 40;
const BARS = 40;

function Badge(props: { text: string; testID?: string }) {
  return (
    <View class="absolute bottom-(--space-1) right-(--space-1) rounded-(--radius-sm) bg-black/60 px-(--space-1)" testID={props.testID}>
      <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-white">{props.text}</Text>
    </View>
  );
}

/** A picture: itself, filling the card's frame, with its size. */
function PictureTop(props: { i: MediaItem }) {
  const i = props.i;
  const src = i.previews?.[mode()] ?? i.previews?.light ?? '';
  return (
    <View class="overflow-hidden bg-surface-container-lowest" style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}>
      {src ? (
        <Picture src={src} placeholder={i.placeholders?.[mode()] ?? i.placeholders?.light} class="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <View class="flex-1 items-center justify-center">
          <Icon name="image" size={24} tone="muted-foreground" />
        </View>
      )}
      {i.media?.width && i.media.height ? <Badge text={`${i.media.width}×${i.media.height}`} /> : null}
    </View>
  );
}

/** A video: its poster, and across it, as the pointer moves, the one of its ten frames under the pointer. */
function VideoTop(props: { i: MediaItem; width: number }) {
  const i = props.i;
  const frame = signal(-1);
  const box = props.width;
  const poster = i.previews?.[mode()] ?? i.previews?.light ?? '';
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

/** A sound: ▶ to hear it, its waveform (filled as far as it has played) and its length. */
function SoundTop(props: { i: MediaItem }) {
  const i = props.i;
  const key = i.audio ?? '';
  const look = LOOK[kindLabel(mediaFilterOf(i.media, i.name)) ?? 'pink'];
  const bars = barsOf(i.media?.peaks, BARS);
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
      <View class="flex-1 flex-row items-center gap-(--space-1)" style={{ height: WAVE_H }} testID={`media-wave-${i.name}`}>
        {bars.length
          ? bars.map((v, k) => (
              <View
                class={`flex-1 rounded-(--radius-full) ${k / bars.length < played() ? look.solid : look.fill}`}
                style={{ height: Math.max(2, Math.round(v * WAVE_H)) }}
              />
            ))
          : null}
      </View>
      {i.media?.duration ? (
        <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground" testID={`media-length-${i.name}`}>
          {lengthOf(i.media.duration)}
        </Text>
      ) : null}
    </View>
  );
}

/** Who made it, with its licence when that asks for credit (CC-BY, CC-BY-SA); nothing for a CC0 file of no one's. */
export function creditLine(i: MediaItem): string {
  const c = i.media?.credit;
  const license = c?.license ?? i.package.license ?? '';
  const by = c?.author ? tr('market.media.by', { author: c.author }) : '';
  return [by, license.startsWith('CC-BY') ? license.replace(/-(\d)\.(\d)$/, ' $1.$2') : ''].filter(Boolean).join(' · ');
}

/** Who published it, unless that is who made it (already said). */
const publisherOf = (i: MediaItem) => {
  const p = i.package.publisher?.name ?? i.package.name;
  return p === i.media?.credit?.author ? '' : p;
};

/** One media file's card: what it shows or sounds like, its title, who made it, and 导入. */
export function MediaCard(props: { m: Media; i: MediaItem; width: number }) {
  const i = props.i;
  const f = mediaFilterOf(i.media, i.name);
  const inner = props.width - 24;
  const busy = () => props.m.importing() === keyOf(i);
  return (
    <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high p-(--space-3)" style={{ width: props.width }} testID={`media-${i.name}`}>
      {f === 'image' ? <PictureTop i={i} /> : f === 'video' ? <VideoTop i={i} width={inner} /> : <SoundTop i={i} />}
      <View class="flex-row items-center gap-(--space-2)">
        <Icon name={kindIcon(f)} size={16} tone={kindInk(f) ?? 'primary'} />
        <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{i.title}</Text>
        {i.media?.loop ? <Icon name="repeat" size={14} tone="muted-foreground" /> : null}
      </View>
      <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID={`media-from-${i.name}`}>
        {[creditLine(i), i.media?.bpm ? `${i.media.bpm} BPM` : '', publisherOf(i)].filter(Boolean).join(' · ')}
      </Text>
      <View class="flex-row items-center gap-(--space-2)">
        {busy() ? (
          <CircularProgress size={20} />
        ) : i.imported ? (
          <Chip label={tr('market.media.imported')} icon="check" testID={`media-imported-${i.name}`} />
        ) : (
          <Button
            label={tr('library.import')}
            icon="download"
            variant="tonal"
            size="sm"
            disabled={!!props.m.importing()}
            onPress={() => void importMedia(props.m, i)}
            testID={`media-import-${i.name}`}
          />
        )}
      </View>
    </View>
  );
}

/** The media under one chip, as cards; or why there are none, or that the Hub cannot be reached. */
export function MediaList(props: { m: Media }) {
  const m = props.m;
  const width = signal(0);
  const GAP = 8;
  // a sound's card is a row of its own width: two to a row where pictures fit three
  const min = () => (m.filter() === 'music' || m.filter() === 'sfx' ? CARD_MIN * 1.5 : CARD_MIN);
  const cols = () => Math.max(1, Math.floor((width() + GAP) / (min() + GAP)));
  const w = () => Math.floor((width() - GAP * (cols() - 1)) / cols()) - 1;
  return (
    <View class="gap-(--space-2)" testID="media">
      {m.failed() ? (
        <View class="items-center gap-(--space-2)">
          <Empty icon="globe" title={tr('library.online.offline_title')} body={tr('library.online.offline_body')} />
          <Button label={tr('library.online.retry')} icon="refresh-cw" variant="tonal" size="sm" onPress={() => void searchMedia(m)} testID="media-retry" />
        </View>
      ) : m.found() && !m.found()!.length ? (
        <Empty icon={kindIcon(m.filter())} title={tr('market.media.empty_title')} body={tr('market.media.empty_body')} />
      ) : (
        <View class="flex-row flex-wrap gap-(--space-3)" onLayout={bind((e) => width.set(e.bounds.size.width))} testID="media-grid">
          {width() ? (m.found() ?? []).map((i) => <MediaCard m={m} i={i} width={w()} />) : null}
        </View>
      )}
      {m.loadingMore() ? (
        <View class="items-center py-(--space-2)" testID="media-loading-more">
          <CircularProgress size={24} />
        </View>
      ) : null}
    </View>
  );
}
