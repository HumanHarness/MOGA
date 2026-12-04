// Inside the web stage page (DP9): take a picture of the painted frame. The browser has no screenshot API, so the
// stage's DOM is serialised into an SVG foreignObject and drawn onto a canvas (snapdom does the serialising: shadow
// roots of components, fonts and images inlined). Exact pixels may differ from a Chromium screenshot in
// small ways; layout, colours and motion are the same document painted by the same runtime.
import { snapdom } from '@zumer/snapdom';

type W = Window & { mogaCapture(scale: number, alpha?: boolean): Promise<HTMLCanvasElement>; mogaSettled(): Promise<void> };
const w = window as unknown as W;

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

w.mogaSettled = async () => {
  await document.fonts.ready;
  const imgs = [...document.querySelectorAll<HTMLImageElement>('#stage img')];
  await Promise.all(imgs.map((i) => (i.complete ? i.decode().catch(() => {}) : new Promise((r) => i.addEventListener('load', r, { once: true })))));
  const videos = [...document.querySelectorAll<HTMLVideoElement>('#stage video')];
  await Promise.all(videos.map((v) => (v.seeking ? new Promise((r) => v.addEventListener('seeked', r, { once: true })) : null)));
  // custom elements update on a microtask or the next frame
  await frame();
  await frame();
};

w.mogaCapture = async (scale: number, alpha = false) => {
  const stage = document.getElementById('stage')!;
  const was = stage.style.transform;
  stage.style.transform = 'none';
  try {
    const shot = await snapdom(stage, { scale, embedFonts: true, cache: 'soft' });
    const pic = await shot.toCanvas();
    // a transparent render keeps what is see-through as it is
    if (alpha) return pic;
    // what shows through a scene that is fading (opacity < 1 in a transition) is the page behind it: white, as in the
    // desktop's Chromium screenshot of the transparent page, not the black a transparent pixel encodes to
    const out = document.createElement('canvas');
    out.width = pic.width;
    out.height = pic.height;
    const g = out.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, out.width, out.height);
    g.drawImage(pic, 0, 0);
    return out;
  } finally {
    stage.style.transform = was;
  }
};
