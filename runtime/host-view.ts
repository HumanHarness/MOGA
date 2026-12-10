import type { PreviewCamera } from './protocol.ts';

type HostView = { camera?: PreviewCamera; x?: number; y?: number; width?: number; height?: number; viewportWidth?: number };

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

function framing({ camera, x = 0, y = 0, width = 0, height = 0, viewportWidth = 0 }: HostView) {
  if (camera) {
    const { aspect, zoom, centre } = camera;
    // The visible mask contains the fitted whole frame on its limiting axis. At any zoom the film must
    // cover the mask, even when the Studio clips the lower part of the preview body (preview-view.ts).
    const w = `max(100vw, ${100 * aspect}vh, min(${100 * zoom}vw, ${100 * aspect * zoom}vh))`;
    const h = `calc(${w} / ${aspect})`;
    const offset = (unit: 'vw' | 'vh', size: string, centre: number) => `clamp(calc(100${unit} - ${size}), calc(50${unit} - ${size} * ${centre}), 0px)`;
    return { x: offset('vw', w, centre.x), y: offset('vh', h, centre.y), w, h };
  }
  // Older Studio versions give the image in their viewport's coordinates, or in absolute pixels.
  const length = (n: number) => (viewportWidth ? `${(n / viewportWidth) * 100}vw` : `${n}px`);
  return { x: length(x), y: length(y), w: width ? length(width) : '100vw', h: width ? length(height) : '100vh' };
}

/** Fit the picture and a reference video to their viewport on the same paint as a resize. */
export function fitView(video: HTMLVideoElement | null, next?: HostView) {
  if (next) requested = next;
  const { x, y, w, h } = framing(requested);
  if (video) video.style.cssText = `position:fixed;left:${x};top:${y};width:${w};height:${h};object-fit:contain;background:#000`;
  const stage = document.getElementById('stage');
  if (!stage || !window.MOGA?.compiled) return;
  const filmWidth = window.MOGA.compiled.meta.width;
  let factor: string | number = `tan(atan2(${w}, ${filmWidth}px))`;
  if (!cssFit) {
    const { camera, width, viewportWidth } = requested;
    const vw = viewWidth();
    const vh = document.documentElement.clientHeight || innerHeight;
    const pixels = camera
      ? Math.max(vw, vh * camera.aspect, Math.min(vw, vh * camera.aspect) * camera.zoom)
      : width
        ? width * (viewportWidth ? vw / viewportWidth : 1)
        : vw;
    factor = pixels / filmWidth;
  }
  stage.style.transform = `translate(${x}, ${y}) scale(${factor})`;
}
