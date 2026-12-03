// A name strap: who is speaking, at the bottom left (or right) of the title-safe area, on a plate that keeps it legible
// over any footage. The accent bar leads, the plate and name follow a beat later, the role last; it holds long enough
// to read both twice and leaves faster than it came, in reverse order.
import type { Recipe } from '../ops/recipes.ts';

export default {
  mode: 'any',
  description:
    'A name strap (lower third): name and role on a plate at the bottom left or right of the title-safe area, over footage or a scene. Holds long enough to read, leaves faster than it came.',
  params: {
    name: { type: 'string', description: 'The person or thing named' },
    role: { type: 'string', optional: true, description: 'Their title or a short line under the name' },
    side: { type: 'string', enum: ['left', 'right'], default: 'left' },
    hold: { type: 'number', optional: true, description: 'Seconds it stays settled (default: time to read it twice)' },
  },
  build({ name, role, side, hold }, f) {
    const k = f.height / 1080;
    const nameSize = Math.round(44 * k);
    const roleSize = Math.round(28 * k);
    const pad = Math.round(28 * k);
    const bar = Math.round(8 * k);
    const textW = Math.max(f.textWidth(name, nameSize), role ? f.textWidth(role, roleSize) : 0);
    const plateW = textW + pad * 2 + bar + Math.round(12 * k);
    const plateH = role ? Math.round(124 * k) : Math.round(88 * k);
    const cy = Math.round(f.height * 0.8);
    const left = side === 'left' ? f.safe.left : f.safe.right - plateW;
    const textLeft = left + bar + Math.round(12 * k) + pad;
    const settle = 0.6;
    const stay = hold ?? Math.max(3, 2 * f.readTime(`${name} ${role ?? ''}`));
    const out = settle + stay;
    const nameY = role ? cy - Math.round(20 * k) : cy;
    const elements = [
      {
        id: 'plate',
        type: 'shape',
        props: { x: left + plateW / 2, y: cy, w: plateW, h: plateH, fill: '{md.sys.color.surface-container-highest}', radius: '{md.sys.shape.corner.medium}' },
        motion: [
          { use: 'fade', at: 0.06 },
          { use: 'fade-out', at: out + 0.08 },
        ],
      },
      {
        id: 'bar',
        type: 'shape',
        props: {
          x: left + bar / 2 + Math.round(10 * k),
          y: cy,
          w: bar,
          h: plateH - Math.round(28 * k),
          fill: '{md.sys.color.primary}',
          radius: '{md.sys.shape.corner.full}',
        },
        motion: [
          { use: 'rise', at: 0 },
          { use: 'fade-out', at: out + 0.12 },
        ],
      },
      {
        id: 'name',
        type: 'text',
        props: {
          text: name,
          x: textLeft + textW / 2,
          y: nameY,
          w: textW,
          align: 'left',
          fontSize: nameSize,
          fontWeight: 700,
          color: '{md.sys.color.on-surface}',
        },
        motion: [
          { use: 'rise-soft', at: 0.16 },
          { use: 'sink', at: out + 0.04 },
        ],
      },
      ...(role
        ? [
            {
              id: 'role',
              type: 'text',
              props: {
                text: role,
                x: textLeft + textW / 2,
                y: cy + Math.round(30 * k),
                w: textW,
                align: 'left',
                fontSize: roleSize,
                fontWeight: 500,
                color: '{md.sys.color.on-surface-variant}',
              },
              motion: [
                { use: 'fade', at: 0.3 },
                { use: 'fade-out', at: out },
              ],
            },
          ]
        : []),
    ];
    return { dur: out + 0.6, elements };
  },
} satisfies Recipe;
