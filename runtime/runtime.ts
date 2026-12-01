// MOGA stage runtime: builds DOM from a compiled doc and paints any time t on demand.
// Protocol (shared with the promo render.cjs and the m3e-kit): window.ready, window.TOTAL, window.renderFrame(t).
// Frame-exact: window.FRAMES and window.renderFrameIndex(n).
// Component layers are m3e-kit custom elements (<m3e-button>…), loaded by stage.html from vendor/m3e-kit.
// Extras: window.MOGA.load(doc, tokens), .setTheme(). Render-level lint lives in inspect.ts, injected only by checks.
// Loaded as a module; the stage server strips the types (see protocol.ts for the window contract).
import { compile, layerProps, scenesAt, duration, clamp, resolve, unitDelays, MOTION_DEFAULTS, typeTimes, TYPE_FADE_FRAMES } from '../core/core.ts';
import type { CompiledScene } from '../core/types.ts';
import type { Compiled, CompiledLayer, Doc, TokenTree } from '../core/types.ts';
import './protocol.ts';
import { Footage } from './footage.ts';
const SVG = 'http://www.w3.org/2000/svg';

type LayerEl = HTMLDivElement & { _c?: HTMLElement & { renderAt?: (t: number) => void } };
type Theme = 'light' | 'dark';

{
  const stage = document.getElementById('stage') as HTMLDivElement;
  let C = null as unknown as Compiled,
    theme: Theme = 'light',
    nodes = new Map<string, LayerEl>(),
    sceneEls = new Map<string, HTMLDivElement>(),
    worldEls = new Map<string, HTMLDivElement>(),
    lastT = 0;

  const eIO = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

  function cssVars() {
    // m3e-kit components read --md-sys-* from its token stylesheet, selected by mode and seed
    stage.dataset.m3eMode = theme;
    stage.dataset.m3eSeed = C.meta.seed || 'classic-blue';
    // expose MOGA colour tokens as CSS variables too
    for (const [path, tok] of Object.entries(C.tokens)) {
      if (tok.type !== 'color') continue;
      stage.style.setProperty('--' + path.replace(/\./g, '-'), String(theme === 'dark' && tok.dark ? tok.dark : tok.value));
    }
  }

  function build() {
    stage.innerHTML = '';
    nodes = new Map();
    sceneEls = new Map();
    worldEls = new Map();
    const { width, height } = C.meta;
    stage.style.width = width + 'px';
    stage.style.height = height + 'px';
    cssVars();
    for (const s of C.scenes) {
      const se = document.createElement('div');
      se.className = 'scene';
      se.dataset.scene = s.id;
      se.style.display = 'none';
      stage.appendChild(se);
      sceneEls.set(s.id, se);
      // layers live in the scene's world, which the scene camera moves; "fixed" layers stay on the frame
      const world = document.createElement('div');
      world.className = 'world';
      se.appendChild(world);
      worldEls.set(s.id, world);
      for (const l of s.layers) {
        const e: LayerEl = document.createElement('div');
        if (l.type === 'component') {
          e._c = document.createElement(String(l.props.tag || 'div'));
          e.appendChild(e._c);
        }
        e.classList.add('layer', l.type);
        e.dataset.layer = l.id;
        if (l.type === 'html') {
          const f = document.createElement('div');
          f.className = 'frozen';
          e.appendChild(f);
        }
        if (l.type === 'shape') {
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
        // a fixed layer listed before the world's layers sits behind them, one listed after sits in front
        if (!l.fixed) world.appendChild(e);
        else if (world.childElementCount) se.appendChild(e);
        else se.insertBefore(e, world);
        nodes.set(s.id + '/' + l.id, e);
      }
    }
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
    e.dataset.h = String(parseFloat(root?.style.height || '') || 0);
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
  // [words] in brackets are the line's accent: drawn in its accent colour (a sentence in two tones, as "New [Payment] terms")
  function marked(text: string): { t: string; acc: boolean }[] {
    return text
      .split(/(\[[^\]]*\])/)
      .filter((x) => x !== '')
      .map((x) => (x.startsWith('[') && x.endsWith(']') ? { t: x.slice(1, -1), acc: true } : { t: x, acc: false }));
  }
  function paintUnits(e: LayerEl & { _units?: string }, l: CompiledLayer, text: string, lt: number, accent?: string) {
    const split = String(l.props.split);
    const key = split + '|' + text + '|' + accent;
    if (e._units !== key) {
      e.replaceChildren(
        ...marked(text).flatMap((m) =>
          units(m.t, split).map((u) => {
            if (/^\s+$/.test(u)) return document.createTextNode(u);
            const span = document.createElement('span');
            span.className = 'unit';
            span.textContent = u;
            if (m.acc && accent) span.style.color = accent;
            return span;
          }),
        ),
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

  type Cam = { x: number; y: number; zoom: number; focus: number; aperture: number };
  const NO_CAM: Cam = { x: 0, y: 0, zoom: 1, focus: 0, aperture: 0 };
  function cameraAt(scene: CompiledScene, lt: number): Cam | null {
    if (!scene.camera) return null;
    const p = layerProps(scene.camera, lt, C, theme);
    return { x: +p.x, y: +p.y, zoom: +p.zoom || 1, focus: +p.focus || 0, aperture: +p.aperture || 0 };
  }
  function cameraBlur(scene: CompiledScene, lt: number): number {
    const c1 = cameraAt(scene, lt);
    if (!c1) return 0;
    const k = Number(layerProps(scene.camera!, lt, C, theme).motionBlur) || 0;
    if (!k) return 0;
    const dt = 1 / C.meta.fps;
    const c0 = cameraAt(scene, Math.max(0, lt - dt))!;
    // screen speed: the pan as the frame sees it, plus the frame's corners moving under a zoom
    const pan = Math.hypot(c1.x - c0.x, c1.y - c0.y) * c1.zoom;
    const zoom = (Math.abs(Math.log(c1.zoom / c0.zoom)) * Math.hypot(C.meta.width, C.meta.height)) / 2;
    const v = (pan + zoom) / dt;
    return Math.min(16, (k * Math.max(0, v - 900)) / 1000);
  }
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
    // M3 Expressive's own face (bundled with m3e-kit): a variable font, so fontWeight can move smoothly from 1 to 1000
    flex: "'Google Sans Flex Variable', 'Noto Sans SC', sans-serif",
  };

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
    e.style.display = p.opacity <= 0.001 || p.scale <= 0.001 ? 'none' : '';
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
      else if (p.split && !p.caret && p.typed === undefined) paintUnits(e, l, full, lt, p.accent);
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
      } else if (full.includes('[')) {
        e.replaceChildren(
          ...marked(full).map((m) => {
            if (!m.acc) return document.createTextNode(m.t);
            const span = document.createElement('span');
            span.textContent = m.t;
            if (p.accent) span.style.color = p.accent;
            return span;
          }),
        );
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
    } else if (l.type === 'rect' || l.type === 'image' || l.type === 'video') {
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
      // the box is the scaled piece's own size, so x, y is its centre (the scaled content does not resize its box)
      const nativeH = Number(e.dataset.h) || 0;
      e.style.height = h ? h + 'px' : nativeH ? nativeH * k + 'px' : '';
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
    } else if (l.type === 'code') {
      e.style.width = (w || C.meta.width) + 'px';
      e.style.height = (h || C.meta.height) + 'px';
      const draw = (e as LayerEl & { _draw?: (t: number, p: Record<string, any>) => void })._draw;
      if (draw) draw(lt, p);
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
      path.style.visibility = len <= 0.0005 && !p.fill ? 'hidden' : '';
    } else if (l.type === 'component') {
      const ce = e._c!;
      for (const [k, v] of Object.entries(p.attrs || {})) ce.setAttribute(k, String(v));
      for (const k of Object.keys(p)) if (k.startsWith('attr:')) ce.setAttribute(k.slice(5), p[k]);
      if (ce.renderAt) ce.renderAt(lt);
    }
  }

  // a video layer shows the still for its clip's frame (stage server /footage): clip time = in + (lt − start) × rate,
  // held on the first frame before start and on the last past the clip's end. A new still is waited for, so a render
  // never captures a frame whose footage has not arrived (renderFrame returns that wait).
  let pending: Promise<void>[] = [];
  function paintFootage(e: LayerEl, p: Record<string, any>, lt: number) {
    const fps = C.meta.fps;
    const t = (Number(p.in) || 0) + Math.max(0, lt - (Number(p.start) || 0)) * (p.rate === undefined ? 1 : Number(p.rate));
    // a clip handed in with the document (the web version's preview, which has no stage server) plays in a video element
    if (/^(data|blob):/.test(String(p.src))) return paintClip(e, p, t, fps);
    const img = e.firstElementChild as HTMLImageElement;
    const clip = String(p.src).replace(/^\//, '');
    const n = Math.floor(t * fps + 1e-6);
    img.style.objectFit = String(p.fit || 'cover');
    let cv = e.querySelector<HTMLCanvasElement>('canvas.footage');
    // playing: the frame decoded in the page, never a wrong one (a frame not ready yet keeps the picture as it is)
    const dec = playing ? decoded.get(clip + '@' + fps) : undefined;
    if (dec) {
      if (!cv) {
        cv = document.createElement('canvas');
        cv.className = 'footage';
        e.appendChild(cv);
      }
      cv.style.objectFit = img.style.objectFit;
      const got = dec.frame(n);
      // a layer whose frame is late keeps the latest one decoded before it, and says how late it is
      const painted = !!got && cv.dataset.n !== String(got.n);
      if (got && painted) {
        const f = got.frame;
        // drawn no larger than the layer needs (cover fills the box, so the larger of the two ratios)
        const k = Math.min(1, Math.max(e.offsetWidth / f.displayWidth, e.offsetHeight / f.displayHeight) || 1);
        const w = Math.max(1, Math.round(f.displayWidth * k)),
          h = Math.max(1, Math.round(f.displayHeight * k));
        if (cv.width !== w || cv.height !== h) [cv.width, cv.height] = [w, h];
        cv.getContext('2d')!.drawImage(f, 0, 0, w, h);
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
    if (img.getAttribute('src') !== src) {
      img.src = src;
      const shown = img.decode().catch(() => {});
      pending.push(shown);
      // after playing, the decoded picture stays up until the still for this frame is there
      if (cv && cv.style.display !== 'none')
        shown.then(() => img.getAttribute('src') === src && !playing && ((cv!.style.display = 'none'), (img.style.display = '')));
    } else if (cv && cv.style.display !== 'none' && !playing && img.complete) [cv.style.display, img.style.display] = ['none', ''];
  }

  // Playing on the stage's own clock: frame n is always t = n / fps, counted from when play began, so a slow frame
  // never stretches time; video layers decode their clips in the page while it plays (runtime/footage.ts).
  let playing = false;
  let playGen = 0;
  /** video layers whose frame was not decoded yet in the last frame painted */
  let held = 0;
  const decoded = new Map<string, Footage>();
  const opening = new Map<string, Promise<Footage | null>>();
  function clipsIn(c: Compiled) {
    const out = new Set<string>();
    for (const s of c.scenes)
      for (const l of s.layers) if (l.type === 'video' && !/^(data|blob):/.test(String(l.props.src))) out.add(String(l.props.src).replace(/^\//, ''));
    return [...out];
  }
  /** Plays from time t; onFrame hears each frame painted, and the end (null). Resolves once the clock has started. */
  async function play(from: number, onFrame?: (t: number | null) => void) {
    pause();
    const gen = ++playGen;
    const fps = C.meta.fps;
    const n0 = Math.round(from * fps);
    // open every clip and decode its first frame before the clock starts, as a player buffers before it plays
    await Promise.all(
      clipsIn(C).map(async (clip) => {
        const key = clip + '@' + fps;
        if (!opening.has(key))
          opening.set(
            key,
            Footage.open(clip, fps).catch(() => null),
          );
        const f = await opening.get(key)!;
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
    const t0 = performance.now();
    let last = -1;
    const step = () => {
      if (gen !== playGen) return;
      const n = n0 + Math.floor(((performance.now() - t0) * fps) / 1000);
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
  /** Stops playing; the stage settles on the still of the frame it was on. Returns that time. */
  function pause() {
    playGen++;
    if (!playing) return lastT;
    playing = false;
    renderFrame(lastT);
    return lastT;
  }

  const clips = new Map<string, Promise<string>>();
  const once = (v: HTMLVideoElement, ev: string) => new Promise<void>((r) => v.addEventListener(ev, () => r(), { once: true }));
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

  const BLUR_SWAP = 40; // px at 1080p, the reference's peak defocus in a blur swap

  function renderFrame(t: number): Promise<void> | void {
    lastT = t;
    pending = [];
    held = 0;
    const live = scenesAt(C, t);
    const ids = new Set(live.map((x) => x.scene.id));
    for (const [id, se] of sceneEls) if (!ids.has(id)) se.style.display = 'none';
    live.forEach(({ scene, lt, pin, inType, pout, outType }) => {
      const se = sceneEls.get(scene.id)!;
      se.style.display = '';
      se.style.zIndex = String(scene.index);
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
      // motionBlur: a fast camera smears the world, motionBlur px per 1000 px/s of screen speed above 900 px/s
      const camBlur = cameraBlur(scene, lt);
      const worldBlur = (blur > 0.05 && swap ? blur : 0) + camBlur;
      worldEls.get(scene.id)!.style.filter = worldBlur > 0.05 ? `blur(${worldBlur.toFixed(2)}px)` : '';
      // iris: the next scene opens in a circle from the centre (radius to the far corner)
      se.style.clipPath = inType === 'iris' && ki < 1 ? `circle(${(ki * Math.hypot(W, C.meta.height)) / 2}px at 50% 50%)` : '';
      se.style.transform = tr;
      se.style.opacity = String(op);
      se.style.background = scene.background
        ? resolve(scene.background, C.tokens, theme)
        : resolve(C.meta.background || '{md.sys.color.surface}', C.tokens, theme);
      const cam = cameraAt(scene, lt);
      // the camera puts world point (x, y) at the frame centre, zoomed
      worldEls.get(scene.id)!.style.transform =
        (drift ? `translateX(${drift}px) ` : '') +
        (cam ? `translate(${C.meta.width / 2}px,${C.meta.height / 2}px) scale(${cam.zoom}) translate(${-cam.x}px,${-cam.y}px)` : '');
      for (const l of scene.layers) paintLayer(nodes.get(scene.id + '/' + l.id)!, l, layerProps(l, lt, C, theme), lt, cam || NO_CAM);
    });
    if (pending.length) return Promise.all(pending).then(() => {});
  }

  async function load(doc: Doc, tokens: TokenTree) {
    pause();
    // a clip may have changed on disk since it was opened
    for (const f of decoded.values()) f.close();
    decoded.clear();
    opening.clear();
    C = compile(doc, tokens);
    theme = C.meta.theme || theme;
    build();
    window.TOTAL = duration(C);
    window.FRAMES = C.frames;
    // a kept site's own fonts, then its frozen pieces
    for (const href of C.meta.fonts ?? []) {
      if (document.querySelector(`link[data-fonts="${href}"]`)) continue;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = local(href);
      link.dataset.fonts = href;
      const done = new Promise((r) => (link.onload = link.onerror = r));
      document.head.appendChild(link);
      await done;
    }
    // code layers: each module builds its drawing once, then draws any frame from its time
    await Promise.all(
      C.scenes.flatMap((s) =>
        s.layers
          .filter((l) => l.type === 'code' && l.props.src)
          .map(async (l) => {
            const e = nodes.get(s.id + '/' + l.id)! as LayerEl & { _draw?: (t: number, p: Record<string, any>) => void };
            const mod = await import(/* @vite-ignore */ local(String(l.props.src)));
            e.replaceChildren();
            e._draw = await mod.default(e, { w: Number(l.props.w) || C.meta.width, h: Number(l.props.h) || C.meta.height, props: l.props });
          }),
      ),
    );
    await Promise.all(
      C.scenes.flatMap((s) =>
        s.layers.filter((l) => l.type === 'html' && l.props.src).map((l) => fillHtml(nodes.get(s.id + '/' + l.id)!, String(l.props.src))),
      ),
    );
    const families = new Set(C.scenes.flatMap((s) => s.layers.map((l) => String(l.props.font || 'sans')).filter((f) => !(f in FONTS))));
    // fonts are bundled (fontsource) so frames match on every machine; preload every glyph the doc uses,
    // otherwise unicode-range chunks load lazily mid-render and frames differ run to run
    const text = C.scenes.flatMap((s) => s.layers.map((l) => String(l.props.text || '') + JSON.stringify(l.props.attrs || ''))).join('');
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
    await renderFrame(lastT);
  }
  function setTheme(th: Theme) {
    theme = th;
    cssVars();
    renderFrame(lastT);
  }

  window.renderFrame = renderFrame;
  // frame-exact entry point for renders: frame n is always t = n / fps
  window.renderFrameIndex = (n: number) => renderFrame(n / C.meta.fps);
  window.MOGA = {
    load,
    setTheme,
    play,
    pause,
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
