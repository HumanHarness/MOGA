// Track compositions (docs/decisions/document-model.md, "Tracks"; docs/decisions/timeline.md): elements on numbered
// tracks at absolute times. What the document must keep true (timeline.md §3, I4, I5, I8) is checked here, for lint and
// for the operations that write tracks; the draw order a track composition implies (a higher track on top) is worked
// out here before anything draws it.
import type { Doc, Layer, Time, Track } from './types.ts';
import { coded } from './error-code.ts';

export const isTrackComposition = (d: Pick<Doc, 'timeline'>): boolean => d.timeline === 'tracks';

/** Each track as people read it, by id: its number from the bottom ("track 1"), with its name when it has one. */
/** A track's number, counted from 1 as the Studio shows it (Track 2): what a refusal's code carries, so the Studio
 * says it in its language. */
export const trackNumber = (tracks: readonly Track[], id: string) => tracks.findIndex((t) => t.id === id) + 1;

/** A refusal to change an element on a locked track: the message names the track by its label (`say` words it, by
 * default `"<id>" is on track 2, which is locked`), the code carries the element and the track's number. */
export const onLockedTrack = (tracks: readonly Track[], id: string, track: string, say = (label: string) => `"${id}" is on ${label}, which is locked`) =>
  coded('element/on_locked_track', { id, n: trackNumber(tracks, track) }, say(trackLabels(tracks).get(track)!));
/** A refusal to change a locked track itself. */
export const trackLocked = (tracks: readonly Track[], track: string, tail = '') =>
  coded('track/locked', { n: trackNumber(tracks, track) }, `${trackLabels(tracks).get(track)} is locked${tail}`);

/** A free id for a new track of a JSON track composition: `v<n>` from the number it would have on top. */
export function freeTrackId(d: Pick<Doc, 'tracks'>): string {
  const taken = new Set((d.tracks ?? []).map((t) => t.id));
  let k = taken.size + 1;
  while (taken.has(`v${k}`)) k++;
  return `v${k}`;
}

/** The id of the track `new_track` (move_elements, add_elements) adds at its place, refused where it cannot go;
 * undefined when it is not given. A move's `ripple` is refused here too: only a TSX composition's move takes it. */
export function newTrackFor(d: Doc, i: { new_track?: number; track?: string; ripple?: boolean }): string | undefined {
  if (i.ripple) throw new Error('ripple on a move is for a TSX track composition: this one is in JSON');
  if (i.new_track === undefined) return undefined;
  const n = (d.tracks ?? []).length;
  if (!isTrackComposition(d)) throw new Error('new_track is for track compositions: a layer composition has a row per element');
  if (i.track !== undefined) throw new Error('track or new_track, one of them');
  if (i.new_track > n) throw new Error(`new_track ${i.new_track} is past the top: the composition has ${n} tracks (0 to ${n})`);
  return freeTrackId(d);
}

export function trackLabels(tracks: readonly Track[]): Map<string, string> {
  return new Map(tracks.map((t, k) => [t.id, t.name ? `track ${k + 1} (${t.name})` : `track ${k + 1}`]));
}

/**
 * A track composition's elements in the order they draw: by track, bottom first, then in element order within a track
 * (a sort that keeps ties, so a composition whose elements are already in that order comes back as is). An element on
 * no track (lint track/unknown) draws first.
 */
export function inTrackOrder(doc: Doc): Doc {
  if (!isTrackComposition(doc) || !doc.elements?.length) return doc;
  const rank = new Map((doc.tracks ?? []).map((t, k) => [t.id, k + 1]));
  const at = (l: Layer) => (l.track !== undefined ? (rank.get(l.track) ?? 0) : 0);
  const sorted = doc.elements.map((l, k) => [l, k] as const).sort(([a, i], [b, j]) => at(a) - at(b) || i - j);
  return sorted.every(([, k], i) => k === i) ? doc : { ...doc, elements: sorted.map(([l]) => l) };
}

/**
 * A track composition's elements with their tracks' switches on them, as compile reads it: an element on a track that
 * is off, or not solo while a track is, is off; one on a muted track is muted. The document keeps them on the tracks;
 * renders and the preview draw what this gives (docs/decisions/timeline.md#row-header).
 */
export function withTrackSwitches(doc: Doc): Doc {
  if (!isTrackComposition(doc) || !doc.elements?.length) return doc;
  const of = new Map((doc.tracks ?? []).map((t) => [t.id, t]));
  const solo = (doc.tracks ?? []).some((t) => t.solo && !t.off);
  let changed = false;
  const elements = doc.elements.map((l) => {
    const t = l.track !== undefined ? of.get(l.track) : undefined;
    if (!t) return l;
    const off = !!t.off || (solo && !t.solo);
    if ((!off || l.off) && (!t.muted || l.muted)) return l;
    changed = true;
    return { ...l, ...(off ? { off: true } : {}), ...(t.muted ? { muted: true } : {}) };
  });
  return changed ? { ...doc, elements } : doc;
}

export type TrackIssue = { rule: 'track/unknown' | 'track/overlap' | 'track/layer'; element?: string; message: string; fix: string };

/**
 * What a composition breaks of the tracks' invariants (timeline.md §3): every element names a track of the composition
 * (I4), no two elements of one track overlap (I5), and a layer composition has no tracks (I8). `frame` reads a time as
 * a whole frame (core.ts toFrames at the composition's rate, rounded). A track holds anything: pictures, sound,
 * compositions.
 */
export function trackIssues(doc: Doc, frame: (t: Time) => number): TrackIssue[] {
  const out: TrackIssue[] = [];
  const els = doc.elements ?? [];
  if (!isTrackComposition(doc)) {
    if (doc.tracks)
      out.push({ rule: 'track/layer', message: 'a layer composition has tracks', fix: 'Remove tracks, or make it a track composition (timeline: "tracks").' });
    for (const l of els)
      if (l.track !== undefined)
        out.push({ rule: 'track/layer', element: l.id, message: `"${l.id}" names track "${l.track}" in a layer composition`, fix: 'Remove its track.' });
    return out;
  }
  const tracks = new Set((doc.tracks ?? []).map((t) => t.id));
  const labels = trackLabels(doc.tracks ?? []);
  const end = doc.meta?.duration !== undefined ? frame(doc.meta.duration) : Infinity;
  const on = new Map<string, { id: string; from: number; to: number }[]>();
  for (const l of els) {
    if (l.track === undefined || !tracks.has(l.track)) {
      out.push({
        rule: 'track/unknown',
        element: l.id,
        message: l.track === undefined ? `"${l.id}" is on no track` : `"${l.id}" names track "${l.track}", which the composition does not have`,
        fix: `Put it on one of ${[...labels.values()].join(', ') || 'its tracks (add one first)'}.`,
      });
      continue;
    }
    const from = frame(l.start ?? 0);
    const to = l.end !== undefined ? frame(l.end) : end;
    (on.get(l.track) ?? on.set(l.track, []).get(l.track)!).push({ id: l.id, from, to });
  }
  for (const [id, xs] of on) {
    xs.sort((a, b) => a.from - b.from);
    for (let k = 1; k < xs.length; k++)
      if (xs[k]!.from < xs[k - 1]!.to)
        out.push({
          rule: 'track/overlap',
          element: xs[k]!.id,
          message: `"${xs[k]!.id}" overlaps "${xs[k - 1]!.id}" on ${labels.get(id)}`,
          fix: 'One element at a time on a track: trim one of them, or move it to another track.',
        });
  }
  return out;
}
