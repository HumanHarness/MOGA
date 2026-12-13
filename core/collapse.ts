// Collapsing a shared nested composition (core/depth.ts): a composition element that names another composition of the
// project and is marked `space: "shared"` gives up its own frame, and its elements join the space of the composition
// it is in, as an inline nested composition marked shared does. One space across the project, as After Effects'
// collapsed 3D layers: the outer camera sees them, and an outer element can pass between them.
import { migrate } from './migrate.ts';
import { resolveSequences } from './sequence.ts';
import { inTrackOrder, withTrackSwitches } from './tracks.ts';
import type { Doc, DocV1, Layer } from './types.ts';

/** A document as compile reads it: the current version, a track composition's elements in the order its tracks draw
 * them, sequences written out, shared compositions collapsed. */
export const readDoc = (input: DocV1): Doc => collapseShared(resolveSequences(withTrackSwitches(inTrackOrder(migrate(input)))));

/** Why a shared composition element cannot collapse, or null when it can. */
export function cannotCollapse(l: Layer, precomps: Doc['precomps']): string | null {
  const p = (l.props ?? {}) as Record<string, unknown>;
  const name = String(p.composition ?? '');
  if (!precomps?.[name]) return `it names no composition of the project ("${name}")`;
  if ((Number(p.rate) || 1) !== 1) return 'it plays at another rate (rate), and a shared space has one clock';
  if (p.loop) return 'it loops, and a shared space has one clock';
  return null;
}

/** Every composition element marked shared, replaced by an inline nested composition of its elements (ids prefixed
 * "<element id>-" to stay unique), starting when its clock starts and ending when it does. The element's place is
 * where the shot stands in the shared space: its x and y put the composition's centre there and its z sets it back
 * or forward, so each shot can stand at its own spot in one world and the camera travels between them. */
export function collapseShared(doc: Doc): Doc {
  const pre = doc.precomps;
  if (!pre) return doc;
  const fps = doc.meta?.fps || 30;
  const groupCenter = { x: (doc.meta?.width ?? 1920) / 2, y: (doc.meta?.height ?? 1080) / 2, z: 0 };
  const sec = (t: unknown): number => (typeof t === 'number' ? t : /^\d+(\.\d+)?f$/.test(String(t)) ? parseFloat(String(t)) / fps : Number(t) || 0);
  const walk = (els: Layer[] | undefined): Layer[] | undefined =>
    els?.map((l): Layer => {
      if (l.elements) return { ...l, elements: walk(l.elements) };
      if (l.space !== 'shared' || l.type !== 'composition' || cannotCollapse(l, pre)) return l;
      const p = l.props as Record<string, unknown>;
      const child = resolveSequences(migrate(pre[String(p.composition)]!));
      const start = sec(l.start) + sec(p.start) - sec(p.in);
      const own = Number(child.meta?.duration) || 0;
      const end = l.end !== undefined ? sec(l.end) : own ? start + own : undefined;
      const at = placeOf(p, child);
      const re = (id: string | undefined) => id && `${l.id}-${id}`;
      const rename = (e: Layer): Layer => ({
        ...e,
        id: re(e.id)!,
        ...(e.card ? { card: re(e.card) } : {}),
        ...(e.on ? { on: re(e.on) } : {}),
        ...(e.clicks ? { clicks: re(e.clicks) } : {}),
        // the part it is attached to is renamed too, so reading the document again places it the same
        ...(e.attach ? { attach: { ...e.attach, to: re(e.attach.to)! } } : {}),
        ...(e.elements ? { elements: e.elements.map(rename) } : {}),
      });
      return {
        id: l.id,
        type: 'composition',
        space: 'shared',
        start: Math.max(0, start),
        ...(end !== undefined ? { end } : {}),
        elements: walk((child.elements ?? []).map((e) => moveBy(rename(e), at, groupCenter))),
      } as Layer;
    });
  return { ...doc, elements: walk(doc.elements) };
}

type Offset = { x: number; y: number; z: number };
const AXES = ['x', 'y', 'z'] as const;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** How far a shared composition element moves the elements it collapses: its x/y from the centre of the composition it
 * names (unset: no move, as before), and its z. */
function placeOf(p: Record<string, unknown>, child: Doc): Offset {
  const w = Number(child.meta?.width) || 0,
    h = Number(child.meta?.height) || 0;
  const x = num(p.x),
    y = num(p.y);
  return { x: x !== null && w ? x - w / 2 : 0, y: y !== null && h ? y - h / 2 : 0, z: num(p.z) ?? 0 };
}

/** An element moved by an offset: its resting x, y, z, its keyframes on them and a pointer's stops. A shared group
 * inside is moved element by element; a flat one moves as one card. Relative values ("+40") keep their meaning. */
function moveBy(e: Layer, at: Offset, groupCenter: Offset): Layer {
  if (!at.x && !at.y && !at.z) return e;
  if (e.elements && e.space === 'shared') return { ...e, elements: e.elements.map((c) => moveBy(c, at, groupCenter)) };
  if (e.type === 'audio' || e.type === 'adjustment') return e;
  const props = { ...e.props } as Record<string, unknown>;
  // A flat inline composition places the whole frame. Moving it by dx/dy starts at the frame centre.
  for (const k of AXES) if (at[k]) props[k] = (num(props[k]) ?? (e.elements ? groupCenter[k] : 0)) + at[k];
  const shift = (prop: string, v: unknown): unknown => {
    const n = num(v);
    return n !== null && (AXES as readonly string[]).includes(prop) ? n + at[prop as 'x' | 'y' | 'z'] : v;
  };
  return {
    ...e,
    props: props as Layer['props'],
    ...(e.anim
      ? {
          anim: e.anim.map((s) => ({
            ...s,
            to: shift(s.prop, s.to) as typeof s.to,
            ...(s.from !== undefined ? { from: shift(s.prop, s.from) as typeof s.from } : {}),
          })),
        }
      : {}),
    ...(e.path ? { path: e.path.map((s) => ({ ...s, x: s.x + at.x, y: s.y + at.y })) } : {}),
  };
}
