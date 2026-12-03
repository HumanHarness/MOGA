// Sequences (FR1): a composition, or a group in one, whose parts play one after another. A part says only how long it
// lasts (dur); where it starts follows from the parts before it, as a line's number follows from the lines above it.
// So a part inserted, removed or trimmed moves every later part, and two edits to different parts never touch each
// other's times. What sits over a part (a subtitle, a name strap, a cutaway, music) is attached to it ({ to, at }) and
// moves with it. resolveSequences writes the times a sequence implies as start and end, before anything reads them.
import type { Doc, Layer, Time } from './types.ts';

/** Seconds, frames ("80f") or beats ("4b") as frames, without the snap compile reports (it snaps the result). */
const frames = (t: Time, fps: number, bpm?: number): number => {
  if (typeof t === 'number') return t * fps;
  const s = String(t).trim();
  if (s.endsWith('f')) return parseFloat(s);
  if (s.endsWith('b')) return (parseFloat(s) * 60 * fps) / (bpm || 120);
  return parseFloat(s) * fps;
};
const f = (n: number): Time => `${Math.round(n)}f`;

/** A sequence's parts placed end to end, its attached elements placed on their parts; returns its length in frames. */
function place(elements: Layer[], fps: number, bpm: number | undefined, where: string): number {
  const parts = new Map<string, { start: number; end: number }>();
  let at = 0;
  for (const l of elements) {
    if (l.attach) continue;
    if (l.sequence && l.elements) {
      const own = place(l.elements, fps, bpm, l.id);
      const len = l.dur !== undefined ? frames(l.dur, fps, bpm) : own;
      parts.set(l.id, { start: at, end: at + len });
    } else {
      if (l.elements) resolveIn(l.elements, fps, bpm);
      const len =
        l.dur !== undefined
          ? frames(l.dur, fps, bpm)
          : l.start !== undefined && l.end !== undefined
            ? frames(l.end, fps, bpm) - frames(l.start, fps, bpm)
            : undefined;
      if (len === undefined) throw new Error(`"${l.id}" is a part of the sequence ${where}: give it dur (how long it lasts), or attach it to a part`);
      parts.set(l.id, { start: at, end: at + len });
    }
    const p = parts.get(l.id)!;
    l.start = f(p.start);
    l.end = f(p.end);
    at = p.end;
  }
  for (const l of elements) {
    if (!l.attach) continue;
    const p = parts.get(l.attach.to);
    if (!p) throw new Error(`"${l.id}" is attached to "${l.attach.to}", which is not a part of the sequence ${where} (parts: ${[...parts.keys()].join(', ')})`);
    const s = p.start + (l.attach.at !== undefined ? frames(l.attach.at, fps, bpm) : 0);
    l.start = f(s);
    l.end = f(l.dur !== undefined ? s + frames(l.dur, fps, bpm) : p.end);
    if (l.elements) nest(l, fps, bpm);
  }
  return at;
}
/** Sequences nested anywhere in elements that are not one. */
function resolveIn(elements: Layer[], fps: number, bpm?: number) {
  for (const l of elements) if (l.elements) nest(l, fps, bpm);
}
/** A group's own elements: placed if it is a sequence, searched for one if not. */
function nest(l: Layer, fps: number, bpm?: number) {
  if (l.sequence) place(l.elements!, fps, bpm, l.id);
  else resolveIn(l.elements!, fps, bpm);
}

/** Whether a document holds a sequence anywhere. */
export const hasSequence = (doc: Doc): boolean => !!doc.sequence || JSON.stringify(doc.elements ?? []).includes('"sequence":true');

/** The document with every sequence's times written as start and end (a copy; one with no sequence comes back as is). */
export function resolveSequences<D extends Doc>(doc: D): D {
  if (!hasSequence(doc)) return doc;
  const out = structuredClone(doc);
  const fps = out.meta?.fps ?? 30,
    bpm = out.meta?.bpm;
  if (out.sequence) place(out.elements ?? [], fps, bpm, '(the composition)');
  else resolveIn(out.elements ?? [], fps, bpm);
  return out;
}
