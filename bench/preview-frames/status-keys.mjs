import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// node bench/preview-frames/status-keys.mjs [seconds]: bake_status of a 1080p, 33-layer frame preview, warm and after an edit.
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
const doc = (end) => ({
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
  ],
});
const ctx = createContext(dir);
const put = (end) => registry.run('put_composition', { name: 'film', composition: doc(end) }, ctx);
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
}
console.log(JSON.stringify(out));
await ctx.renderer?.close?.();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
