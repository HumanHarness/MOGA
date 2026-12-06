// Bench: what motion blur costs the stage, by how it is drawn (runtime/depth.ts streakFilter): the most copies of a
// layer (?motionTaps), with or without the Gaussian that softens them (?motionSoften=0), or none at all
// (?motionBlur=off). For each variant, paints a stretch of moga-promo frame by frame in a browser (WebKit by default:
// the Mac preview's engine, which draws SVG filters on the CPU) and times it, then keeps a few frames as PNGs to compare.
//   node bench/motion-blur.ts [--browser webkit|chromium] [--from 45] [--to 48] [--shots 2745,2790] [--out /tmp/motion-blur]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium, webkit } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1]! : d;
};
const out = arg('out', path.join(os.tmpdir(), 'motion-blur'));
fs.mkdirSync(out, { recursive: true });
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-blur-project-'));
fs.cpSync(path.join(REPO, 'examples/sample'), project, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(project);
const fps = ctx.project.compiled({ composition: 'moga-promo' }).meta.fps;
const server = await listen(createStageHandler(ctx.project));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const from = Math.round(Number(arg('from', '45')) * fps),
  to = Math.round(Number(arg('to', '48')) * fps);
const shots = arg('shots', '2745,2790').split(',').map(Number);
const variants: Record<string, string> = {
  now: '',
  taps8: 'motionTaps=8',
  taps4: 'motionTaps=4',
  noSoften: 'motionSoften=0',
  taps4NoSoften: 'motionTaps=4&motionSoften=0',
  oneCopy: 'motionTaps=1',
  off: 'motionBlur=off',
};
const b = await (arg('browser', 'webkit') === 'chromium' ? chromium : webkit).launch();
const rows: Record<string, unknown>[] = [];
for (const [name, q] of Object.entries(variants)) {
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  await p.goto(`${base}/runtime/stage.html?composition=moga-promo&theme=light&${q}`);
  await p.evaluate(() => (document.documentElement.classList.add('flat'), window.ready));
  // footage stills and fonts in first
  for (let n = from; n < to; n += 15) await p.evaluate((n) => window.renderFrameIndex(n), n);
  const t0 = Date.now();
  // each frame painted and read back, as a bake does
  for (let n = from; n < to; n++) {
    await p.evaluate((n) => window.renderFrameIndex(n), n);
    await p.screenshot({ type: 'jpeg', quality: 50 });
  }
  const ms = Date.now() - t0;
  for (const n of shots) {
    await p.evaluate((n) => window.renderFrameIndex(n), n);
    await p.screenshot({ path: path.join(out, `${n}-${name}.png`) });
  }
  await p.close();
  const psnr = shots.map((n) => {
    const r = spawnSync(
      'ffmpeg',
      ['-v', 'info', '-i', path.join(out, `${n}-now.png`), '-i', path.join(out, `${n}-${name}.png`), '-lavfi', 'psnr', '-f', 'null', '-'],
      { encoding: 'utf8' },
    );
    return /average:(\S+)/.exec(r.stderr)?.[1] ?? '?';
  });
  const row = { variant: name, msPerFrame: +(ms / (to - from)).toFixed(1), psnrVsNow: psnr.join(' / ') };
  rows.push(row);
  console.log(row);
}
await b.close();
server.close();
fs.rmSync(project, { recursive: true, force: true });
console.log(`frames in ${out}`);
process.exit(0);
