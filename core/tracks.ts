// Track compositions (docs/decisions/document-model.md, "Tracks"; docs/decisions/timeline.md): elements on numbered
// tracks at absolute times. The draw order a track composition implies (a higher track on top) is worked out
// here before anything draws it.
import type { Doc, Layer, Track } from './types.ts';

export const isTrackComposition = (d: Pick<Doc, 'timeline'>): boolean => d.timeline === 'tracks';

/** A track's number, counted from 1 as the Studio shows it (Track 2): what a refusal's code carries, so the Studio
 * says it in its language. */
export const trackNumber = (tracks: readonly Track[], id: string) => tracks.findIndex((t) => t.id === id) + 1;

/**
 * A track composition's elements in the order they draw: by track, bottom first, then in element order within a track
 * (a sort that keeps ties, so a composition whose elements are already in that order comes back as is). An element on
 * no track draws first.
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
