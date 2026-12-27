// A clip's speed in a composition written in TSX (docs/decisions/media.md#speed): a `<Video>` or `<Audio>` set to play at another
// constant speed, as a person picks 2× in the Studio or an agent calls set_speed. Its source time is its speed
// integrated over its own time (engine/format `Node::own_time`), so at a constant speed it plays `speed` source seconds a
// second. Keeping its source, the clip shows the same stretch of its file in less or more time: it ends sooner or later
// (its own `duration`, format 2.0) and its keyframes, on its own time, are drawn together or apart with it, as After Effects' time stretch does; keeping
// its duration, it shows more or less of its file in the same time. A keyed speed (a ramp, a freeze) is changed by its
// keyframes, and a remapped time by its own. Pure: ops/registry/tsx-speed.ts reads and writes the file.
import { canonValue, fpsOf, timeSource, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { findElement, swapAt, type AttrWritten } from './tsx-attr.ts';
import { clockInSeconds, numberOf, round, windowOf } from './tsx-time.ts';
import { sourceOf, valueOf } from './tsx-values.ts';
import { keyDomain } from './keyframe-domain.ts';
import type { Refusal } from './error-code.ts';
import { inlineShared } from './tsx-shared.ts';

/** What a new speed keeps: the stretch of the file it shows (its duration changes), or its duration. */
export type SpeedKeep = 'source' | 'duration';

/** The fastest a clip plays (the engine's range for `speed`). */
export const MAX_SPEED = 100;

const refuse = (r: string | Refusal): AttrWritten => ({ ok: false, ...(typeof r === 'string' ? { why: r } : r) });
const num = (n: number) => `{${round(n)}}`;

/** Each keyframe list of the element, its times from `from` scaled by `k`. */
function scaleKeys(el: TsxEl, from: number, k: number): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const [a, src] of Object.entries(el.attrs)) {
    const v = valueOf(src);
    attrs[a] =
      v.kind === 'keys' && keyDomain(el.tag, a).shiftsWithClock
        ? canonValue(sourceOf({ ...v, stops: v.stops.map((s) => ({ ...s, at: round(from + (s.at - from) * k) })) }))
        : src;
  }
  return attrs;
}

/** The tree with the video or sound `element` playing at `speed`, keeping its source or its duration, or why it cannot. */
export function setSpeed(tree: TsxTree, element: string, speed: number, keep: SpeedKeep = 'source'): AttrWritten {
  if (!Number.isFinite(speed) || speed < 0 || speed > MAX_SPEED)
    return refuse({ code: 'param/invalid_value', args: { name: 'speed' }, why: `a speed is from 0 (a still frame) to ${MAX_SPEED}` });
  const f = findElement(tree, element);
  if ('why' in f) return refuse(f);
  if (f.el.tag !== 'Video' && f.el.tag !== 'Audio')
    return refuse({
      code: 'timeline/wrong_kind',
      args: { id: f.el.id },
      why: `\`${f.el.id}\` is a <${f.el.tag}>: only a <Video> or an <Audio> plays at a speed of its own`,
    });
  if (f.el.attrs.time !== undefined)
    return refuse({ code: 'timeline/time_written', args: { id: f.el.id }, why: `\`${f.el.id}\`'s time is remapped (time): change its keyframes instead` });
  const written = numberOf(f.el, 'speed');
  if (written === null)
    return refuse({
      code: 'timeline/time_written',
      args: { id: f.el.id },
      why: `\`${f.el.id}\`'s speed is keyed: change its keyframes, or take them away first`,
    });
  const was = written ?? 1;
  if (keep === 'duration' || was === speed) {
    const root = swapAt(tree.root, f.path, (x) => ({ ...x, attrs: { ...x.attrs, speed: num(speed) } }));
    return { ok: true, tree: { ...tree, root } };
  }
  if (speed === 0)
    return refuse({
      code: 'param/invalid_value',
      args: { name: 'speed' },
      why: 'a still frame keeps no stretch of its file: keep its duration (keep "duration")',
    });
  // its end moves so the stretch of the file it shows stays: what it plays in its window, now at the new speed
  const w = windowOf(tree, f.path);
  if ('why' in w) return refuse(w);
  const k = was / speed;
  const duration = (w.end - w.start) * k;
  const fps = fpsOf(tree);
  if (duration < 0.5 / fps) return refuse({ code: 'timeline/too_short', args: { id: f.el.id }, why: `\`${f.el.id}\` would last less than a frame` });
  // keys shared from a file's const are its own once scaled
  const own = clockInSeconds(inlineShared(tree, f.el), fps);
  const attrs = { ...scaleKeys(own, 0, k), duration: timeSource(own, 'duration', duration, fps), speed: num(speed) };
  const root = swapAt(tree.root, f.path, (x) => ({ ...x, attrs }));
  return { ok: true, tree: { ...tree, root } };
}
