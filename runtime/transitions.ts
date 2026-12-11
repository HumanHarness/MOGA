// How a group looks while it comes in over the group before it, or goes out under the next (runtime.ts paint): its
// transform, opacity, filters, clip and mask for each transition type (core/types.ts TRANSITIONS says what each does
// on the frame). Pure: the same phase always gives the same look.
import { clamp } from '../core/core.ts';
import type { Compiled, Live, TransitionType } from '../core/types.ts';
import { nextGroup } from '../core/compiled-layers.ts';
import { anchorOffset } from './props.ts';

export const eIO = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
// how fast eIO moves at k (its slope), for motion blur on the moving transitions
const dIO = (k: number) => (k < 0.5 ? 12 * k * k : 3 * Math.pow(2 - 2 * k, 2));
// a quarter-turn transition (cube, flip) eases harder, like Keynote's: slow off the mark, quick through the middle
const eQ = (k: number) => (k < 0.5 ? 8 * k ** 4 : 1 - Math.pow(-2 * k + 2, 4) / 2);
const BLUR_SWAP = 40; // px at 1080p, the reference's peak defocus in a blur swap

/** The clock wipe's visible wedge: a polygon from the centre, swept clockwise from 12 o'clock by `k` of a turn. */
export function wedge(k: number): string {
  if (k >= 1) return '';
  const pts = ['50% 50%', '50% -100%'];
  const n = Math.max(1, Math.ceil(k * 32));
  for (let i = 1; i <= n; i++) {
    const a = (Math.min(i / 32, k) * 2 - 0.5) * Math.PI;
    pts.push(`${(50 + 150 * Math.cos(a)).toFixed(2)}% ${(50 + 150 * Math.sin(a)).toFixed(2)}%`);
  }
  return `polygon(${pts.join(',')})`;
}

export type GroupLook = {
  tr: string;
  op: number;
  /** On the group (a defocus, a burn to white), and on its world (a swap blurs what is in the shot, not its ground). */
  filter: string;
  worldFilter: string;
  drift: number;
  clip: string;
  mask: string;
  z: string;
  origin: string;
  hide: string;
  /** Motion blur along x (a standard deviation in px) and a round defocus, for sceneBlur. */
  sx: number;
  round: number;
};

/** In the parent, the next sibling's entrance is this group's exit. Opening the group shows its local frame. */
export function frameLook(c: Compiled, live: Live, localFrame = false) {
  return groupLook({
    inType: localFrame ? null : live.inType,
    outType: localFrame ? null : live.outType,
    pin: live.pin,
    pout: live.pout,
    W: c.meta.width,
    H: c.meta.height,
    fps: c.meta.fps,
    inDur: live.group.transition?.dur || 0.001,
    outDur: nextGroup(c, live.group)?.transition?.dur || 0.001,
  });
}

/** The transition draws the contents of the frame. Its placement moves that whole result in the parent. */
export function applyGroupLook(se: HTMLDivElement, worlds: HTMLDivElement[], id: string, look: GroupLook, p: Record<string, any> | undefined, c: Compiled) {
  se.style.filter = look.filter;
  for (const world of worlds) world.style.filter = look.worldFilter;
  se.style.clipPath = look.clip;
  se.style.webkitMaskImage = look.mask;
  se.style.maskImage = look.mask;
  se.style.zIndex = look.z;
  se.style.transformOrigin = look.origin;
  se.style.backfaceVisibility = look.hide;
  sceneBlur(se, id, look.sx, look.round);
  const dx = p ? p.x - c.meta.width / 2 : 0;
  const dy = p ? p.y - c.meta.height / 2 : 0;
  const transform =
    p && (dx || dy || p.rotate || p.scale !== 1 || p.anchorX != null || p.anchorY != null)
      ? `translate(${dx}px,${dy}px) rotate(${p.rotate}deg) scale(${p.scale})${anchorOffset(p)} `
      : '';
  se.style.transform = transform + look.tr;
  se.style.opacity = String(look.op * clamp(p?.opacity ?? 1));
}

/** The look of a group at phase pin (its transition in, 0 → 1) and pout (the next one's, over it). */
export function groupLook(a: {
  inType: TransitionType | null;
  outType: TransitionType | null;
  pin: number;
  pout: number;
  W: number;
  H: number;
  fps: number;
  inDur: number;
  outDur: number;
}): GroupLook {
  const { inType, outType, pin, pout, W, H, fps, inDur, outDur } = a;
  let tr = '',
    op = 1;
  const ki = eIO(pin),
    ko = eIO(pout);
  if (inType === 'fade') op = ki;
  if (inType === 'push') tr += `translateX(${(1 - ki) * W}px)`;
  if (inType === 'zoom') {
    tr += `scale(${0.92 + 0.08 * ki})`;
    op = ki;
  }
  if (outType === 'push') tr += `translateX(${-ko * W * 0.35}px)`;
  if (outType === 'zoom') tr += `scale(${1 + 0.12 * ko})`;
  // blur swap, measured from the reference (EVAL L-17): the outgoing shot defocuses on an ease-in to about 40 px
  // and washes out by 45 % of the window; after a beat of empty ground the next shot arrives from a 40 px blur,
  // drifting in from the right, sharpens fast and keeps a faint softness that clears last
  let blur = 0,
    drift = 0;
  if (outType === 'blur') {
    const u = clamp(pout / 0.45);
    blur = ((BLUR_SWAP * H) / 1080) * u * u;
    op = 1 - clamp((pout - 0.2) / 0.25);
  }
  if (inType === 'blur') {
    const u = clamp((pin - 0.55) / 0.45);
    blur = ((BLUR_SWAP * H) / 1080) * Math.pow(1 - u, 3);
    op = clamp(u / 0.3);
    drift = Math.pow(1 - u, 3) * W * 0.04;
  }
  // ink, measured from the reference (EVAL L-18): the outgoing shot defocuses and burns out to white on an
  // ease-in over 60 % of the window; after a white beat the next shot pulls back from 1.8x in about 4 frames,
  // already sharp. Whatever drifts after that belongs to the scene's camera.
  let glow = 0,
    pull = 1;
  if (outType === 'ink') {
    const u = clamp(pout / 0.6);
    blur = ((BLUR_SWAP * H) / 1080) * u * u;
    glow = u * u * u;
  }
  if (inType === 'ink') {
    const u = clamp((pin - 0.75) / 0.25);
    op = clamp(u / 0.3);
    pull = 1 + 0.8 * Math.pow(1 - u, 3);
  }
  if (pull !== 1) tr += `scale(${pull.toFixed(4)})`;
  // the swap blurs and drifts what is in the shot, not its ground, so the frame edge never shows
  const swap = inType === 'blur' || outType === 'blur' || outType === 'ink';
  // burning out to white: contrast pulls every pixel to mid-grey, brightness lifts it to white, dark grounds included
  const filter = (swap ? '' : cssBlur(blur)) + (glow > 0.001 ? ` contrast(${(1 - glow).toFixed(3)}) brightness(${(1 + glow).toFixed(3)})` : '');
  const worldFilter = swap ? cssBlur(blur) : '';
  // iris: the next scene opens in a circle from the centre (radius to the far corner)
  let clip = inType === 'iris' && ki < 1 ? `circle(${(ki * Math.hypot(W, H)) / 2}px at 50% 50%)` : '';
  // the slide-show family (PowerPoint, Keynote): the shots themselves move, with motion blur as they go
  // pixels moved while a 180° shutter was open, for a move of `span` px eased by eIO over `dur` s at phase k
  const smear = (span: number, k: number, dur: number) => (k > 0 && k < 1 ? (span * dIO(k) * 0.5) / dur / fps : 0);
  let mbx = 0,
    mask = '',
    z = '',
    origin = '',
    hide = '';
  // slide (PowerPoint Push): both shots travel a full width together, the next pushing the last out
  if (inType === 'slide') {
    tr += `translateX(${((1 - ki) * W).toFixed(2)}px)`;
    mbx = smear(W, pin, inDur);
  }
  if (outType === 'slide') {
    tr += `translateX(${(-ko * W).toFixed(2)}px)`;
    mbx = smear(W, pout, outDur);
  }
  // cover: the next slides in over the last, which holds and dims a little under it
  if (inType === 'cover') {
    tr += `translateX(${((1 - ki) * W).toFixed(2)}px)`;
    mbx = smear(W, pin, inDur);
  }
  if (outType === 'cover') op = 1 - 0.25 * ko;
  // uncover: the last slides away to the left, on top, and the next is already there under it
  if (outType === 'uncover') {
    tr += `translateX(${(-ko * W).toFixed(2)}px)`;
    mbx = smear(W, pout, outDur);
    z = '1';
  }
  // cube (Keynote): the two shots are faces of a box that turns a quarter left, pulling back a little mid-turn
  if (inType === 'cube' || outType === 'cube') {
    const k = inType === 'cube' ? eQ(pin) : eQ(pout);
    const deg = inType === 'cube' ? 90 * (1 - k) : -90 * k;
    const back = 1 - 0.14 * Math.sin(Math.PI * k);
    tr = `perspective(${(W * 1.6).toFixed(0)}px) scale(${back.toFixed(4)}) translateZ(${(-W / 2).toFixed(1)}px) rotateY(${deg.toFixed(3)}deg) translateZ(${(W / 2).toFixed(1)}px)`;
    hide = 'hidden';
  }
  // flip: the shot turns over like a card, the next on its back, dipping toward the viewer at the edge-on moment
  if (inType === 'flip' || outType === 'flip') {
    const k = inType === 'flip' ? eQ(pin) : eQ(pout);
    const deg = inType === 'flip' ? 180 * (1 - k) - 0 : -180 * k;
    const dip = 1 - 0.2 * Math.sin(Math.PI * k);
    tr = `perspective(${(W * 1.4).toFixed(0)}px) scale(${dip.toFixed(4)}) rotateY(${deg.toFixed(3)}deg)`;
    hide = 'hidden';
  }
  // split (PowerPoint): the next opens from a vertical line in the middle outward
  if (inType === 'split' && ki < 1) clip = `inset(0 ${(50 * (1 - ki)).toFixed(3)}% 0 ${(50 * (1 - ki)).toFixed(3)}%)`;
  // clock (PowerPoint): a hand sweeps round from 12 o'clock, the next shot behind it
  if (inType === 'clock' && ki < 1) clip = wedge(ki);
  // wipe: the next is wiped on from the left behind a soft edge a tenth of the frame wide
  if (inType === 'wipe' && ki < 1) {
    const x = -10 + 110 * ki;
    mask = `linear-gradient(90deg, #000 ${x.toFixed(3)}%, transparent ${(x + 10).toFixed(3)}%)`;
  }
  // zoom-through: the camera flies through the last shot (it swells and blurs out) into the next (it settles from small)
  if (outType === 'zoom-through') {
    tr += `scale(${(1 + 0.6 * ko * ko).toFixed(4)})`;
    // it stays up, swelling, until the next has nearly arrived over it, so no ground shows round the next
    op = 1 - clamp((pout - 0.6) / 0.3);
  }
  if (inType === 'zoom-through') {
    const u = clamp((pin - 0.25) / 0.75);
    tr += `scale(${(0.82 + 0.18 * eIO(u)).toFixed(4)})`;
    op = clamp(u / 0.3);
  }
  let round = 0;
  if (outType === 'zoom-through') round = ((24 * H) / 1080) * pout * pout;
  if (inType === 'zoom-through') round = ((24 * H) / 1080) * Math.pow(1 - clamp((pin - 0.25) / 0.75), 2);
  return { tr, op, filter, worldFilter, drift, clip, mask, z, origin, hide, sx: mbx * 0.3, round };
}

const SVG = 'http://www.w3.org/2000/svg';
const definitions = new WeakMap<HTMLElement, { svg: SVGSVGElement; filters: Map<string, SVGFilterElement> }>();
let filterId = 0;

/** Chromium snapshots the contents of a drawable canvas for a grade. Referenced filters must be inside that snapshot. */
export function stageFilter(parent: HTMLElement, key: string): SVGFilterElement {
  let defs = definitions.get(parent);
  if (!defs) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    parent.appendChild(svg);
    defs = { svg, filters: new Map() };
    definitions.set(parent, defs);
  }
  let filter = defs.filters.get(key);
  if (!filter) {
    filter = document.createElementNS(SVG, 'filter');
    filter.id = `moga-blur-${++filterId}`;
    defs.svg.appendChild(filter);
    defs.filters.set(key, filter);
  }
  return filter;
}

/** The softest Gaussian an export draws, in screen px. Chromium, which renders at the film's size, draws a Gaussian
 * (SVG feGaussianBlur and CSS blur() alike) as three box blurs d px wide, d = ⌊σ·3√(2π)/4 + ½⌋, the SVG spec's
 * approximation: under 0.8 px that is no blur, and above it the blur comes in steps. WebKit (the Mac's preview, Safari)
 * draws some of these as true Gaussians, which are softer below 0.8 and between the steps (scripts/blur-curve.ts). */
export const MIN_BLUR_SIGMA = 0.8;
const BOX = (3 * Math.sqrt(2 * Math.PI)) / 4;
/** The σ to draw for a blur of σ screen px so the preview shows the film's: 0 where the export draws none, else the σ
 * of the boxes the export draws (their variance), which gives the export the same boxes back. Past six px wide the
 * steps are too fine to see, and σ is kept. */
export function drawn(s: number) {
  const d = Math.floor(s * BOX + 0.5);
  if (d < 2) return 0;
  if (d > 6) return s;
  // an odd width: three boxes d wide; an even one: two d wide and one d + 1 (so the result stays centred)
  return Math.sqrt(d % 2 ? (d * d - 1) / 4 : (2 * (d * d - 1) + (d + 1) ** 2 - 1) / 12);
}
/** A CSS blur() of `screen` px on screen, for an element drawn at scale k (a CSS filter is drawn before the transform
 * scales it), or '' when the export draws none. */
export function cssBlur(screen: number, k = 1) {
  const s = drawn(screen);
  return s ? `blur(${(s / k).toFixed(2)}px)` : '';
}

/** A moving shot's motion blur: a Gaussian stretched along x, plus a round defocus. */
export function sceneBlur(se: HTMLDivElement, id: string, sx: number, round: number) {
  const x = drawn(sx + round),
    y = drawn(round);
  if (!x && !y) return;
  const f = stageFilter(se.parentElement!, 'transition:' + id);
  if (!f.firstElementChild) {
    for (const [k, v] of Object.entries({ x: '-10%', y: '-10%', width: '120%', height: '120%' })) f.setAttribute(k, v);
    f.appendChild(document.createElementNS(SVG, 'feGaussianBlur'));
  }
  f.firstElementChild!.setAttribute('stdDeviation', `${x.toFixed(2)} ${y.toFixed(2)}`);
  se.style.filter = `url(#${f.id}) ${se.style.filter}`.trim();
}
