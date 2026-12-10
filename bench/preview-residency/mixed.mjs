// Prepare a private copy of extract-taste with a moving clip and a time-dependent code overlay.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { registry } from '../../ops/registry.ts';
import { createContext } from '../../ops/context.ts';
import { stopCapture } from '../../ops/capture-mac.ts';

const project = path.resolve('out/ref-mixed');
await fs.mkdir(project); // Refuse to modify an existing project.
await fs.cp(path.resolve(process.argv[2]), project, { recursive: true, filter: (p) => !['out', '.git'].includes(path.basename(p)) });
const clip = 'scrub-motion.mp4';
execFileSync('ffmpeg', [
  '-loglevel',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=320x180:rate=30:duration=6',
  '-c:v',
  'libx264',
  '-threads',
  '2',
  path.join(project, 'media', clip),
]);
const file = path.join(project, 'compositions/promo.json');
const doc = JSON.parse(await fs.readFile(file, 'utf8'));
const world = doc.elements.find((e) => e.id === 'world');
world.elements.push(
  { id: 'scrub-clip', type: 'video', start: '0f', end: '180f', props: { x: 740, y: 480, w: 320, h: 180, src: '/media/' + clip } },
  {
    id: 'scrub-code',
    type: 'code',
    start: '0f',
    end: '180f',
    props: { x: 1020, y: 480, w: 160, h: 100, html: '<script>window.seek=t=>{document.body.style.background="hsl("+Math.round(t*90)+" 75% 50%)"}</script>' },
  },
);
await fs.writeFile(file, JSON.stringify(doc));
const ctx = createContext(project);
try {
  for (const scale of [0.25, 1]) {
    console.log(
      await registry.run(
        'bake',
        { composition: 'promo', group: 'world', scale, previewScale: scale, motion: 'off', theme: 'light', seconds: [0, 1, 4], views: 1 },
        ctx,
      ),
    );
  }
} finally {
  stopCapture();
  await ctx.renderer.close();
}
