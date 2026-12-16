// Where a piece of feedback points, worked out one way for every reader: the agent's prompt (agent/chat.ts pointed),
// MCP and the CLI (list_notes, inbox, trail). The composition and the version it was said on; the moment or stretch on
// the film's clock and in frames; the nested composition on screen then and the time in it; what it is about (picked
// elements, a track, a region, or the whole frame) and each of those elements with its kind, name, JSON Pointer into
// the composition file, nesting path and time in the film. Read from the composition as it is now, so an element that
// moved is found where it is; `version` says what it was said about.
import { docLayers, findElement, groupAtTime, groupOf, layersOf, migrate } from '../core/core.ts';
import type { Compiled, Where, WhereElement } from '../core/types.ts';
import type { Project } from './project.ts';
import { elementsAbout } from './feedback.ts';
import { tsxLive, tsxPlaceOf, tsxWhere, type TsxWhere } from './tsx-where.ts';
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

/** The nested compositions a group sits in, outermost first. */
function nestingOf(c: Compiled, group: string): string[] {
  const out: string[] = [];
  for (let g = groupOf(c, group); g && g.id; g = g.parent !== null ? groupOf(c, g.parent) : undefined) out.unshift(g.id);
  return out;
}

/** The part of t..to (or the moment t) an element on screen from start to end is in, on the film's clock; none when it
 * is not on screen then. A moment at its end is past it, as the frame there no longer draws it. */
function partOf(span: { start: number; end: number }, t: number, to?: number): { from: number; to: number } | undefined {
  if (to === undefined) return t >= span.start && t < span.end ? { from: t, to: t } : undefined;
  const from = Math.max(t, span.start);
  const end = Math.min(to, span.end);
  return end > from ? { from, to: end } : undefined;
}

/** The part of the moment or stretch an element is in, on the film's clock and on its own (none when it is not in it). */
function partsOf(span: { start: number; end: number }, t: number, to?: number): Pick<WhereElement, 'inStretch' | 'own'> {
  const r3 = (x: number) => +x.toFixed(3);
  const part = partOf(span, t, to);
  if (!part) return {};
  return {
    ...(to !== undefined ? { inStretch: { start: r3(part.from), end: r3(part.to) } } : {}),
    own: { start: r3(part.from - span.start), ...(to !== undefined ? { end: r3(part.to - span.start) } : {}) },
  };
}

/** Where feedback at `at` on `composition` points, as the composition is now. */
export function whereOf(p: Project, composition: string, at: WhereAt): Where {
  const tsx = tsxWhere(p, composition);
  if (tsx) return whereOfTsx(tsx, composition, at);
  const c = p.compiled({ composition });
  const doc = migrate(p.get('compositions', composition));
  const fps = c.meta.fps ?? 30;
  const r3 = (x: number) => +x.toFixed(3);
  const to = at.to !== undefined && at.to > at.t ? at.to : undefined;
  // on its whole frame: 5.333 is frame 160, where the next nested composition starts
  const g = groupAtTime(c, Math.round(at.t * fps) / fps);
  const { ids, picked } = elementsAbout(p, composition, at);
  const compiled = new Map(layersOf(c).map((l) => [l.id, l]));
  const groups = new Map(c.groups.map((x) => [x.id, x]));
  const kinds = new Map(docLayers(doc).map((x) => [x.layer.id, x.layer.type as string | undefined]));
  const full = ids.slice(0, WHERE_MAX).flatMap((id): WhereElement[] => {
    const f = findElement(doc, id);
    if (!f) return [];
    const l = compiled.get(id);
    const nested = groups.get(id);
    const span = l ?? nested;
    return [
      {
        id,
        type: l?.type ?? kinds.get(id) ?? (nested ? 'composition' : 'element'),
        ...(f.el.name ? { name: f.el.name } : {}),
        pointer: f.path,
        nesting: l ? nestingOf(c, l.group) : nested && nested.parent !== null ? nestingOf(c, nested.parent) : [],
        start: r3(span?.start ?? 0),
        end: r3(span?.end ?? 0),
        ...(span ? partsOf(span, at.t, to) : {}),
      },
    ];
  });
  const one = at.layer && !at.layers?.length ? (compiled.get(at.layer) ?? groups.get(at.layer)) : undefined;
  return {
    composition,
    ...(at.version ? { version: at.version } : {}),
    t: r3(at.t),
    frame: Math.round(at.t * fps),
    ...(to !== undefined ? { to: r3(to), toFrame: Math.round(to * fps) } : {}),
    ...(g?.id ? { in: { composition: g.id, t: r3(Math.max(0, at.t - g.start)) } } : {}),
    ...(one ? { elementT: r3(Math.max(0, at.t - one.start)) } : {}),
    about: picked ? (at.track && !at.layer && !at.layers?.length ? 'track' : 'elements') : at.region ? 'region' : 'frame',
    ...(at.track ? { track: at.track } : {}),
    ...(at.region ? { region: { x: Math.round(at.region.x), y: Math.round(at.region.y), w: Math.round(at.region.w), h: Math.round(at.region.h) } } : {}),
    elements: full,
    ...(ids.length > WHERE_MAX ? { more: ids.slice(WHERE_MAX) } : {}),
  };
}

/** whereOf for a composition written in TSX, read from its file: each element by the name edit_tsx takes, its tag as
 * its type, its file and lines as its pointer (`compositions/<name>.tsx#L7-9`), its stretch and its part of the moment. */
function whereOfTsx(w: TsxWhere, composition: string, at: WhereAt): Where {
  const r3 = (x: number) => +x.toFixed(3);
  const to = at.to !== undefined && at.to > at.t ? at.to : undefined;
  const named = [...(at.layer ? [at.layer] : []), ...(at.layers ?? [])];
  const els = named.length ? named.flatMap((n) => tsxPlaceOf(w, n) ?? []) : tsxLive(w, at.t, to);
  const full = els.slice(0, WHERE_MAX).map((e): WhereElement => ({
    id: e.name,
    type: e.tag,
    pointer: `${w.file}#L${e.from}${e.to > e.from ? `-${e.to}` : ''}`,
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
  (e.inStretch ? ` in-range="${e.inStretch.start.toFixed(3)}–${e.inStretch.end.toFixed(3)}s"` : '') +
  (e.own ? ` own="${e.own.start.toFixed(3)}${e.own.end !== undefined ? `–${e.own.end.toFixed(3)}` : ''}s"` : '');

/** A where as the agent's prompt says it on a <note> or <moment>: the nested composition and the time in it, the
 * element's own clock, and the frames. */
export const whereAttrs = (w: Where) =>
  (w.in ? ` in="${w.in.composition}" time-in-it="${w.in.t.toFixed(3)}"` : '') +
  (w.elementT !== undefined ? ` time-in-element="${w.elementT.toFixed(3)}"` : '') +
  ` frame="${w.frame}"${w.toFrame !== undefined ? ` to-frame="${w.toFrame}"` : ''}`;
