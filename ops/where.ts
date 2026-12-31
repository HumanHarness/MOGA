// Where a piece of feedback points, worked out one way for every reader: the agent's prompt (agent/chat.ts pointed),
// MCP and the CLI (list_notes, inbox, trail). The composition and the version it was said on; the moment or stretch on
// the film's clock and in frames; the nested composition on screen then and the time in it; what it is about (picked
// elements, a track, a region, or the whole frame) and each of those elements with its kind, name, JSON Pointer into
// the composition file, nesting path and time in the film. Read from the composition as it is now, so an element that
// moved is found where it is; `version` says what it was said about.
import type { Where, WhereElement } from '../core/types.ts';
import { coded } from '../core/error-code.ts';
import type { Project } from './project.ts';
import { tsxLive, tsxPlaceOf, tsxWhere } from './tsx-where.ts';
export type { Where, WhereElement } from '../core/types.ts';

/** Elements given in full; past that, by id. */
export const WHERE_MAX = 12;

export type WhereAt = {
  t: number;
  to?: number;
  layer?: string;
  layers?: string[];
  track?: string;
  region?: { x: number; y: number; w: number; h: number };
  version?: string;
};

/** The part of t..to (or the moment t) an element on screen from start to end is in, on the film's clock; none when it
 * is not on screen then. A moment at its end is past it, as the frame there no longer draws it. */
function partOf(span: { start: number; end: number }, t: number, to?: number): { from: number; to: number } | undefined {
  if (to === undefined) return t >= span.start && t < span.end ? { from: t, to: t } : undefined;
  const from = Math.max(t, span.start);
  const end = Math.min(to, span.end);
  return end > from ? { from, to: end } : undefined;
}

/** The part of the moment or stretch an element is in, on the film's clock and on its own (none when it is not in it). */
function partsOf(span: { start: number; end: number }, t: number, to?: number): Pick<WhereElement, 'inRange' | 'own'> {
  const r3 = (x: number) => +x.toFixed(3);
  const part = partOf(span, t, to);
  if (!part) return {};
  return {
    ...(to !== undefined ? { inRange: { start: r3(part.from), end: r3(part.to) } } : {}),
    own: { start: r3(part.from - span.start), ...(to !== undefined ? { end: r3(part.to - span.start) } : {}) },
  };
}

/** Where feedback at `at` on `composition` points, as the composition is now. */
export function whereOf(p: Project, composition: string, at: WhereAt): Where {
  const w = tsxWhere(p, composition);
  if (!w) throw coded('composition/missing', { name: composition }, `no composition "${composition}"`);
  const r3 = (x: number) => +x.toFixed(3);
  const to = at.to !== undefined && at.to > at.t ? at.to : undefined;
  const named = [...(at.layer ? [at.layer] : []), ...(at.layers ?? [])];
  const els = named.length ? named.flatMap((n) => tsxPlaceOf(w, n) ?? []) : tsxLive(w, at.t, to);
  const full = els.slice(0, WHERE_MAX).map((e): WhereElement => ({
    id: e.name,
    type: e.tag,
    ...(e.page ? { page: e.page } : {}),
    pointer: `${(e.in ?? w).file}#L${e.from}${e.to > e.from ? `-${e.to}` : ''}`,
    nesting: [],
    start: e.start,
    end: e.end,
    ...partsOf(e, at.t, to),
  }));
  const one = at.layer && !at.layers?.length ? tsxPlaceOf(w, at.layer) : undefined;
  return {
    composition,
    ...(at.version ? { version: at.version } : {}),
    t: r3(at.t),
    frame: Math.round(at.t * w.fps),
    ...(to !== undefined ? { to: r3(to), toFrame: Math.round(to * w.fps) } : {}),
    ...(one ? { elementT: r3(Math.max(0, at.t - one.start)) } : {}),
    about: named.length ? 'elements' : at.region ? 'region' : 'frame',
    ...(at.region ? { region: { x: Math.round(at.region.x), y: Math.round(at.region.y), w: Math.round(at.region.w), h: Math.round(at.region.h) } } : {}),
    elements: full,
    ...(els.length > WHERE_MAX ? { more: els.slice(WHERE_MAX).map((e) => e.name) } : {}),
  };
}

/** Where a stored piece of feedback points, as the composition is now; none when it no longer compiles (the note
 * still says t and its element). */
export function whereOfNote(
  p: Project,
  e: {
    composition?: string;
    t?: number;
    from?: number;
    to?: number;
    layer?: string;
    layers?: string[];
    track?: string;
    region?: WhereAt['region'];
    anchor?: { version: string };
  },
): Where | undefined {
  if (!e.composition) return undefined;
  const t = e.t ?? e.from ?? 0;
  try {
    return whereOf(p, e.composition, {
      t,
      ...(e.to !== undefined && e.to > t ? { to: e.to } : {}),
      ...(e.layer ? { layer: e.layer } : {}),
      ...(e.layers?.length ? { layers: e.layers } : {}),
      ...(e.track ? { track: e.track } : {}),
      ...(e.region ? { region: e.region } : {}),
      ...(e.anchor?.version ? { version: e.anchor.version } : {}),
    });
  } catch {
    return undefined;
  }
}

/** An element's times as the agent's prompt says them: its stretch on the film's clock, and the part of the stretch it is
 * in on the film's clock and its own (or the moment on its own clock). */
export const elementTimeAttrs = (e: WhereElement) =>
  ` time="${e.start}–${e.end}s"` +
  (e.inRange ? ` in-range="${e.inRange.start.toFixed(3)}–${e.inRange.end.toFixed(3)}s"` : '') +
  (e.own ? ` own="${e.own.start.toFixed(3)}${e.own.end !== undefined ? `–${e.own.end.toFixed(3)}` : ''}s"` : '');

/** A where as the agent's prompt says it on a <note> or <moment>: the nested composition and the time in it, the
 * element's own clock, and the frames. */
export const whereAttrs = (w: Where) =>
  (w.in ? ` in="${w.in.composition}" time-in-it="${w.in.t.toFixed(3)}"` : '') +
  (w.elementT !== undefined ? ` time-in-element="${w.elementT.toFixed(3)}"` : '') +
  ` frame="${w.frame}"${w.toFrame !== undefined ? ` to-frame="${w.toFrame}"` : ''}`;
