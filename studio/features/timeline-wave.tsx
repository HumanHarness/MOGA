// A clip's waveform on the timeline (docs/decisions/timeline.md#clips, #2165): a sound's across the clip's height, a
// video's own sound along its foot, faded when the clip or its track is muted, scaled by the clip's volume (straight
// between its keys) and stretched by its speed. Drawn from the level of the file's peaks (ops/waveform.ts, the
// `waveform` operation) whose bins are just finer than a point at the zoom, a tile at a time, and only over the part of
// the clip the lanes show, so a long file at fit and one frame at 32 points a frame cost the same few thousand bins.
// Flat colour until the peaks come: a file without them is worked out on the server as soon as a clip of it is drawn,
// and asked again while it is.
import { Canvas, signal, token, untracked, View, type CanvasRenderingContext2D } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import type { RpcResults } from '../../core/operation-rpc.ts';
import { rpc } from '../api';
import { here } from '../scope';
import type { Look } from '../ui/labels';
import { rows } from './timeline-rows';
import { lanesRoom, scrollPx } from './timeline-view';
import { gainAt, levelFor } from './timeline-wave-math';

type Ready = Extract<RpcResults['waveform'], { state: 'ready' }>;
type Shape = Ready | { state: 'working' | 'none'; again: number };

/** What each file's peaks look like, by src, as the server last said. */
const shapes = new Map<string, Shape>();
/** Tiles read, by `<src>|<level>|<tile>`: lowest and highest of each bin, interleaved; the least lately drawn go first. */
const tiles = new Map<string, Int8Array>();
/** How many tiles stay read: 4 KB each. */
const TILES = 512;
/** Reads under way, by the same keys (and the src alone for a shape). */
const asking = new Set<string>();
/** Moves on each time something arrives, so the clips drawing from it draw again. */
const arrived = signal(0);
/** How long to wait before asking again for peaks being worked out: from the first wait, doubled up to the last. */
const AGAIN_MS = [1000, 2000, 4000, 8000];
/** How much of a video clip's height its foot's waveform takes. */
const FOOT = 0.4;

function decode(b64: string): Int8Array {
  const raw = atob(b64);
  const out = new Int8Array(raw.length);
  for (let k = 0; k < raw.length; k++) out[k] = (raw.charCodeAt(k) << 24) >> 24;
  return out;
}

function askShape(src: string, w: ReturnType<typeof here>, tries = 0) {
  if (asking.has(src)) return;
  asking.add(src);
  rpc('waveform', { src }, w).then(
    (r) => {
      asking.delete(src);
      if (r.state === 'ready') shapes.set(src, r);
      else {
        shapes.set(src, { state: r.state, again: Date.now() + AGAIN_MS[Math.min(tries, AGAIN_MS.length - 1)]! });
        if (r.state === 'working') setTimeout(() => askShape(src, w, tries + 1), AGAIN_MS[Math.min(tries, AGAIN_MS.length - 1)]!);
      }
      arrived.set(untracked(arrived) + 1);
    },
    () => {
      asking.delete(src);
      shapes.set(src, { state: 'none', again: Infinity });
    },
  );
}

function askTile(src: string, level: number, tile: number, w: ReturnType<typeof here>) {
  const key = `${src}|${level}|${tile}`;
  if (asking.has(key)) return;
  asking.add(key);
  rpc('waveform', { src, level, tile }, w).then(
    (r) => {
      asking.delete(key);
      if (r.state !== 'ready' || r.peaks === undefined) return;
      tiles.set(key, decode(r.peaks));
      while (tiles.size > TILES) tiles.delete(tiles.keys().next().value!);
      arrived.set(untracked(arrived) + 1);
    },
    () => asking.delete(key),
  );
}

/** The tile holding a bin, or null while it is read (asked for once). */
function tileAt(src: string, s: Ready, level: number, tile: number, w: ReturnType<typeof here>): Int8Array | null {
  const key = `${src}|${level}|${tile}`;
  const t = tiles.get(key);
  if (t) {
    // drawn now: kept the longest
    tiles.delete(key);
    tiles.set(key, t);
    return t;
  }
  askTile(src, level, tile, w);
  return null;
}

function draw(
  cx: CanvasRenderingContext2D,
  size: { width: number; height: number },
  o: { clip: RowClip; from: number; per: number; foot: boolean; ink: string; alpha: number },
  w: ReturnType<typeof here>,
) {
  cx.clearRect(0, 0, size.width, size.height);
  const wave = o.clip.wave!;
  const s = shapes.get(wave.src);
  if (s?.state !== 'ready') return;
  const per = o.per * Math.abs(wave.speed);
  const level = levelFor(s, per);
  const bin = s.bin * s.factor ** level;
  const count = s.levels[level]!;
  const h = o.foot ? size.height * FOOT : size.height;
  const top = size.height - h;
  const mid = top + h / 2;
  cx.fillStyle = o.ink;
  cx.globalAlpha = o.alpha;
  for (let px = 0; px < size.width; px++) {
    // the column's stretch of the clip, then of its file
    const t0 = (o.from + px) * o.per;
    const [a, b] = [wave.offset + t0 * wave.speed, wave.offset + (t0 + o.per) * wave.speed];
    const [s0, s1] = a <= b ? [a, b] : [b, a];
    if (s1 <= 0 || s0 >= s.duration) continue;
    const i0 = Math.max(0, Math.floor(s0 / bin));
    const i1 = Math.min(count, Math.max(i0 + 1, Math.ceil(s1 / bin)));
    let [lo, hi, seen] = [0, 0, false];
    for (let i = i0; i < i1; i++) {
      const t = tileAt(wave.src, s, level, Math.floor(i / s.tile), w);
      if (!t) continue;
      const j = (i % s.tile) * 2;
      lo = Math.min(lo, t[j]!);
      hi = Math.max(hi, t[j + 1]!);
      seen = true;
    }
    if (!seen) continue;
    const g = gainAt(wave.volume, t0);
    const [y0, y1] = [Math.max(-1, (lo / 127) * g), Math.min(1, (hi / 127) * g)];
    // at least a hairline, so silence still reads as sound that is there
    const y = mid - (y1 * h) / 2;
    cx.fillRect(px, y, 1, Math.max(0.5, ((y1 - y0) * h) / 2));
  }
}

/**
 * The loudest a clip's file is around `t` seconds into the clip, over `span` seconds before it (0–1 of full scale, its
 * own volume not applied), from the same peaks the waveform draws: null while they are read (asked for once, and
 * whatever reads this is run again when they come). For the track meter (timeline-track-meter.tsx).
 */
export function peakAt(wave: NonNullable<RowClip['wave']>, t: number, span: number, w: ReturnType<typeof here>): number | null {
  arrived();
  const s = shapes.get(wave.src);
  if (!s) queueMicrotask(() => askShape(wave.src, w));
  if (s?.state !== 'ready') return null;
  const [a, b] = [wave.offset + (t - span) * wave.speed, wave.offset + t * wave.speed];
  const [s0, s1] = a <= b ? [a, b] : [b, a];
  if (s1 <= 0 || s0 >= s.duration) return 0;
  const level = levelFor(s, (s1 - s0) / 4);
  const bin = s.bin * s.factor ** level;
  const i0 = Math.max(0, Math.floor(s0 / bin));
  const i1 = Math.min(s.levels[level]!, Math.max(i0 + 1, Math.ceil(s1 / bin)));
  let [peak, seen] = [0, false];
  for (let i = i0; i < i1; i++) {
    const tile = tileAt(wave.src, s, level, Math.floor(i / s.tile), w);
    if (!tile) continue;
    const j = (i % s.tile) * 2;
    peak = Math.max(peak, -tile[j]!, tile[j + 1]!);
    seen = true;
  }
  return seen ? peak / 127 : null;
}

/** A whole clip's waveform across the width it has (alone-sound.tsx). */
export function WholeWave(props: { clip: RowClip; look: Look; testID: string }) {
  const w = here();
  const ready = () => {
    arrived();
    const wave = props.clip.wave;
    if (!wave) return false;
    const s = shapes.get(wave.src);
    if (!s) queueMicrotask(() => askShape(wave.src, w));
    return s?.state === 'ready';
  };
  return (
    <View class="absolute inset-0" accessibilityLabel={tr('timeline.clip_wave')} testID={props.testID + (ready() ? '' : '-waiting')}>
      <Canvas
        class="absolute inset-0"
        draw={(cx, size) => {
          if (!ready() || !size.width) return;
          const per = (props.clip.end - props.clip.start) / size.width;
          draw(cx, size, { clip: props.clip, from: 0, per, foot: false, ink: token(props.look.ink) as string, alpha: props.clip.muted ? 0.25 : 0.7 }, w);
        }}
      />
    </View>
  );
}

/** A clip's waveform, under its name and icons. `x` places a time on the lanes, `per` is seconds a point. */
export function ClipWave(props: { clip: RowClip; x: (t: number) => number; per: () => number; look: Look; picked: boolean; row: string }) {
  const w = here();
  const c = () => props.clip;
  // its sound not heard: its own switch, or its track's or its layer row's
  const muted = () => {
    const r = rows()?.rows.find((x) => x.id === props.row);
    return !!(c().muted || r?.muted || r?.layer?.muted);
  };
  const left = () => props.x(c().start);
  const width = () => props.x(c().end) - left();
  // only what the lanes show: from the window's left edge (or the clip's), to its right edge (or the clip's)
  const from = () => Math.max(0, Math.floor(scrollPx() - left()));
  const to = () => Math.min(width(), Math.ceil(scrollPx() + lanesRoom() - left()));
  const state = () => {
    arrived();
    const wave = c().wave;
    if (!wave) return 'none';
    const s = shapes.get(wave.src);
    if (!s) queueMicrotask(() => askShape(wave.src, w));
    return s?.state ?? 'working';
  };
  return (
    <If when={state() !== 'none' && to() > from()}>
      <View
        class="absolute top-0 bottom-0"
        style={{ left: from(), width: to() - from(), pointerEvents: 'none' }}
        accessibilityLabel={muted() ? tr('timeline.clip_wave_muted') : tr('timeline.clip_wave')}
        testID={`timeline-wave-${c().element}${state() === 'ready' ? '' : '-waiting'}`}
      >
        <Canvas
          class="absolute inset-0"
          draw={(cx, size) => {
            arrived();
            draw(
              cx,
              size,
              {
                clip: c(),
                from: from(),
                per: props.per(),
                foot: c().type === 'video' || c().type === 'Video',
                ink: token(props.picked ? 'background' : props.look.ink) as string,
                alpha: muted() ? 0.25 : 0.7,
              },
              w,
            );
          }}
        />
      </View>
    </If>
  );
}
