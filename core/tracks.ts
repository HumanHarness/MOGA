// Track compositions (docs/decisions/document-model.md, "Tracks"; docs/decisions/timeline.md): elements on numbered
// tracks at absolute times. What the document must keep true (timeline.md §3, I4, I5, I8) is checked here, for lint and
// for the operations that write tracks; the draw order a track composition implies (a higher video track on top) is
// worked out here before anything draws it.
import type { Doc, Layer, LayerType, Time, Track } from './types.ts';

export const isTrackComposition = (d: Pick<Doc, 'timeline'>): boolean => d.timeline === 'tracks';

/** The kind of track an element of this type goes on: sound on audio tracks, every picture on video tracks. */
export const trackKindOf = (type: LayerType | undefined): Track['kind'] => (type === 'audio' ? 'audio' : 'video');

/** Each track's label, worked out from the order (V1 the bottom video track, A1 the first audio track), by id. */
export function trackLabels(tracks: readonly Track[]): Map<string, string> {
  const n = { video: 0, audio: 0 };
  return new Map(tracks.map((t) => [t.id, `${t.kind === 'video' ? 'V' : 'A'}${++n[t.kind]}`]));
}

/**
 * A track composition's elements in the order they draw: by video track, bottom first, then in element order within a
 * track (a sort that keeps ties, so a layer composition, or a track composition whose elements are already in that
 * order, comes back as is). Audio draws nothing; it keeps its place among the elements of unknown tracks, first.
 */
export function inTrackOrder(doc: Doc): Doc {
  if (!isTrackComposition(doc) || !doc.elements?.length) return doc;
  const rank = new Map((doc.tracks ?? []).filter((t) => t.kind === 'video').map((t, k) => [t.id, k + 1]));
  const at = (l: Layer) => (l.track !== undefined ? (rank.get(l.track) ?? 0) : 0);
  const sorted = doc.elements.map((l, k) => [l, k] as const).sort(([a, i], [b, j]) => at(a) - at(b) || i - j);
  return sorted.every(([, k], i) => k === i) ? doc : { ...doc, elements: sorted.map(([l]) => l) };
}

export type TrackIssue = {
  rule: 'track/unknown' | 'track/kind' | 'track/overlap' | 'track/layer';
  element?: string;
  message: string;
  fix: string;
};

/**
 * What a composition breaks of the tracks' invariants (timeline.md §3): every element names a track of its kind (I4),
 * no two elements of one track overlap (I5), and a layer composition has no tracks (I8). `frame` reads a time as a whole
 * frame (core.ts toFrames at the composition's rate, rounded).
 */
export function trackIssues(doc: Doc, frame: (t: Time) => number): TrackIssue[] {
  const out: TrackIssue[] = [];
  const els = doc.elements ?? [];
  if (!isTrackComposition(doc)) {
    if (doc.tracks)
      out.push({
        rule: 'track/layer',
        message: 'a layer composition has tracks',
        fix: 'Remove tracks, or make it a track composition (timeline: "tracks").',
      });
    for (const l of els)
      if (l.track !== undefined)
        out.push({
          rule: 'track/layer',
          element: l.id,
          message: `"${l.id}" names track "${l.track}" in a layer composition`,
          fix: 'Remove its track.',
        });
    return out;
  }
  const tracks = new Map((doc.tracks ?? []).map((t) => [t.id, t]));
  const labels = trackLabels(doc.tracks ?? []);
  const end = doc.meta?.duration !== undefined ? frame(doc.meta.duration) : Infinity;
  const on = new Map<string, { id: string; from: number; to: number }[]>();
  for (const l of els) {
    const t = l.track !== undefined ? tracks.get(l.track) : undefined;
    if (!t) {
      out.push({
        rule: 'track/unknown',
        element: l.id,
        message: l.track === undefined ? `"${l.id}" is on no track` : `"${l.id}" names track "${l.track}", which the composition does not have`,
        fix: `Put it on one of ${[...labels.values()].join(', ') || 'its tracks (add one first)'}.`,
      });
      continue;
    }
    const kind = trackKindOf(l.type);
    if (kind !== t.kind)
      out.push({
        rule: 'track/kind',
        element: l.id,
        message: `"${l.id}" (${l.type ?? 'element'}) is on ${labels.get(t.id)}, a${t.kind === 'audio' ? 'n audio' : ' video'} track`,
        fix: `Move it to a${kind === 'audio' ? 'n audio' : ' video'} track.`,
      });
    const from = frame(l.start ?? 0);
    const to = l.end !== undefined ? frame(l.end) : end;
    (on.get(t.id) ?? on.set(t.id, []).get(t.id)!).push({ id: l.id, from, to });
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
