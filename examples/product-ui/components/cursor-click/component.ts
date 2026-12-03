// <cursor-click>: a pointer that glides from stop to stop on a soft arc and clicks where you say: it dips as it
// presses and a ring spreads from the tip. Put it over the whole frame (or over a device's screen) and give its stops
// in that box's pixels. `look: touch` swaps the arrow for a fingertip, for phone demos. Pure: drawn from t alone.
import { MOVE, POP, clamp, h, mix, set, type Ctx } from './ui.ts';

type Props = { stops: string[]; at: number[]; move: number; look: 'arrow' | 'touch'; size: number; ring: string };

type Stop = { x: number; y: number; click: boolean; at: number };

/** Read stops like "960 540" or "960 540 click", each arriving at its time in `at` (missing ones follow 1.2 s apart). */
export function parseStops(stops: string[], at: number[]): Stop[] {
  const out: Stop[] = [];
  (stops ?? []).forEach((s, i) => {
    const [x, y, ...rest] = String(s)
      .trim()
      .split(/[\s,]+/);
    const prev = out[i - 1];
    const when = Number.isFinite(at?.[i]) ? at[i]! : prev ? prev.at + 1.2 : 0.4;
    out.push({ x: Number(x) || 0, y: Number(y) || 0, click: rest.includes('click'), at: when });
  });
  return out;
}

/** Where the tip is at time t: resting at a stop, or on the way to the next on an arc that bows to the side. */
export function tipAt(t: number, stops: Stop[], move: number, ease: (s: number, dur: number) => number) {
  if (!stops.length) return { x: 0, y: 0, k: 1, i: 0 };
  let i = 0;
  while (i + 1 < stops.length && t >= stops[i + 1]!.at) i++;
  const a = stops[i]!;
  const b = stops[i + 1];
  if (!b || t < a.at) return { x: a.x, y: a.y, k: 1, i };
  // leave late enough to arrive at b.at, but never before a's click has landed
  const start = Math.max(a.at + (a.click ? 0.3 : 0), b.at - move);
  const dur = Math.max(0.05, b.at - start);
  if (t < start) return { x: a.x, y: a.y, k: 1, i };
  const k = clamp(ease(t - start, dur));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const bow = Math.sin(Math.PI * k) * 0.1;
  return { x: a.x + dx * k - dy * bow, y: a.y + dy * k + dx * bow, k, i };
}

const ARROW = 'M3 2.2 L3 19.4 L7.5 15.1 L10.5 21.8 L13.6 20.5 L10.7 13.9 L16.9 13.9 Z';

export default class CursorClick extends HTMLElement {
  private p?: { ptr: HTMLElement; ring: HTMLElement; dot: HTMLElement };

  build() {
    const ptr = h('div', 'ptr');
    ptr.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="${ARROW}" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
    const ring = h('div', 'ring');
    const dot = h('div', 'dot');
    this.replaceChildren(
      h(
        'style',
        '',
        `cursor-click { display: block; position: relative; pointer-events: none; overflow: visible; }
        cursor-click .ptr, cursor-click .ring, cursor-click .dot { position: absolute; left: 0; top: 0; will-change: transform; }
        cursor-click .ptr { filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); transform-origin: 12.5% 9%; }
        cursor-click .ring { border-radius: 50%; box-sizing: border-box; }
        cursor-click .dot { border-radius: 50%; background: rgba(255,255,255,.55); border: 2px solid rgba(255,255,255,.9); box-shadow: 0 2px 10px rgba(0,0,0,.3); box-sizing: border-box; }`,
      ),
      ring,
      ptr,
      dot,
    );
    this.p = { ptr, ring, dot };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const { ptr, ring, dot } = this.p!;
    const u = clamp(p.size ?? 1, 0.4, 4) * (ctx.height ? Math.max(0.6, ctx.height / 1080) : 1);
    const stops = parseStops(p.stops, p.at);
    const tip = tipAt(t, stops, clamp(p.move ?? 0.8, 0.15, 4), (s, d) => ctx.ease(MOVE, s / d, 1));
    // the press: the last click at or before t
    let press = -1;
    for (const s of stops) if (s.click && t >= s.at) press = s.at;
    const since = press < 0 ? Infinity : t - press;
    const down = press < 0 ? 0 : since < 0.09 ? since / 0.09 : 1 - ctx.ease(POP, since - 0.09);
    const scale = 1 - 0.16 * clamp(down, -0.4, 1);
    // in at the start, out over the last 0.3 s
    const first = stops[0]?.at ?? 0;
    const fin = Number.isFinite(ctx.duration) ? clamp((ctx.duration - t) / 0.3) : 1;
    const op = Math.min(clamp((t - Math.max(0, first - 0.5)) / 0.25), fin);
    const touch = p.look === 'touch';
    const S = (touch ? 46 : 34) * u;
    set(ptr, 'display', touch ? 'none' : 'block');
    set(dot, 'display', touch ? 'block' : 'none');
    const el = touch ? dot : ptr;
    set(el, 'width', `${S.toFixed(1)}px`);
    set(el, 'height', `${S.toFixed(1)}px`);
    const ox = touch ? S / 2 : S * 0.125;
    const oy = touch ? S / 2 : S * 0.09;
    set(el, 'transform', `translate(${(tip.x - ox).toFixed(2)}px, ${(tip.y - oy).toFixed(2)}px) scale(${scale.toFixed(4)})`);
    set(el, 'opacity', op.toFixed(3));
    // the ring spreads from where the click landed
    const at = stops.find((s) => s.click && s.at === press);
    const r = at ? mix(4, 34, clamp(ctx.ease({ curve: 'outQuart', dur: 0.55 }, since))) * u : 0;
    const ringOp = at ? (1 - clamp(since / 0.55)) * op : 0;
    set(ring, 'opacity', ringOp.toFixed(3));
    if (at) {
      set(ring, 'width', `${(2 * r).toFixed(2)}px`);
      set(ring, 'height', `${(2 * r).toFixed(2)}px`);
      set(ring, 'transform', `translate(${(at.x - r).toFixed(2)}px, ${(at.y - r).toFixed(2)}px)`);
      set(ring, 'border', `${(2.5 * u).toFixed(2)}px solid ${p.ring || 'var(--md-sys-color-primary)'}`);
      set(ring, 'background', `color-mix(in srgb, ${p.ring || 'var(--md-sys-color-primary)'} 18%, transparent)`);
    }
  }
}
