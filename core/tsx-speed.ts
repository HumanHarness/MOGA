// A clip's speed in a composition written in TSX (docs/decisions/media.md#speed): a `<Video>` or `<Audio>` set to play at another
// constant speed, as a person picks 2× in the Studio or an agent calls set_speed. Its source time is its speed
// integrated over its own time (engine/format `Node::own_time`), so at a constant speed it plays `speed` source seconds a
// second. Keeping its source, the clip shows the same stretch of its file in less or more time: its clock group ends
// sooner or later and its keyframes are drawn together or apart with it, as After Effects' time stretch does; keeping
// its duration, it shows more or less of its file in the same time. A keyed speed (a ramp, a freeze) is changed by its
// keyframes, and a remapped time by its own. Pure: ops/registry/tsx-speed.ts reads and writes the file.
import { canonValue, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { findElement, swapAt, type AttrWritten } from './tsx-attr.ts';
import { clocked, isClock, numberOf, round, windowOf } from './tsx-time.ts';
import { sourceOf, valueOf } from './tsx-values.ts';

/** What a new speed keeps: the stretch of the file it shows (its duration changes), or its duration. */
export type SpeedKeep = 'source' | 'duration';

/** The fastest a clip plays (the engine's range for `speed`). */
export const MAX_SPEED = 100;

const refuse = (why: string): AttrWritten => ({ ok: false, why });
const num = (n: number) => `{${round(n)}}`;

/** Each keyframe list of the element, its times from `from` scaled by `k`. */
function scaleKeys(el: TsxEl, from: number, k: number): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const [a, src] of Object.entries(el.attrs)) {
    const v = valueOf(src);
    attrs[a] = v.kind === 'keys' ? canonValue(sourceOf({ ...v, stops: v.stops.map((s) => ({ ...s, at: round(from + (s.at - from) * k) })) })) : src;
  }
  return attrs;
}

/** The tree with the video or sound `element` playing at `speed`, keeping its source or its duration, or why it cannot. */
export function setSpeed(tree: TsxTree, element: string, speed: number, keep: SpeedKeep = 'source'): AttrWritten {
  if (!Number.isFinite(speed) || speed < 0 || speed > MAX_SPEED) return refuse(`a speed is from 0 (a still frame) to ${MAX_SPEED}`);
  const f = findElement(tree, element);
  if ('why' in f) return refuse(f.why);
  if (f.el.tag !== 'Video' && f.el.tag !== 'Audio')
    return refuse(`\`${f.el.id}\` is a <${f.el.tag}>: only a <Video> or an <Audio> plays at a speed of its own`);
  if (f.el.attrs.time !== undefined) return refuse(`\`${f.el.id}\`'s time is remapped (time): change its keyframes instead`);
  const written = numberOf(f.el, 'speed');
  if (written === null) return refuse(`\`${f.el.id}\`'s speed is keyed: change its keyframes, or take them away first`);
  const was = written ?? 1;
  if (keep === 'duration' || was === speed) {
    const root = swapAt(tree.root, f.path, (x) => ({ ...x, attrs: { ...x.attrs, speed: num(speed) } }));
    return { ok: true, tree: { ...tree, root } };
  }
  if (speed === 0) return refuse('a still frame keeps no stretch of its file: keep its duration (keep "duration")');
  // its clock group's end moves so the stretch of the file it shows stays: what it plays after its own start, now at
  // the new speed
  const c = clocked(tree, [f.path.join('/')]);
  if ('why' in c) return refuse(c.why);
  const g = findElement(c.tree, c.names[0]!);
  if ('why' in g) return refuse(g.why);
  if (!isClock(g.el)) return refuse(`\`${f.el.id}\` shares its time with what is beside it in \`${g.el.id}\`: group it alone first`);
  const w = windowOf(c.tree, g.path);
  if ('why' in w) return refuse(w.why);
  if (w.end === Infinity) return refuse('the composition has no duration');
  const video = g.el.children[0]!;
  const at = numberOf(video, 'start') ?? 0;
  if (at === null) return refuse(`\`${f.el.id}\`'s start is not a number: change it in the file`);
  const k = was / speed;
  const shows = Math.max(0, w.end - w.start - at);
  const duration = at + shows * k;
  const frame = 1 / (numberOf(c.tree.root[0]!, 'fps') ?? 30);
  if (duration < frame / 2) return refuse(`\`${f.el.id}\` would last less than a frame`);
  const root = swapAt(c.tree.root, g.path, (x) => ({
    ...x,
    attrs: { ...x.attrs, duration: num(duration) },
    children: [{ ...video, attrs: { ...scaleKeys(video, at, k), speed: num(speed) } }],
  }));
  return { ok: true, tree: { ...c.tree, root } };
}
