// The stage's host channel (DP2): an app that shows the stage in a web view (the MOGA desktop app) drives it with
// string messages and gets answers back. Nothing here runs in headless renders: it only listens.
//   → { type: "load", composition | asset, lang?, theme?, version?, doc?, tokens? }  (doc and tokens inline: no stage server)   ← { type: "loaded", duration, fps, width, height }
//   → { type: "load", reference, src? }                    a reference video instead of the stage (its own pixels); src
//                                                            carries its bytes as a data: URL where the frame cannot fetch
//   → { type: "frame", t }                                   paints time t (and stops playing)
//   → { type: "play", t }                                    plays from t on the stage's clock   ← { type: "time", t } each
//                                                            frame painted, { type: "ended" } at the end
//   → { type: "pause" }                                      ← { type: "paused", t } the frame it stopped on
//   → { type: "theme", theme }                               light or dark
//   → { type: "hit", t, region: { x, y, w, h } }             ← { type: "hit", scene, layers } (composition pixels)
//   → { type: "pick", x, y, hover? }                        ← { type: "pick", hover, scene, layers: [{ layer, box }] }
//                                                              every layer under the point, topmost first
//   → { type: "solo", layer | null, layers?, hidden? }      shows only that layer, or those layers (null / []: all of them
//                                                            again); hidden layers stay hidden either way
// Answers go through window.nsh.postMessage (NSH's web view) or, in a plain iframe, to the parent window.
import './protocol.ts';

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
  theme?: 'light' | 'dark';
  t?: number;
  region?: { x: number; y: number; w: number; h: number };
  x?: number;
  y?: number;
  hover?: boolean;
  layer?: string | null;
  layers?: string[];
  hidden?: string[];
  /** The document and tokens, when the host has them (the web version); else they are fetched from the stage server. */
  doc?: any;
  tokens?: any;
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

let t = 0;
let solo: string[] = [];
let hidden: string[] = [];
const scale = () => innerWidth / window.MOGA.compiled.meta.width;
const visible = (l: HTMLElement) => {
  const b = l.getBoundingClientRect();
  return b.width > 0 && b.height > 0 && getComputedStyle(l).opacity !== '0' && getComputedStyle(l).visibility !== 'hidden';
};
function applySolo() {
  for (const l of document.querySelectorAll<HTMLElement>('.layer')) {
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
async function loadReference(ref: string, src?: string) {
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
  reply({ type: 'loaded', duration: video.duration, fps: 30, width: video.videoWidth, height: video.videoHeight });
}

// Scrubbing sends a frame per pointer move. Like WeftCut's scrub coalescer, only the latest time counts: the stage
// draws it once on the next animation frame, and a video seeks again only after the seek in flight has landed.
let drawing = false;
function draw() {
  drawing = false;
  window.renderFrame(t);
  applySolo();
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
  if (m.type === 'load' && m.reference) return loadReference(m.reference, m.src);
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
    const at = (m.lang ? '&lang=' + encodeURIComponent(m.lang) : '') + (m.version ? '&version=' + encodeURIComponent(m.version) : '');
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
    await window.ready;
    await window.MOGA.load(doc, tokens);
    fit();
    window.renderFrame(Math.min(t, window.TOTAL));
    const meta = window.MOGA.compiled.meta;
    reply({ type: 'loaded', duration: window.TOTAL, fps: meta.fps, width: meta.width, height: meta.height });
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
      reply({ type: 'time', t: at });
    });
  } else if (m.type === 'pause') {
    t = window.MOGA.pause();
    reply({ type: 'paused', t });
  } else if (m.type === 'theme' && m.theme) window.MOGA.setTheme(m.theme);
  else if (m.type === 'solo') {
    solo = Array.isArray(m.layers) ? (m.layers as string[]) : m.layer ? [m.layer] : [];
    hidden = Array.isArray(m.hidden) ? (m.hidden as string[]) : [];
    applySolo();
  } else if (m.type === 'pick' && typeof m.x === 'number' && typeof m.y === 'number') {
    // the layers under a point, topmost first, each with its box in composition pixels
    const k = scale();
    const layers: { layer: string; box: { x: number; y: number; w: number; h: number } }[] = [];
    let scene = '';
    for (const el of document.elementsFromPoint(m.x * k, m.y * k)) {
      const l = (el as HTMLElement).closest<HTMLElement>('.layer');
      if (!l?.dataset.layer || layers.some((x) => x.layer === l.dataset.layer) || !visible(l)) continue;
      scene ||= l.closest<HTMLElement>('.scene')?.dataset.scene ?? '';
      const b = l.getBoundingClientRect();
      layers.push({ layer: l.dataset.layer, box: { x: b.left / k, y: b.top / k, w: b.width / k, h: b.height / k } });
    }
    reply({ type: 'pick', hover: !!m.hover, scene, layers });
  } else if (m.type === 'hit' && m.region) {
    if (typeof m.t === 'number') window.renderFrame((t = m.t));
    const k = innerWidth / window.MOGA.compiled.meta.width;
    const r = m.region;
    const layers: string[] = [];
    let scene = '';
    for (const el of document.querySelectorAll<HTMLElement>('.scene')) {
      if (el.style.display === 'none') continue;
      scene = el.dataset.scene || scene;
      for (const l of el.querySelectorAll<HTMLElement>('.layer')) {
        const b = l.getBoundingClientRect();
        if (!b.width || !b.height || getComputedStyle(l).opacity === '0') continue;
        const x = b.left / k,
          y = b.top / k,
          w = b.width / k,
          h = b.height / k;
        if (x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y && l.dataset.layer) layers.push(l.dataset.layer);
      }
    }
    reply({ type: 'hit', scene, layers: [...new Set(layers)] });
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
  handle(m).catch((err) => reply({ type: 'error', message: String(err) }));
});
reply({ type: 'hello' });
