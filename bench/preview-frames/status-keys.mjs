import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// node bench/preview-frames/status-keys.mjs [seconds]: bake_status of a 1080p, 34-layer frame preview, warm, after an
// edit that changes nearly every frame, and after an edit to a four-second element.
const repo = path.resolve(import.meta.dirname, '../..');
const secs = Number(process.argv[2] ?? 60);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-kb-'));
process.env.MOGA_HOME = path.join(tmp, 'home');
const { createContext } = await import(repo + '/ops/context.ts');
const { registry } = await import(repo + '/ops/registry.ts');
const { previewCaptureIdentity } = await import(repo + '/ops/capture-mac.ts');
const dir = path.join(tmp, 'project');
for (const f of ['media', 'compositions']) fs.mkdirSync(path.join(dir, f), { recursive: true });
fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'kb' }));
fs.writeFileSync(path.join(dir, 'media/take.mp4'), Buffer.alloc(1024));
const doc = (end, badge = '#ffffff') => ({
  version: 2,
  meta: { width: 1920, height: 1080, fps: 30, duration: secs, background: '#182437' },
  elements: [
    { id: 'clip', type: 'video', props: { src: '/media/take.mp4', x: 960, y: 540, w: 1920, h: 1080 } },
    ...Array.from({ length: 30 }, (_, i) => ({
      id: 'tile' + i,
      type: 'shape',
      props: { x: 90 + i * 22, y: 210 + i * 17, w: 60, h: 40, fill: i % 2 ? '#1517a9' : '#fa9412' },
      anim: i % 3 ? [] : [{ prop: 'y', at: 0, from: 200, to: 600, ease: 'inOutQuad', dur: secs }],
    })),
    { id: 'title', type: 'text', props: { x: 600, y: 900, text: 'Frame preview', fontSize: 56 } },
    {
      id: 'mark',
      type: 'shape',
      props: { x: 10, y: 64, w: 8, h: 24, fill: '#00ff00' },
      anim: [{ prop: 'x', at: 1, from: 10, to: end, ease: 'linear', dur: 2 }],
    },
    { id: 'badge', type: 'shape', start: secs / 3, end: secs / 3 + 4, props: { x: 300, y: 300, w: 80, h: 80, fill: badge } },
  ],
});
const ctx = createContext(dir);
const put = (end, badge) => registry.run('put_composition', { name: 'film', composition: doc(end, badge) }, ctx);
await put(100);
const backend = previewCaptureIdentity();
const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const time = async (f, n = 7) => {
  const t = [];
  for (let i = 0; i < n; i++) {
    const s = performance.now();
    await f(i);
    t.push(performance.now() - s);
  }
  return +med(t).toFixed(1);
};
const out = { frames: ctx.project.compiled({ composition: 'film' }).frames, backend: !!backend };
if (backend) {
  out.statusSame = await time(() => registry.run('bake_status', { composition: 'film', framePreview: true, keys: true }, ctx));
  let end = 100;
  // A new compiled snapshot after each edit: every key is evaluated again.
  const t = [];
  for (let i = 0; i < 7; i++) {
    await put((end += 7));
    const s = performance.now();
    await registry.run('bake_status', { composition: 'film', framePreview: true, keys: true }, ctx);
    t.push(performance.now() - s);
  }
  out.statusAfterEditOnly = +med(t).toFixed(1);
  // A local edit: a four-second element changes colour, the rest of the film keeps its keys.
  const local = [];
  for (let i = 0; i < 7; i++) {
    await put(end, i % 2 ? '#ffffff' : '#ff00' + String(10 + i).padStart(2, '0'));
    const s = performance.now();
    await registry.run('bake_status', { composition: 'film', framePreview: true, keys: true }, ctx);
    local.push(performance.now() - s);
  }
  out.statusAfterLocalEdit = +med(local).toFixed(1);
}
console.log(JSON.stringify(out));
await ctx.renderer?.close?.();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
