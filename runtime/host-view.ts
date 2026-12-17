import type { PreviewFrame } from './protocol.ts';

type HostView = Partial<PreviewFrame>;

// On Android an unscaled composition can expand innerWidth beyond the web view's size.
const viewWidth = () => document.documentElement.clientWidth || innerWidth;
let requested: HostView = {};

/** Read once for a pick, follow or marquee, including the browser's fractional-pixel layout and any zoom. */
export function paintedView() {
  const r = document.getElementById('stage')!.getBoundingClientRect();
  return { x: r.x, y: r.y, scale: r.width / window.MOGA.compiled.meta.width };
}

// atan2 accepts two lengths of the same dimension; its tangent is their unitless ratio, usable in scale().
const cssFit = CSS.supports('transform', 'scale(tan(atan2(100vw, 100px)))');

/** Where the whole frame is: in the Studio's viewport points scaled to this one (its canvas, preview-view.ts), or
 * filling the viewport when not told. */
function framing({ x = 0, y = 0, width = 0, height = 0, viewportWidth = 0 }: HostView) {
  const length = (n: number) => (viewportWidth ? `${(n / viewportWidth) * 100}vw` : `${n}px`);
  return { x: length(x), y: length(y), w: width ? length(width) : '100vw', h: width ? length(height) : '100vh' };
}

/** Fit the picture and a reference video to their viewport on the same paint as a resize. */
export function fitView(video: HTMLVideoElement | HTMLCanvasElement | null, next?: HostView) {
  if (next) requested = next;
  const { x, y, w, h } = framing(requested);
  if (video) video.style.cssText = `position:fixed;left:${x};top:${y};width:${w};height:${h};object-fit:contain;background:#000`;
  const stage = document.getElementById('stage');
  if (!stage || !window.MOGA?.compiled) return;
  const filmWidth = window.MOGA.compiled.meta.width;
  let factor: string | number = `tan(atan2(${w}, ${filmWidth}px))`;
  if (!cssFit) {
    const { width, viewportWidth } = requested;
    const vw = viewWidth();
    const pixels = width ? width * (viewportWidth ? vw / viewportWidth : 1) : vw;
    factor = pixels / filmWidth;
  }
  stage.style.transform = `translate(${x}, ${y}) scale(${factor})`;
}
