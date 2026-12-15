// The preview column filters intervals on the composition clock. Both ends of the
// playhead window count; the end of an element belongs to the next element.
export type Span = { start: number; end: number };
export type TabRange = { enabled: boolean; before: number; after: number };
export const initialRange: TabRange = { enabled: false, before: 2, after: 2 };
export const seconds = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(3600, Math.round(n * 10) / 10)) : 2);
export function readRange(raw: string | null | undefined): TabRange {
  if (raw)
    try {
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') return { enabled: data.enabled === true, before: seconds(data.before), after: seconds(data.after) };
    } catch {
      /* A malformed preference starts with the full list. */
    }
  return initialRange;
}

// Precompute the playhead frames at which the set changes. While playing, a binary
// search yields the same boundary until a row enters or leaves, even on a long cut.
export function indexSpans<T>(entries: T[], span: (entry: T) => Span | undefined, range: TabRange, fps: number, duration: number) {
  const length = Math.max(1, Math.round(duration * fps));
  const before = Math.round(range.before * fps),
    after = Math.round(range.after * fps);
  const edges = new Set<number>([0]);
  const rows = entries.map((item) => {
    const time = span(item);
    if (!time) return { item, from: 0, to: length };
    const start = Math.max(0, Math.round(time.start * fps)),
      end = Math.min(length, Math.round(time.end * fps));
    if (end <= start) return { item, from: 0, to: 0 };
    const from = Math.max(0, start - after),
      to = Math.min(length, end + before);
    edges.add(from);
    edges.add(to);
    return { item, from, to };
  });
  const changes = Array.from(edges).sort((a, b) => a - b);
  return {
    boundary(time: number) {
      const frame = Math.max(0, Math.min(length - 1, Math.round(time * fps)));
      let lo = 0,
        hi = changes.length;
      while (lo < hi) {
        const m = (lo + hi) >>> 1;
        if (changes[m]! <= frame) lo = m + 1;
        else hi = m;
      }
      return changes[lo - 1]!;
    },
    visible(frame: number) {
      return rows.filter((r) => r.from <= frame && frame < r.to).map((r) => r.item);
    },
  };
}
