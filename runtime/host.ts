// The stage's host channel (DP2): an app that shows the stage in a web view (the MOGA desktop app) drives it with
// string messages and gets answers back. Nothing here runs in headless renders: it only listens.
//   → { type: "load", composition | asset, lang?, theme?, version?, doc?, tokens?, seq? }  (doc and tokens inline: no stage
//                                                            server)   ← { type: "loaded", duration, fps, width, height, seq }
//                                                            or { type: "error", message, seq }: every load is answered,
//                                                            and `seq` (echoed) tells the host which load it answers
//   → { type: "load", reference, src? }                    a reference video instead of the stage (its own pixels); src
//                                                            carries its bytes as a data: URL where the frame cannot fetch
//   → { type: "frame", t }                                   paints time t (and stops playing)
//   → { type: "play", t }                                    plays from t on the stage's clock   ← { type: "time", t } each
//                                                            frame painted, { type: "ended" } at the end
//   → { type: "pause" }                                      ← { type: "paused", t } the frame it stopped on
//   → { type: "theme", theme }                               light or dark
//   → { type: "hit", t, region: { x, y, w, h }, to? }        ← { type: "hit", scene (the group on screen, "" for none), layers, boxes } (composition pixels):
//                                                            the layers drawn in the region at t, and where each is; with
//                                                            `to`, every layer in it on any frame from t to to (no boxes),
//                                                            the stage left on the frame it showed
//   → { type: "pick", x, y, hover? }                        ← { type: "pick", hover, scene, layers: [{ layer, box }] }
//                                                              every layer under the point, topmost first
//   → { type: "follow", picks: [{ scene, layer }] }        ← { type: "boxes", t, boxes: [{ scene, layer, box }] } now and
//                                                            after every frame drawn; while playing, each "time" carries
//                                                            the boxes too: where each followed layer is drawn (composition
//                                                            pixels), a layer not on screen left out; [] stops following
//   → { type: "solo", layer | null, layers?, hidden? }      shows only that layer, or those layers (null / []: all of them
//                                                            again); hidden layers stay hidden either way
// Answers go through window.nsh.postMessage (NSH's web view) or, in a plain iframe, to the parent window.
import './protocol.ts';
import * as diag from './diag.ts';

type Msg = {
  type: string;
  composition?: string;
  asset?: string;
  reference?: string;
  /** The reference's bytes, as a data: URL (the web, where the stage's frame has no origin to fetch from). */
  src?: string;
  lang?: string;
  /** A commit: the composition or asset as it was then (a change seen before and after). */
  version?: string;
  /** With `version`: only this element as it was then, in the version `on` (one element before, the rest after). */
  unit?: string;
  on?: string;
  theme?: 'light' | 'dark';
  t?: number;
  /** A hit's last frame: the layers in the region on any frame from `t` to it. */
  to?: number;
  region?: { x: number; y: number; w: number; h: number };
  x?: number;
  y?: number;
  hover?: boolean;
  layer?: string | null;
  layers?: string[];
  hidden?: string[];
  picks?: { scene: string; layer: string }[];
  /** The document and tokens, when the host has them (the web version); else they are fetched from the stage server. */
  doc?: any;
  /** A load's number, echoed in its answer so the host can tell a late answer to an older load. */
  seq?: number;
  tokens?: any;
  /** tune: values set on the document as loaded (paths through ids, as history writes them), to look at before keeping. */
  values?: { path: string; value: unknown }[];
};
type NshWindow = Window & { nsh?: { postMessage(data: string): void } };

const reply = (m: unknown) => {
  const s = JSON.stringify(m);
  const w = window as NshWindow;
  if (w.nsh) w.nsh.postMessage(s);
  else if (parent !== window) parent.postMessage(s, '*');
};

// the stage is drawn at composition size; in a host it fills the web view's width
function fit() {
  const stage = document.getElementById('stage');
  if (!stage || !window.MOGA?.compiled) return;
  const k = innerWidth / window.MOGA.compiled.meta.width;
  stage.style.transform = `scale(${k})`;
}
addEventListener('resize', fit);

/** How long (ms) a load waits for the video clips on the frame shown before it answers. */
const CLIP_WAIT = 3000;
let t = 0;
let solo: string[] = [];
let hidden: string[] = [];
const scale = () => innerWidth / window.MOGA.compiled.meta.width;
const visible = (l: HTMLElement) => {
  const b = l.getBoundingClientRect();
  return b.width > 0 && b.height > 0 && getComputedStyle(l).opacity !== '0' && getComputedStyle(l).visibility !== 'hidden';
};
function applySolo() {
  for (const l of document.querySelectorAll<HTMLElement>('[data-layer]')) {
    const name = l.dataset.layer ?? '';
    l.style.visibility = (solo.length && !solo.includes(name)) || hidden.includes(name) ? 'hidden' : '';
  }
}

// a reference video, shown in place of the stage: frames are its own, picking finds no layers
let video: HTMLVideoElement | null = null;
function showVideo(on: boolean) {
  const stage = document.getElementById('stage');
  if (stage) stage.style.visibility = on ? 'hidden' : '';
  if (!on && video) {
    if (video.src.startsWith('blob:')) URL.revokeObjectURL(video.src);
    video.remove();
    video = null;
  }
}
async function loadReference(ref: string, src?: string, seq?: number) {
  // a blob: URL seeks without decoding the whole data: URL again
  const url = src ? URL.createObjectURL(await (await fetch(src)).blob()) : '../reference?path=' + encodeURIComponent(ref);
  showVideo(true);
  video ??= Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' });
  video.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;background:#000';
  document.body.appendChild(video);
  await new Promise<void>((ok, fail) => {
    video!.onloadedmetadata = () => ok();
    video!.onerror = () => fail(new Error('cannot play ' + ref));
    if (video!.src.startsWith('blob:')) URL.revokeObjectURL(video!.src);
    video!.src = url;
  });
  video.currentTime = Math.min(t, video.duration);
  reply({ type: 'loaded', duration: video.duration, fps: 30, width: video.videoWidth, height: video.videoHeight, seq });
}

// Scrubbing sends a frame per pointer move. Like WeftCut's scrub coalescer, only the latest time counts: the stage
// draws it once on the next animation frame, and a video seeks again only after the seek in flight has landed.
// It paints with decoded frames at once, without waiting for stills (protocol.ts scrub).
let drawing = false;
function draw() {
  drawing = false;
  window.MOGA.scrub(t);
  applySolo();
  if (follow.length) reply({ type: 'boxes', t, boxes: followed() });
}

// the layers picked in the app: where each is drawn on the frame shown, so its outline follows it through time
let follow: { scene: string; layer: string }[] = [];
/** The document as loaded, so tuned values can be painted over it and taken off again. */
let loaded: { doc: any; tokens: any } | null = null;
/** Sets a value at a history path: a step into a list of items with ids goes by id. */
function setPath(doc: any, path: string, value: unknown) {
  const segs = path.split('/').slice(1);
  if (segs.some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) return;
  let at = doc;
  for (let i = 0; i < segs.length; i++) {
    const k = segs[i]!;
    // items with ids by id, others (keyframes) by their index
    const key = Array.isArray(at)
      ? at.some((x: { id?: string }) => x?.id === k)
        ? at.findIndex((x: { id?: string }) => x?.id === k)
        : /^\d+$/.test(k) && +k < at.length
          ? +k
          : -1
      : k;
    if (i === segs.length - 1) {
      if (at && typeof at === 'object' && key !== -1) at[key] = value;
      return;
    }
    if (!at || key === -1) return;
    at[key] ??= {};
    at = at[key];
  }
}
function followed() {
  if (video) return [];
  const k = scale();
  const out: { scene: string; layer: string; box: { x: number; y: number; w: number; h: number } }[] = [];
  for (const p of follow) {
    // element ids are unique in a composition; p.scene (its group) is kept for the caller
    const l = document.querySelector<HTMLElement>(`[data-layer="${CSS.escape(p.layer)}"]`);
    if (l?.closest<HTMLElement>('.scene')?.style.display === 'none') continue;
    if (!l || !visible(l)) continue;
    const b = l.getBoundingClientRect();
    out.push({ ...p, box: { x: b.left / k, y: b.top / k, w: b.width / k, h: b.height / k } });
  }
  return out;
}
function drawSoon() {
  if (drawing) return;
  drawing = true;
  requestAnimationFrame(() => drawing && draw());
}
function seekVideo() {
  const v = video;
  if (!v) return;
  if (v.seeking) return v.addEventListener('seeked', seekVideo, { once: true });
  const to = Math.min(t, v.duration || t);
  if (Math.abs(v.currentTime - to) < 1e-3) return;
  v.addEventListener('seeked', seekVideo, { once: true });
  v.currentTime = to;
}

async function handle(m: Msg) {
  if (m.type === 'load' && m.reference) return loadReference(m.reference, m.src, m.seq);
  if (video && m.type === 'frame' && typeof m.t === 'number') {
    t = m.t;
    seekVideo();
    return;
  }
  // what is under a point or a region is read off the latest frame
  if (drawing && (m.type === 'pick' || m.type === 'hit')) draw();
  if (video && (m.type === 'pick' || m.type === 'hit'))
    return reply(m.type === 'pick' ? { type: 'pick', hover: !!m.hover, scene: '', layers: [] } : { type: 'hit', scene: '', layers: [] });
  if (video && m.type !== 'load') return;
  if (m.type === 'load') {
    showVideo(false);
    const key = m.asset ? 'asset=' + encodeURIComponent(m.asset) : 'composition=' + encodeURIComponent(m.composition || '');
    const at =
      (m.lang ? '&lang=' + encodeURIComponent(m.lang) : '') +
      (m.version ? '&version=' + encodeURIComponent(m.version) : '') +
      (m.version && m.unit && m.on ? '&unit=' + encodeURIComponent(m.unit) + '&on=' + encodeURIComponent(m.on) : '');
    // the web version has no stage server: it sends the document itself
    const { doc, tokens } = m.doc
      ? { doc: m.doc, tokens: m.tokens }
      : await fetch('../api/stage?' + key + at).then(async (r) => {
          const s = await r.json();
          // 404: the version has no such composition or asset (the compare says so, rather than "could not load")
          if (!s.doc) throw new Error(r.status === 404 ? 'not found: ' + (s.error || '') : s.error || 'no document');
          return s;
        });
    if (m.theme) doc.meta = { ...doc.meta, theme: m.theme };
    loaded = { doc: structuredClone(doc), tokens };
    await window.ready;
    // the answer does not wait for a video clip that is slow to arrive: it paints when it lands
    // its first frame decoded in the page, as when the playhead is dragged (no still is made for it)
    await window.MOGA.load(doc, tokens, { wait: CLIP_WAIT, live: true, at: t });
    t = Math.min(t, window.TOTAL);
    fit();
    const meta = window.MOGA.compiled.meta;
    reply({ type: 'loaded', duration: window.TOTAL, fps: meta.fps, width: meta.width, height: meta.height, seq: m.seq });
  } else if (m.type === 'tune' && loaded) {
    // the document as loaded with the person's values over it: what keeping it like this would look like
    const doc = structuredClone(loaded.doc);
    for (const v of m.values ?? []) setPath(doc, v.path, v.value);
    await window.MOGA.load(doc, loaded.tokens, { wait: CLIP_WAIT, live: true, at: t });
    drawSoon();
  } else if (m.type === 'frame' && typeof m.t === 'number') {
    t = m.t;
    window.MOGA.pause();
    drawSoon();
  } else if (m.type === 'play' && typeof m.t === 'number') {
    t = m.t;
    window.MOGA.play(t, (at) => {
      if (at === null) return reply({ type: 'ended' });
      t = at;
      applySolo();
      diag.span('host.time', () => reply(follow.length ? { type: 'time', t: at, boxes: followed() } : { type: 'time', t: at }));
    });
  } else if (m.type === 'pause') {
    t = window.MOGA.pause();
    reply({ type: 'paused', t });
  } else if (m.type === 'theme' && m.theme) {
    if (loaded) loaded.doc.meta = { ...loaded.doc.meta, theme: m.theme };
    window.MOGA.setTheme(m.theme);
  } else if (m.type === 'follow') {
    follow = Array.isArray(m.picks) ? m.picks.filter((p) => typeof p?.scene === 'string' && typeof p?.layer === 'string') : [];
    reply({ type: 'boxes', t, boxes: followed() });
  } else if (m.type === 'solo') {
    solo = Array.isArray(m.layers) ? (m.layers as string[]) : m.layer ? [m.layer] : [];
    hidden = Array.isArray(m.hidden) ? (m.hidden as string[]) : [];
    applySolo();
  } else if (m.type === 'pick' && typeof m.x === 'number' && typeof m.y === 'number') {
    // the layers under a point, topmost first, each with its box in composition pixels
    const k = scale();
    const layers: { layer: string; box: { x: number; y: number; w: number; h: number } }[] = [];
    let scene = '';
    for (const el of document.elementsFromPoint(m.x * k, m.y * k)) {
      const l = (el as HTMLElement).closest<HTMLElement>('[data-layer]');
      if (!l?.dataset.layer || layers.some((x) => x.layer === l.dataset.layer) || !visible(l)) continue;
      scene ||= l.closest<HTMLElement>('[data-group]')?.dataset.group ?? '';
      const b = l.getBoundingClientRect();
      layers.push({ layer: l.dataset.layer, box: { x: b.left / k, y: b.top / k, w: b.width / k, h: b.height / k } });
    }
    reply({ type: 'pick', hover: !!m.hover, scene, layers });
  } else if (m.type === 'hit' && m.region) {
    const r = m.region;
    const k = innerWidth / window.MOGA.compiled.meta.width;
    type Box = { x: number; y: number; w: number; h: number };
    /** The layers drawn in the region on the frame shown now, each with its box. */
    const inRegion = () => {
      const boxes: Record<string, Box> = {};
      let scene = '';
      for (const el of document.querySelectorAll<HTMLElement>('#stage > .scene, [data-group]')) {
        if (el.style.display === 'none') continue;
        scene = el.dataset.group || scene;
        // the elements of this group itself, not of a group inside it (that one is visited on its own)
        for (const l of [...el.querySelectorAll<HTMLElement>('[data-layer]')].filter((x) => x.closest('.scene') === el)) {
          const b = l.getBoundingClientRect();
          if (!b.width || !b.height || getComputedStyle(l).opacity === '0') continue;
          const x = b.left / k,
            y = b.top / k,
            w = b.width / k,
            h = b.height / k;
          if (x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y && l.dataset.layer) boxes[l.dataset.layer] ??= { x, y, w, h };
        }
      }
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
addEventListener('message', (e) => {
  if (typeof e.data !== 'string' || !e.data.startsWith('{')) return;
  let m: Msg;
  try {
    m = JSON.parse(e.data);
  } catch {
    return;
  }
  handle(m).catch((err) => reply({ type: 'error', message: String(err), ...(m.type === 'load' ? { seq: m.seq } : {}) }));
});
reply({ type: 'hello' });
