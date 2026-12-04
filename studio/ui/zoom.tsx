// The interface zoom on the desktop: Ctrl/⌘ + and − make the whole window bigger or smaller, Ctrl/⌘ 0 back to actual
// size, as a browser zooms a page (on the web the browser does it, so none of this runs there). NSH draws native views,
// not a page, so a window's content is laid out at its size divided by the zoom and drawn scaled by it from the top
// left: everything grows together, text stays sharp, and the panels still fill the window. The level is kept on this
// device and is the same in every window.
//
// Layout and measure() are in the content's own points, but a pointer event's page position is the window's: read it
// through `inContent()` (or `unzoom()`) wherever it meets a measured place or a size (drags, scrubs). Local positions (locationX, position)
// are already the content's.
import { platform, signal, Storage, View, type JSX } from 'nsh';

/** Whether this build zooms itself (the desktop); on the web the browser's own zoom does it. */
export const ZOOMS = platform.os !== 'web';
/** The steps Ctrl/⌘ + and − go through: 5% at a time, from half to double size. */
export const STEPS = Array.from({ length: 31 }, (_, i) => Math.round((0.5 + i * 0.05) * 100) / 100);
const KEY = 'moga.zoom';

/** The interface zoom, 1 for actual size. */
export const uiZoom = signal(1);
void Storage.getItem(KEY).then((v) => {
  const z = Number(v);
  if (ZOOMS && v && STEPS.includes(z)) uiZoom.set(z);
});

/** Sets the zoom (one of STEPS, else the nearest) and keeps it. */
export function setZoom(z: number) {
  const next = STEPS.reduce((a, b) => (Math.abs(b - z) < Math.abs(a - z) ? b : a));
  uiZoom.set(next);
  void (next === 1 ? Storage.removeItem(KEY) : Storage.setItem(KEY, String(next)));
}
export const zoomIn = () => setZoom(STEPS.find((s) => s > uiZoom() + 1e-6) ?? STEPS.at(-1)!);
export const zoomOut = () => setZoom([...STEPS].reverse().find((s) => s < uiZoom() - 1e-6) ?? STEPS[0]!);
export const resetZoom = () => setZoom(1);
/** The zoom as people read it: 125%. */
export const zoomLabel = () => `${Math.round(uiZoom() * 100)}%`;

/** A pointer event with its page position in the content's points, where measure() and layout are: what a drag's
 * handlers take, so the guide's made-up events (already in those points) run the same code. */
export function inContent<T extends { pageX: number; pageY: number }>(e: T): T {
  const z = uiZoom();
  return z === 1 ? e : (Object.create(e, { pageX: { value: e.pageX / z }, pageY: { value: e.pageY / z } }) as T);
}
/** A point in the window (a MouseEvent's or a pan's pagePosition) in the content's points. */
export const unzoom = (p: { x: number; y: number }) => ({ x: p.x / uiZoom(), y: p.y / uiZoom() });

/** A window's content, zoomed: laid out at the window's size over the zoom and drawn scaled from the top left. */
export function Zoomed(props: { children?: JSX.Element }) {
  const size = signal({ width: 0, height: 0 });
  const z = () => uiZoom();
  return (
    <View class="flex-1" onLayout={(e) => size.set({ width: e.bounds.size.width, height: e.bounds.size.height })}>
      <View
        class={z() === 1 ? 'flex-1' : undefined}
        style={z() === 1 ? {} : { width: size().width / z(), height: size().height / z(), scale: z(), transformOrigin: 'top left' }}
      >
        {props.children}
      </View>
    </View>
  );
}
