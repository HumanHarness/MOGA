// Where the others' outlines go on the frame (presence-stage.tsx draws them): kept free of the UI so the rule is
// tested alone (test/presence-where.test.ts).
/** A box in composition pixels (api.ts Region). */
export type Region = { x: number; y: number; w: number; h: number };

/** More elements than this: only the frame round them all. */
export const MANY = 20;

/** The box round several. */
export function around(boxes: Region[]): Region {
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** What one participant's outlines are: a line round each element (or, past MANY, round them all) and where its tab goes. */
export function outlinesOf(elements: string[], boxes: { layer: string; box: Region }[]): { lines: Region[]; tab: Region } | null {
  const mine = boxes.filter((b) => elements.includes(b.layer)).map((b) => b.box);
  if (!mine.length) return null;
  const all = around(mine);
  return { lines: elements.length > MANY ? [all] : mine, tab: all };
}

/** A name tab's height and its most width (px), and about how wide a character of its name is, to tell overlaps
 * before it is laid out. */
export const TAB_H = 20;
export const TAB_MAX = 240;
const CHAR_W = 7;
const TAB_PAD = 16;

/** Where each tab goes, in frame pixels: over its box's top-left corner (inside the frame), moved down a row while it
 * would cover a tab placed before it, so two participants on things close together are both named. */
export function placeTabs(tabs: { box: Region; name: string }[], k: number): { x: number; y: number }[] {
  const placed: { x: number; y: number; w: number }[] = [];
  return tabs.map(({ box, name }) => {
    const w = Math.min(TAB_MAX, TAB_PAD + [...name].length * CHAR_W);
    const x = Math.max(0, box.x * k);
    let y = Math.max(0, box.y * k - TAB_H);
    while (placed.some((p) => x < p.x + p.w && p.x < x + w && Math.abs(p.y - y) < TAB_H)) y += TAB_H;
    placed.push({ x, y, w });
    return { x, y };
  });
}
