// Benches the prototype preview on a machine with a GPU: node bench.mjs <chromium|webkit> <url> <outdir> [frame…]
// Opens the page in a visible window, plays every frame once (one per animation frame), prints draw times (mean, p95,
// max) and animation-frame gaps, and writes the listed frames read back from the GPU as PNGs.
import { chromium, webkit } from 'playwright';
import fs from 'node:fs';
const [kind, url, out, ...frames] = process.argv.slice(2);
const b = await (kind === 'webkit' ? webkit : chromium).launch({ headless: false, args: kind === 'webkit' ? [] : ['--enable-unsafe-webgpu'] });
const p = await b.newPage({ viewport: { width: 1320, height: 860 } });
p.on('console', (m) => console.log('console:', m.text().slice(0, 300)));
await p.goto(url);
await p.waitForFunction(() => window.PREVIEW && (window.PREVIEW.ready || window.PREVIEW.error), null, { timeout: 180000 });
const err = await p.evaluate(() => window.PREVIEW.error);
if (err) {
  console.log(JSON.stringify({ browser: kind, error: err }));
  process.exit(1);
}
const stat = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return { mean: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2), p95: +s[Math.floor(s.length * 0.95)].toFixed(2), max: +s[s.length - 1].toFixed(2) };
};
const first = await p.evaluate(() => window.bench()); // warm-up (clips decoded for the first time)
const r = await p.evaluate(() => window.bench());
console.log(
  JSON.stringify({
    browser: kind,
    version: b.version(),
    frames: r.frames,
    drawMs: stat(r.drawMs),
    ...(r.listMs.length ? { listMs: stat(r.listMs) } : {}),
    gapMs: stat(r.gapMs.slice(1)),
    lastFrameFlushMs: +r.lastFrameFlushMs.toFixed(2),
    ringFrames: r.ringFrames,
    lateClipFrames: r.late,
    firstPass: { drawMs: stat(first.drawMs), gapMs: stat(first.gapMs.slice(1)), lateClipFrames: first.late },
  }),
);
fs.mkdirSync(out, { recursive: true });
for (const f of frames) {
  const d = await p.evaluate((i) => window.still(i), +f);
  fs.writeFileSync(`${out}/${kind}-${f}.png`, Buffer.from(d.split(',')[1], 'base64'));
}
await b.close();
