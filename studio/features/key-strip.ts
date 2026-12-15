// A property gets one place, however many of its stops are near the playhead.
// Keep a bounded shortlist, then show it in document order so two neighbours
// do not trade places every time the playhead crosses their midpoint.
type Track = { name: string; stops?: readonly { t: number }[] };
export function nearestProperties<T extends Track>(tracks: readonly T[], time: number, limit: number, selected?: T | null): T[] {
  const n = limit - (selected ? 1 : 0);
  const best: { index: number; distance: number }[] = [];
  if (n > 0)
    for (let index = 0; index < tracks.length; index++) {
      const x = tracks[index]!;
      if (x.name === selected?.name || !x.stops?.length) continue;
      const stops = x.stops;
      let lo = 0,
        hi = stops.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (stops[mid]!.t < time) lo = mid + 1;
        else hi = mid;
      }
      const distance = Math.min((stops[lo]?.t ?? Infinity) - time, time - (stops[lo - 1]?.t ?? -Infinity));
      let at = best.length;
      while (at && distance < best[at - 1]!.distance - 1e-9) at--;
      if (at >= n) continue;
      best.splice(at, 0, { index, distance });
      if (best.length > n) best.pop();
    }
  const visible = best.sort((a, b) => a.index - b.index).map((b) => tracks[b.index]!);
  return selected && limit > 0 ? [selected, ...visible] : visible;
}

// Disambiguate across the full tab, even if the other path is currently hidden.
export function chipTitles(tracks: readonly { name: string; label: string }[]) {
  const counts = new Map<string, number>();
  const paths = tracks.map((x) => {
    const parts = x.label.split(' · ');
    const names = parts.map((_, i) => parts.slice(-i - 1).join(' · '));
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
    return names;
  });
  return new Map(tracks.map((x, i) => [x.name, paths[i]!.find((s) => counts.get(s) === 1) ?? x.name.split('/').join(' · ')]));
}

export function readout(value: unknown, type: string, unit?: string) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(+value.toFixed(3)) + (unit ?? '');
  if (typeof value === 'boolean') return String(value);
  if (typeof value !== 'string') return '—';
  if (type === 'choice' && /\.cube$/i.test(value)) return value.slice(value.lastIndexOf('/') + 1, -5);
  return value.replace(/[\r\n]+/g, ' ') || '—';
}
