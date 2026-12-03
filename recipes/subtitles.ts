// Subtitles as a broadcaster sets them: one line at a time, centred at the bottom of the title-safe area on a dark
// plate, cut on and off with the speech (subtitles do not animate), each on screen at least long enough to read and
// never overlapping the next.
import type { Recipe } from '../ops/recipes.ts';

export default {
  mode: 'edit',
  description:
    'Subtitles: each line centred at the bottom of the title-safe area on a plate, cut on and off (no animation). A line with at (and to) shows then; one without follows the last, on screen for its reading time. Lines never overlap and stay at least their reading time where the next allows.',
  params: {
    lines: {
      type: 'array',
      items: { type: 'object', required: ['text'], properties: { text: { type: 'string' }, at: { type: 'number' }, to: { type: 'number' } } },
      description: "[{ text, at?, to? }] in order; at and to in seconds from the call's at",
    },
    size: { type: 'number', optional: true, description: 'Type size at 1080p (default 40)' },
  },
  build({ lines, size }, f) {
    const k = f.height / 1080;
    const fs = Math.round((size ?? 40) * k);
    const padX = Math.round(24 * k);
    const plateH = Math.round(fs * 1.6);
    const cy = Math.round(f.safe.bottom - plateH / 2 - 8 * k);
    const gap = 2 / f.fps;
    const spans: { text: string; at: number; to: number }[] = [];
    let t = 0;
    for (const l of lines as { text: string; at?: number; to?: number }[]) {
      const at = Math.max(l.at ?? t, t);
      spans.push({ text: l.text, at, to: l.to ?? at + f.readTime(l.text) });
      t = spans.at(-1)!.to + gap;
    }
    // a line given its own end keeps it; one without is cut where the next starts
    spans.forEach((s, i) => {
      const next = spans[i + 1];
      if (next && s.to > next.at - gap) s.to = next.at - gap;
    });
    const elements: any[] = [];
    spans.forEach((s, i) => {
      const w = Math.min(Math.round(f.width * 0.86), f.textWidth(s.text, fs));
      elements.push(
        {
          id: `plate${i + 1}`,
          type: 'shape',
          start: s.at,
          end: s.to,
          props: { x: f.width / 2, y: cy, w: w + padX * 2, h: plateH, fill: '{md.sys.color.scrim}', opacity: 0.62, radius: '{md.sys.shape.corner.small}' },
        },
        {
          id: `line${i + 1}`,
          type: 'text',
          start: s.at,
          end: s.to,
          props: { text: s.text, x: f.width / 2, y: cy, fontSize: fs, fontWeight: 600, color: '{md.sys.color.inverse-on-surface}' },
        },
      );
    });
    return { dur: spans.at(-1)!.to, elements };
  },
} satisfies Recipe;
