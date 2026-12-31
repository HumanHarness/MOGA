// Where the controls a guide points at are in the window it plays in: measured until they rest, scrolled into view and
// cut at their panel's edges. guide.tsx plays the beats there.
import { reduceMotion, signal, untracked } from 'nsh';
import { placeOf } from '../panels';
import { refs, windowSize } from '../ui/panel';
import { spots, type Point } from '../ui/spot';
import { here, scoped, type Win } from '../scope';
import type { Target } from './guides';

export type Rect = { x: number; y: number; w: number; h: number };
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The window the guide plays in: it shows there, and works that window's project whichever window has the focus. */
export const playsIn = signal<Win | null>(null);
export const G = () => untracked(playsIn) ?? here();
/** Runs what the guide does to the Studio (a press, a check of what changed) in the guide's window. */
export const inG = <T>(fn: () => T): T => G().run(fn);
/** The guide's open layers in this window, newest last: the window's own, then one inside each open dialog. */
export const layers = scoped<number[]>([]);

export const resolve = (t: Target | undefined) => (typeof t === 'function' ? t() : (t ?? null));
export async function measure(id: string, tries = 40): Promise<Rect | null> {
  // the control may take a moment to mount (a panel just opened, a card coming in)
  for (let k = 0; k < tries; k++) {
    const s = spots(G()).get(id);
    const m = s ? await Promise.race([s.ref.measure().catch(() => null), wait(300).then(() => null)]) : null;
    if (m && m.bounds.size.width > 0) return { x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height };
    await wait(50);
  }
  return null;
}
export const same = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
export const inside = (r: Rect, c: Rect) => r.x >= c.x - 0.5 && r.y >= c.y - 0.5 && r.x + r.w <= c.x + c.w + 0.5 && r.y + r.h <= c.y + c.h + 0.5;
export const overlap = (r: Rect, c: Rect): Rect | null => {
  const x = Math.max(r.x, c.x);
  const y = Math.max(r.y, c.y);
  const w = Math.min(r.x + r.w, c.x + c.w) - x;
  const h = Math.min(r.y + r.h, c.y + c.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
};
/** Less than this of a control showing, across or down, is not enough to point at. */
export const SLIVER = 8;
/** Where the panel `id` is drawn: its whole place, header and body (a popped-out panel has none here). */
export async function placeRect(id: string | null | undefined): Promise<Rect | null> {
  const key = id ? inG(() => placeOf(id))?.tabs[0] : undefined;
  const ref = key ? refs(G()).bodies.get(key) : undefined;
  const m = ref ? await Promise.race([ref.measure().catch(() => null), wait(300).then(() => null)]) : null;
  return m && m.bounds.size.width > 0 ? { x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height } : null;
}
/** Measures the control `id` (at `r` a moment ago) again until it stops moving, at least `min` times. */
export async function settled(id: string, r: Rect, min = 0): Promise<Rect> {
  for (let k = 0; k < 20; k++) {
    await wait(reduceMotion() ? 16 : 60);
    const m = await measure(id, 1);
    if (!m) return r;
    const still = same(m, r);
    r = m;
    if (still && k >= min) return r;
  }
  return r;
}
/** Where a control is (`r`) and the part of it that shows (`seen`). A control scrolled out of its panel, or past the
 * end of a short one, is scrolled into view first (the scroll views around it, innermost first); what still does not
 * fit is cut at its panel's edges, so the lit place and the pointer never land on a panel next to it. `panel`: the
 * panel the control is in, when the guide knows it; a dialog's controls are over the panels and are not cut. */
export async function locate(id: string, panel?: string | null): Promise<{ r: Rect; seen: Rect } | null> {
  let r = await measure(id);
  if (!r) return null;
  // what the last beat did may still be moving things (a bar for what is picked coming in above the rows)
  r = await settled(id, r);
  const { width, height } = windowSize.of(G())();
  const dialog = layers.of(G())().length > 1;
  // the panel the control is drawn in, else the one the step names
  const mine = spots(G()).get(id)?.panel;
  const own = dialog ? null : await placeRect(mine ?? panel);
  const whole = { x: 0, y: 0, w: width, h: height };
  if (!inside(r, own ?? whole)) {
    const s = spots(G()).get(id);
    s?.ref.reveal({ vertical: 'nearest', horizontal: 'nearest', animated: !reduceMotion() });
    // the scroll eases there
    r = await settled(id, r, 2);
  }
  // cut at the panel's edges: the one it is drawn in, or the step's if it is in that one at all (a guide's step may
  // point at a control of another panel; revealing that one moves nothing, as it shows already)
  const seen = overlap(r, own && (mine || overlap(r, own)) ? own : whole);
  return seen && seen.w >= Math.min(SLIVER, r.w) && seen.h >= Math.min(SLIVER, r.h) ? { r, seen } : null;
}
export const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
export const at = (r: Rect, f: [number, number]) => ({ x: r.x + r.w * f[0], y: r.y + r.h * f[1] });
export const point = (p: { x: number; y: number }, r: Rect): Point => ({
  locationX: p.x - r.x,
  locationY: p.y - r.y,
  pageX: p.x,
  pageY: p.y,
  modifiers: { shift: false, platform: false },
});
