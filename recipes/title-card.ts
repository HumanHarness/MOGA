// A title card: one idea, centred. A short rule draws on as the kicker, the title arrives character by character, the
// subtitle rises under it once the title has landed; the title breathes while it holds, and everything leaves quickly.
import type { Recipe } from '../ops/recipes.ts';

export default {
  mode: 'motion',
  description:
    'A centred title card: a rule draws on, the title arrives character by character, the subtitle rises under it; it breathes while it holds, then leaves quickly. For an opening, a chapter or a single message.',
  params: {
    title: { type: 'string' },
    subtitle: { type: 'string', optional: true },
    hold: { type: 'number', optional: true, description: 'Seconds it stays settled (default: time to read it, at least 1.5 s)' },
    exit: { type: 'boolean', default: true, description: 'Leave at the end (false: it stays to the end, e.g. before a cut)' },
  },
  build({ title, subtitle, hold, exit }, f) {
    const k = f.height / 1080;
    const big = [...title].length <= 14;
    const titleSize = Math.round((big ? 112 : 80) * k);
    const subSize = Math.round(36 * k);
    const maxW = Math.round(f.width * 0.8);
    const titleW = Math.min(maxW, f.textWidth(title, titleSize));
    const lines = Math.max(1, Math.ceil(f.textWidth(title, titleSize) / maxW));
    const titleH = lines * titleSize * 1.15;
    const blockH = titleH + (subtitle ? subSize * 1.3 + 40 * k : 0);
    const top = f.height / 2 - blockH / 2;
    const titleY = Math.round(top + titleH / 2);
    const latin = !/[぀-ヿ㐀-鿿가-힯]/.test(title);
    const landed = 0.25 + Math.min(1.2, [...title].length * (1 / f.fps)) + 0.4;
    const stay = hold ?? f.readTime(`${title} ${subtitle ?? ''}`);
    const out = landed + 0.3 + stay;
    const elements = [
      {
        id: 'rule',
        type: 'shape',
        props: {
          x: f.width / 2,
          y: Math.round(top - 48 * k),
          w: Math.round(160 * k),
          h: Math.round(10 * k),
          fill: '{md.sys.color.primary}',
          radius: '{md.sys.shape.corner.full}',
        },
        motion: [{ use: 'draw', at: 0 }, ...(exit ? [{ use: 'fade-out', at: out + 0.08 }] : [])],
      },
      {
        id: 'title',
        type: 'text',
        props: {
          text: title,
          x: f.width / 2,
          y: titleY,
          ...(lines > 1 ? { w: titleW, wrap: true } : {}),
          fontSize: titleSize,
          fontWeight: 800,
          color: '{md.sys.color.on-surface}',
          split: latin && title.includes(' ') && title.length > 18 ? 'word' : 'char',
        },
        motion: [{ use: 'chars-in', at: 0.25 }, { use: 'breathe', at: landed }, ...(exit ? [{ use: 'sink', at: out }] : [])],
      },
      ...(subtitle
        ? [
            {
              id: 'subtitle',
              type: 'text',
              props: {
                text: subtitle,
                x: f.width / 2,
                y: Math.round(top + titleH + 40 * k + subSize * 0.65),
                fontSize: subSize,
                fontWeight: 500,
                color: '{md.sys.color.on-surface-variant}',
              },
              motion: [{ use: 'rise-soft', at: landed - 0.15 }, ...(exit ? [{ use: 'fade-out', at: out + 0.04 }] : [])],
            },
          ]
        : []),
    ];
    return { dur: exit ? out + 0.6 : out, elements };
  },
} satisfies Recipe;
