// The last card of a film: the name, a call to action on a filled pill, an address under it. Nothing leaves: it holds
// to the end, the button breathing so the hold is never dead.
import type { Recipe } from '../ops/recipes.ts';

export default {
  mode: 'motion',
  description:
    'The closing card: a name or headline, a call to action on a filled pill and an optional address under it; they arrive one after another and hold to the end (the title breathes). Put it last.',
  params: {
    title: { type: 'string' },
    action: { type: 'string', optional: true, description: 'The call to action, 1–4 words ("Try it free")' },
    note: { type: 'string', optional: true, description: 'A line under it: an address, a date' },
    hold: { type: 'number', default: 3 },
  },
  build({ title, action, note, hold }, f) {
    const k = f.height / 1080;
    const titleSize = Math.round(([...title].length <= 12 ? 120 : 84) * k);
    const btnSize = Math.round(36 * k);
    const noteSize = Math.round(28 * k);
    const btnW = f.textWidth(action ?? '', btnSize) + Math.round(96 * k);
    const btnH = Math.round(88 * k);
    const parts = titleSize * 1.15 + (action ? 64 * k + btnH : 0) + (note ? 40 * k + noteSize : 0);
    const top = f.height / 2 - parts / 2;
    const titleY = Math.round(top + titleSize * 0.575);
    const btnY = Math.round(top + titleSize * 1.15 + 64 * k + btnH / 2);
    const noteY = Math.round((action ? btnY + btnH / 2 : titleY + titleSize * 0.575) + 40 * k + noteSize / 2);
    const landed = 0.2 + Math.min(1, [...title].length / f.fps) + 0.4;
    const elements: any[] = [
      {
        id: 'title',
        type: 'text',
        props: { text: title, x: f.width / 2, y: titleY, fontSize: titleSize, fontWeight: 800, color: '{md.sys.color.on-surface}', split: 'char' },
        motion: [
          { use: 'chars-rise', at: 0.2 },
          { use: 'breathe', at: landed + 0.2 },
        ],
      },
    ];
    let t = landed;
    if (action) {
      elements.push(
        {
          id: 'button',
          type: 'shape',
          props: { x: f.width / 2, y: btnY, w: btnW, h: btnH, fill: '{md.sys.color.primary}', radius: '{md.sys.shape.corner.full}' },
          motion: [{ use: 'grow', at: t }],
        },
        {
          id: 'action',
          type: 'text',
          props: { text: action, x: f.width / 2, y: btnY, fontSize: btnSize, fontWeight: 700, color: '{md.sys.color.on-primary}' },
          motion: [{ use: 'fade', at: t + 0.12 }],
        },
      );
      t += 0.35;
    }
    if (note)
      elements.push({
        id: 'note',
        type: 'text',
        props: { text: note, x: f.width / 2, y: noteY, fontSize: noteSize, fontWeight: 500, color: '{md.sys.color.on-surface-variant}' },
        motion: [{ use: 'fade-slow', at: t + 0.1 }],
      });
    return { dur: t + 0.6 + hold, elements };
  },
} satisfies Recipe;
