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
export function propertyFits(width: number, label: string, field: PropertyField, keyable: boolean, stops: number, keyBelow = false) {
  if (field === 'wide' || (!keyBelow && width < 156)) return false;
  // At label-large size, allow a full em for wide glyphs and half for Latin.
  const text = Array.from(label).reduce((w, c) => w + (/^[a-z0-9 .]$/.test(c) ? 8 : 14), 0);
  const editor = field === 'number' ? 64 : field === 'boolean' ? 52 : 128;
  const count = stops ? (keyBelow ? 28 : 36) + String(stops).length * 8 : 0;
  return text <= 84 && width >= text + count + editor + (keyable && !keyBelow ? 36 : 0) + 8;
}
