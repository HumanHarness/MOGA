// Feedback, one record for all of it (library/examples/<id>.json, library.ts Example): a person's comment or a good
// or bad mark. Read as review notes (core/types.ts Note) by what works on notes: the trail, verification, the
// conversation. A note's text is the record's `note`; its time is `t` (or from..to).
import { isMark, Library, trackOf, type Example } from './library.ts';
import { docLayers, findElement, groupOf, layerLive, layersOf, migrate, timedOf } from '../core/core.ts';
import * as history from './history.ts';
import type { Project } from './project.ts';
import type { Note, Who } from '../core/types.ts';
import { feedbackShape, ownClockStart, type Look } from '../core/feedback-targets.ts';
export { keysTags, nodePaths, nodesAttr, type Keys } from '../core/feedback-targets.ts';
import { placeFeedback, type ElementNow, type World } from '../core/feedback-place.ts';
import { elementParams } from '../core/params.ts';
import fs from 'node:fs';
import path from 'node:path';
import { tsxReader } from '../core/tsx-reader.ts';
import type { TsxTree } from '../core/tsx-tree.ts';
import { tsxWorld } from '../core/tsx-world.ts';
import { tsxLive, tsxWhere } from './tsx-where.ts';

/** A TSX composition as feedback finds its elements in it, or undefined when `composition` is not one. */
function tsxIn(p: Project, composition: string) {
  const read = (rel: string): TsxTree | undefined => {
    const f = path.join(p.dir, rel);
    if (!fs.existsSync(f)) return undefined;
    // a composition, or a component it draws: one that does not parse is not there
    try {
      return tsxReader().tree(fs.readFileSync(f, 'utf8'));
    } catch {
      return undefined;
    }
  };
  return tsxWorld(read, `compositions/${composition}.tsx`);
}

/** Open: something to do about it. A mark said nothing of it: a bad one is open until a rule guards it. */
export const statusOf = (e: Example): 'open' | 'resolved' => e.status ?? (e.verdict === 'bad' && !e.guard ? 'open' : 'resolved');

// A fix still waiting for approval has no close reason. A closure from before reasons meant resolved.
export const reasonOf = (e: Example) => (statusOf(e) === 'resolved' && e.review !== 'waiting' ? (e.closeReason ?? 'resolved') : undefined);

/** A feedback record as a review note; `look` lets a record from before name a track's elements and their clocks. */
export function asNote(e: Example, look?: Look): Note & { mark?: boolean } {
  const t = e.t ?? e.from ?? 0;
  return {
    ...(e.on ? {} : feedbackShape(e, look)),
    id: e.id,
    t,
    ...(e.to !== undefined && e.to > t ? { to: e.to } : {}),
    text: e.note,
    author: e.author,
    ...(e.on ? { on: e.on } : {}),
    ...(e.by ? { by: e.by } : {}),
    status: statusOf(e),
    ...(reasonOf(e) ? { closeReason: reasonOf(e) } : {}),
    ...(e.tags?.length ? { tags: e.tags } : {}),
    ...(e.resolution ? { resolution: e.resolution } : {}),
    ...(e.layer ? { layer: e.layer } : {}),
    ...(e.layers?.length ? { layers: e.layers } : {}),
    ...(e.track ? { track: e.track } : {}),
    ...(e.region ? { region: e.region } : {}),
    ...(e.still ? { frames: [e.still, ...(e.stillEnd ? [e.stillEnd] : [])] } : {}),
    ...(e.verdict ? { verdict: e.verdict } : {}),
    ...(e.mentions?.length ? { mentions: e.mentions } : {}),
    ...(e.refines ? { refines: e.refines } : {}),
    ...(e.about ? { about: e.about } : {}),
    ...(e.thread ? { thread: e.thread } : {}),
    ...(e.review ? { review: e.review } : {}),
    ...(e.keep ? { keep: e.keep } : {}),
    ...(e.anchor ? { anchor: e.anchor } : {}),
    ...(e.attempts?.length ? { attempts: e.attempts } : {}),
    ...(e.held ? { held: true } : {}),
    ...(e.toChat ? { toChat: true } : {}),
    ...(isMark(e) ? { mark: true } : {}),
  };
}

/** Who reads feedback: the person (all of it), the built-in agent (none the person still holds), or an agent outside
 * MOGA over MCP or the CLI (nor what the person handed the built-in one). */
export type NoteReader = 'person' | 'chat' | 'outside';
export const readerKind = (w: Who): NoteReader => (w.kind !== 'agent' ? 'person' : w.chat ? 'chat' : 'outside');
export const hiddenFrom = (e: Example, r: NoteReader) => r !== 'person' && (!!e.held || (r === 'outside' && !!e.toChat));

/** Every piece of feedback on a composition, as notes, oldest first, as `reader` may see them (hiddenFrom). */
export function notesOf(p: Project, composition: string, reader: NoteReader = 'person'): (Note & { mark?: boolean })[] {
  const look = lookIn(p, composition);
  const world = worldIn(p, composition);
  return new Library(p)
    .examples({ composition, all: true })
    .filter((e) => e.scope !== 'asset' && e.scope !== 'reference' && !hiddenFrom(e, reader))
    .map((e) => placed(asNote(e, look), world));
}

/** How many comments on each composition are open. Said by the records alone: no composition is read or compiled for it. */
export function openNotes(p: Project): Map<string, number> {
  const open = new Map<string, number>();
  for (const e of new Library(p).examples({ all: true }))
    if (e.composition && e.scope !== 'asset' && e.scope !== 'reference' && !isMark(e) && statusOf(e) === 'open')
      open.set(e.composition, (open.get(e.composition) ?? 0) + 1);
  return open;
}

/** A note with where it is now (core/feedback-place.ts). */
export function placed<N extends Note>(n: N, w: World): N {
  if (!n.targets || !n.time) return n;
  return { ...n, placed: placeFeedback(n as N & Required<Pick<Note, 'targets' | 'time'>>, { t: n.t, ...(n.to !== undefined ? { to: n.to } : {}) }, w) };
}

/** What a record from before needs from its composition to be read as targets: a track's elements, each one's clock. */
export function lookIn(p: Project, composition: string): Look {
  const tsx = tsxIn(p, composition);
  if (tsx) return { track: () => [], clockStart: (id) => tsx.element(id)?.clockStart, kind: (id) => tsx.element(id)?.kind };
  let c: ReturnType<Project['compiled']> | undefined;
  const compiled = () => (c ??= p.compiled({ composition }));
  return {
    track: (track) => trackElements(p, composition, track),
    clockStart: (id) => {
      const l = layerIn(id);
      return l ? ownClockStart(l.start, l.props as { in?: unknown; rate?: unknown }) : undefined;
    },
    kind: (id) => layerIn(id)?.type,
  };
  function layerIn(id: string) {
    try {
      return layersOf(compiled()).find((x) => x.id === id);
    } catch {
      return undefined;
    }
  }
}

/** The composition as it is now, for placing its feedback (core/feedback-place.ts): gone when it is not there. An
 * element inside a composition element (`intro/hero`) is placed on the home's clock through it. */
export function worldIn(p: Project, composition: string): World {
  const tsx = tsxIn(p, composition);
  if (tsx) return { home: true, ...tsx };
  const top = elementsIn(p, composition);
  if (!top) return { home: false, duration: 0, near: 0, element: () => undefined };
  const memo = new Map<string, ReturnType<typeof elementsIn>>([[composition, top]]);
  const inside = (name: string) => (memo.has(name) ? memo.get(name) : (memo.set(name, elementsIn(p, name)), memo.get(name)));
  return {
    home: true,
    duration: top.duration,
    near: top.near,
    element: (path) => {
      const [first, ...rest] = path.split('/');
      let e = top.byId.get(first!);
      let at = e;
      for (const id of rest) {
        const nested = at?.composition !== undefined ? inside(at.composition) : undefined;
        const child = nested?.byId.get(id);
        if (!at || !child) return undefined;
        // its times on the nesting element's own clock, which runs at its rate
        const { clockStart: c0, rate } = at;
        const on = (t: number) => c0 + t / rate;
        e = {
          ...child,
          start: on(child.start),
          end: Math.min(on(child.end), at.end),
          clockStart: on(child.clockStart),
          keys: (v) => child.keys(v).map((k) => k / rate),
          rate: rate * child.rate,
        };
        at = e;
      }
      return e;
    },
  };
}

type Here = ElementNow & { composition?: string; rate: number };
/** Each element of a composition as it is now, by id, on its clock; undefined when it cannot be read. */
function elementsIn(p: Project, composition: string) {
  let c: ReturnType<Project['compiled']>;
  try {
    c = p.compiled({ composition });
  } catch {
    return undefined;
  }
  const fps = c.meta.fps ?? 30;
  const raw = new Map(docLayers(migrate(p.get('compositions', composition))).map((x) => [x.layer.id, x.layer]));
  const nowOf = (l: ReturnType<typeof layersOf>[number]): Here => {
    let stops: Record<string, number[]> | undefined;
    const props = l.props as { in?: unknown; rate?: unknown; composition?: unknown };
    return {
      kind: l.type,
      start: l.start,
      end: l.end,
      clockStart: ownClockStart(l.start, props),
      rate: Number(props?.rate ?? 1),
      ...(l.type === 'composition' && typeof props?.composition === 'string' ? { composition: props.composition } : {}),
      keys: (value) => {
        stops ??= Object.fromEntries(
          elementParams(l, undefined, fps, c.tokens, undefined, raw.get(l.id)?.anim).params.map((x) => [x.name, (x.stops ?? []).map((s) => s.t)]),
        );
        return stops[value] ?? [];
      },
    };
  };
  return { duration: c.frames / fps, near: 0.5 / fps, byId: new Map(layersOf(c).map((l) => [l.id, nowOf(l)])) };
}

/** Every comment on a library item that is not a composition (kind:name, ops/note-on.ts), oldest first. */
export function notesOn(p: Project, on: string, reader: NoteReader = 'person'): (Note & { mark?: boolean })[] {
  return new Library(p)
    .examples({ on, all: true })
    .filter((e) => !hiddenFrom(e, reader))
    .map((e) => asNote(e));
}

/** Stable references the person inserted in the comment, alongside its display text. */
export function mentionAttrs(mentions?: string[]): string {
  if (!mentions?.length) return '';
  const ids = mentions.join(', ').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return ` mentions="${ids}"`;
}

/** A comment on a library item quoted to the agent: the item, where on it (its own clock and pixels), who and its words. */
export function noteOnTag(p: Project, on: string, id: string): string {
  const n = notesOn(p, on).find((x) => x.id === id);
  const at = on.replace(/"/g, "'");
  if (!n) return `<note id="${id}" on="${at}"/>`;
  const ranged = n.to !== undefined && n.to > n.t;
  const r = n.region;
  const where = `${n.t || ranged ? ` t="${n.t}"` : ''}${ranged ? ` to="${n.to}"` : ''}${r ? ` region="x ${Math.round(r.x)}, y ${Math.round(r.y)}, w ${Math.round(r.w)}, h ${Math.round(r.h)} (its own pixels)"` : ''}`;
  return `<note id="${n.id}" on="${at}"${where}${mentionAttrs(n.mentions)} author="${n.author}" status="${n.status}">${n.text}</note>`;
}

/** What a piece of feedback is said on: a composition, or another library item (`on`, kind:name). */
export type NoteSubject = { composition?: string; on?: string };
const subjectWords = (s: NoteSubject) => s.composition ?? s.on ?? '';

/** One piece of feedback on a composition (or on a library item), changed in place by `fn` and saved. */
export function onFeedback(p: Project, at: string | NoteSubject, id: string, fn: (e: Example) => void): Note {
  const s: NoteSubject = typeof at === 'string' ? { composition: at } : at;
  const lib = new Library(p);
  let e: Example;
  try {
    e = lib.example(id);
  } catch {
    throw new Error(`note ${id} not found`);
  }
  if (s.on ? e.on !== s.on : e.composition !== s.composition) throw new Error(`note ${id} not found in ${subjectWords(s)}`);
  fn(e);
  lib.save(e);
  return asNote(e);
}

/** A track's elements, by id: every element of the composition showing that asset, or the inline element of that id. */
export function trackElements(p: Project, composition: string, track: string): string[] {
  return docLayers(migrate(p.get('compositions', composition)))
    .map((x) => x.layer)
    .filter((l) => trackOf(l) === track)
    .map((l) => l.id);
}

/**
 * The elements a note or a pointed moment is about, by id: the ones picked (an element, several, a track's), else
 * every element on screen at its moment or at any time in its stretch. picked says which.
 */
export function elementsAbout(
  p: Project,
  composition: string,
  at: { t: number; to?: number; layer?: string; layers?: string[]; track?: string },
): { ids: string[]; picked: boolean } {
  const named = [...new Set([...(at.layer ? [at.layer] : []), ...(at.layers ?? []), ...(at.track ? trackElements(p, composition, at.track) : [])])];
  if (named.length) return { ids: named, picked: true };
  const to = at.to !== undefined && at.to > at.t ? at.to : undefined;
  // a composition written in TSX, read from its file (ops/tsx-where.ts)
  const tsx = tsxWhere(p, composition);
  if (tsx) return { ids: tsxLive(tsx, at.t, to).map((e) => (e.in ? e.ref : e.name)), picked: false };
  const c = p.compiled({ composition });
  const fps = c.meta.fps ?? 30;
  const ids = layersOf(c)
    .filter((l) => {
      if (to === undefined) return layerLive(l, groupOf(c, l.group)!, at.t);
      // on whole frames: a stretch picked on the ruler ends where the next nested composition starts (5.333 is 160f)
      return l.startFrame < Math.round(to * fps) && l.endFrame > Math.round(at.t * fps);
    })
    .map((l) => l.id);
  return { ids, picked: false };
}

/**
 * Marked resolved: the last kept change it had is its fix (the attempt says so, and its message is the resolution, unless
 * one was written). A mark with no kept change archives nothing.
 */
export function fixOf(e: Example): Partial<Example> {
  const a = e.attempts?.findLast((x) => x.outcome === 'accepted');
  if (!a) return {};
  for (const x of e.attempts!) delete x.fixed;
  a.fixed = true;
  return e.resolution ? {} : { resolution: a.message };
}

/** The fields of a file changed since a version, by their history paths; none when that version is not kept. */
function changesOf(p: Project, file: string): (version: string) => string[] {
  const since = new Map<string, string[]>();
  return (v) => {
    if (!since.has(v))
      try {
        since.set(
          v,
          history.diff(p, v, undefined, file).files.flatMap((f) => f.changes.map((x) => x.path).filter((x) => !x.startsWith('/notes'))),
        );
      } catch {
        since.set(v, []);
      }
    return since.get(v)!;
  };
}

/** placeNotes for a TSX composition, from where its feedback was already placed (`placed`). */
export function placeTsxNotes(p: Project, composition: string, notes: Note[]) {
  const changedSince = changesOf(p, `compositions/${composition}.tsx`);
  return notes.map((n) => {
    if (!n.placed || !n.anchor) return n;
    if (n.placed.targets.length && n.placed.targets.every((x) => x.gone)) return { ...n, lost: true };
    const { t, to } = n.placed;
    // an element is /children/<id> in the file's tree, at any depth
    const under = n.layer ? `/children/${n.layer.split('/').at(-1)}/` : '/';
    // moving it in the cut is not a change to what the note is about
    const moved = [`${under}attrs/start`, `${under}attrs/duration`];
    const from = n.thread?.findLast((r) => r.commit)?.commit ?? n.anchor.version;
    const changed = changedSince(from).filter((x) => `${x}/`.includes(under) && !moved.some((m) => x.endsWith(m))).length;
    return { ...n, t, ...(to !== undefined ? { to } : {}), ...(changed ? { changed } : {}) };
  });
}

/**
 * Where each note sits now: an anchored note follows its element (its offset into it), is lost when the element is gone,
 * and is stale when what it is about changed after it was said (changed: how many fields).
 */
export function placeNotes(p: Project, composition: string, c: ReturnType<Project['compiled']>, notes: Note[]) {
  const changedSince = changesOf(p, `compositions/${composition}.json`);
  return notes.map((n) => {
    if (!n.anchor) return n;
    // about an element: on its clock; else on the clock of the composition it was said in ("" the top one)
    const id = n.layer ?? n.anchor.in;
    if (id === undefined) return n;
    // (a version 1 scene that is now the composition itself has no nested composition of its own: the top one's clock)
    const whole = id === '' || id === 'main' || (!n.layer && !groupOf(c, id));
    const s = whole ? c.groups[0] : timedOf(c, id);
    const at = whole ? { key: '' } : findElement(c.doc, id);
    if (!s || !at) return { ...n, lost: true };
    const t = +Math.min(s.start + n.anchor.offset, s.end).toFixed(3);
    const to = n.to !== undefined ? +Math.min(t + (n.to - n.t), s.end).toFixed(3) : undefined;
    const under = at.key;
    // moving it in the cut is not a change to what the note is about
    const moved = new Set([`${under}/start`, `${under}/end`]);
    // counted from the last fix made for it: the fix itself is the answer, not a sign the note is out of date
    const from = [...(n.thread || [])].reverse().find((r) => r.commit)?.commit ?? n.anchor.version;
    const changed = changedSince(from).filter((p) => (!under || p === under || p.startsWith(under + '/')) && !moved.has(p)).length;
    return { ...n, t, ...(to !== undefined ? { to } : {}), ...(changed ? { changed } : {}) };
  });
}
