// Where a piece of feedback points, worked out one way for every reader: the agent's prompt (agent/chat.ts pointed),
// MCP and the CLI (list_notes, inbox, trail). The composition and the version it was said on; the moment or stretch on
// the film's clock and in frames; the nested composition on screen then and the time in it; what it is about (picked
// elements, a track, a region, or the whole frame) and each of those elements with its kind, name, JSON Pointer into
// the composition file, nesting path and time in the film. Read from the composition as it is now, so an element that
// moved is found where it is; `version` says what it was said about.
import { docLayers, findElement, groupAtTime, groupOf, layersOf, migrate } from '../core/core.ts';
import type { Compiled } from '../core/types.ts';
import type { Project } from './project.ts';
import { elementsAbout } from './feedback.ts';

/** One element feedback points at. */
export type WhereElement = {
  id: string;
  /** Its kind (text, image, video, component, composition…). */
  type: string;
  name?: string;
  /** JSON Pointer to it in compositions/<composition>.json, what edit_elements and JSON Patch take. */
  pointer: string;
  /** The nested compositions it sits in, outermost first ([] at the composition's top level). */
  nesting: string[];
  /** Its stretch on the film's clock (seconds). */
  start: number;
  end: number;
};

export type Where = {
  composition: string;
  /** The checkpoint the feedback was said on, when it was kept. */
  version?: string;
  /** On the film's clock (seconds), and the frame. */
  t: number;
  frame: number;
  to?: number;
  toFrame?: number;
  /** The nested composition on screen at t (its id) and t on its clock. */
  in?: { composition: string; t: number };
  /** One element alone: t on its own clock. */
  elementT?: number;
  /** What it is about: elements picked, a track, a region drawn on the frame, or whatever is on screen (frame). */
  about: 'elements' | 'track' | 'region' | 'frame';
  track?: string;
  /** In composition pixels. */
  region?: { x: number; y: number; w: number; h: number };
  /** The elements it is about (picked, the track's, or on screen then), the first WHERE_MAX in full. */
  elements: WhereElement[];
  /** Ids past the first WHERE_MAX. */
  more?: string[];
};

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

/** Where feedback at `at` on `composition` points, as the composition is now. */
export function whereOf(p: Project, composition: string, at: WhereAt): Where {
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

/** A where as the agent's prompt says it on a <note> or <moment>: the nested composition and the time in it, the
 * element's own clock, and the frames. */
export const whereAttrs = (w: Where) =>
  (w.in ? ` in="${w.in.composition}" time-in-it="${w.in.t.toFixed(3)}"` : '') +
  (w.elementT !== undefined ? ` time-in-element="${w.elementT.toFixed(3)}"` : '') +
  ` frame="${w.frame}"${w.toFrame !== undefined ? ` to-frame="${w.toFrame}"` : ''}`;
