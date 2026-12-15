// Keep the tab controls and content reachable even in a short window.
export function columnSizes(height: number, needs: number, topShare: number | null, open: boolean) {
  const h = Math.max(0, height);
  const middle = open ? 160 : 40;
  const scale = Math.min(1, h / (96 + middle));
  const topMin = 96 * scale,
    middleMin = middle * scale;
  const topMax = Math.max(topMin, h - middleMin);
  const fitted = Math.min(needs, open ? h / 2 : h);
  const top = Math.min(topMax, Math.max(topMin, open && topShare !== null ? topShare * h : fitted));
  return { top, topMin, topMax, middleMin };
}

type Track = { id: string; name?: string; label: string; clips: readonly { element: string }[] };
export type TrackGroup<T> = { track?: Track; items: T[] };
export function trackGroups<T extends { id: string; start: number }>(tracks: readonly Track[] | null, items: T[], filtered: boolean): TrackGroup<T>[] {
  if (!tracks) return [{ items }];
  const remaining = new Map(items.map((item) => [item.id, item]));
  const groups: TrackGroup<T>[] = [];
  for (const track of tracks) {
    const found: T[] = [];
    for (const clip of track.clips) {
      const item = remaining.get(clip.element);
      if (item) {
        found.push(item);
        remaining.delete(item.id);
      }
    }
    if (found.length || !filtered) groups.push({ track, items: found.sort((a, b) => a.start - b.start) });
  }
  if (remaining.size) groups.push({ items: [...remaining.values()] });
  return groups;
}

/** The track count follows the time window. Filtering animated elements must
 * not change the count or hide the way back when the last key is removed. */
export function trackContents<T extends { id: string }>(group: TrackGroup<T>, frames: ReadonlyMap<string, number>, animated: boolean) {
  const total = group.items.length;
  const keys = group.track ? group.items.reduce((n, x) => n + (frames.get(x.id) ?? 0), 0) : 0;
  const only = animated && keys > 0;
  return { ...group, total, keys, only, items: only ? group.items.filter((x) => frames.get(x.id)) : group.items };
}
