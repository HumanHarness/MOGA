// What an edit does to the feedback about what it touches (docs/decisions/feedback.md §4, §13): the edits that rename,
// cut or move what a target names rewrite the target in the same change; one that takes an element away marks it
// removed, so the same kind made again at that path is rebuilt (§6); and feedback whose time followed something now gone
// keeps the moment it had. Pure: the composition before and after comes in as two Worlds.
import { idOfPath, targetPath, type FeedbackShape, type Target } from './feedback-targets.ts';
import type { Placed, World } from './feedback-place.ts';

/** What the edit did, in the terms feedback needs. Times in seconds; keyframe times from the element's start. */
export type Edit =
  | { kind: 'keys'; moved: { element: string; value: string; t: number }[]; by: number }
  | { kind: 'trim'; elements: string[] }
  | { kind: 'split'; element: string; added: string }
  | { kind: 'nest'; elements: string[]; into: string }
  | { kind: 'rename'; from: string; to: string }
  | { kind: 'other' };

/** A piece of feedback as stored: its shape, and the moment it was last worked out at. */
export type Carried = FeedbackShape & { t: number; to?: number };

const round = (n: number) => +n.toFixed(3);
/** The path of a target after the home: `hero`, `intro/hero`. */
const inHome = (path: string) => path.slice(path.indexOf('/') + 1);
const homeOf = (path: string) => path.slice(0, path.indexOf('/'));

function withPath(g: Target, path: string): Target {
  if ('element' in g) return { ...g, element: path };
  if ('node' in g) return { ...g, node: path };
  if ('keys' in g) return { ...g, keys: path };
  return g;
}

/**
 * The feedback after the edit, or undefined when the edit leaves it as it was. `placed` is where it was just before,
 * `before` and `after` the home as it was and as it is.
 */
export function carryFeedback(n: Carried, edit: Edit, placed: Placed, before: World, after: World): Carried | undefined {
  let targets = n.targets.map((g) => ({ ...g }));
  let time = structuredClone(n.time);
  const own = (g: Target) => {
    const p = targetPath(g);
    return p !== undefined && inHome(p) === idOfPath(p) ? idOfPath(p) : undefined;
  };
  if (edit.kind === 'rename')
    targets = targets.map((g) => {
      const p = targetPath(g);
      return p !== undefined && homeOf(p) === edit.from ? withPath(g, `${edit.to}/${inHome(p)}`) : g;
    });
  if (edit.kind === 'nest')
    targets = targets.map((g) => {
      const id = own(g);
      return id !== undefined && edit.elements.includes(id) ? withPath(g, `${homeOf(targetPath(g)!)}/${edit.into}/${id}`) : g;
    });
  if (edit.kind === 'keys')
    targets = targets.map((g) => {
      if (!('keys' in g) || !g.at) return g;
      const id = own(g);
      const moving = edit.moved.filter((m) => m.element === id && m.value === g.value);
      if (!moving.length) return g;
      return { ...g, at: g.at.map((a) => (moving.some((m) => Math.abs(m.t - a) < before.near) ? round(a + edit.by) : a)) };
    });
  if (edit.kind === 'trim')
    targets = targets.map((g) => {
      const id = own(g);
      const [b, a] = id !== undefined && edit.elements.includes(id) ? [before.element(id), after.element(id)] : [];
      // keyframes stay where they were on the clock: from a head that moved, they are as much nearer or further
      if (!('keys' in g) || !g.at || !b || !a || a.start === b.start) return g;
      return { ...g, at: g.at.map((x) => round(x + b.start - a.start)) };
    });
  if (edit.kind === 'split') {
    const b = before.element(edit.element);
    const cut = after.element(edit.element)?.end;
    if (b && cut !== undefined) {
      const rel = cut - b.start;
      const next: Target[] = [];
      const firstOf: number[] = [];
      targets.forEach((g, k) => {
        firstOf[k] = next.length;
        const path = targetPath(g);
        if (own(g) !== edit.element || path === undefined) return next.push(g);
        const there = `${homeOf(path)}/${edit.added}`;
        if ('keys' in g && g.at) {
          // each keyframe goes with the side it lands on (one at the cut is on both)
          const left = g.at.filter((a) => a < rel + before.near);
          const right = g.at.filter((a) => a > rel - before.near).map((a) => round(a - rel));
          if (!right.length) return next.push(g);
          if (!left.length) return next.push({ ...g, keys: there, at: right });
          return next.push({ ...g, at: left }, { ...g, keys: there, at: right });
        }
        if (!('element' in g)) return next.push(g);
        // an element: the part its moment falls in; a stretch over the cut, both
        const anchored = 'from' in time && time.from === k;
        const to = placed.to ?? placed.t;
        if (placed.t >= cut) {
          next.push({ ...g, element: there });
          if (anchored && 'from' in time) time = { ...time, offset: round(placed.t - (after.element(edit.added)?.clockStart ?? cut)) };
        } else if (to > cut) next.push(g, { ...g, element: there });
        else next.push(g);
      });
      // the time follows the same target, wherever it went in the list
      if ('from' in time && firstOf[time.from] !== undefined) time = { ...time, from: firstOf[time.from]! };
      targets = next;
    }
  }
  // taken away by this edit: an element is marked removed, so made again it is rebuilt (§6)
  targets = targets.map((g) => {
    if (!('element' in g)) return g;
    const id = own(g);
    return id !== undefined && !g.removed && before.element(id) && !after.element(id) && edit.kind !== 'nest' ? { ...g, removed: true as const } : g;
  });
  // trimmed: an element it follows stays on the same moment of the picture
  if (edit.kind === 'trim' && 'from' in time) {
    const id = own(targets[time.from]!);
    const a = id !== undefined && edit.elements.includes(id) ? after.element(id) : undefined;
    if (a && 'element' in targets[time.from]! && a.clockStart !== before.element(id!)?.clockStart) time = { ...time, offset: round(placed.t - a.clockStart) };
  }
  // what the time followed is gone now: it keeps the moment it had
  let { t, to } = n;
  const anchor = 'from' in time ? placed.targets[(n.time as { from: number }).from] : undefined;
  if (anchor && !anchor.gone && !anchor.fellBack && 'from' in time) {
    const g = targets[time.from];
    const id = g ? own(g) : undefined;
    const p = g ? targetPath(g) : undefined;
    const lost = p !== undefined && id !== undefined && !after.element(id) && edit.kind !== 'nest';
    const fell =
      g &&
      'keys' in g &&
      g.at &&
      id !== undefined &&
      !g.at.some((a) =>
        after
          .element(id)
          ?.keys(g.value)
          .some((x) => Math.abs(x - a) < after.near),
      );
    if (lost || (fell && after.element(id!))) {
      t = placed.t;
      to = placed.to;
    }
  }
  const out: Carried = { targets, time, t, ...(to !== undefined ? { to } : {}) };
  const same = JSON.stringify({ targets: n.targets, time: n.time, t: n.t, to: n.to }) === JSON.stringify({ targets, time, t, to });
  return same ? undefined : out;
}
