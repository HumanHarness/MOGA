// @moga/player: plays a MOGA component anywhere a web page runs: a plain page, React, Remotion, HyperFrames. It is the
// mechanism only (docs/motion-spec.md): it defines the element, fills the props, keeps the clock and hands renderAt the
// ctx MOGA's stage hands it (runtime/runtime.ts componentCtx), so a frame drawn here is the frame MOGA renders. Colours,
// corners and type are not in it: they come from a theme preset (theme.ts), which a page swaps for its own.
//
// Built into one file by scripts/player-package.ts (packages/player/dist/), which is what a registry item ships.
import { easeAt, easeSpec, isColor, mixValue } from '../../core/core.ts';
import { seeded, settled } from '../../runtime/component-ctx.ts';
import motionTokens from './motion-tokens.json' with { type: 'json' };

export type Theme = 'light' | 'dark';
/** One token as MOGA flattens a DTCG tree: its type, its value, its dark value if it has one. */
export type Token = { type?: string; value: unknown; dark?: unknown };
/** A theme preset: the tokens a component reads (colours, shapes, type sizes) and any CSS the preset needs. */
export type ThemePreset = {
  name: string;
  tokens: Record<string, Token>;
  css?: string;
};
/** A component's schema.json: its props as JSON Schema. */
export type Schema = {
  title?: string;
  description?: string;
  properties: Record<string, { type?: string; default?: unknown }>;
};
/** What renderAt is: an element class MOGA (or this player) defines under the component's tag. */
export type ComponentClass = CustomElementConstructor & {
  prototype: HTMLElement & {
    renderAt?: (t: number, props: Record<string, unknown>, ctx: Ctx) => void;
  };
};
export type Ctx = {
  theme: Theme;
  fps: number;
  frame: number;
  width: number;
  height: number;
  duration: number;
  seed: number;
  random: (i: number) => number;
  colors: Record<string, string>;
  ease: (ease: unknown, s: number, dur?: number) => number;
  tween: (a: unknown, b: unknown, ease: unknown, s: number, dur?: number) => unknown;
  token: (name: string) => unknown;
  wait: (w: Promise<unknown>) => void;
};
export type MountOptions = {
  /** Props over the schema's defaults. */
  props?: Record<string, unknown>;
  /** The box the component draws in, in px (its own scale: 1080 high is 1 em = 1 px). Default 1920 × 1080. */
  width?: number;
  height?: number;
  /** Seconds it is on screen: a component times its exit to land at its end. 0: it holds. */
  duration?: number;
  fps?: number;
  theme?: Theme;
  /** The theme preset (theme.ts default export, or your own). Without one, the page's own CSS variables are used. */
  preset?: ThemePreset;
  /** Fixes ctx.random. */
  seed?: number;
  /** play() starts over at the end. Default true. */
  loop?: boolean;
  /** Scales the box to the host's width (keeping its aspect), as a video player does. Default false: drawn at its own size. */
  fit?: boolean;
};
export type Player = {
  readonly element: HTMLElement;
  /** Draws time t (seconds). Any time, any order: the same t always draws the same frame. */
  seek(t: number): void;
  /** Draws frame n at the frame rate (Remotion's useCurrentFrame, HyperFrames' seek). */
  frame(n: number): void;
  /** Plays on the page's clock from where it is. */
  play(): void;
  pause(): void;
  /** Changes props (or the theme) and draws the same time again. */
  set(o: Pick<MountOptions, 'props' | 'theme' | 'preset' | 'duration' | 'fit'>): void;
  readonly time: number;
  /** Settles once what the frame drawn waits on (its fonts, the pictures it called ctx.wait with) has loaded: a renderer
   * (Remotion, HyperFrames) captures after it. */
  ready(): Promise<void>;
  destroy(): void;
};

const MOTION = motionTokens as Record<string, Token>;

/** A component, ready to mount: define it once, mount it as often as you like. */
export function defineMotion(tag: string, component: ComponentClass, schema: Schema) {
  return {
    tag,
    schema,
    mount: (host: HTMLElement, o: MountOptions = {}) => mount(host, tag, component, schema, o),
  };
}

export function mount(host: HTMLElement, tag: string, component: ComponentClass, schema: Schema, o: MountOptions = {}): Player {
  if (!customElements.get(tag)) customElements.define(tag, component);
  let opts = {
    width: 1920,
    height: 1080,
    duration: 0,
    fps: 30,
    seed: 1,
    loop: true,
    ...o,
  };
  const el = document.createElement(tag) as HTMLElement & {
    renderAt?: (t: number, p: unknown, c: Ctx) => void;
  };
  el.style.cssText = `position:absolute;left:0;top:0;width:${opts.width}px;height:${opts.height}px`;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.append(el);
  let fitting: ResizeObserver | undefined;
  const fit = () => {
    if (!opts.fit) {
      el.style.transform = '';
      return;
    }
    if (!fitting && typeof ResizeObserver !== 'undefined') (fitting = new ResizeObserver(fit)).observe(host);
    const s = host.clientWidth / opts.width;
    el.style.transformOrigin = '0 0';
    el.style.transform = `scale(${s})`;
    host.style.height = opts.height * s + 'px';
  };
  const waits = new Set<Promise<void>>();

  const theme = (): Theme => opts.theme ?? (matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  let tokens: Record<string, Token> = {};
  let ctx: Omit<Ctx, 'frame'>;
  let props: Record<string, unknown> = {};
  const specs = new Map<string, ReturnType<typeof easeSpec>>();

  function setup() {
    const th = theme();
    tokens = { ...opts.preset?.tokens, ...MOTION };
    host.dataset.theme = th;
    host.style.colorScheme = th;
    // the preset's tokens as CSS variables (--md-sys-color-primary …) on the host, in the theme shown
    const colors: Record<string, string> = {};
    for (const [path, t] of Object.entries(opts.preset?.tokens ?? {})) {
      const v = th === 'dark' && t.dark !== undefined ? t.dark : t.value;
      if (t.type === 'color') colors[path] = String(v);
      if (typeof v === 'string' || typeof v === 'number')
        host.style.setProperty('--' + path.replace(/\./g, '-'), typeof v === 'number' && t.type === 'dimension' ? v + 'px' : String(v));
    }
    if (opts.preset?.css && !document.querySelector(`style[data-moga-preset="${opts.preset.name}"]`)) {
      const s = document.createElement('style');
      s.dataset.mogaPreset = opts.preset.name;
      s.textContent = opts.preset.css;
      document.head.append(s);
    }
    const token = (name: string): unknown => {
      const path = name.replace(/^\{|\}$/g, '');
      const t = tokens[path];
      if (t) return th === 'dark' && t.dark !== undefined ? t.dark : t.value;
      // no preset: the page's own CSS variable, a px length as a number
      const css = getComputedStyle(el)
        .getPropertyValue('--' + path.replace(/\./g, '-'))
        .trim();
      return /^-?[\d.]+px$/.test(css) ? parseFloat(css) : css || undefined;
    };
    const resolve = (v: unknown) => (typeof v === 'string' && /^\{[^}]+\}$/.test(v) ? (token(v) ?? v) : v);
    const progress = (ease: unknown, s: number, dur?: number) => {
      const key = typeof ease === 'string' && dur === undefined ? ease : JSON.stringify([ease, dur]);
      if (!specs.has(key)) specs.set(key, easeSpec({ ease: ease as never, dur }, tokens as never));
      return easeAt(specs.get(key)!, s);
    };
    ctx = {
      theme: th,
      fps: opts.fps,
      width: opts.width,
      height: opts.height,
      duration: opts.duration,
      seed: opts.seed,
      random: seeded(opts.seed),
      colors,
      ease: progress,
      tween: (a, b, ease, s, dur) => {
        const x = resolve(a),
          y = resolve(b);
        return typeof x === 'number' || isColor(x) ? mixValue(x as never, y as never, progress(ease, s, dur), {}, th) : progress(ease, s, dur) < 0.5 ? x : y;
      },
      token,
      wait: (w) => {
        const p = settled(w).then(() => void waits.delete(p));
        waits.add(p);
      },
    };
    // every prop typed, defaults filled in and tokens resolved, as the stage gives them
    props = {};
    for (const [k, s] of Object.entries(schema.properties)) props[k] = s.default;
    Object.assign(props, opts.props);
    for (const [k, v] of Object.entries(props)) {
      const type = schema.properties[k]?.type;
      const r = resolve(v);
      props[k] = type === 'number' ? Number(r) : type === 'boolean' ? r === true || r === 'true' : r;
    }
  }

  let t = 0,
    raf = 0,
    from = 0;
  const draw = () => el.renderAt?.(t, props, { ...ctx, frame: Math.round(t * opts.fps) });
  const seek = (s: number) => {
    t = s;
    draw();
  };
  const tick = (now: number) => {
    let s = (now - from) / 1000;
    if (opts.loop && opts.duration > 0) s %= opts.duration;
    else if (opts.duration > 0 && s >= opts.duration) {
      seek(opts.duration);
      raf = 0;
      return;
    }
    seek(s);
    raf = requestAnimationFrame(tick);
  };
  setup();
  fit();
  draw();
  return {
    element: el,
    seek,
    frame: (n) => seek(n / opts.fps),
    play() {
      if (raf) return;
      from = performance.now() - t * 1000;
      raf = requestAnimationFrame(tick);
    },
    pause() {
      cancelAnimationFrame(raf);
      raf = 0;
    },
    set(o) {
      opts = { ...opts, ...o };
      specs.clear();
      setup();
      fit();
      draw();
    },
    get time() {
      return t;
    },
    async ready() {
      // a wait added while the fonts load (a component waiting on a picture it just asked for) is waited on too
      do await Promise.all([...waits, document.fonts?.ready]);
      while (waits.size);
    },
    destroy() {
      cancelAnimationFrame(raf);
      fitting?.disconnect();
      el.remove();
    },
  };
}
