// Shared by the product UI components (phone-frame, laptop-frame, browser-frame, device-3d, cursor-click,
// toast-note, callout-note, spot-light): each folder keeps its own copy so it builds alone, and scripts/official-package.ts refuses to
// pack when the copies differ. Everything here is pure: a frame is drawn from t, props and ctx alone.

/** What renderAt's ctx gives a component (runtime/runtime.ts). */
export type Ctx = {
  ease: (ease: unknown, s: number, dur?: number) => number;
  token: (name: string) => string;
  width: number;
  height: number;
  /** Seconds the element is on screen. */
  duration: number;
  fps: number;
  frame: number;
  theme: 'light' | 'dark';
  /** A project file's address on the stage ('/media/shot.png'). */
  src?: (path: string) => string;
  /** Hold the frame until a load settles. */
  wait?: (p: Promise<unknown>) => void;
};

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Entrances: a soft landing with no swing, like an Apple product reveal. */
export const ENTER = { curve: 'outQuart', dur: 1 };
/** Moves between two places (a cursor, a camera): slow off, quick through, soft landing. */
export const MOVE = { curve: 'inOutCubic', dur: 1 };
/** A spring for things that pop in (a toast, a click): a small swing, settled in about half a second. */
export const POP = { bounce: 0.25, dur: 0.5 };

/** The finishes a device comes in: the metal band's light, mid and dark tones, and the glass bezel. */
export const FINISHES: Record<string, { hi: string; mid: string; lo: string; bezel: string }> = {
  graphite: { hi: '#8d9096', mid: '#4a4d52', lo: '#202225', bezel: '#0b0b0c' },
  silver: { hi: '#f4f5f7', mid: '#c9ccd1', lo: '#8e9298', bezel: '#0d0d0e' },
  titanium: { hi: '#d9d2c7', mid: '#a59c8f', lo: '#5f584f', bezel: '#0c0b0a' },
  midnight: { hi: '#5a6273', mid: '#2b313d', lo: '#12151b', bezel: '#08090b' },
  blue: { hi: '#9fb2c9', mid: '#5d7290', lo: '#2c3a50', bezel: '#0a0c10' },
};
export const finishOf = (name: string) => FINISHES[name] ?? FINISHES.graphite!;

/** Make an element, with a class and children. */
export function h(tag: string, cls = '', ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

/** Set a style only when it changed (most frames change little). */
export function set(e: HTMLElement | SVGElement, prop: string, v: string) {
  const s = e.style as unknown as Record<string, string>;
  if (s[prop] !== v) s[prop] = v;
}

/** Show a picture in an <img>, the frame waiting until it has decoded (ctx.wait), so a render never shows it half
 * loaded. An empty src hides it. */
export function picture(img: HTMLImageElement, src: string, ctx: Ctx, then?: () => void) {
  const url = src ? (ctx.src ? ctx.src(src) : src) : '';
  if (img.dataset.src === url) return;
  img.dataset.src = url;
  if (!url) {
    img.removeAttribute('src');
    img.style.display = 'none';
    return;
  }
  img.style.display = '';
  img.src = url;
  // what depends on its size is worked out again once it has decoded, before the frame is taken
  ctx.wait?.(then ? img.decode().then(then) : img.decode());
}

/** A screen's content: a screenshot scrolled `scroll` px (at the screenshot's own width) inside a box, or the scheme's
 * surface when there is none. The screenshot is the box's background, so nothing reaches past the screen. Returns the
 * screen element and a function that draws it. */
export function screen(cls: string) {
  // the picture is loaded (and waited for) off the page; the screen shows it as its background
  const img = document.createElement('img');
  const el = h('div', cls);
  el.style.backgroundRepeat = 'no-repeat';
  el.style.backgroundSize = '100% auto';
  return {
    el,
    draw(src: string, scroll: number, ctx: Ctx, fill = 'var(--md-sys-color-surface)') {
      // the screenshot fills the screen's width; scroll moves it up (in the screenshot's px scaled to the screen)
      // never past the screenshot's end: the last screenful stays put
      const place = () => {
        const k = img.naturalWidth ? el.clientWidth / img.naturalWidth : 1;
        const end = img.naturalHeight ? Math.max(0, img.naturalHeight - el.clientHeight / k) : Infinity;
        set(el, 'backgroundPosition', `0px ${(-clamp(scroll, 0, end) * k).toFixed(2)}px`);
      };
      picture(img, src, ctx, place);
      const url = img.dataset.src || '';
      set(el, 'backgroundColor', fill);
      set(el, 'backgroundImage', url ? `url("${url}")` : 'none');
      place();
    },
  };
}

/** CSS a product UI component shares, scoped to its tag: it fills its box and never takes a pointer. */
export function baseCss(tag: string): string {
  return `${tag} { display: block; position: relative; pointer-events: none; }
    ${tag} img { display: block; width: 100%; height: auto; user-select: none; }`;
}
