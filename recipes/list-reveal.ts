// A list that builds one point at a time: a heading, then each item's dot pops and its line rises a beat later, the
// next item only once the eye has read the last (its reading time, at least 0.45 s). The block is centred on the frame
// and left-aligned, so the lines start on one edge.
import type { Recipe } from '../ops/recipes.ts';

export default {
  mode: 'motion',
  description:
    'A list that builds point by point: an optional heading, then each item (a dot and a line) one after another, paced by how long each takes to read; holds, then leaves together. For features, steps or takeaways (2–6 items).',
  params: {
    items: { type: 'array', items: { type: 'string' }, description: 'The lines, in order (2–6)' },
    title: { type: 'string', optional: true },
    hold: { type: 'number', optional: true, description: 'Seconds it stays once the last item is in (default: time to read it all again, at least 2 s)' },
    pace: { type: 'number', optional: true, description: "Seconds between items (default: each item's reading time, 0.45–1.2 s)" },
  },
  build({ items, title, hold, pace }, f) {
    if (!items.length) throw new Error('list-reveal needs items');
    const k = f.height / 1080;
    const size = Math.round((items.length > 4 ? 40 : 48) * k);
    const titleSize = Math.round(64 * k);
    const gap = Math.round(size * 1.9);
    const dot = Math.round(size * 0.36);
    const textW = Math.min(Math.round(f.width * 0.7), Math.max(...items.map((t: string) => f.textWidth(t, size))));
    const blockW = dot + Math.round(28 * k) + textW;
    const blockH = (title ? titleSize * 1.2 + 56 * k : 0) + (items.length - 1) * gap + size;
    const left = Math.max(f.safe.left, Math.round(f.width / 2 - blockW / 2));
    let y = Math.round(f.height / 2 - blockH / 2);
    const elements: any[] = [];
    let t = 0;
    if (title) {
      const w = f.textWidth(title, titleSize);
      elements.push({
        id: 'title',
        type: 'text',
        props: {
          text: title,
          x: left + w / 2,
          y: y + titleSize * 0.6,
          w,
          align: 'left',
          fontSize: titleSize,
          fontWeight: 800,
          color: '{md.sys.color.on-surface}',
        },
        motion: [{ use: 'rise', at: 0 }],
      });
      y += Math.round(titleSize * 1.2 + 56 * k);
      t = 0.5;
    }
    items.forEach((text: string, i: number) => {
      const cy = y + size / 2 + i * gap;
      elements.push(
        {
          id: `dot${i + 1}`,
          type: 'shape',
          props: { x: left + dot / 2, y: cy, w: dot, h: dot, fill: '{md.sys.color.primary}', radius: '{md.sys.shape.corner.full}' },
          motion: [{ use: 'pop', at: t }],
        },
        {
          id: `item${i + 1}`,
          type: 'text',
          props: {
            text,
            x: left + dot + Math.round(28 * k) + textW / 2,
            y: cy,
            w: textW,
            align: 'left',
            fontSize: size,
            fontWeight: 600,
            color: '{md.sys.color.on-surface}',
          },
          motion: [{ use: 'rise-soft', at: t + 0.08 }],
        },
      );
      t += pace ?? Math.min(1.2, Math.max(0.45, f.readTime(text) * 0.6));
    });
    const settled = t + 0.4;
    const stay = hold ?? Math.max(2, f.readTime(items.join(' ')) * 0.6);
    const out = settled + stay;
    for (const e of elements) e.motion.push({ use: 'fade-out', at: out });
    return { dur: out + 0.5, elements };
  },
} satisfies Recipe;
