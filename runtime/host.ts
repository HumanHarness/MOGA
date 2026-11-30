// The stage's host channel (DP2): an app that shows the stage in a web view (the MOGA desktop app) drives it with
// string messages and gets answers back. Nothing here runs in headless renders: it only listens.
//   → { type: "load", composition | asset, lang?, theme? }   ← { type: "loaded", duration, fps, width, height }
//   → { type: "frame", t }                                   paints time t
//   → { type: "theme", theme }                               light or dark
//   → { type: "hit", t, region: { x, y, w, h } }             ← { type: "hit", scene, layers } (composition pixels)
// Answers go through window.nsh.postMessage (NSH's web view) or, in a plain iframe, to the parent window.
import './protocol.ts';

type Msg = {
  type: string;
  composition?: string;
  asset?: string;
  lang?: string;
  theme?: 'light' | 'dark';
  t?: number;
  region?: { x: number; y: number; w: number; h: number };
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
async function handle(m: Msg) {
  if (m.type === 'load') {
    const key = m.asset ? 'asset=' + encodeURIComponent(m.asset) : 'composition=' + encodeURIComponent(m.composition || '');
    const { doc, tokens } = await fetch('/api/stage?' + key + (m.lang ? '&lang=' + encodeURIComponent(m.lang) : '')).then((r) => r.json());
    if (m.theme) doc.meta = { ...doc.meta, theme: m.theme };
    await window.ready;
    await window.MOGA.load(doc, tokens);
    fit();
    window.renderFrame(Math.min(t, window.TOTAL));
    const meta = window.MOGA.compiled.meta;
    reply({ type: 'loaded', duration: window.TOTAL, fps: meta.fps, width: meta.width, height: meta.height });
  } else if (m.type === 'frame' && typeof m.t === 'number') {
    t = m.t;
    window.renderFrame(t);
  } else if (m.type === 'theme' && m.theme) window.MOGA.setTheme(m.theme);
  else if (m.type === 'hit' && m.region) {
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
