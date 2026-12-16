import { MAX_NUMBER_WIDTH } from '../ui/number-width.ts';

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

export type PropertyField = 'number' | 'color' | 'boolean' | 'choice' | 'wide';

/** Budget the width *inside* the row after the tree lanes and padding. The
 * label is independent of the current value, so scrubbing cannot reflow it. */
export function propertyFits(width: number, label: string, field: PropertyField, keyable: boolean, stops: number) {
  if (field === 'wide' || width < 156) return false;
  // At label-large size, allow a full em for wide glyphs and half for Latin.
  const text = Array.from(label).reduce((w, c) => w + (/^[a-z0-9 .]$/.test(c) ? 8 : 14), 0);
  const editor = field === 'number' ? MAX_NUMBER_WIDTH : field === 'boolean' ? 52 : 128;
  const count = stops ? 36 + String(stops).length * 8 : 0;
  return text <= 84 && width >= text + count + editor + (keyable ? 36 : 0) + 8;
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
