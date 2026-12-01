// Playing on the stage: video layers decode their clips in the page (WebCodecs) and must show, frame by frame, the
// very frame a render shows (the still for that frame). Each frame of the clip carries its number in two greys (left
// and right half; grey reads back the same whatever colour matrix a decoder assumes), so a picture names its frame. Needs Chromium and ffmpeg, so it runs in local `pnpm check`, not on GitHub.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { footageFrame } from '../ops/references.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const dir = ctx.project.dir;
const FPS = 30;
// a 24 fps clip with B-frames, so decode order, presentation order and the composition's frames all differ
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  `nullsrc=size=320x180:rate=24:duration=3,format=yuv444p,geq=lum='if(lt(X,W/2),16+mod(N,14)*16,16+floor(N/14)*16)':cb=128:cr=128`,
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-bf',
  '3',
  '-g',
  '12',
  path.join(dir, 'media', 'coded.mp4'),
]);
fs.writeFileSync(
  path.join(dir, 'compositions', 'coded.json'),
  JSON.stringify({
    version: 1,
    meta: { width: 320, height: 180, fps: FPS, theme: 'dark' },
    scenes: [
      {
        id: 'one',
        start: 0,
        end: 2,
        layers: [{ id: 'clip', type: 'video', props: { src: '/media/coded.mp4', in: 0.4, start: 0.1, x: 160, y: 90, w: 320, h: 180 } }],
      },
    ],
  }),
);
const code = (left: number, right: number) => Math.round((left - 16) / 16) + 14 * Math.round((right - 16) / 16);
const server = await listen(createStageHandler(ctx.project), 0);
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  server.close();
});

test('playing shows, at every frame, the frame its still shows', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html?decode=any`);
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'load', composition: 'coded' }), '*'));
  await page.waitForFunction(() => typeof window.TOTAL === 'number');
  const seen = await page.evaluate(async () => {
    const out: { n: number; target: number; painted: boolean; left: number; right: number }[] = [];
    document.addEventListener('moga:frame', (e) => {
      const d = (e as CustomEvent).detail as { n: number; target: number; painted: boolean };
      const cv = (e.target as HTMLElement).querySelector('canvas')!;
      const at = (x: number) => cv.getContext('2d')!.getImageData(x, cv.height >> 1, 1, 1).data[0];
      out.push({ n: d.n, target: d.target, painted: d.painted, left: at(cv.width >> 2), right: at((3 * cv.width) >> 2) });
    });
    await new Promise<void>((done) => window.MOGA.play(0, (t) => t === null && done()));
    return out;
  });
  const painted = seen.filter((s) => s.painted);
  assert.ok(painted.length > 40, `${painted.length} frames painted while playing`);
  // the picture is always the frame of the still it says it is, and almost always the one the clock wanted (a
  // late one stays up a moment instead)
  assert.ok(seen.filter((s) => s.n === s.target).length >= 0.9 * seen.length, 'on time');
  for (const s of painted) {
    // the still, two pixels wide: the left half's grey and the right half's
    const px = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      footageFrame(dir, 'media/coded.mp4', FPS, s.n),
      '-vf',
      'scale=2:1:flags=area,format=gray',
      '-f',
      'rawvideo',
      '-',
    ]);
    assert.equal(code(s.left, s.right), code(px[0], px[1]), `clip frame ${s.n}`);
  }
  // paused, the layer is back on its still
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-layer=clip] img')!).display !== 'none');
  await page.close();
});
