// The stills along a video clip on the timeline (docs/decisions/timeline.md#stills, #2164): the bar is cut into slots
// about as wide as a still at the lane's height, each shows a still of its file near its middle, and the bar keeps its
// flat colour until they come. Which time each slot asks for is the file's ladder (core/clip-stills.ts), so a zoom or a
// scroll shows stills already made. Only the slots on screen ask, nearest the playhead first, key frames (fast) before
// exact grid points; a slot scrolled away before its turn is never sent. One ask at a time for the whole Studio, a
// batch of one file's stills, made on the server as `later` work (ops/clip-stills.ts): never ahead of what plays.
import { cleanup, computed, Image, signal, Text, untracked, View, type Signal } from 'nsh';
import { msOf, nearest, slotsOf, type Asked, type FileLadder, type Slot } from '../../core/clip-stills.ts';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { base, rpc, viewable } from '../api';
import { outPath } from '../file-url';
import { note } from '../log';
import { here, type Win } from '../scope';
import { Icon } from '../ui/icon';
import type { IconName } from '../ui/icons';
import type { Look } from '../ui/labels';
import { MiddleText } from '../ui/middle-text';
import { playhead } from '../store';
import { layerName } from './labels';
import { lanesRoom, scrollPx } from './timeline-view';

/** How high a still is drawn by default (a medium track's clip under its strip). */
const BAR_PX = 28;
/** How high a still drawn `h` px high is made: twice, for a Retina screen, in two sizes only, so a track resized by its
 * foot asks again for none of the stills it has (a still of 56 px drawn up to 28, of 112 above). */
export const stillPx = (h: number) => (h <= BAR_PX ? 2 * BAR_PX : 4 * BAR_PX);
/** The most stills one ask carries (ops/clip-stills.ts makes at most that many before it lets others go first). */
const ASK = 12;
/** How long the queue rests between asks, and how often it looks again while stills are owed. */
const REST_MS = 120;
/** A still the server did not give this many times is not asked again this session (a frame it cannot decode). */
const TRIES = 3;

type Strip = { ladder: FileLadder; width: number; height: number };
type File = {
  /** its ladder and picture's size: undefined until it comes, null when it cannot have stills */
  strip: Signal<Strip | null | undefined>;
  /** the stills there are, by the time they show (ms), and their times in order */
  stills: Signal<{ urls: Map<number, string>; times: number[] }>;
  tries: Map<number, number>;
  scope: Win;
  base: string;
  src: string;
  /** how high its stills are made */
  px: number;
};
const files = new Map<string, File>();
/** What each clip on screen wants now, nearest the playhead first (read when the queue picks its next ask). */
const wanting = new Map<symbol, { file: () => File; want: () => Asked[] }>();

function fileOf(src: string, px: number): File {
  const b = untracked(base);
  const k = JSON.stringify([b, src, px]);
  let f = files.get(k);
  if (f) return f;
  f = { strip: signal<Strip | null | undefined>(undefined), stills: signal({ urls: new Map(), times: [] }), tries: new Map(), scope: here(), base: b, src, px };
  files.set(k, f);
  const file = f;
  rpc('clip_stills', { src }, file.scope)
    .then((r) =>
      file.strip.set({
        ladder: { duration: r.duration, lastFrame: r.lastFrame, ...(r.intra ? { intra: r.intra } : { keys: r.keys ?? [] }) },
        width: r.width,
        height: r.height,
      }),
    )
    .catch((e) => {
      file.strip.set(null);
      note('warn', 'studio.clip_stills', { msg: (e as Error).message, data: { src } });
    });
  return f;
}

let asking = false;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Looks for the next ask soon, unless one is on its way. */
function nudge(delay = REST_MS) {
  if (asking || timer) return;
  timer = setTimeout(() => {
    timer = undefined;
    void next();
  }, delay);
}

/** Sends the most pressing batch: a file with key frames owed before one with only grid points owed; up to ASK of that
 * file's owed stills, key frames first, each clip's nearest the playhead first. */
async function next() {
  const owed = new Map<File, Asked[]>();
  for (const entry of wanting.values()) {
    const file = untracked(entry.file);
    if (file.scope.closed) continue;
    const list = owed.get(file) ?? [];
    owed.set(file, list.concat(untracked(entry.want)));
  }
  let pick: [File, Asked[]] | undefined;
  for (const [file, list] of owed) {
    if (!list.length) continue;
    if (!pick || (list.some((a) => a.key) && !pick[1].some((a) => a.key))) pick = [file, list];
  }
  if (!pick) return;
  const [file, list] = pick;
  const seen = new Set<number>();
  const batch = [...list.filter((a) => a.key), ...list.filter((a) => !a.key)]
    .filter((a) => {
      const ms = msOf(a.t);
      if (seen.has(ms)) return false;
      seen.add(ms);
      return true;
    })
    .slice(0, ASK);
  asking = true;
  try {
    const r = await rpc('clip_stills', { src: file.src, height: file.px, stills: batch }, file.scope);
    const got = new Set(r.stills.map((s) => msOf(s.t)));
    for (const a of batch) if (!got.has(msOf(a.t))) file.tries.set(msOf(a.t), (file.tries.get(msOf(a.t)) ?? 0) + 1);
    if (r.stills.length) {
      const prev = untracked(file.stills);
      const urls = new Map(prev.urls);
      for (const s of r.stills) urls.set(msOf(s.t), `${file.base}/${outPath(s.file)}`);
      file.stills.set({ urls, times: [...urls.keys()].sort((a, b) => a - b).map((ms) => ms / 1000) });
    }
  } catch (e) {
    for (const a of batch) file.tries.set(msOf(a.t), TRIES);
    note('warn', 'studio.clip_stills', { msg: (e as Error).message, data: { src: file.src } });
  } finally {
    asking = false;
    nudge();
  }
}

/** The still a slot shows: one made at the time it asks for, else the nearest made within its span (a key frame of a
 * neighbour while its own grid point is owed), else none (the bar's colour). */
function shownIn(f: File, slot: Slot, span: number): string | undefined {
  const s = f.stills();
  const own = s.urls.get(msOf(slot.asked.t));
  if (own) return own;
  const near = nearest(s.times, slot.asked.t, span);
  return near === undefined ? undefined : s.urls.get(msOf(near));
}

/** The stills of a video clip, drawn across its bar behind its icon and name. `start`/`end` are where the bar is drawn
 * now (a drag moves them), `x` a time's place in the lanes, `height` how tall they are drawn (the bar's, else BAR_PX):
 * a slot is as wide as a still that high. */
export function ClipStills(props: { clip: RowClip; x: (t: number) => number; start: () => number; end: () => number; height?: number }) {
  const c = props.clip;
  const plays = c.plays;
  if (!c.src || !plays) return null;
  // a track resized past a still size reads the other size's stills
  const fileNow = computed(() => fileOf(c.src!, stillPx(props.height ?? BAR_PX)));
  const per = () => (props.end() - props.start()) / Math.max(1e-6, props.x(props.end()) - props.x(props.start()));
  const slots = computed((): { list: Slot[]; span: number } => {
    const strip = fileNow().strip();
    if (!strip) return { list: [], span: 0 };
    const left = props.x(props.start());
    const width = props.x(props.end()) - left;
    const slot = Math.max(16, Math.round(((props.height ?? BAR_PX) * strip.width) / Math.max(1, strip.height)));
    const shown: [number, number] = [scrollPx() - left - slot, scrollPx() + lanesRoom() - left + slot];
    const list = slotsOf(strip.ladder, { width, from: plays.from, speed: plays.speed, perPx: per(), slot, shown });
    // what is on screen changed: the queue looks again (it skips what it has)
    nudge();
    return { list, span: Math.abs(plays.speed) * per() * slot };
  });
  const me = Symbol(c.element);
  wanting.set(me, {
    file: fileNow,
    // read by the queue, not while drawing: the playhead orders what is asked, never what is drawn
    want: () => {
      const file = fileNow();
      const s = file.stills();
      const left = props.x(props.start());
      const at = props.x(playhead()) - left;
      return slots()
        .list.filter((x) => !s.urls.has(msOf(x.asked.t)) && (file.tries.get(msOf(x.asked.t)) ?? 0) < TRIES)
        .sort((a, b) => Math.abs(a.left + a.width / 2 - at) - Math.abs(b.left + b.width / 2 - at))
        .map((x) => x.asked);
    },
  });
  nudge(0);
  cleanup(() => wanting.delete(me));
  return (
    <View class="absolute top-0 bottom-0 left-0 right-0 overflow-hidden" style={{ pointerEvents: 'none' }} testID={`timeline-stills-${c.element}`}>
      {slots().list.map((slot) => {
        const url = shownIn(fileNow(), slot, untracked(slots).span);
        return url ? (
          <Image
            src={viewable(url)}
            class="absolute top-0 bottom-0"
            style={{ left: slot.left, width: slot.width, opacity: 0.85 }}
            testID={`timeline-still-${c.element}`}
          />
        ) : null;
      })}
    </View>
  );
}

/** A clip's icon and name. Over a video's stills they sit on a chip of the clip's colour, so they read on any picture,
 * and keep to their own width; on any other clip the name takes the bar's width, cut in the middle. */
export function ClipName(props: { clip: RowClip; icon: IconName | null; look: Look; picked: boolean }) {
  const name = props.clip.name ?? layerName(props.clip.element);
  const words = () => `text-(length:--type-label-small) leading-(--type-label-small-line) ${props.picked ? 'font-semibold text-background' : props.look.on}`;
  const icon = () => (
    <If when={props.icon}>
      <View class="pr-(--space-1)">
        <Icon name={props.icon!} size={12} tone={props.picked ? 'background' : props.look.onTone} />
      </View>
    </If>
  );
  if (!props.clip.src || !props.clip.plays)
    return (
      <>
        {icon()}
        <MiddleText text={name} class={words()} />
      </>
    );
  return (
    <>
      <View
        class={`shrink flex-row items-center rounded-(--radius-xs) px-(--space-1) ${props.picked ? props.look.solid : props.look.fill}`}
        style={{ zIndex: 1 }}
      >
        {icon()}
        <Text class={`min-w-0 shrink truncate ${words()}`}>{name}</Text>
      </View>
      <View class="flex-1" />
    </>
  );
}
