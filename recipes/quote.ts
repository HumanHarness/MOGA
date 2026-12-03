// A quote set as the one thing on screen: its words arrive in reading order, the attribution after the last word
// lands, and it holds long enough to read it at an easy pace.
import type { Recipe } from '../ops/recipes.ts';

export default {
  mode: 'motion',
  description:
    'A quote or key line, centred and wrapped to 70 % of the width: words arrive in reading order (characters for Chinese), the attribution fades in after; holds to be read, then leaves.',
  params: {
    text: { type: 'string' },
    by: { type: 'string', optional: true, description: 'Who said it' },
    hold: { type: 'number', optional: true },
  },
  build({ text, by, hold }, f) {
    const k = f.height / 1080;
    const size = Math.round(([...text].length > 40 ? 56 : 72) * k);
    const w = Math.round(f.width * 0.7);
    const lines = Math.max(1, Math.ceil(f.textWidth(text, size) / w));
    const h = lines * size * 1.3;
    const bySize = Math.round(32 * k);
    const top = f.height / 2 - (h + (by ? 56 * k + bySize : 0)) / 2;
    const cjk = /[぀-ヿ㐀-鿿가-힯]/.test(text);
    const units = cjk ? [...text].length : text.split(/\s+/).length;
    const stagger = cjk ? 1 / f.fps : 0.06;
    const landed = 0.2 + Math.min(2.2, units * stagger) + 0.4;
    const stay = hold ?? f.readTime(text);
    const out = landed + stay;
    const elements = [
      {
        id: 'text',
        type: 'text',
        props: {
          text,
          x: f.width / 2,
          y: Math.round(top + h / 2),
          w,
          wrap: true,
          fontSize: size,
          fontWeight: 700,
          color: '{md.sys.color.on-surface}',
          split: cjk ? 'char' : 'word',
          stagger,
        },
        motion: [
          { use: 'chars-in', at: 0.2 },
          { use: 'fade-out', at: out },
        ],
      },
      ...(by
        ? [
            {
              id: 'by',
              type: 'text',
              props: {
                text: `— ${by}`,
                x: f.width / 2,
                y: Math.round(top + h + 56 * k + bySize / 2),
                fontSize: bySize,
                fontWeight: 500,
                color: '{md.sys.color.on-surface-variant}',
              },
              motion: [
                { use: 'fade-slow', at: landed - 0.1 },
                { use: 'fade-out', at: out },
              ],
            },
          ]
        : []),
    ];
    return { dur: out + 0.5, elements };
  },
} satisfies Recipe;
