import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { scene, W, H } from './scene.mjs';
import fs from 'node:fs';
const FONT = process.env.FONT ?? '/usr/share/fonts/opentype/inter/Inter-Bold.otf';
GlobalFonts.registerFromPath(FONT, 'Inter');
const cjk = !fs.existsSync('/usr/share/fonts')
  ? null
  : fs.readdirSync('/usr/share/fonts', { recursive: true }).find((p) => /NotoSansCJK.*\.tt?c$|wqy.*\.tt?c$/i.test(p));
if (cjk) GlobalFonts.registerFromPath('/usr/share/fonts/' + cjk, 'CJK');
const cv = createCanvas(W, H),
  g = cv.getContext('2d');
function draw(f) {
  const { shapes, texts } = scene(f);
  g.fillStyle = '#101418';
  g.fillRect(0, 0, W, H);
  for (const s of shapes) {
    g.save();
    g.globalAlpha = s.o;
    g.translate(s.x + s.w / 2, s.y + s.h / 2);
    g.rotate((s.rot * Math.PI) / 180);
    g.scale(s.s, s.s);
    g.fillStyle = s.color;
    g.beginPath();
    g.roundRect(-s.w / 2, -s.h / 2, s.w, s.h, s.rad);
    g.fill();
    g.restore();
  }
  g.font = 'bold 64px Inter, CJK';
  g.fillStyle = '#fff';
  for (const t of texts) {
    g.globalAlpha = t.o;
    g.fillText(t.text, t.x, t.y);
  }
  g.globalAlpha = 1;
  return g.getImageData(0, 0, W, H).data; // readback, same as the browser path
}
if (isMainThread) {
  const frames = +(process.argv[2] ?? 60),
    threads = +(process.argv[3] ?? 1);
  draw(0);
  const t0 = performance.now();
  if (threads === 1) for (let f = 0; f < frames; f++) draw(f);
  else
    await Promise.all(
      Array.from(
        { length: threads },
        (_, k) =>
          new Promise((res, rej) => {
            const w = new Worker(new URL(import.meta.url), { workerData: { k, threads, frames } });
            w.on('message', res);
            w.on('error', rej);
          }),
      ),
    );
  const ms = performance.now() - t0;
  console.log(
    JSON.stringify({ engine: 'skia (@napi-rs/canvas)', threads, frames, msPerFrame: +(ms / frames).toFixed(1), fps: +((frames / ms) * 1000).toFixed(1) }),
  );
  fs.writeFileSync(process.env.OUT + '/out-skia.png', (draw(30), cv.toBuffer('image/png')));
} else {
  const { k, threads, frames } = workerData;
  draw(0);
  for (let f = k; f < frames; f += threads) draw(f);
  parentPort.postMessage(1);
}
