// The stage's host channel (DP2): an app that shows the stage in a web view (the MOGA desktop app) drives it with
// string messages and gets answers back. Nothing here runs in headless renders: it only listens.
//   → { type: "load", composition | asset, lang?, theme?, motion?, bakeScale?, previewScale?, version?, doc?, tokens?, flat?, seq? }
//     Inline doc/tokens avoid a stage server; flat is an export. The current load replies with loaded (duration, fps,
//     width, height) or error (message), echoing seq. A reference load instead takes reference and optional inline src;
//     its video uses the decoder clock, replying with time and ended.
//
//   → { type: "files", files: { <media/…>: dataUrl } }      the web version's media, once per page: kept as blob: URLs,
//                                                            which the media paths of every document loaded after name
//   → { type: "frame", t }                                   paints time t (and stops playing)
//   → { type: "play", t }                                    plays from t on the stage's clock   ← { type: "time", t } each
//                                                            frame painted, { type: "ended" } at the end
//   → { type: "pause" }                                      ← { type: "paused", t } the frame it stopped on
//   → { type: "theme", theme }                               light or dark
//   → { type: "volume", volume }                             how loud its sounds are heard, 0–1 (0: muted), at once;
//                                                            the app's listening volume, never in a render
//   → { type: "hit", t, region: { x, y, w, h }, to?, path? } ← { type: "hit", scene (the group on screen, "" for none), layers, boxes } (composition pixels):
//                                                            the layers the region picks at t (touched; whole, for one the
//                                                            drag began on: path [[x, y], …] as drawn from there), and where each is; with
//                                                            `to`, every layer in it on any frame from t to to (no boxes),
//                                                            the stage left on the frame it showed
//   → { type: "pick", x, y, hover? }                        ← { type: "pick", hover, scene, layers: [{ layer, box }] }
//                                                              every layer under the point, topmost first
//   → { type: "follow", picks: [{ scene, layer }] }        ← { type: "boxes", t, boxes: [{ scene, layer, box }] } now and
//                                                            after every frame drawn; while playing, each "time" carries
//                                                            the boxes too: where each followed layer is drawn (composition
//                                                            pixels), a layer not on screen left out; [] stops following
//   → { type: "tune", tune: { <element>: { <prop>: value } } | null }
//                                                            values tuned and not yet written, drawn in place of the
//                                                            document's own on the frame shown; kept over later loads
//                                                            until another tune (a load may carry `tune` too); null: the
//                                                            document's own again
//   → { type: "solo", layer | null, layers?, hidden? }      shows only that layer, or those layers (null / []: all of them
//                                                            again); hidden layers stay hidden either way
//   → { type: "near", layers, max?, t?, to? }               ← { type: "near", near: [{ element, scene, box, gap, t? }] }: what
//                                                            is drawn nearest to those layers on the frame shown, at t, or
//                                                            at t and to (smallest gap; t: its box's frame) (core/near.ts)
//   → { type: "drawn", t? }                                 ← { type: "drawn", drawn: [{ element, scene, box }] }: every layer
//                                                            and nested composition drawn on the frame shown (or at t)
//                                                          ← { type: "sound", voices, at } while playing where this frame may
//                                                            not start sound (an iPad: the tap was in the app): the app
//                                                            plays the voices on the clock started at `at` (Date.now(),
//                                                            runtime/sound.ts); { type: "sound", stop: true } ends them
//                                                          ← { type: "colors", colors: { [element]: [css colour, …] } } after
//                                                            every load and theme: each element's main colours from its
//                                                            props in the theme shown (core/element-colors.ts)
// Answers go through window.nsh.postMessage (NSH's web view) or, in a plain iframe, to the parent window.
import { prepareReference } from './reference.ts';
import './protocol.ts';
import * as diag from './diag.ts';
import { handSoundTo, hear, setVolume } from './sound.ts';
import { everyEl, onMounted } from './window-dom.ts';
import { onFrame, picks, touches, type Outline } from './region.ts';
import { groundsLast, nearestOver } from '../core/near.ts';
import { elementColors } from '../core/element-colors.ts';
import { quietMenu } from './quiet-menu.ts';
import { setMotionLevel } from './depth.ts';
import { reachedServer, served } from './footage.ts';
import { answered, askVia } from './app-fetch.ts';

type Msg = {
  selectable?: string[];
  type: string;
  /** "view": the whole frame's size in the web view's pixels (with `x`, `y`: its top left). */
  width?: number;
  height?: number;
  composition?: string;
  asset?: string;
  reference?: string;
  /** The reference's bytes, as a data: URL (the web, where the stage's frame has no origin to fetch from). */
  src?: string;
  /** "files": the web version's media by path, as data: URLs, kept as blob: URLs for the loads after it */
  files?: Record<string, string>;
  lang?: string;
  /** A commit: the composition or asset as it was then (a change seen before and after). */
  version?: string;
  /** With `version`: only this element as it was then, in the version `on` (one element before, the rest after). */
  unit?: string;
  on?: string;
  theme?: 'light' | 'dark';
  /** How the preview draws motion blur: full, fast or off (runtime/depth.ts). */
  motion?: string;
  /** The size its baked seconds are made at: one of BAKE_SCALES (core/bake-scale.ts, runtime/baked.ts). */
  bakeScale?: number;
  /** The live preview's backing buffer scale; flat exports always load without it. */
  previewScale?: number;
  /**
   * An export, which pictures frames one at a time instead of playing them: each layer is painted into the stage
   * instead of getting a compositing layer of its own. The same picture in a fraction of the memory (a phone's web view
   * is killed at around 1.5 GB), at no cost to a still frame; playing would repaint more each frame.
   */
  flat?: boolean;
  t?: number;
  /** A hit's or near's last frame: the layers in the region (or near the pick) on any frame from `t` to it. */
  to?: number;
  region?: { x: number; y: number; w: number; h: number };
  /** A hit's outline as drawn from where the drag began (composition pixels; `region` is its box): runtime/region.ts. */
  path?: Outline;
  x?: number;
  y?: number;
  hover?: boolean;
  layer?: string | null;
  layers?: string[];
  hidden?: string[];
  picks?: { scene: string; layer: string }[];
  /** near: how many to answer at most. */
  max?: number;
  /** The document and tokens, when the host has them (the web version); else they are fetched from the stage server. */
  doc?: any;
  /** A load's number, echoed in its answer so the host can tell a late answer to an older load. */
  seq?: number;
  tokens?: any;
  /** volume: how loud the sounds are heard, 0–1.5. */
  volume?: number;
  /** tune (and a load): values tuned and not yet written, by element and prop; null: none. */
  tune?: Record<string, Record<string, unknown>> | null;
};
type NshWindow = Window & { nsh?: { postMessage(data: string): void } };
/** The name web/src/stage.ts gives the stage frames it makes. */
const TAB_STAGE = 'moga-tab-stage';

let perfAt = 0;
const reply = (m: unknown) => {
  const s = JSON.stringify(m);
  const w = window as NshWindow;
  // a stage the web version's page made for itself (web/src/stage.ts names it): answer that page, even where NSH's
  // bridge is in every frame (an Android web view), which would carry the answer past it to the app
  if (window.name === TAB_STAGE && parent !== window) parent.postMessage(s, '*');
  else if (w.nsh) w.nsh.postMessage(s);
  else if (parent !== window) parent.postMessage(s, '*');
};

/** Every element's main colours, from its props with tokens in the theme shown: the Studio's dots after its names. */
function colorsNow() {
  const C = window.MOGA.compiled;
  const th = window.MOGA.theme;
  const token = (ref: string) => {
    const t = C.tokens[ref.slice(1, -1)];
    return t && (th === 'dark' && t.dark !== undefined ? t.dark : t.value);
  };
  const colors: Record<string, string[]> = {};
  for (const g of C.groups)
    for (const l of g.layers) {
      const c = elementColors(l, token);
      if (c.length) colors[l.id] = c;
    }
  return colors;
}

// the stage is drawn at composition size; in a host it fills the web view's width. On Android WebView an unscaled
// 1920 px #stage expands `innerWidth` up to 4× the WebView's own width while `clientWidth` stays the real width.
const viewWidth = () => document.documentElement.clientWidth || innerWidth;
/** Zoomed in, the web view is only the part of the frame that shows, so the page draws (and keeps pictures of) no more
 * than that: where the whole frame is in it (its top left and size, the view's pixels). Width 0: the frame fills the
 * view, as always. */
let view = { x: 0, y: 0, width: 0, height: 0 };
function fit() {
  // a reference video fills the frame's box, wherever that is
  if (video)
    video.style.cssText = view.width
      ? `position:fixed;left:${view.x}px;top:${view.y}px;width:${view.width}px;height:${view.height}px;object-fit:contain;background:#000`
      : 'position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;background:#000';
  const stage = document.getElementById('stage');
  if (!stage || !window.MOGA?.compiled) return;
  stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${scale()})`;
}
addEventListener('resize', fit);
visualViewport?.addEventListener('resize', fit);

/** How long (ms) a load waits for the video clips on the frame shown before it answers. */
const CLIP_WAIT = 3000;
let t = 0;
let solo: string[] = [];
let selectable: Set<string> | null = null;
const selectableHere = (id: string) => !selectable || selectable.has(id);
/** Inline compositions are frames in their own right, including the clear area around their contents. */
function groupTargets(k: number) {
  type Target = { layer: string; scene: string; box: Box; el: HTMLElement };
  const found: Target[] = [];
  if (!selectable) return found;
  const groups = window.MOGA.compiled.groups;
  const byId = new Map(groups.map((g) => [g.id, g]));
  function target(id: string): Target | null {
    const g = byId.get(id);
    if (!g) return null;
    const el = document.querySelector<HTMLElement>(`[data-group="${CSS.escape(id)}"]`);
    if (el) {
      const box = visible(el) && drawnBox(el, k);
      return box ? { layer: id, scene: g.parent ?? '', box, el } : null;
    }
    if (!g.shared) return null;
    // A shared depth space has no frame node. Its visible children supply its bounds.
    const parts = g.children.flatMap((ch) => {
      if (ch.group !== undefined) {
        const part = target(ch.group);
        return part ? [part] : [];
      }
      if (!ch.layer || hidden.includes(ch.layer)) return [];
      const el = document.querySelector<HTMLElement>(`[data-layer="${CSS.escape(ch.layer)}"]`);
      const box = el && visible(el) && drawnBox(el, k);
      return box && el ? [{ el, box }] : [];
    });
    if (!parts.length) return null;
    const x = Math.min(...parts.map((p) => p.box.x)),
      y = Math.min(...parts.map((p) => p.box.y));
    return {
      layer: id,
      scene: g.parent ?? '',
      el: parts[parts.length - 1]!.el,
      box: { x, y, w: Math.max(...parts.map((p) => p.box.x + p.box.w)) - x, h: Math.max(...parts.map((p) => p.box.y + p.box.h)) - y },
    };
  }
  for (const g of groups) {
    if (!selectable.has(g.id) || soloedOut(g.id)) continue;
    const hit = target(g.id);
    if (hit) found.push(hit);
  }
  return found;
}
let hidden: string[] = [];
/** Values tuned in the Studio, not yet written (runtime tune): kept over loads until the Studio takes them back. */
let tuned: Record<string, Record<string, unknown>> | null = null;
/** Loads under way: a tune then waits for the load's own first paint (the document it replaces is not drawn again). */
// Keep the current load ticket, not a count of stale preparation that may never finish.
let loadGen = 0,
  loading = -1;
let referenceLoad: AbortController | undefined;
const scale = () => (view.width || viewWidth()) / window.MOGA.compiled.meta.width;
/** Whether a nested composition shows nothing at the time shown: past its end (no loop or hold) its box stays laid out
 * but its picture is gone (runtime.ts hides its `.precomp`), so picking, nearby and outlines never find it there. */
function ended(l: HTMLElement) {
  if (!l.classList.contains('composition')) return false;
  const inner = l.querySelector<HTMLElement>(':scope > .precomp');
  return !inner || inner.style.display === 'none';
}
const visible = (l: HTMLElement) => {
  if (ended(l)) return false;
  const b = l.getBoundingClientRect();
  return b.width > 0 && b.height > 0 && getComputedStyle(l).opacity !== '0' && getComputedStyle(l).visibility !== 'hidden';
};
type Box = { x: number; y: number; w: number; h: number };
/** Past this many parts, a component's drawing is not walked: its box stands for it. */
const INK_PARTS = 400;
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'image', 'use']);
/** What a component or a nested composition draws inside its box (screen pixels): the union of its parts that paint
 * (a fill, a border, a shadow, a picture, a shape, words), into its shadow root too. A chart's bar that grows inside a
 * box that stays put, or a card that scales inside it, is framed as drawn. Null when nothing shows or it is too big
 * to walk. */
function ink(root: HTMLElement) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    seen = 0;
  const add = (r: DOMRect) => {
    if (r.width < 0.5 && r.height < 0.5) return;
    x0 = Math.min(x0, r.left);
    y0 = Math.min(y0, r.top);
    x1 = Math.max(x1, r.right);
    y1 = Math.max(y1, r.bottom);
  };
  const walk = (n: Element): boolean => {
    if (++seen > INK_PARTS) return false;
    const tag = n.tagName.toLowerCase();
    if (tag === 'style' || tag === 'script' || tag === 'template') return true;
    const cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return true;
    if (n instanceof SVGElement) {
      if (SHAPES.has(tag)) return (add(n.getBoundingClientRect()), true);
    } else if (
      tag === 'img' ||
      tag === 'video' ||
      tag === 'canvas' ||
      tag === 'iframe' ||
      !/^(transparent|rgba\(.*,\s*0\))$/.test(cs.backgroundColor) ||
      cs.backgroundImage !== 'none' ||
      cs.boxShadow !== 'none' ||
      parseFloat(cs.borderTopWidth) + parseFloat(cs.borderRightWidth) + parseFloat(cs.borderBottomWidth) + parseFloat(cs.borderLeftWidth) > 0
    )
      add(n.getBoundingClientRect());
    for (const c of n.childNodes)
      if (c.nodeType === Node.TEXT_NODE && c.textContent?.trim()) {
        const range = document.createRange();
        range.selectNodeContents(c);
        add(range.getBoundingClientRect());
      }
    for (const c of [...n.children, ...(n.shadowRoot ? n.shadowRoot.children : [])]) if (!walk(c)) return false;
    return true;
  };
  for (const c of [...root.children, ...(root.shadowRoot ? root.shadowRoot.children : [])]) if (!walk(c)) return null;
  return x1 > x0 && y1 > y0 ? { L: x0, T: y0, R: x1, B: y1 } : null;
}
/** Whether an element makes a stacking context of its own: its children are painted in it, as a block, at its z-index. */
function stacks(e: HTMLElement, cs: CSSStyleDeclaration) {
  return (
    (cs.position !== 'static' && cs.zIndex !== 'auto') ||
    Number(cs.opacity) < 1 ||
    cs.transform !== 'none' ||
    cs.filter !== 'none' ||
    cs.clipPath !== 'none' ||
    cs.mixBlendMode !== 'normal' ||
    cs.isolation === 'isolate' ||
    e.id === 'stage'
  );
}
/** From the stage down to `e`: each element that orders `e` among its neighbours (its stacking contexts, then `e`). */
function stackPath(e: HTMLElement) {
  const out: HTMLElement[] = [e];
  for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) if (stacks(n, getComputedStyle(n))) out.unshift(n);
  return out;
}
const zOf = (e: HTMLElement) => parseInt(getComputedStyle(e).zIndex) || 0;
/**
 * Which of two elements the stage paints over the other, as the browser stacks them: below the stacking context they
 * share, the one whose context (or itself) has the higher z-index (in a depth space, the nearer: runtime/depth.ts),
 * else the one later in the page. Negative: `a` is behind.
 */
function paintOrder(a: HTMLElement, b: HTMLElement) {
  const pa = stackPath(a),
    pb = stackPath(b);
  let i = 0;
  while (i < pa.length - 1 && i < pb.length - 1 && pa[i] === pb[i]) i++;
  const x = pa[i]!,
    y = pb[i]!;
  if (x !== y) {
    const d = zOf(x) - zOf(y);
    if (d) return d;
  }
  if (a.contains(b)) return -1;
  if (b.contains(a)) return 1;
  return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}
/** Elements with something attached, back to front, so what is drawn over them for each (a box, its name) stacks as they do. */
function backToFront<T>(items: T[], el: (x: T) => HTMLElement) {
  return items.sort((p, q) => paintOrder(el(p), el(q)));
}

/**
 * Where a layer is drawn on the frame shown, in composition pixels: its box as moved, scaled and turned, narrowed to
 * what shows of it (its own clip, as a bar grows by its clip; a clipping box around it), and for a component or a
 * nested composition what it draws in that box. So an outline frames the element itself as it changes, not only as
 * it moves. Null when nothing of it shows.
 */
function drawnBox(l: HTMLElement, k: number): Box | null {
  if (ended(l)) return null;
  const r = l.getBoundingClientRect();
  let L = r.left,
    T = r.top,
    R = r.right,
    B = r.bottom;
  if (l.classList.contains('component') || (l.classList.contains('composition') && !selectable?.has(l.dataset.layer ?? ''))) {
    const d = ink(l);
    // a nested composition shows nothing outside its box (it hides what a crop or cover leaves out)
    const own = l.classList.contains('composition');
    const c = d && own ? { L: Math.max(d.L, L), T: Math.max(d.T, T), R: Math.min(d.R, R), B: Math.min(d.B, B) } : d;
    if (c && c.R > c.L && c.B > c.T) ({ L, T, R, B } = c);
  }
  // its clip: inset(top right bottom left) in its own pixels, scaled as the layer is
  const clip = /^inset\(([^)]*?)(?:\s+round[^)]*)?\)$/.exec(l.style.clipPath || '');
  if (clip && l.offsetWidth && l.offsetHeight) {
    const v = clip[1]!.trim().split(/\s+/).map(parseFloat);
    const [ct, cr, cb, cl] = [v[0] ?? 0, v[1] ?? v[0] ?? 0, v[2] ?? v[0] ?? 0, v[3] ?? v[1] ?? v[0] ?? 0];
    const sx = r.width / l.offsetWidth,
      sy = r.height / l.offsetHeight;
    L = Math.max(L, r.left + cl * sx);
    T = Math.max(T, r.top + ct * sy);
    R = Math.min(R, r.right - cr * sx);
    B = Math.min(B, r.bottom - cb * sy);
  }
  // a clipping box around it (a nested composition's frame, a group's) cuts away what it does not show
  for (let n = l.parentElement; n && n.id !== 'stage'; n = n.parentElement) {
    if (getComputedStyle(n).overflow === 'visible') continue;
    const c = n.getBoundingClientRect();
    L = Math.max(L, c.left);
    T = Math.max(T, c.top);
    R = Math.min(R, c.right);
    B = Math.min(B, c.bottom);
  }
  if (R - L < 0.5 || B - T < 0.5) return null;
  return { x: (L - view.x) / k, y: (T - view.y) / k, w: (R - L) / k, h: (B - T) / k };
}
/** Whether a layer is left out of what is drawn (a layer's tab draws only its element; the eye hides one): picking
 * never finds it, whatever the frame's own styles say just now. */
/** What a card names an element by besides its name (the selection toolbar's): the words a text draws, and the size
 * of the picture an image shows. */
function aboutOf(l: HTMLElement): { text?: string; size?: [number, number] } {
  const img = l.querySelector('img');
  if (img?.naturalWidth) return { size: [img.naturalWidth, img.naturalHeight] };
  if (l.querySelector('video, canvas, svg image')) return {};
  const text = (l.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text ? { text: text.slice(0, 80) } : {};
}
/** Every element drawn on the frame shown (in a nested composition that shows), with its box and where it is. */
function drawnNow() {
  const k = scale();
  const drawn: { element: string; scene: string; box: Box; text?: string; size?: [number, number] }[] = [];
  for (const l of document.querySelectorAll<HTMLElement>('[data-layer]')) {
    const name = l.dataset.layer;
    if (!name || !selectableHere(name) || soloedOut(name) || !visible(l) || drawn.some((d) => d.element === name)) continue;
    if (l.closest<HTMLElement>('.scene')?.style.display === 'none') continue;
    const box = drawnBox(l, k);
    if (box) drawn.push({ element: name, scene: l.closest<HTMLElement>('[data-group]')?.dataset.group ?? '', box, ...aboutOf(l) });
  }
  for (const g of groupTargets(k)) drawn.push({ element: g.layer, scene: g.scene, box: g.box });
  return drawn;
}
/** What `read` finds on the frames a message is about: the frame shown, the one at `t`, or with `to` those two ends
 * alone (a note's stretch is about its picked elements over all of it: only its ends are worth measuring nearness on),
 * then back to the frame on screen. */
function atFrames<T>(m: Msg, read: () => T): { times: number[]; frames: T[] } {
  if (typeof m.t !== 'number') return { times: [t], frames: [read()] };
  const from = m.t;
  const to = typeof m.to === 'number' && m.to > from ? m.to : from;
  const times = to > from ? [from, to] : [from];
  if (times.length === 1 && Math.abs(from - t) < 1e-6) return { times, frames: [read()] };
  const frames = times.map((at) => (window.renderFrame(at), read()));
  window.renderFrame(t);
  return { times, frames };
}
const soloedOut = (name: string) => (solo.length > 0 && !solo.includes(name)) || hidden.includes(name);
function applySolo() {
  for (const l of everyEl<HTMLElement>('[data-layer]')) soloOne(l);
  // an adjustment element left out grades nothing, so an element shown alone shows its own colours (After Effects' solo)
  window.MOGA?.ungrade(solo.length || hidden.length ? soloedOut : null);
}
function soloOne(l: HTMLElement) {
  if (l.dataset.layer !== undefined) l.style.visibility = soloedOut(l.dataset.layer) ? 'hidden' : '';
}
// a text or a shape built as its time first comes takes the solo set too
onMounted(soloOne);

// The web version's media, handed over once per page as files (the frame has no origin to fetch from): each a data:
// URL in its message, turned here into a blob: URL that the document's paths name from then on, so a load carries no
// bytes. A file handed again (new bytes) gets a new URL and the old one is let go.
const files = new Map<string, string>();
let filesIn: Promise<unknown> = Promise.resolve();
function takeFiles(handed: Record<string, string>) {
  const all = Object.entries(handed ?? {}).map(async ([rel, data]) => {
    const url = URL.createObjectURL(await (await fetch(data)).blob());
    const had = files.get(rel);
    if (had) URL.revokeObjectURL(had);
    files.set(rel, url);
  });
  // a file that does not come shows as a missing one; the loads after it still go
  filesIn = Promise.all([filesIn, ...all.map((p) => p.catch(() => {}))]);
}
/** A blob: URL the reference made for itself (one for a handed file stays: the file map owns it). */
const ownUrl = (u: string) => u.startsWith('blob:') && ![...files.values()].includes(u);
/** A document with each media/… path it names (as /media/…, media/… or ./media/…) that was handed over as its blob: URL. */
function withFiles<T>(v: T): T {
  if (!files.size) return v;
  const walk = (x: unknown): unknown => {
    if (typeof x === 'string') {
      const m = /^\.?\/?(media\/.+)$/.exec(x);
      return (m && files.get(m[1]!)) || x;
    }
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]));
    return x;
  };
  return walk(v) as T;
}
// a reference video, shown in place of the stage: frames are its own, picking finds no layers
let video: HTMLVideoElement | null = null;
/** Stops the reference's sound following the listening volume. */
let unhear = () => {};
function showVideo(on: boolean) {
  const stage = document.getElementById('stage');
  if (stage) stage.style.visibility = on ? 'hidden' : '';
  if (!on && video) {
    if (ownUrl(video.src)) URL.revokeObjectURL(video.src);
    unhear();
    video.pause();
    video.remove();
    video = null;
  }
}
async function loadReference(ref: string, signal: AbortSignal, src?: string, seq?: number) {
  const clip = await prepareReference(ref, src, signal, filesIn, files, ownUrl, () => {
    showVideo(true);
    if (!video) {
      video = Object.assign(document.createElement('video'), { playsInline: true, preload: 'auto' });
      unhear = hear(video);
    }
    fit();
    document.body.appendChild(video);
    return video;
  });
  if (!clip || signal.aborted || video !== clip) return;
  clip.currentTime = Math.min(t, clip.duration);
  reply({ type: 'loaded', duration: clip.duration, fps: 30, width: clip.videoWidth, height: clip.videoHeight, seq });
}
// Scrubbing sends a frame per pointer move. Like WeftCut's scrub coalescer, only the latest time counts: the stage
// draws it once on the next animation frame, and a video seeks again only after the seek in flight has landed.
// It paints with decoded frames at once, without waiting for stills (protocol.ts scrub).
let drawing = false;
function draw() {
  drawing = false;
  if (!window.MOGA?.compiled) return;
  window.MOGA.scrub(t);
  applySolo();
  if (follow.length) sendBoxes();
  // drawn: the Studio may ask the next (where this page shares its thread, it asks one at a time: frame-owed.ts)
  reply({ type: 'shown', t });
}
function sendBoxes() {
  const boxes = followed();
  sent = JSON.stringify(boxes);
  reply({ type: 'boxes', t, boxes });
}
/** The boxes last sent, and whether the stage is playing (each "time" carries them then). */
let sent = '';
let running = false;
/** When play was asked for, and when the playing clock last drew a frame (ms; the heartbeat below). */
let playAskedAt = 0,
  drewAt = 0;
// the stage's heartbeat while it plays (#679), from a timer of its own, not from the frames it draws: `start` while it
// has not drawn a frame since play was asked for (opening clips, the first frame, sounds), `run` once it has, with how
// long since the clock last drew; a page that stopped answering sends none, which the Studio tells apart
setInterval(() => {
  if (!running) return;
  const now = performance.now();
  const started = drewAt > playAskedAt;
  reply({ type: 'beat', phase: started ? 'run' : 'start', ms: Math.round(now - playAskedAt), step: started ? Math.round(now - drewAt) : 0 });
}, 1000);
// A followed element can change shape with no new frame asked for: a transition or an animation of its own, a
// picture or a font that lands, a component that settles. While the stage holds a frame, the boxes are looked at
// again every few animation frames and sent when they changed, so the outline keeps framing the element.
const WATCH_EVERY = 4;
let tick = 0;
function watch() {
  requestAnimationFrame(watch);
  if (!follow.length || running || drawing || video || !window.MOGA?.compiled || ++tick % WATCH_EVERY) return;
  if (JSON.stringify(followed()) !== sent) sendBoxes();
}
// a stage the tab renders with (web/src/stage.ts) shows no picked layers, and a frame it asks for every frame would keep
// each picture waiting on one (web/src/stage-capture.ts)
if (window.name !== TAB_STAGE) requestAnimationFrame(watch);

// the layers picked in the app: where each is drawn on the frame shown, so its outline follows it through time
let follow: { scene: string; layer: string }[] = [];
function followed() {
  if (video) return [];
  const k = scale();
  const out: { scene: string; layer: string; box: Box; el: HTMLElement }[] = [];
  const groupBoxes = follow.length ? groupTargets(k) : [];
  for (const p of follow) {
    // element ids are unique in a composition; p.scene (its group) is kept for the caller
    const group = groupBoxes.find((g) => g.layer === p.layer);
    if (group) {
      out.push({ ...group, scene: p.scene });
      continue;
    }
    const l = document.querySelector<HTMLElement>(`[data-layer="${CSS.escape(p.layer)}"],[data-group="${CSS.escape(p.layer)}"]`);
    if (l?.closest<HTMLElement>('.scene')?.style.display === 'none') continue;
    if (!l || !visible(l)) continue;
    const box = drawnBox(l, k);
    if (box) out.push({ ...p, box, el: l });
  }
  // back to front: the outline of an element in front, and its name, are drawn over those behind it
  return backToFront(out, (o) => o.el).map((o) => ({ scene: o.scene, layer: o.layer, box: o.box }));
}
function drawSoon() {
  if (drawing) return;
  drawing = true;
  requestAnimationFrame(() => drawing && draw());
}
function seekVideo() {
  const v = video;
  // playing, the video keeps its own time: a seek asked for before it started has nothing left to land
  if (!v || !v.paused) return;
  if (v.seeking) return v.addEventListener('seeked', seekVideo, { once: true });
  const to = Math.min(t, v.duration || t);
  if (Math.abs(v.currentTime - to) < 1e-3) return;
  v.addEventListener('seeked', seekVideo, { once: true });
  v.currentTime = to;
}

/** Plays the reference from t as any video plays (decoded and timed by the browser, never seeked frame by frame), and
 * says each frame's time, so the playhead follows it as it follows a composition. */
function playVideo(from: number) {
  const v = video!;
  t = Math.min(from, v.duration || from);
  if (Math.abs(v.currentTime - t) >= 1e-3) v.currentTime = t;
  const tick = () => {
    if (video !== v || v.paused) return;
    if (v.currentTime !== t) reply({ type: 'time', t: (t = v.currentTime) });
    requestAnimationFrame(tick);
  };
  v.onended = () => video === v && reply({ type: 'ended' });
  unhear = hear(v);
  const failed = (e: Error) => reply({ type: 'error', message: `cannot play: ${e.message}` });
  v.play().then(tick, (e: Error) => {
    // a page that may not start sound (no tap in it) still plays the picture: muted, until the next play
    if (e.name !== 'NotAllowedError' || v.muted) return failed(e);
    v.muted = true;
    v.play().then(tick, failed);
  });
}
async function handle(m: Msg) {
  if (m.type === 'volume' && typeof m.volume === 'number') return setVolume(m.volume);
  if (m.type === 'files') return takeFiles(m.files ?? {});
  if (m.type === 'fetched') return answered(m as unknown as { id: number; status: number; data?: string });
  // Accept the scale when its message arrives. A later resize wins while a document is in flight.
  if ((m.type === 'view' || m.type === 'load') && m.bakeScale !== undefined) window.MOGA.setBakeScale(m.bakeScale);
  const ticket = m.type === 'load' ? ++loadGen : loadGen;
  if (m.type === 'load') {
    referenceLoad?.abort();
    if (m.reference) {
      const controller = new AbortController();
      referenceLoad = controller;
      try {
        await loadReference(m.reference, controller.signal, m.src, m.seq);
      } finally {
        if (referenceLoad === controller) referenceLoad = undefined;
      }
      return;
    }
  }
  if (video && m.type === 'play' && typeof m.t === 'number') return playVideo(m.t);
  if (video && m.type === 'pause') {
    video.pause();
    return reply({ type: 'paused', t: (t = video.currentTime) });
  }
  if (video && m.type === 'frame' && typeof m.t === 'number') {
    video.pause();
    t = m.t;
    seekVideo();
    return;
  }
  // what is under a point or a region is read off the latest frame
  if (drawing && (m.type === 'pick' || m.type === 'hit' || m.type === 'near' || m.type === 'drawn')) draw();
  if (video && m.type === 'near') return reply({ type: 'near', near: [] });
  if (video && m.type === 'drawn') return reply({ type: 'drawn', drawn: [] });
  if (video && (m.type === 'pick' || m.type === 'hit'))
    return reply(m.type === 'pick' ? { type: 'pick', hover: !!m.hover, scene: '', layers: [] } : { type: 'hit', scene: '', layers: [] });
  // where the frame is in this page: it moves and zooms the stage, or a reference video in its place (fit)
  if (m.type === 'view') {
    view = { x: Number(m.x) || 0, y: Number(m.y) || 0, width: Number(m.width) || 0, height: Number(m.height) || 0 };
    return fit();
  }
  if (video && m.type !== 'load') return;
  if (m.type === 'load') {
    const key = m.asset ? 'asset=' + encodeURIComponent(m.asset) : 'composition=' + encodeURIComponent(m.composition || '');
    const at =
      (m.lang ? '&lang=' + encodeURIComponent(m.lang) : '') +
      (m.version ? '&version=' + encodeURIComponent(m.version) : '') +
      (m.version && m.unit && m.on ? '&unit=' + encodeURIComponent(m.unit) + '&on=' + encodeURIComponent(m.on) : '');
    // the web version has no stage server: it sends the document itself
    if (m.doc) await filesIn;
    const { doc, tokens } = m.doc
      ? { doc: withFiles(m.doc), tokens: m.tokens }
      : await fetch('../api/stage?' + key + at).then(async (r) => {
          const s = await r.json();
          // 404: the version has no such composition or asset (the compare says so, rather than "could not load")
          if (!s.doc) throw new Error(r.status === 404 ? 'not found: ' + (s.error || '') : s.error || 'no document');
          // its server answered: a frame of no origin on a stage server (NSH's web target) asks it for footage too
          reachedServer();
          return s;
        });
    await window.ready;
    if (ticket !== loadGen) return;
    showVideo(false);
    if (m.theme) doc.meta = { ...doc.meta, theme: m.theme };
    document.documentElement.classList.toggle('flat', !!m.flat);
    setMotionLevel(m.motion);
    if (m.tune !== undefined) tuned = m.tune;
    window.MOGA.tune(tuned);
    loading = ticket;
    try {
      await window.MOGA.load(doc, tokens, {
        wait: CLIP_WAIT,
        live: true,
        previewScale: m.flat ? undefined : m.previewScale,
        at: t,
        previewKey: JSON.stringify([key, at, m.theme, m.flat, m.motion, m.previewScale]),
        isCurrent: () => ticket === loadGen,
        progress: (done, total) => reply({ type: 'progress', done, total, seq: m.seq }),
      });
    } finally {
      if (loading === ticket) loading = -1;
    }
    if (ticket !== loadGen) return;
    t = Math.min(t, window.TOTAL);
    fit();
    const meta = window.MOGA.compiled.meta;
    reply({ type: 'loaded', duration: window.TOTAL, fps: meta.fps, width: meta.width, height: meta.height, seq: m.seq });
    reply({ type: 'colors', colors: colorsNow() });
  } else if (m.type === 'frame' && typeof m.t === 'number') {
    t = m.t;
    running = false;
    window.MOGA.pause();
    drawSoon();
  } else if (m.type === 'play' && typeof m.t === 'number') {
    t = m.t;
    running = true;
    playAskedAt = performance.now();
    window.MOGA.play(t, (at) => {
      if (at === null) {
        running = false;
        return reply({ type: 'ended' });
      }
      t = at;
      drewAt = performance.now();
      diag.tally.frames++;
      // a code layer shows itself again as its window opens (runtime.ts), so a solo set is put back on every frame
      if (solo.length || hidden.length) applySolo();
      diag.span('host.time', () => reply(follow.length ? { type: 'time', t: at, boxes: followed() } : { type: 'time', t: at }));
      // once a second, what the stage drew (diag.ts tally) and how many elements the page holds, for the Studio's probe
      const now = performance.now();
      if (now - perfAt >= 1000) {
        perfAt = now;
        reply({ type: 'perf', t: at, ...diag.tally, layers: document.querySelectorAll('.layer').length });
      }
    });
  } else if (m.type === 'pause') {
    running = false;
    t = window.MOGA.pause();
    reply({ type: 'paused', t });
  } else if (m.type === 'theme' && m.theme) {
    window.MOGA.setTheme(m.theme);
    if (window.MOGA.compiled) reply({ type: 'colors', colors: colorsNow() });
  } else if (m.type === 'follow') {
    follow = Array.isArray(m.picks) ? m.picks.filter((p) => typeof p?.scene === 'string' && typeof p?.layer === 'string') : [];
    window.MOGA?.keep?.(follow.map((f) => f.layer));
    sendBoxes();
  } else if (m.type === 'tune') {
    tuned = m.tune ?? null;
    window.MOGA.tune(tuned);
    if (loading !== loadGen && !running) drawSoon();
  } else if (m.type === 'solo') {
    selectable = Array.isArray(m.selectable) ? new Set(m.selectable) : null;
    solo = Array.isArray(m.layers) ? (m.layers as string[]) : m.layer ? [m.layer] : [];
    hidden = Array.isArray(m.hidden) ? (m.hidden as string[]) : [];
    applySolo();
    // the grades it leaves out (or puts back) show on the frame at once
    if (loading !== loadGen && !running) drawSoon();
  } else if (m.type === 'pick' && typeof m.x === 'number' && typeof m.y === 'number') {
    // the layers under a point, topmost first, each with its box in composition pixels
    const k = scale();
    const found: { layer: string; box: Box; scene: string; el: HTMLElement }[] = [];
    for (const el of document.elementsFromPoint(view.x + m.x * k, view.y + m.y * k)) {
      const l = (el as HTMLElement).closest<HTMLElement>('[data-layer]');
      if (!l?.dataset.layer || !selectableHere(l.dataset.layer) || found.some((x) => x.layer === l.dataset.layer) || soloedOut(l.dataset.layer) || !visible(l))
        continue;
      const box = drawnBox(l, k);
      // a nested composition with a clear ground is under the point only where it draws: elsewhere the shot beneath shows
      const off = l.classList.contains('composition') && box && (m.x < box.x || m.x > box.x + box.w || m.y < box.y || m.y > box.y + box.h);
      if (box && !off) found.push({ el: l, layer: l.dataset.layer, box, scene: l.closest<HTMLElement>('[data-group]')?.dataset.group ?? '' });
    }
    for (const g of groupTargets(k).reverse()) {
      const b = g.box;
      if (m.x >= b.x && m.x <= b.x + b.w && m.y >= b.y && m.y <= b.y + b.h) found.push(g);
    }
    // what covers the whole frame (a grain, a vignette) comes after what is drawn at this point (core/near.ts)
    const meta = window.MOGA.compiled.meta;
    const ordered = groundsLast(backToFront(found, (f) => f.el).reverse(), { w: meta.width, h: meta.height });
    const scene = ordered[0]?.scene ?? '';
    reply({ type: 'pick', hover: !!m.hover, scene, layers: ordered.map(({ layer, box }) => ({ layer, box })) });
  } else if (m.type === 'near') {
    // what is drawn nearest to the picked elements (core/near.ts): the selection toolbar offers it, on the note's own
    // time (`t`, or `t` to `to`), not the playhead's: a note is about its moment or its stretch wherever play goes
    const meta = window.MOGA.compiled.meta;
    const { times, frames } = atFrames(m, drawnNow);
    const near = nearestOver(frames, m.layers ?? [], { w: meta.width, h: meta.height }, m.max);
    reply({
      type: 'near',
      near: near.map(({ frame, ...n }) => {
        const { scene, text, size } = frames[frame]!.find((d) => d.element === n.element)!;
        return { ...n, scene, ...(text ? { text } : {}), ...(size ? { size } : {}), ...(times.length > 1 ? { t: times[frame] } : {}) };
      }),
    });
  } else if (m.type === 'drawn') {
    // every element and nested composition drawn on the frame shown (or at `t`, a note's start), with its box: the
    // Studio's element list outlines the one under the pointer
    const at = typeof m.t === 'number' && Math.abs(m.t - t) > 1e-6 ? m.t : null;
    if (at !== null) window.renderFrame(at);
    const k = scale();
    const groups: { element: string; scene: string; box: Box }[] = [];
    for (const g of document.querySelectorAll<HTMLElement>('[data-group]')) {
      const id = g.dataset.group;
      if (selectable || !id || soloedOut(id) || g.style.display === 'none' || !visible(g) || groups.some((d) => d.element === id)) continue;
      const box = drawnBox(g, k);
      if (box) groups.push({ element: id, scene: g.parentElement?.closest<HTMLElement>('[data-group]')?.dataset.group ?? '', box });
    }
    const drawn = [...drawnNow(), ...groups];
    if (at !== null) window.renderFrame(t);
    reply({ type: 'drawn', drawn });
  } else if (m.type === 'hit' && m.region) {
    const r = m.region;
    const path = Array.isArray(m.path) ? m.path : null;
    const meta = window.MOGA.compiled.meta;
    const k = viewWidth() / meta.width;
    /** The layers the region picks on the frame shown now (runtime/region.ts), each with its box. */
    const inRegion = () => {
      const found: { layer: string; box: Box; el: HTMLElement }[] = [];
      let scene = '';
      for (const el of document.querySelectorAll<HTMLElement>('#stage > .scene, [data-group]')) {
        if (el.style.display === 'none') continue;
        scene = el.dataset.group || scene;
        // the elements of this group itself, not of a group inside it (that one is visited on its own)
        for (const l of [...el.querySelectorAll<HTMLElement>('[data-layer]')].filter((x) => x.closest('.scene') === el)) {
          // what the tab does not draw (a layer's tab draws only its element) is not there to circle
          if (!l.dataset.layer || !selectableHere(l.dataset.layer) || soloedOut(l.dataset.layer)) continue;
          const cs = getComputedStyle(l);
          if (cs.opacity === '0' || cs.visibility === 'hidden') continue;
          const b = drawnBox(l, k);
          if (!b) continue;
          const seen = onFrame(b, meta.width, meta.height);
          const circled = seen && (selectable && l.classList.contains('composition') ? touches(seen, r, path) : picks(seen, r, path));
          if (circled && l.dataset.layer && !found.some((f) => f.layer === l.dataset.layer)) found.push({ layer: l.dataset.layer, box: b, el: l });
        }
      }
      for (const g of groupTargets(k)) if (touches(g.box, r, path)) found.push(g);
      // back to front, as the stage stacks them: the Studio draws each box (and its name) in this order
      const boxes: Record<string, Box> = {};
      for (const f of backToFront(found, (f) => f.el)) boxes[f.layer] = f.box;
      return { scene, boxes };
    };
    if (typeof m.t === 'number' && typeof m.to === 'number' && m.to > m.t) {
      // a stretch: every frame of it, then back to the frame on screen
      const step = 1 / (window.MOGA.compiled.meta.fps || 30);
      const seen = new Set<string>();
      let first = '';
      for (let at = m.t; at <= m.to + 1e-6; at += step) {
        window.renderFrame(at);
        const { scene, boxes } = inRegion();
        first ||= scene;
        for (const l of Object.keys(boxes)) seen.add(l);
      }
      window.renderFrame(t);
      return reply({ type: 'hit', scene: first, layers: [...seen], boxes: {} });
    }
    if (typeof m.t === 'number') window.renderFrame((t = m.t));
    const { scene, boxes } = inRegion();
    reply({ type: 'hit', scene, layers: Object.keys(boxes), boxes });
  }
}
// a right click on the preview shows MOGA's menus or none, never the web view's own (Reload, Inspect…)
quietMenu(window);

// a handed file's blob: URL is this frame's own (blob:null/…), which the app cannot fetch: it gets the file's path
const handedPath = (u: string) => [...files].find(([, url]) => url === u)?.[0] ?? u;
askVia(served() || window.name === TAB_STAGE ? null : reply);
handSoundTo((m) => reply({ type: 'sound', ...('voices' in m ? { ...m, voices: m.voices.map((v) => ({ ...v, url: handedPath(v.url) })) } : m) }));
addEventListener('message', (e) => {
  if (typeof e.data !== 'string' || !e.data.startsWith('{')) return;
  let m: Msg;
  try {
    m = JSON.parse(e.data);
  } catch {
    return;
  }
  const asked = (m.type === 'load' ? 1 : 0) + loadGen;
  handle(m).catch((err) => {
    if (m.type === 'load' && asked !== loadGen) return;
    reply({ type: 'error', message: String(err), ...(m.type === 'load' ? { seq: m.seq } : {}) });
  });
});
reply({ type: 'hello' });
