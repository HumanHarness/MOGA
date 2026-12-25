// A project's own component as a page of its own, drawn live by the engine's outside renderer (engine/convert-core.ts
// `component`, docs/decisions/html-pages.md). The converter writes, beside the
// converted film, components/<tag>/index.html with the component's module and this host bundled: the host defines the
// element, fills the page with it, and each frame draws it with renderAt(t, props, ctx) as the stage does
// (runtime.ts), its props from the element's `param:<name>` attributes (window.moga.params).
//
// What differs from the stage's own call is only where values come from: props arrive as params (a number, a colour
// as #rrggbb[aa], or a string; an array or object prop as JSON text, a boolean as 0/1), and are typed here by the
// component's schema as the stage types them (typedProps); ctx.wait's promises are returned to moga.onFrame, so an
// export waits for them as the stage's still does.
import { motionCtx, seeded, settled } from './component-ctx.ts';
import type { Tokens } from '../core/types.ts';

type Moga = {
  params: Record<string, unknown>;
  fps: number;
  duration: number;
  onFrame(cb: (t: number, params: Record<string, unknown>) => unknown): void;
};
type Host = {
  /** the component's tag, and its schema's props: each one's type and default */
  tag: string;
  props: Record<string, { type?: string; default?: unknown }>;
  theme: string;
  tokens: Tokens;
  /** the project's folder, from this page: what ctx.src resolves a project path against */
  project: string;
};
type Element = HTMLElement & { renderAt?: (t: number, props: Record<string, unknown>, ctx: unknown) => void };

const moga = (window as unknown as { moga: Moga }).moga;
const host = JSON.parse(document.getElementById('moga-host')!.textContent!) as Host;
document.documentElement.dataset.m3eMode = host.theme;

/** A prop as the schema types it, from the param the converter wrote. */
function typed(type: string | undefined, v: unknown): unknown {
  if (type === 'number') return typeof v === 'number' ? v : Number(v);
  if (type === 'boolean') return v === true || v === 'true' || (typeof v === 'number' && v !== 0);
  if ((type === 'array' || type === 'object') && typeof v === 'string') {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v;
}

/** The props no attribute can say, from `param:__steps`: each value with the second it starts at (engine/convert-core.ts).
 * Written rounded to 0.1 ms, so a frame's own time is met within less than half a frame. */
let steps: { text: unknown; of: [string, [number, unknown][]][] } = { text: undefined, of: [] };
function stepped(text: unknown, t: number): [string, unknown][] {
  if (steps.text !== text) steps = { text, of: typeof text === 'string' && text ? Object.entries(JSON.parse(text)) : [] };
  return steps.of.map(([k, values]) => [k, values.findLast(([at]) => at <= t + 1e-3)?.[1]]);
}

const motion = motionCtx(host.tokens, host.theme);
const colors: Record<string, string> = {};
for (const [k, tok] of Object.entries(host.tokens)) if (tok.type === 'color') colors[k] = String(host.theme === 'dark' && tok.dark ? tok.dark : tok.value);
const src = (p: string) => (/^[a-z]+:/i.test(p) ? p : new URL(p.replace(/^\.?\//, ''), new URL(host.project, document.baseURI)).href);

const ready = (async () => {
  // the component's module beside the page (written by the converter), loaded by URL: no build resolves it
  const m = (await import(/* @vite-ignore */ new URL('component.js', document.baseURI).href)) as { default?: CustomElementConstructor };
  if (typeof m.default !== 'function') throw new Error(`<${host.tag}>: component.js must export default its element class`);
  customElements.define(host.tag, m.default);
  const el = document.createElement(host.tag) as Element;
  el.style.width = '100%';
  el.style.height = '100%';
  document.getElementById('stage')!.appendChild(el);
  return el;
})();

moga.onFrame(async (t, params) => {
  try {
    const el = await ready;
    const props: Record<string, unknown> = {};
    for (const [k, p] of Object.entries(host.props)) props[k] = p.default;
    for (const [k, v] of Object.entries(params)) if (!k.startsWith('__')) props[k] = typed(host.props[k]?.type, v);
    for (const [k, v] of stepped(params.__steps, t)) if (v !== null && v !== undefined) props[k] = v;
    const seed = Number(params.__seed) || 1;
    const stage = document.getElementById('stage')!;
    const waits: Promise<void>[] = [];
    const ctx = {
      theme: host.theme,
      colors,
      ...motion,
      fps: moga.fps,
      frame: Math.round(t * moga.fps),
      // the element's size (the viewport is taller, by the frame marker)
      width: stage.clientWidth,
      height: stage.clientHeight,
      duration: moga.duration,
      seed,
      random: seeded(seed),
      wait: (w: Promise<unknown>) => void waits.push(settled(w)),
      src,
    };
    el.renderAt?.(t, props, ctx);
    // text it set may need a face not loaded yet: laid out now, and waited for like the stage's fonts
    void document.body.offsetWidth;
    if (document.fonts.status === 'loading') waits.push(document.fonts.ready.then(() => {}));
    await Promise.all(waits);
  } catch (err) {
    document.documentElement.dataset.mogaComponentError = `<${host.tag}>: ${err instanceof Error ? err.message : String(err)}`;
    throw err;
  }
});
