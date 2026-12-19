// The sway of a camera in a hand, as keyframes: slow drift, the body's weight and a little tremor, each a sine at a rate
// that shares no beat with the others. It starts at rest where the element is, so adding it moves no first frame.
export type Look = { amount: number; speed: number; seed: number };
export type Sway = { x: number; y: number; turn: number };
export type Key = { at: number; value: number };

const RATES = [0.31, 0.73, 1.57, 3.1];
const PARTS = [1, 0.55, 0.28, 0.08];
/** Keyframes a second: more for a faster sway, so straight lines between them still read as a curve; never above a frame each. */
export const perSecond = (look: Look) => Math.min(30, Math.max(8, Math.ceil(14 * look.speed)));

/** The same number for the same seed and place, from 0 to 1. */
function chance(seed: number, k: number) {
  const n = Math.sin(seed * 127.1 + k * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function wave(look: Look, axis: number, t: number) {
  return RATES.reduce((sum, rate, k) => {
    const turn = 2 * Math.PI * (chance(look.seed, axis * 8 + k) + t * rate * look.speed * (0.85 + 0.3 * chance(look.seed, 40 + axis * 8 + k)));
    return sum + PARTS[k]! * Math.sin(turn);
  }, 0);
}
/** Where it is at t: x and y as shares of the picture's width, and degrees. */
export function sway(look: Look, t: number): Sway {
  // taken up over the first second, so it starts at rest and still swings to both sides alike
  const into = Math.min(1, Math.max(0, t));
  const up = into * into * (3 - 2 * into);
  const at = (axis: number) => wave(look, axis, t) * up;
  const share = look.amount / 100;
  return { x: at(0) * 0.6 * share, y: at(1) * 0.5 * share, turn: at(2) * 0.35 * look.amount };
}

const round = (n: number, digits: number) => Number(n.toFixed(digits));
export function keys(look: Look, base: Sway, width: number, seconds: number) {
  const out: { x: Key[]; y: Key[]; turn: Key[] } = { x: [], y: [], turn: [] };
  const rate = perSecond(look);
  const last = Math.max(1, Math.ceil(seconds * rate));
  for (let k = 0; k <= last; k++) {
    const t = Math.min(seconds, k / rate);
    const s = sway(look, t);
    const at = round(t, 4);
    out.x.push({ at, value: round(base.x + s.x * width, 2) });
    out.y.push({ at, value: round(base.y + s.y * width, 2) });
    out.turn.push({ at, value: round(base.turn + s.turn, 3) });
  }
  return out;
}
/** How far in a camera goes so the picture's edges stay out of sight all the way: `tall` is the picture's height over its
 * width. At each moment the turned and moved view has to fit inside the picture. */
export function closer(look: Look, seconds: number, tall: number): number {
  let zoom = 1;
  const last = Math.ceil(seconds * perSecond(look));
  for (let k = 0; k <= last; k++) {
    const s = sway(look, Math.min(seconds, k / perSecond(look)));
    const [c, n] = [Math.cos((s.turn * Math.PI) / 180), Math.abs(Math.sin((s.turn * Math.PI) / 180))];
    zoom = Math.max(zoom, (c + tall * n) / (1 - 2 * Math.abs(s.x)), (tall * c + n) / (tall - 2 * Math.abs(s.y)));
  }
  return Math.ceil(zoom * 1000) / 1000;
}
export const source = (k: Key[]) => `{[${k.map((s) => `{ at: ${s.at}, value: ${s.value} }`).join(', ')}]}`;

/** A number, or keyframes of numbers, as the file writes them; null for anything else. */
export function read(text: string | undefined, none: number): Key[] | null {
  if (text === undefined) return [{ at: 0, value: none }];
  const inner = text.replace(/^\{\s*|\s*\}$/g, '');
  if (inner !== '' && Number.isFinite(Number(inner))) return [{ at: 0, value: Number(inner) }];
  const stops = [...inner.matchAll(/\{\s*at:\s*(-?[\d.]+),\s*value:\s*(-?[\d.]+)\s*\}/g)].map((m) => ({ at: Number(m[1]), value: Number(m[2]) }));
  // nothing but those: an ease or an expression is the person's own
  return stops.length && inner.replace(/\{\s*at:\s*-?[\d.]+,\s*value:\s*-?[\d.]+\s*\}/g, '').replace(/[\s,[\]]/g, '') === '' ? stops : null;
}
