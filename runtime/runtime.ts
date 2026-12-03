// MOGA stage runtime: builds DOM from a compiled doc and paints any time t on demand.
// Protocol (shared with the promo render.cjs): window.ready, window.TOTAL, window.renderFrame(t).
// Frame-exact: window.FRAMES and window.renderFrameIndex(n).
// Component layers are the project's own custom elements (doc.components: a module whose default export is the element
// class, defined here before the build); M3 Expressive's (<m3e-button>…) come into a project as packages like any other.
// Extras: window.MOGA.load(doc, tokens), .setTheme(). Render-level lint lives in inspect.ts, injected only by checks.
// Loaded as a module; the stage server strips the types (see protocol.ts for the window contract).
import {
  compile,
  layerProps,
  groupsAt,
  groupOf,
  layerLive,
  layersOf,
  duration,
  clamp,
  resolve,
  easeAt,
  easeSpec,
  mixValue,
  unitDelays,
  MOTION_DEFAULTS,
  typeTimes,
  TYPE_FADE_FRAMES,
  nestedTime,
} from '../core/core.ts';
import type { CompiledGroup } from '../core/types.ts';
import { gainAt } from '../core/types.ts';
import type { Compiled, CompiledLayer, Doc, StageComponent, TokenTree } from '../core/types.ts';
import './protocol.ts';
import { Footage, drawFrame } from './footage.ts';
import * as diag from './diag.ts';
import { CodeFrame } from './code.ts';
const SVG = 'http://www.w3.org/2000/svg';

/**
 * How a video layer's clip is asked of the stage server: a path in the project ("/media/a.mp4" as "media/a.mp4"), or
 * a video linked where it is, by its absolute path (POSIX "/Users/…", Windows "C:\…"), which the server tells apart by
 * the project's links (ops/stage-server.ts). Paths under the project's own folders keep the leading slash off.
 */
const PROJECT_DIRS = /^\/(media|out|assets|compositions)\//;
const clipSrc = (src: string) => (PROJECT_DIRS.test(src) || !src.startsWith('/') ? src.replace(/^\//, '') : src);
type Element_ = HTMLElement & { renderAt?: (t: number, props?: Record<string, unknown>, ctx?: Record<string, unknown>) => void };
type LayerEl = HTMLDivElement & { _c?: Element_; _v?: View; _still?: Still; _code?: CodeFrame };
/** A video layer's still: the one asked for last, whether one is on its way, and who waits for one to show. */
type Still = { want: string; busy: boolean; waiters: { src: string; done: () => void }[] };
/**
 * One composition drawn into a root element: the page's own (#stage), or a nested one inside a composition layer,
 * which draws its own groups, camera and transitions at its own size and frame rate (AE's precomp).
 */
type View = { C: Compiled; paint(t: number): void; style(): void; clips(): string[] };
type Theme = 'light' | 'dark';

{
  const stage = document.getElementById('stage') as HTMLDivElement;
  let C = null as unknown as Compiled,
    theme: Theme = 'light',
    view: View | null = null,
    lastT = 0;

  const eIO = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  // how fast eIO moves at k (its slope), for motion blur on the moving transitions
  const dIO = (k: number) => (k < 0.5 ? 12 * k * k : 3 * Math.pow(2 - 2 * k, 2));
  // a quarter-turn transition (cube, flip) eases harder, like Keynote's: slow off the mark, quick through the middle
  const eQ = (k: number) => (k < 0.5 ? 8 * k ** 4 : 1 - Math.pow(-2 * k + 2, 4) / 2);
  // the clock wipe's visible wedge: a polygon from the centre, swept clockwise from 12 o'clock by `k` of a turn
  function wedge(k: number): string {
    if (k >= 1) return '';
    const pts = ['50% 50%', '50% -100%'];
    const n = Math.max(1, Math.ceil(k * 32));
    for (let i = 1; i <= n; i++) {
      const a = (Math.min(i / 32, k) * 2 - 0.5) * Math.PI;
      pts.push(`${(50 + 150 * Math.cos(a)).toFixed(2)}% ${(50 + 150 * Math.sin(a)).toFixed(2)}%`);
    }
    return `polygon(${pts.join(',')})`;
  }

  // A project file ("/media/x.webp") is fetched next to this page: the Studio serves a project it switched to under
  // /p/<id>/ (this page is <base>/runtime/stage.html), so a path from the server's root would reach another project.
  function local(src: string) {
    return src.startsWith('/') ? '..' + src : src;
  }

  // An "html" layer shows a frozen piece of a website (props.src: /sites/<name>/html/….html, every style written on
  // its elements): fetched once, its own /sites/… pictures pointed at this page's project like local() does.
  const frozenHtml = new Map<string, Promise<string>>();
  async function fillHtml(e: HTMLElement, src: string) {
    if (!frozenHtml.has(src))
      frozenHtml.set(
        src,
        fetch(local(src))
          .then((r) => (r.ok ? r.text() : ''))
          .then((h) => h.replace(/(["(])\/sites\//g, '$1../sites/'))
          .catch(() => ''),
      );
    const f = e.firstElementChild as HTMLElement;
    f.innerHTML = await frozenHtml.get(src)!;
    const root = f.firstElementChild as HTMLElement | null;
    e.dataset.w = String(parseFloat(root?.style.width || '') || 0);
    // the blocks a build reveals: down through single-child wrappers to the first level with several children
    let box = root;
    while (box && box.children.length === 1) box = box.firstElementChild as HTMLElement;
    (e as HTMLElement & { _blocks?: HTMLElement[] })._blocks = box ? ([...box.children] as HTMLElement[]) : [];
    await Promise.all([...f.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  }

  // A split text layer enters unit by unit (characters, or words): its "char:*" props (opacity, y in px, blur in px,
  // scale, fontWeight) are evaluated for unit i at lt − its delay (stagger per step, from staggerFrom, bent by staggerEase),
  // so one preset gives each unit the same move, one after another.
  function units(text: string, by: string): string[] {
    if (by === 'word') return text.split(/(\s+)/).filter((u) => u !== '');
    return Array.from(text);
  }

  type Cam = { x: number; y: number; zoom: number; focus: number; aperture: number };
  const NO_CAM: Cam = { x: 0, y: 0, zoom: 1, focus: 0, aperture: 0 };
  // the characters of a text typed so far (typed: 0–1), by grapheme so CJK and emoji never split
  const graphemes = (t: string) => Array.from(t);
  function typedText(text: string, typed: unknown): string {
    if (typed === undefined || typed === null || typed === '') return text;
    const g = graphemes(text);
    return g.slice(0, Math.round(clamp(Number(typed)) * g.length)).join('');
  }
  const FONTS: Record<string, string> = {
    sans: '',
    serif: "'Noto Serif', 'Noto Sans SC', serif",
    mono: "'JetBrains Mono', 'Noto Sans SC', monospace",
    // M3 Expressive's own face (runtime/m3e.css): a variable font, so fontWeight can move smoothly from 1 to 1000
    flex: "'Google Sans Flex Variable', 'Noto Sans SC', sans-serif",
  };

  // The project's own components (doc.components): each version of a module is imported once and defined under its
  // tag (a later version of it, edited while the page is open, under <tag>-v<version>: a name cannot be defined twice).
  // `own` holds what the loaded document uses: the element name to create and each prop's type and default.
  type Own = { name: string; props: StageComponent['props']; defaults: Record<string, unknown> };
  const defined = new Map<string, Promise<string | null>>();
  const own = new Map<string, Own>();
  const failed = new Set<string>();
  // a component's script error fails it loudly (a page error, which lint reports as runtime/error) without stopping the frame
  function componentError(tag: string, e: unknown) {
    const msg = `<${tag}>: ${(e as Error)?.message ?? e}`;
    if (failed.has(msg)) return;
    failed.add(msg);
    setTimeout(() => {
      throw new Error(msg);
    });
  }
  function define(tag: string, c: StageComponent): Promise<string | null> {
    const key = tag + '@' + c.v;
    if (!defined.has(key))
      defined.set(
        key,
        (async () => {
          const url = URL.createObjectURL(new Blob([c.code], { type: 'text/javascript' }));
          try {
            const m = await import(/* @vite-ignore */ url);
            if (typeof m.default !== 'function') throw new Error('component.js must export default its element class');
            const name = customElements.get(tag) ? `${tag}-v${c.v}` : tag;
            customElements.define(name, m.default);
            return name;
          } catch (e) {
            componentError(tag, e);
            return null;
          } finally {
            URL.revokeObjectURL(url);
          }
        })(),
      );
    return defined.get(key)!;
  }
  async function loadComponents(C: Compiled) {
    own.clear();
    const used = new Set(
      [C, ...Object.values(C.nested || {})].flatMap((c) =>
        layersOf(c)
          .filter((l) => l.type === 'component')
          .map((l) => String(l.props.tag)),
      ),
    );
    await Promise.all(
      Object.entries(C.doc.components || {})
        .filter(([tag]) => used.has(tag))
        .map(async ([tag, c]) => {
          const name = await define(tag, c);
          const defaults = Object.fromEntries(Object.entries(c.props).map(([k, p]) => [k, p.default]));
          if (name) own.set(tag, { name, props: c.props, defaults });
        }),
    );
  }
  // a prop as its schema types it ("0.5" from attrs is a number), a token reference as its value in the theme shown
  /** A code element's "param:<name>" props at this time, by name: what its page reads (MOGA_CODE.params). */
  function params(p: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const k in p) if (k.startsWith('param:')) out[k.slice(6)] = p[k];
    return out;
  }
  function propValue(v: unknown, type: string | undefined, C: Compiled): unknown {
    if (typeof v === 'string' && v.startsWith('{')) v = resolve(v, C.tokens, theme) ?? v;
    if (type === 'number') return typeof v === 'number' ? v : Number(v);
    if (type === 'boolean') return v === true || v === 'true';
    return v;
  }

  let pending: Promise<void>[] = [];
  function makeView(root: HTMLDivElement, C: Compiled, depth = 0): View {
    const nodes = new Map<string, LayerEl>(),
      sceneEls = new Map<string, HTMLDivElement>(),
      worldEls = new Map<string, HTMLDivElement>(),
      subs: View[] = [];
    function cssVars() {
      // components read --md-sys-* from the token stylesheet (m3e.css), selected by mode and seed
      root.dataset.m3eMode = theme;
      root.dataset.m3eSeed = C.meta.seed || 'classic-blue';
      // expose MOGA colour tokens as CSS variables too
      for (const [path, tok] of Object.entries(C.tokens)) {
        if (tok.type !== 'color') continue;
        root.style.setProperty('--' + path.replace(/\./g, '-'), String(theme === 'dark' && tok.dark ? tok.dark : tok.value));
      }
    }

    // the colour tokens a code layer's page gets (MOGA_CODE.colors), in the theme shown
    let colorsFor: { theme: Theme; v: Record<string, string> } | null = null;
    // What a project component's renderAt gets besides t and props (ctx): the frame, its box, the theme, and M3E's
    // motion and tokens to move its own parts with, exactly as layers move. Built once per theme.
    let ctxFor: { theme: Theme; v: Record<string, unknown> } | null = null;
    function componentCtx() {
      if (ctxFor?.theme === theme) return ctxFor.v;
      const th = theme;
      // an ease is parsed once (a spring's settle time is worked out on the way), then only evaluated
      const specs = new Map<unknown, ReturnType<typeof easeSpec>>();
      const progress = (ease: unknown, s: number, dur?: number) => {
        const key = typeof ease === 'string' && dur === undefined ? ease : JSON.stringify([ease, dur]);
        if (!specs.has(key)) specs.set(key, easeSpec({ ease: ease as never, dur }, C.tokens));
        return easeAt(specs.get(key)!, s);
      };
      const v = {
        theme: th,
        colors: colorTokens(),
        /** progress (0 → 1, past 1 where a spring swings) of a move s seconds in, on any ease a keyframe takes */
        ease: progress,
        /** a number or colour from a to b along an ease, s seconds into the move */
        tween: (a: unknown, b: unknown, ease: unknown, s: number, dur?: number) => mixValue(a as never, b as never, progress(ease, s, dur), C.tokens, th),
        /** a token's value in the theme shown: token('md.sys.color.primary'), token('{md.sys.shape.corner.large}') */
        token: (name: string) => resolve(name.startsWith('{') ? name : `{${name}}`, C.tokens, th),
      };
      ctxFor = { theme: th, v };
      return v;
    }
    // a number in [0, 1) from the layer's seed and i: the same every frame, every render
    const seeded = (seed: number) => (i: number) => {
      let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul((i | 0) + 0x632be5ab, 0x85ebca6b)) >>> 0;
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
      h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
      return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
    };

    function colorTokens() {
      if (colorsFor?.theme === theme) return colorsFor.v;
      const v: Record<string, string> = {};
      for (const [path, tok] of Object.entries(C.tokens)) if (tok.type === 'color') v[path] = String(theme === 'dark' && tok.dark ? tok.dark : tok.value);
      colorsFor = { theme, v };
      return v;
    }

    function build() {
      root.innerHTML = '';
      const { width, height } = C.meta;
      root.style.width = width + 'px';
      root.style.height = height + 'px';
      cssVars();
      buildGroup(C.groups[0], root);
    }

    // The composition, and each group inside it, is a frame of its own: its ground, and a world its camera moves, which
    // holds its elements and groups in order (the last on top). A group sits in its parent's world, so the parent's
    // camera moves it too. "fixed" elements stay on the frame: one listed before the world's elements sits behind them,
    // one listed after in front.
    function buildGroup(g: CompiledGroup, parent: HTMLElement) {
      const se = document.createElement('div');
      se.className = 'scene';
      // only the page's own composition names its groups and elements: hosts and checks find those, never a nested one's
      if (!depth && g.id) se.dataset.group = g.id;
      if (g.parent !== null) se.style.display = 'none';
      parent.appendChild(se);
      sceneEls.set(g.id, se);
      const world = document.createElement('div');
      world.className = 'world';
      se.appendChild(world);
      worldEls.set(g.id, world);
      const byId = new Map(g.layers.map((l) => [l.id, l]));
      for (const ch of g.children) {
        if (ch.group !== undefined) {
          buildGroup(groupOf(C, ch.group)!, world);
          continue;
        }
        const l = byId.get(ch.layer!)!;
        const e: LayerEl = document.createElement('div');
        if (l.type === 'component') {
          const mine = own.get(String(l.props.tag));
          // an unknown tag draws nothing (lint: component/unknown)
          e._c = document.createElement(mine?.name ?? 'div');
          // the element fills the layer's box (w × h) when it has one
          if (mine) {
            e._c.style.cssText = 'width:100%;height:100%';
            e.classList.add('own');
          }
          e.appendChild(e._c);
        }
        e.classList.add('layer', l.type);
        if (!depth) e.dataset.layer = l.id;
        if (l.type === 'composition') {
          // a nested composition draws into its own root; one that nests too deep (a cycle the server let through) is empty
          const child = C.nested?.[String(l.props.composition)];
          if (child && depth < 8) {
            const inner = document.createElement('div');
            inner.className = 'precomp';
            e.appendChild(inner);
            e._v = makeView(inner, child, depth + 1);
            subs.push(e._v);
          }
        }
        // a code layer: the author's page in a sandboxed frame (runtime/code.ts)
        if (l.type === 'code') e._code = new CodeFrame(e);
        // an html layer: a frozen piece of a website, filled once the stage loads (fillHtml)
        if (l.type === 'html') {
          const f = document.createElement('div');
          f.className = 'frozen';
          e.appendChild(f);
          if (l.props.src) e.dataset.src = String(l.props.src);
        }
        // a shape with a path draws it in SVG; one without is a box (fill, radius, stroke)
        if (l.type === 'shape' && l.props.d !== undefined) {
          const svg = document.createElementNS(SVG, 'svg');
          const path = document.createElementNS(SVG, 'path');
          path.setAttribute('pathLength', '1');
          svg.appendChild(path);
          e.appendChild(svg);
        }
        if (l.type === 'image' || l.type === 'video') {
          const img = document.createElement('img');
          if (l.type === 'image') img.src = local(String(l.props.src));
          e.appendChild(img);
        }
        if (!l.fixed) world.appendChild(e);
        else if (world.childElementCount) se.appendChild(e);
        else se.insertBefore(e, world);
        nodes.set(l.id, e);
      }
    }

    function paintUnits(e: LayerEl & { _units?: string }, l: CompiledLayer, text: string, lt: number) {
      const split = String(l.props.split);
      const key = split + '|' + text;
      if (e._units !== key) {
        e.replaceChildren(
          ...units(text, split).map((u) => {
            if (/^\s+$/.test(u)) return document.createTextNode(u);
            const span = document.createElement('span');
            span.className = 'unit';
            span.textContent = u;
            return span;
          }),
        );
        e._units = key;
      }
      const spans = e.querySelectorAll<HTMLSpanElement>(':scope > .unit');
      const delays = unitDelays(l.props, spans.length, C.tokens);
      let i = 0;
      for (const span of spans) {
        const q = layerProps(l, lt - delays[i], C, theme);
        const v = (k: string) => (q[k] === undefined ? MOTION_DEFAULTS[k] : Number(q[k]));
        span.style.opacity = String(clamp(v('char:opacity')));
        span.style.transform = `translateY(${v('char:y')}px) scale(${v('char:scale')})`;
        const b = v('char:blur');
        span.style.filter = b > 0.05 ? `blur(${b.toFixed(2)}px)` : '';
        // a weight wave: each unit's weight on the same curve, one after another (with font: flex it moves smoothly)
        span.style.fontWeight = q['char:fontWeight'] === undefined ? '' : String(Number(q['char:fontWeight']));
        i++;
      }
    }

    function cameraAt(scene: CompiledGroup, lt: number): Cam | null {
      if (!scene.camera) return null;
      const p = layerProps(scene.camera, lt, C, theme);
      return { x: +p.x, y: +p.y, zoom: +p.zoom || 1, focus: +p.focus || 0, aperture: +p.aperture || 0 };
    }

    // cadenced typing (layer.typing): characters land on their own beats and fade in over a few frames; the caret is
    // solid while typing and blinks once it waits. hold: true keeps the untyped rest's space.
    function paintTyping(e: LayerEl, l: CompiledLayer, p: Record<string, any>, full: string, lt: number) {
      const fps = C.meta.fps;
      const g = graphemes(full);
      const at = typeTimes(full, l.typing!, fps);
      e.replaceChildren();
      let solid = '';
      const flush = () => {
        if (solid) e.appendChild(document.createTextNode(solid));
        solid = '';
      };
      let shown = 0;
      g.forEach((ch, i) => {
        const a = clamp(((lt - at[i]) * fps) / TYPE_FADE_FRAMES);
        if (lt < at[i]) return;
        shown = i + 1;
        if (a >= 1) solid += ch;
        else {
          flush();
          const s = document.createElement('span');
          s.textContent = ch;
          s.style.opacity = String(Math.max(a, 0.15));
          e.appendChild(s);
        }
      });
      flush();
      const typing = shown > 0 && lt < at[g.length - 1] + 2 / fps;
      if (p.caret) {
        const c = document.createElement('span');
        c.className = 'caret';
        c.style.opacity = typing || Math.floor(lt * 2) % 2 === 0 ? '1' : '0';
        e.appendChild(c);
      }
      if (p.hold === true && shown < g.length) {
        const rest = document.createElement('span');
        rest.style.visibility = 'hidden';
        rest.textContent = g.slice(shown).join('');
        e.appendChild(rest);
      }
    }

    function paintLayer(e: LayerEl, l: CompiledLayer, p: Record<string, any>, lt: number, cam: Cam) {
      const bob = l.idle ? Math.sin(lt * Math.PI * 2 * 0.3 + l.id.length) * 6 : 0;
      const w = p.w || 0,
        h = p.h || 0;
      e.style.transform = `translate(${p.x}px,${p.y + bob}px) translate(-50%,-50%) rotate(${p.rotate || 0}deg) scale(${p.scale})`;
      e.style.opacity = String(clamp(p.opacity));
      // clip: the layer shows only inside a rounded box (clipX, clipY: its centre, clipW, clipH, clipR; world px), as a
      // ripple stays inside the button it spreads across. The box stays put while the layer itself moves or scales.
      if (p.clipW && p.clipH) {
        const s = p.scale || 1,
          lx = p.x - w / 2,
          ly = p.y - h / 2;
        const at = (v: number, c: number) => c + (v - c) / s;
        const top = at(p.clipY - p.clipH / 2, p.y) - ly,
          left = at(p.clipX - p.clipW / 2, p.x) - lx,
          right = lx + w - at(p.clipX + p.clipW / 2, p.x),
          bottom = ly + h - at(p.clipY + p.clipH / 2, p.y);
        e.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px round ${(p.clipR || 0) / s}px)`;
      } else e.style.clipPath = '';
      const gone = p.opacity <= 0.001 || p.scale <= 0.001;
      // a code layer stays in layout while it is invisible (see hideScene)
      if (l.type === 'code') e.style.visibility = gone ? 'hidden' : '';
      else e.style.display = gone ? 'none' : '';
      // depth: z orders layers; blur is screen pixels, plus depth-of-field blur away from the camera's focus
      const z = Number(p.z) || 0;
      e.style.zIndex = z ? String(Math.round(z * 100)) : '';
      const blur = (Number(p.blur) || 0) + (l.fixed ? 0 : cam.aperture * Math.abs(z - cam.focus));
      e.style.filter = blur > 0.05 ? `blur(${(blur / (l.fixed ? 1 : cam.zoom)).toFixed(2)}px)` : '';
      if (l.type === 'text') {
        const full = String(p.text ?? '');
        const shown = typedText(full, p.typed);
        const typing = shown.length < full.length && shown.length > 0;
        // caret: solid while typing, blinking (0.5 s on, 0.5 s off) while it waits
        const caretOn = p.caret && (typing || Math.floor(lt * 2) % 2 === 0);
        // a split line enters unit by unit; typing (typed, caret) writes it out instead
        if (l.typing) paintTyping(e, l, p, full, lt);
        else if (p.split && !p.caret && p.typed === undefined) paintUnits(e, l, full, lt);
        else if (p.caret || p.typed !== undefined) {
          // a line types out from its alignment (a centred line grows from the centre); "hold": true keeps the untyped
          // rest's space instead, so the typed part never moves
          e.replaceChildren(document.createTextNode(shown));
          if (p.caret) {
            const c = document.createElement('span');
            c.className = 'caret';
            c.style.opacity = caretOn ? '1' : '0';
            e.appendChild(c);
          }
          if (p.typed !== undefined && p.hold === true) {
            const rest = document.createElement('span');
            rest.style.visibility = 'hidden';
            rest.textContent = full.slice(shown.length);
            e.appendChild(rest);
          }
        } else e.textContent = full;
        if (!p.split || p.caret || p.typed !== undefined || l.typing) (e as LayerEl & { _units?: string })._units = undefined;
        e.style.letterSpacing = p.letterSpacing !== undefined ? `${p.letterSpacing}em` : '';
        // a font the stage does not bundle is a family name: a kept site's own face (meta.fonts), or one installed
        const font = String(p.font || 'sans');
        e.style.fontFamily = font in FONTS ? FONTS[font] : `"${font.replace(/"/g, '')}", 'Noto Sans SC', sans-serif`;
        e.style.fontSize = p.fontSize + 'px';
        e.style.fontWeight = String(p.fontWeight || 700);
        e.style.color = p.color;
        e.style.textAlign = p.align || 'center';
        if (w) {
          e.style.width = w + 'px';
          e.classList.toggle('wrap', !!p.wrap);
        }
      } else if ((l.type === 'shape' && !(e.firstElementChild instanceof SVGSVGElement)) || l.type === 'image' || l.type === 'video') {
        if (l.type === 'video') paintFootage(e, p, lt);
        e.style.width = w + 'px';
        e.style.height = h + 'px';
        e.style.background = p.fill || 'transparent';
        e.style.borderRadius = (p.radius || 0) + 'px';
        // an outline (a ring, a frame, a line drawing): stroke is its colour, strokeWidth its px, drawn inside the box
        e.style.boxSizing = 'border-box';
        e.style.border = p.stroke ? `${p.strokeWidth ?? 2}px solid ${p.stroke}` : '';
        if (p.shadow) e.style.boxShadow = '0 30px 80px -30px rgba(15,17,21,.35), 0 8px 24px -12px rgba(15,17,21,.18)';
      } else if (l.type === 'html') {
        // the piece keeps its own size and layout; w (when given) scales it, keeping its proportions
        const native = Number(e.dataset.w) || w;
        const k = w && native ? w / native : 1;
        const f = e.firstElementChild as HTMLElement;
        f.style.transform = k === 1 ? '' : `scale(${k})`;
        e.style.width = (w || native) + 'px';
        e.style.height = h ? h + 'px' : '';
        e.style.borderRadius = (p.radius || 0) + 'px';
        e.style.overflow = h ? 'hidden' : '';
        const blocks = (e as HTMLElement & { _blocks?: HTMLElement[] })._blocks ?? [];
        if (p.build !== undefined) {
          const gap = p.buildGap ?? 0.12;
          blocks.forEach((b, i) => {
            const q = Math.min(1, Math.max(0, (lt - p.build - i * gap) / 0.5));
            const eased = 1 - Math.pow(1 - q, 3);
            b.style.opacity = String(eased);
            b.style.translate = `0 ${(24 * (1 - eased)).toFixed(2)}px`;
          });
        }
      } else if (l.type === 'shape') {
        // the path keeps a length of 1, so draw / drawStart are dash lengths: what shows runs from drawStart to drawStart + draw
        e.style.width = w + 'px';
        e.style.height = h + 'px';
        const svg = e.firstElementChild as SVGSVGElement;
        svg.setAttribute('viewBox', `0 0 ${w || 1} ${h || 1}`);
        const path = svg.firstElementChild as SVGPathElement;
        if (path.getAttribute('d') !== String(p.d || '')) path.setAttribute('d', String(p.d || ''));
        path.setAttribute('fill', p.fill || 'none');
        path.setAttribute('stroke', p.stroke || 'none');
        path.setAttribute('stroke-width', String(p.strokeWidth ?? 8));
        const start = clamp(Number(p.drawStart) || 0);
        const len = p.draw === undefined ? 1 : clamp(Number(p.draw), 0, 1 - start);
        path.setAttribute('stroke-dasharray', len >= 1 ? 'none' : `${len} 2`);
        path.setAttribute('stroke-dashoffset', String(-start));
        path.style.visibility = len <= 0.0005 && (!p.fill || p.fill === 'none') ? 'hidden' : '';
      } else if (l.type === 'composition') {
        // a nested composition: drawn at its own size, fitted into the layer's box (contain, cover or fill), at its own time
        e.style.width = w + 'px';
        e.style.height = h + 'px';
        e.style.borderRadius = (p.radius || 0) + 'px';
        e.style.boxShadow = p.shadow ? '0 30px 80px -30px rgba(15,17,21,.35), 0 8px 24px -12px rgba(15,17,21,.18)' : '';
        const sub = e._v,
          inner = e.firstElementChild as HTMLDivElement | null;
        const ct = sub ? nestedTime(p, lt, sub.C) : null;
        if (!sub || !inner || ct === null) {
          if (inner) inner.style.display = 'none';
        } else {
          const W = sub.C.meta.width,
            H = sub.C.meta.height,
            fit = String(p.fit || 'contain');
          let sx = w / W,
            sy = h / H;
          if (fit === 'contain') sx = sy = Math.min(sx, sy);
          if (fit === 'cover') sx = sy = Math.max(sx, sy);
          inner.style.display = '';
          inner.style.transform = `translate(${(w - W * sx) / 2}px,${(h - H * sy) / 2}px) scale(${sx},${sy})`;
          sub.paint(ct);
        }
      } else if (l.type === 'code') {
        e.style.width = w + 'px';
        e.style.height = h + 'px';
        e.style.borderRadius = (p.radius || 0) + 'px';
        e.style.overflow = 'hidden';
        // its own time: from `start` (scene seconds), on whole frames
        const fps = C.meta.fps;
        const ms = (Math.round(Math.max(0, lt - (Number(p.start) || 0)) * fps) * 1000) / fps;
        const drive = ['seek', 'adapter', 'clock'].includes(String(p.drive)) ? (String(p.drive) as 'seek') : 'auto';
        pending.push(
          e._code!.show(
            String(p.html ?? ''),
            { fps, width: w, height: h, seed: Number(p.seed) || 1, drive, theme, colors: colorTokens() },
            // the web's stage frame has no address of its own (about:srcdoc): its media come inlined (web/src/serve.ts)
            /^https?:/.test(location.href) ? new URL('..', location.href).href : '',
            ms,
            params(p),
          ),
        );
      } else if (l.type === 'component' && own.has(String(p.tag))) {
        // renderAt gets every prop typed, defaults filled in and tokens resolved, no attributes
        const mine = own.get(String(p.tag))!;
        const ce = e._c!;
        if (w) e.style.width = w + 'px';
        if (h) e.style.height = h + 'px';
        const props: Record<string, unknown> = { ...mine.defaults, ...p.attrs };
        for (const k in p) if (k.startsWith('attr:')) props[k.slice(5)] = p[k];
        for (const k in props) props[k] = propValue(props[k], mine.props[k]?.type, C);
        const fps = C.meta.fps;
        try {
          const seed = Number(p.seed) || 1;
          // duration: how long the element is on screen, so a component can time its exit to land at its end
          ce.renderAt?.(lt, props, {
            ...componentCtx(),
            fps,
            frame: Math.round(lt * fps),
            width: w,
            height: h,
            duration: Math.max(0, l.end - l.start),
            seed,
            random: seeded(seed),
          });
        } catch (err) {
          componentError(String(p.tag), err);
        }
      }
    }

    // a video layer shows the still for its clip's frame (stage server /footage): clip time = in + (lt − start) × rate,
    // held on the first frame before start and on the last past the clip's end. A new still is waited for, so a render
    // never captures a frame whose footage has not arrived (renderFrame returns that wait).
    // motion blur, as a camera shutter draws it (After Effects' layer motion blur): the layer is smeared along the way
    // it moved while the shutter was open, so the faster it moves the longer the streak, and at rest it is sharp. The
    // shutter is open for motionBlur degrees of the frame (180 by default) ending on this frame; the streak is a
    // directional blur (an SVG Gaussian stretched along x and y) on top of any blur the layer already has.
    let defs: SVGSVGElement | null = null;
    function motionBlur(e: LayerEl, l: CompiledLayer, p: Record<string, any>, lt: number, cam: Cam) {
      const angle = l.motionBlur === true ? 180 : Number(l.motionBlur) || 0;
      const q = layerProps(l, lt - angle / 360 / C.meta.fps, C, theme);
      const k = (l.fixed ? 1 : cam.zoom) * 0.3; // a box of length L has a standard deviation of about 0.3 L
      const sx = Math.abs((Number(p.x) || 0) - (Number(q.x) || 0)) * k,
        sy = Math.abs((Number(p.y) || 0) - (Number(q.y) || 0)) * k;
      if (sx < 0.3 && sy < 0.3) return;
      if (!defs) {
        defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        defs.setAttribute('width', '0');
        defs.setAttribute('height', '0');
        defs.style.position = 'absolute';
        root.appendChild(defs);
      }
      const id = `mb-${depth}-${l.id}`.replace(/[^\w-]/g, '_');
      let f = defs.querySelector<SVGFilterElement>('#' + id);
      if (!f) {
        f = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
        f.id = id;
        // room for the streak: a fast small layer (one letter) smears many times its own size past its box
        f.setAttribute('x', '-400%');
        f.setAttribute('y', '-400%');
        f.setAttribute('width', '900%');
        f.setAttribute('height', '900%');
        f.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'feGaussianBlur'));
        defs.appendChild(f);
      }
      f.firstElementChild!.setAttribute('stdDeviation', `${sx.toFixed(2)} ${sy.toFixed(2)}`);
      e.style.filter = `url(#${id}) ${e.style.filter}`.trim();
    }

    function paintFootage(e: LayerEl, p: Record<string, any>, lt: number) {
      const fps = C.meta.fps;
      const t = (Number(p.in) || 0) + Math.max(0, lt - (Number(p.start) || 0)) * (p.rate === undefined ? 1 : Number(p.rate));
      // a clip handed in with the document (the web version's preview, which has no stage server) plays in a video element
      if (/^(data|blob):/.test(String(p.src))) return paintClip(e, p, t, fps);
      const img = e.firstElementChild as HTMLImageElement;
      const clip = clipSrc(String(p.src));
      const n = Math.floor(t * fps + 1e-6);
      img.style.objectFit = String(p.fit || 'cover');
      let cv = e.querySelector<HTMLCanvasElement>('canvas.footage');
      // playing: the frame decoded in the page, never a wrong one (a frame not ready yet keeps the picture as it is)
      const key = clip + '@' + fps;
      const dec = playing || scrubbing ? decoded.get(key) : undefined;
      // scrubbing, a clip whose decoder is still opening waits for it rather than asking for a still it will not need
      if (!dec && scrubbing && opening.has(key) && !stillsOnly.has(key)) return;
      if (dec) {
        if (!cv) {
          cv = document.createElement('canvas');
          cv.className = 'footage';
          e.appendChild(cv);
        }
        cv.style.objectFit = img.style.objectFit;
        const got = diag.span('footage.frame', () => dec.frame(n));
        // a layer whose frame is late keeps the latest one decoded before it, and says how late it is
        const painted = !!got && cv.dataset.n !== String(got.n);
        if (got && painted) {
          const f = got.frame;
          // drawn no larger than the layer needs (cover fills the box, so the larger of the two ratios)
          const k = Math.min(1, Math.max(e.offsetWidth / f.displayWidth, e.offsetHeight / f.displayHeight) || 1);
          const w = Math.max(1, Math.round(f.displayWidth * k)),
            h = Math.max(1, Math.round(f.displayHeight * k));
          diag.span('footage.draw', () => drawFrame(cv!, f, w, h));
          cv.dataset.n = String(got.n);
          cv.style.display = '';
          img.style.display = 'none';
        }
        if (got?.n !== n) held++;
        e.dispatchEvent(new CustomEvent('moga:frame', { bubbles: true, detail: { n: Number(cv.dataset.n ?? -1), target: n, painted } }));
        return;
      }
      // relative to runtime/stage.html, so it reaches the project the Studio serves under /p/<id>/ too
      const src = '../footage?src=' + encodeURIComponent(clip) + '&fps=' + fps + '&n=' + n;
      const st = (e._still ??= { want: img.getAttribute('src') ?? '', busy: false, waiters: [] });
      if (st.want !== src) {
        st.want = src;
        pending.push(new Promise((done) => st.waiters.push({ src, done })));
        if (!st.busy) showStills(e, st);
      } else if (!st.busy && cv && cv.style.display !== 'none' && !playing && img.complete) [cv.style.display, img.style.display] = ['none', ''];
    }

    // A still is loaded aside and put in when it has arrived, one at a time, the latest asked for next: while the
    // playhead is dragged the layer keeps showing the last still that arrived (a new src on every move would cancel
    // each load before it lands, and nothing would show until the pointer stops). A wait for a still the playhead
    // has already left ends when the one after it shows.
    async function showStills(e: LayerEl, st: Still) {
      st.busy = true;
      for (;;) {
        const want = st.want;
        const next = new Image();
        next.src = want;
        const ok = await next.decode().then(
          () => true,
          () => false,
        );
        const img = e.firstElementChild as HTMLImageElement;
        if (ok) {
          next.style.cssText = img.style.cssText;
          e.replaceChild(next, img);
          // after playing, the decoded picture stays up until the still for this frame is there
          const cv = e.querySelector<HTMLCanvasElement>('canvas.footage');
          if (cv && cv.style.display !== 'none') {
            if (playing || st.want !== want) next.style.display = 'none';
            else [cv.style.display, next.style.display] = ['none', ''];
          }
        }
        st.waiters = st.waiters.filter((w) => (w.src === st.want && st.want !== want ? true : (w.done(), false)));
        if (st.want === want) break;
      }
      st.busy = false;
    }

    const BLUR_SWAP = 40; // px at 1080p, the reference's peak defocus in a blur swap

    // a group with a code layer is hidden without taking it out of layout: a browser stops drawing a page in a frame
    // that is taken out (display: none) and shows it blank for a while when it comes back
    const coded = new Set(C.groups.filter((s) => s.layers.some((l) => l.type === 'code')).map((s) => s.id));
    function hideScene(id: string, se: HTMLDivElement) {
      if (coded.has(id)) se.style.visibility = 'hidden';
      else se.style.display = 'none';
    }

    // the group after this one, whose transition in is this one's way out
    const next = (g: CompiledGroup): CompiledGroup | undefined => {
      if (g.parent === null) return undefined;
      const sibs = C.groups
        .find((x) => x.id === g.parent)!
        .children.filter((x) => x.group !== undefined)
        .map((x) => x.group!);
      const id = sibs[sibs.indexOf(g.id) + 1];
      return id === undefined ? undefined : C.groups.find((x) => x.id === id);
    };
    // a moving shot's motion blur: a Gaussian stretched along x and y (an SVG filter), plus a round defocus `round`
    function sceneBlur(se: HTMLDivElement, id: string, sx: number, sy: number, round: number) {
      const keep = se.style.filter.replace(/url\(#tb-[^)]*\)\s*/g, '');
      if (sx < 0.3 && sy < 0.3 && round < 0.05) return void (se.style.filter = keep);
      if (!defs) {
        defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        defs.setAttribute('width', '0');
        defs.setAttribute('height', '0');
        defs.style.position = 'absolute';
        root.appendChild(defs);
      }
      const fid = `tb-${depth}-${id}`.replace(/[^\w-]/g, '_');
      let f = defs.querySelector<SVGFilterElement>('#' + fid);
      if (!f) {
        f = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
        f.id = fid;
        f.setAttribute('x', '-10%');
        f.setAttribute('y', '-10%');
        f.setAttribute('width', '120%');
        f.setAttribute('height', '120%');
        f.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'feGaussianBlur'));
        defs.appendChild(f);
      }
      f.firstElementChild!.setAttribute('stdDeviation', `${(sx + round).toFixed(2)} ${(sy + round).toFixed(2)}`);
      se.style.filter = `url(#${fid}) ${keep}`.trim();
    }

    function paint(t: number) {
      const live = groupsAt(C, t);
      const ids = new Set(live.map((x) => x.group.id));
      for (const [id, se] of sceneEls) if (!ids.has(id)) hideScene(id, se);
      live.forEach(({ group: scene, lt, pin, inType, pout, outType }) => {
        const se = sceneEls.get(scene.id)!;
        se.style.display = '';
        se.style.visibility = '';
        const W = C.meta.width;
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
          blur = ((BLUR_SWAP * C.meta.height) / 1080) * u * u;
          op = 1 - clamp((pout - 0.2) / 0.25);
        }
        if (inType === 'blur') {
          const u = clamp((pin - 0.55) / 0.45);
          blur = ((BLUR_SWAP * C.meta.height) / 1080) * Math.pow(1 - u, 3);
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
          blur = ((BLUR_SWAP * C.meta.height) / 1080) * u * u;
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
        se.style.filter =
          (blur > 0.05 && !swap ? `blur(${blur.toFixed(2)}px)` : '') +
          (glow > 0.001 ? ` contrast(${(1 - glow).toFixed(3)}) brightness(${(1 + glow).toFixed(3)})` : '');
        worldEls.get(scene.id)!.style.filter = blur > 0.05 && swap ? `blur(${blur.toFixed(2)}px)` : '';
        // iris: the next scene opens in a circle from the centre (radius to the far corner)
        let clip = inType === 'iris' && ki < 1 ? `circle(${(ki * Math.hypot(W, C.meta.height)) / 2}px at 50% 50%)` : '';
        // the slide-show family (PowerPoint, Keynote): the shots themselves move, with motion blur as they go
        const H = C.meta.height;
        const fps = C.meta.fps;
        const inDur = scene.transition?.dur || 0.001;
        const outDur = next(scene)?.transition?.dur || 0.001;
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
        se.style.clipPath = clip;
        se.style.webkitMaskImage = mask;
        se.style.maskImage = mask;
        se.style.zIndex = z;
        se.style.transformOrigin = origin;
        se.style.backfaceVisibility = hide;
        let zb = 0;
        if (outType === 'zoom-through') zb = ((24 * H) / 1080) * pout * pout;
        if (inType === 'zoom-through') zb = ((24 * H) / 1080) * Math.pow(1 - clamp((pin - 0.25) / 0.75), 2);
        sceneBlur(se, scene.id, mbx * 0.3, 0, zb);
        se.style.transform = tr;
        se.style.opacity = String(op);
        // the composition paints its ground; a group only the one it names
        se.style.background = scene.background
          ? resolve(scene.background, C.tokens, theme)
          : scene.parent === null
            ? resolve(C.meta.background || '{md.sys.color.surface}', C.tokens, theme)
            : '';
        const cam = cameraAt(scene, lt);
        // the camera puts world point (x, y) at the frame centre, zoomed
        worldEls.get(scene.id)!.style.transform =
          (drift ? `translateX(${drift}px) ` : '') +
          (cam ? `translate(${C.meta.width / 2}px,${C.meta.height / 2}px) scale(${cam.zoom}) translate(${-cam.x}px,${-cam.y}px)` : '');
        for (const l of scene.layers) {
          const e = nodes.get(l.id)!;
          // outside its own window it is gone (a code layer stays in layout, see hideScene)
          if (!layerLive(l, scene, t)) {
            if (l.type === 'code') e.style.visibility = 'hidden';
            else e.style.display = 'none';
            continue;
          }
          const own = t - l.start;
          const p = layerProps(l, own, C, theme);
          paintLayer(e, l, p, own, cam || NO_CAM);
          if (l.motionBlur) motionBlur(e, l, p, own, cam || NO_CAM);
        }
      });
    }

    build();
    return {
      C,
      paint,
      style() {
        cssVars();
        for (const s of subs) s.style();
      },
      clips: () => [
        ...layersOf(C)
          .filter((l) => l.type === 'video' && !/^(data|blob):/.test(String(l.props.src)))
          .map((l) => clipSrc(String(l.props.src)) + '@' + C.meta.fps),
        ...subs.flatMap((s) => s.clips()),
      ],
    };
  }

  // Playing on the stage's own clock: frame n is always t = n / fps, counted from when play began, so a slow frame
  // never stretches time; video layers decode their clips in the page while it plays (runtime/footage.ts).
  let playing = false;
  /** painting as the playhead is jumped or dragged (scrub): decoded frames, not stills */
  let scrubbing = false;
  let playGen = 0;
  /** video layers whose frame was not decoded yet in the last frame painted */
  let held = 0;
  const decoded = new Map<string, Footage>();
  const opening = new Map<string, Promise<Footage | null>>();
  /** Plays from time t; onFrame hears each frame painted, and the end (null). Resolves once the clock has started. */
  async function play(from: number, onFrame?: (t: number | null) => void) {
    pause();
    clearTimeout(idle);
    const gen = ++playGen;
    const fps = C.meta.fps;
    const n0 = Math.round(from * fps);
    // open every clip and decode its first frame before the clock starts, as a player buffers before it plays
    await Promise.all(
      [...new Set(view!.clips())].map(async (key) => {
        // a nested composition's clips decode at its own frame rate
        const at = key.lastIndexOf('@');
        const f = await openClip(key, at);
        if (f) decoded.set(key, f);
      }),
    );
    if (gen !== playGen) return;
    playing = true;
    // the first frame of every layer is decoded before the clock starts (at most a few seconds)
    for (let i = 0; i < 100 && gen === playGen; i++) {
      await renderFrame(n0 / fps);
      if (!held) break;
      await new Promise((r) => setTimeout(r, 30));
    }
    if (gen !== playGen) return;
    // with sound, the sound card's clock is the clock (what is heard is never ahead of or behind the picture);
    // without, or where the page may not play sound, the page's
    const heard = await startSounds(n0 / fps);
    if (gen !== playGen) return stopSounds();
    const t0 = performance.now();
    const elapsed = heard ?? (() => (performance.now() - t0) / 1000);
    let last = -1;
    const step = () => {
      if (gen !== playGen) return;
      const n = n0 + Math.max(0, Math.floor(elapsed() * fps));
      if (n >= C.frames) {
        pause();
        onFrame?.(null);
        return;
      }
      requestAnimationFrame(step);
      if (n !== last) {
        last = n;
        renderFrame(n / fps);
        onFrame?.(n / fps);
      }
    };
    requestAnimationFrame(step);
  }
  function openClip(key: string, at: number) {
    if (!opening.has(key))
      opening.set(
        key,
        Footage.open(key.slice(0, at), Number(key.slice(at + 1)))
          .then((f) => {
            // paused, a frame decoded is painted when it is the one waited for (or nearer to it than what shows)
            if (f) f.onFrame = () => scrubbing && !playing && repaintSoon();
            return f;
          })
          .catch(() => null),
      );
    return opening.get(key)!;
  }
  let repainting = false;
  // a stage left alone lets its decoders go, as after playing: counted from the last thing done, a clip opened or a
  // frame decoded, not from the jump (opening a long clip takes seconds)
  function keep() {
    clearTimeout(idle);
    idle = setTimeout(release, IDLE);
  }
  function repaintSoon() {
    if (repainting) return;
    repainting = true;
    requestAnimationFrame(() => {
      repainting = false;
      if (!scrubbing || playing) return;
      keep();
      renderFrame(lastT);
    });
  }
  /** Paints t paused, from decoded frames: the preview's playhead jumped or dragged (protocol.ts scrub). */
  /** clips the page cannot decode (another codec, no hardware decoder): their layers show stills, scrubbing too */
  const stillsOnly = new Set<string>();
  /**
   * Paints t from decoded frames, as scrub does, and resolves when every video layer shows its own frame (or its
   * still, for a clip the page cannot decode), or after `wait` ms: the preview's first frame of a composition, with
   * no still made for it (a 4K still takes ffmpeg a second, a decoder a tenth of that).
   */
  async function show(t: number, wait: number) {
    const keys = [...new Set(view!.clips())];
    scrub(t);
    const end = performance.now() + wait;
    const until = (ok: () => boolean) =>
      new Promise<void>((done) => {
        const tick = () => (ok() || performance.now() > end ? done() : setTimeout(tick, 8));
        tick();
      });
    await until(() => keys.every((k) => decoded.has(k) || stillsOnly.has(k)));
    if (keys.some((k) => stillsOnly.has(k))) {
      const first = renderFrame(lastT);
      if (first) await Promise.race([first, until(() => false)]);
    }
    await until(() => !repainting && held === 0);
  }
  function scrub(t: number) {
    if (playing) pause();
    scrubbing = true;
    keep();
    for (const key of new Set(view!.clips())) {
      if (decoded.has(key)) continue;
      const at = key.lastIndexOf('@');
      openClip(key, at).then((f) => {
        if (!scrubbing || !opening.get(key)) return;
        // a clip the page cannot decode shows its stills
        if (!f) stillsOnly.add(key);
        else if (!f.closed) decoded.set(key, f);
        keep();
        repaintSoon();
      });
    }
    renderFrame(t);
  }
  /** Stops playing; the stage settles on the still of the frame it was on. Returns that time. */
  function pause() {
    scrubbing = false;
    playGen++;
    stopSounds();
    clearTimeout(idle);
    if (decoded.size || opening.size) idle = setTimeout(release, IDLE);
    if (!playing) return lastT;
    playing = false;
    renderFrame(lastT);
    return lastT;
  }

  // The composition's sounds while it plays, mixed as a render mixes them (ops/render.ts mixSounds) for the stretch
  // from the playhead on: each starts at its `at`, from `in` seconds into its file, for `dur`, at `volume`, with
  // linear fades. Returns the time heard since the playhead (the sound card's clock, less its output latency), or
  // null when there is nothing to hear or the page may not play sound yet.
  let audio: AudioContext | null = null;
  const sounds = new Map<string, Promise<AudioBuffer | null>>();
  let voices: AudioBufferSourceNode[] = [];
  async function startSounds(from: number): Promise<(() => number) | null> {
    const list = C.meta.sounds ?? [];
    if (!list.length || typeof AudioContext === 'undefined') return null;
    audio ??= new AudioContext();
    const ctx = audio;
    await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
    if (ctx.state !== 'running') return null;
    const bufs = await Promise.all(
      list.map((x) => {
        if (!sounds.has(x.src))
          sounds.set(
            x.src,
            fetch(local(x.src))
              .then((r) => r.arrayBuffer())
              .then((b) => ctx.decodeAudioData(b))
              .catch(() => null),
          );
        return sounds.get(x.src)!;
      }),
    );
    // scheduled a little ahead, so every sound starts on the same sample
    const t0 = ctx.currentTime + 0.05;
    list.forEach((x, i) => {
      const buf = bufs[i];
      const at = (x.at ?? 0) - from;
      const skip = (x.in ?? 0) + Math.max(0, -at);
      const dur = Math.max(0, (x.dur ?? Infinity) - Math.max(0, -at));
      if (!buf || !(dur > 0) || skip >= buf.duration) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      const vol = x.gain ? 1 : (x.volume ?? 1);
      const start = t0 + Math.max(0, at);
      const len = Math.min(dur, buf.duration - skip);
      gain.gain.setValueAtTime(x.fadeIn ? 0 : vol, start);
      if (x.fadeIn) gain.gain.linearRampToValueAtTime(vol, start + x.fadeIn);
      if (x.fadeOut && Number.isFinite(dur)) {
        gain.gain.setValueAtTime(vol, start + Math.max(0, dur - x.fadeOut));
        gain.gain.linearRampToValueAtTime(0, start + dur);
      }
      src
        .connect(envelope(ctx, x, start, Math.max(0, -at)))
        .connect(gain)
        .connect(ctx.destination);
      src.start(start, skip, len);
      voices.push(src);
    });
    const late = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    return () => ctx.currentTime - t0 - late;
  }
  /** A keyframed volume (gain points) as a gain that follows it, from `off` seconds into the sound at `start`. */
  function envelope(ctx: BaseAudioContext, x: { gain?: [number, number][]; volume?: number }, start: number, off: number): GainNode {
    const g = ctx.createGain();
    g.gain.setValueAtTime(x.gain ? gainAt(x, off) : 1, start);
    for (const [t, v] of x.gain ?? []) if (t > off) g.gain.linearRampToValueAtTime(v, start + t - off);
    return g;
  }
  function stopSounds() {
    for (const v of voices) v.stop();
    voices = [];
  }

  const clips = new Map<string, Promise<string>>();
  // a clip that cannot play (a format the browser lacks, bytes that do not decode) fires `error` and never the event
  // waited for: the frame goes on without it rather than waiting forever
  const once = (v: HTMLVideoElement, ev: string) =>
    new Promise<void>((r) => {
      const done = () => {
        v.removeEventListener(ev, done);
        v.removeEventListener('error', done);
        r();
      };
      v.addEventListener(ev, done);
      v.addEventListener('error', done);
    });
  function paintClip(e: LayerEl, p: Record<string, any>, t: number, fps: number) {
    let v = e.firstElementChild as HTMLVideoElement;
    if (v.tagName !== 'VIDEO') {
      const nv = document.createElement('video');
      nv.muted = true;
      nv.playsInline = true;
      nv.preload = 'auto';
      nv.style.cssText = 'width:100%;height:100%;display:block;border-radius:inherit';
      e.replaceChild(nv, v);
      v = nv;
    }
    v.style.objectFit = String(p.fit || 'cover');
    const src = String(p.src);
    if (!clips.has(src)) clips.set(src, src.startsWith('blob:') ? Promise.resolve(src) : fetch(src).then(async (r) => URL.createObjectURL(await r.blob())));
    const el = v;
    pending.push(
      (async () => {
        const url = await clips.get(src)!;
        if (el.dataset.src !== src) {
          el.dataset.src = src;
          el.src = url;
          await once(el, 'loadeddata');
        }
        const at = Math.min(t, Math.max(0, el.duration - 1e-3));
        if (Math.abs(el.currentTime - at) > 0.5 / fps) {
          el.currentTime = at;
          await once(el, 'seeked');
        }
      })().catch(() => {}),
    );
  }

  function renderFrame(t: number): Promise<void> | void {
    lastT = t;
    pending = [];
    held = 0;
    diag.span('stage.paint', () => view!.paint(t));
    if (pending.length) return Promise.all(pending).then(() => {});
  }

  // Decoders, their frames and their bytes held after playing stops: a stage paused for a while lets them go (a
  // hardware decoder is the system's, and 4K frames are about 12 MB each); playing again opens them from the key frame.
  const IDLE = 2000;
  let idle: ReturnType<typeof setTimeout> | undefined;
  function release() {
    clearTimeout(idle);
    scrubbing = false;
    for (const f of decoded.values()) f.close();
    decoded.clear();
    opening.clear();
    stillsOnly.clear();
  }

  /** Loads a document and paints the frame shown. `wait` caps, in ms, how long that first frame waits for its video
   * clips: a host that shows the stage (the preview) says it has loaded then, and a clip that arrives late (a browser
   * that defers media in a background tab) paints when it lands. Renders leave it out and wait for every clip. */
  async function load(doc: Doc, tokens: TokenTree, { wait, live, at }: { wait?: number; live?: boolean; at?: number } = {}) {
    pause();
    const loading = playGen;
    // a clip may have changed on disk since it was opened; another composition's sounds are not this one's
    release();
    sounds.clear();
    const next = compile(doc, tokens);
    // the project's own components are defined before the build creates them (no wait when there are none, so the
    // page never paints the new document with the old view)
    if (next.doc.components) await loadComponents(next);
    else own.clear();
    C = next;
    theme = C.meta.theme || theme;
    view = makeView(stage, C);
    window.TOTAL = duration(C);
    window.FRAMES = C.frames;
    const docs = [C, ...Object.values(C.nested || {})];
    // a kept site's own fonts, then its frozen pieces
    for (const href of new Set(docs.flatMap((c) => c.meta.fonts ?? []))) {
      if (document.querySelector(`link[data-fonts="${href}"]`)) continue;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = local(href);
      link.dataset.fonts = href;
      const done = new Promise((r) => (link.onload = link.onerror = r));
      document.head.appendChild(link);
      await done;
    }
    await Promise.all([...stage.querySelectorAll<HTMLElement>('.layer.html[data-src]')].map((e) => fillHtml(e, e.dataset.src!)));
    const families = new Set(
      docs.flatMap((c) =>
        layersOf(c)
          .map((l) => String(l.props.font || 'sans'))
          .filter((f) => !(f in FONTS)),
      ),
    );
    // fonts are bundled (fontsource) so frames match on every machine; preload every glyph the doc uses,
    // otherwise unicode-range chunks load lazily mid-render and frames differ run to run
    const text = docs.flatMap((c) => layersOf(c).map((l) => String(l.props.text || '') + JSON.stringify(l.props.attrs || ''))).join('');
    await Promise.all(
      ['400', '500', '600', '700', '800'].flatMap((w) => [
        document.fonts.load(`${w} 40px Roboto`, text),
        document.fonts.load(`${w} 40px "Noto Sans SC"`, text),
        document.fonts.load(`${w} 40px "Google Sans Flex Variable"`, text),
      ]),
    );
    await Promise.all(
      ['400', '500'].flatMap((w) => [document.fonts.load(`${w} 40px "Noto Serif"`, text), document.fonts.load(`${w} 40px "JetBrains Mono"`, text)]),
    );
    await Promise.all([...families].flatMap((f) => ['400', '700'].map((w) => document.fonts.load(`${w} 40px "${f}"`, text).catch(() => []))));
    await document.fonts.ready;
    await Promise.all([...stage.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
    if (at !== undefined) lastT = Math.min(at, window.TOTAL);
    // the preview (live) shows its first frame as the playhead does when dragged: decoded in the page; unless
    // playing began while the document loaded, which paints it
    if (live) return playGen === loading ? show(lastT, wait ?? 3000) : undefined;
    const first = renderFrame(lastT);
    if (first) await (wait === undefined ? first : Promise.race([first, new Promise((r) => setTimeout(r, wait))]));
  }
  function setTheme(th: Theme) {
    theme = th;
    if (!view) return;
    view.style();
    renderFrame(lastT);
  }

  window.renderFrame = renderFrame;
  // frame-exact entry point for renders: frame n is always t = n / fps
  window.renderFrameIndex = (n: number) => renderFrame(n / C.meta.fps);
  // ?diag=1: the spans kept while it ran (runtime/diag.ts)
  if (diag.on) (window as unknown as { MOGA_DIAG: object }).MOGA_DIAG = { trace: diag.trace, summary: diag.summary };
  window.MOGA = {
    load,
    setTheme,
    play,
    pause,
    scrub,
    get compiled() {
      return C;
    },
    get theme() {
      return theme;
    },
  };

  // stand-alone mode: stage.html?composition=teaser | ?asset=botCard [&theme=dark] [&lang=en]  (served by moga serve)
  const q = new URLSearchParams(location.search);
  window.ready = (async () => {
    const asset = q.get('asset'),
      composition = q.get('composition');
    const key = asset ? 'asset=' + encodeURIComponent(asset) : composition ? 'composition=' + encodeURIComponent(composition) : null;
    if (!key) return;
    const lang = q.get('lang');
    const { doc, tokens } = (await fetch('../api/stage?' + key + (lang ? '&lang=' + encodeURIComponent(lang) : '')).then((r) => r.json())) as {
      doc: Doc;
      tokens: TokenTree;
    };
    const th = q.get('theme');
    if (th === 'light' || th === 'dark') doc.meta = { ...doc.meta, theme: th };
    await load(doc, tokens);
    if (q.get('t')) renderFrame(Number(q.get('t')));
  })();
}
